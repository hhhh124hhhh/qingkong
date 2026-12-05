import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { fabricWeave, normalFromLuminance } from '../core/textures.js';

// V2Fun 生成的中年工装人物（网页版绑骨）裁出的双手，替换程序化手套手的外观。
// 指骨命名与官方绑骨一致（LeftHandThumb1-4 …），由现有 POSES curl 值直接驱动。
// 右手裁切件混入了绑骨测试动作的木棍拉伸杂散面，改用左手镜像（负 scale.x 翻转）。
const AI_HAND_URL = { L: '/models/worker-hand-L.glb', R: '/models/worker-hand-L.glb' };
const AI_HAND_MIRROR = { L: false, R: true };
const AI_FINGERS = ['Index', 'Middle', 'Ring', 'Pinky', 'Thumb'];

function keepHandTriangles(mesh, prefix) {
  const geometry = mesh.geometry;
  const index = geometry.index;
  const joints = geometry.attributes.skinIndex;
  const weights = geometry.attributes.skinWeight;
  if (!index || !joints || !weights || !mesh.skeleton) return;
  const handJoints = new Set();
  mesh.skeleton.bones.forEach((bone, i) => {
    if (bone.name === prefix || bone.name.startsWith(prefix + 'Thumb') || bone.name.startsWith(prefix + 'Index') || bone.name.startsWith(prefix + 'Middle') || bone.name.startsWith(prefix + 'Ring') || bone.name.startsWith(prefix + 'Pinky')) handJoints.add(i);
  });
  const kept = [];
  for (let i = 0; i < index.count; i += 3) {
    let handWeight = 0;
    for (let k = 0; k < 3; k++) {
      const v = index.getX(i + k);
      for (let s = 0; s < 4; s++) {
        if (handJoints.has(joints.getComponent(v, s))) handWeight += weights.getComponent(v, s);
      }
    }
    if (handWeight >= 1.5) kept.push(index.getX(i), index.getX(i + 1), index.getX(i + 2));
  }
  geometry.setIndex(kept);
  geometry.computeBoundingSphere();
}

const POSES = {
  relax: [0.26, 0.24, 0.22, 0.2, 0.3],
  open: [0.03, 0.02, 0.02, 0.03, 0.06],
  grip: [0.82, 0.9, 0.92, 0.9, 0.62],
  pinch: [0.5, 0.14, 0.1, 0.1, 0.78],
  point: [0.06, 0.95, 0.95, 0.95, 0.5],
  flat: [0.05, 0.05, 0.05, 0.05, 0.12],
  fist: [1.0, 1.05, 1.05, 1.0, 0.85],
  hold: [0.6, 0.68, 0.72, 0.7, 0.5],
  hook: [0.34, 0.9, 0.95, 0.92, 0.2],
};

const FINGER_LEN = [0.037, 0.026, 0.021];
const FINGER_X = [-0.031, -0.0105, 0.0105, 0.031];
const FINGER_R = [0.0088, 0.0094, 0.009, 0.0078];

function fingerChain(mat, len, r, segs = 3) {
  const root = new THREE.Group();
  let parent = root;
  const joints = [];
  for (let i = 0; i < segs; i++) {
    const j = new THREE.Group();
    j.position.z = i === 0 ? 0 : len[i - 1];
    const bone = new THREE.Mesh(new THREE.CapsuleGeometry(r * (1 - i * 0.11), len[i] - r * 0.9, 3, 8), mat);
    bone.rotation.x = Math.PI / 2;
    bone.position.z = len[i] / 2;
    bone.castShadow = false;
    j.add(bone);
    parent.add(j);
    joints.push(j);
    parent = j;
  }
  return { root, joints, total: len.reduce((a, b) => a + b, 0) };
}

function makeHand(side, mat) {
  const g = new THREE.Group();
  g.name = 'hand' + side;

  const palm = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), mat);
  palm.scale.set(0.039, 0.016, 0.052);
  palm.position.z = 0.043;
  g.add(palm);
  const palmTop = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10), mat);
  palmTop.scale.set(0.035, 0.009, 0.031);
  palmTop.position.set(0, 0.012, 0.058);
  g.add(palmTop);
  const knuckles = new THREE.Mesh(new THREE.CapsuleGeometry(0.011, 0.054, 4, 10), mat);
  knuckles.rotation.z = Math.PI / 2;
  knuckles.position.set(0, 0.002, 0.084);
  g.add(knuckles);

  const fingers = [];
  for (let i = 0; i < 4; i++) {
    const f = fingerChain(mat, FINGER_LEN, FINGER_R[i]);
    f.root.position.set(FINGER_X[i], 0.001, 0.088);
    f.root.rotation.y = (i - 1.5) * 0.045 * side;
    g.add(f.root);
    fingers.push(f);
  }
  const thumb = fingerChain(mat, [0.033, 0.028], 0.0105, 2);
  thumb.root.position.set(-0.036 * side, -0.002, 0.03);
  thumb.root.rotation.y = -0.95 * side;
  thumb.root.rotation.z = 0.25 * side;
  g.add(thumb.root);

  const grip = new THREE.Object3D();
  grip.position.set(0.004 * side, -0.026, 0.086);
  g.add(grip);
  const pinch = new THREE.Object3D();
  pinch.position.set(-0.02 * side, -0.012, 0.115);
  g.add(pinch);

  return { group: g, palm, fingers, thumb, grip, pinch };
}

export class Hands {
  constructor(camera, { scale = 1 } = {}) {
    this.camera = camera;
    this.rig = new THREE.Group();
    this.rig.name = 'hands';
    camera.add(this.rig);

    const gloveMap = fabricWeave({ color: '#d8d2c4', scale: 26, fuzz: 0.7, seed: 61 });
    const gloveMat = new THREE.MeshStandardMaterial({
      map: gloveMap, normalMap: normalFromLuminance(gloveMap, { strength: 0.9 }),
      roughness: 0.92, metalness: 0, color: 0xffffff,
    });
    const sleeveMap = fabricWeave({ color: '#3c4a58', scale: 18, fuzz: 0.5, seed: 62 });
    const sleeveMat = new THREE.MeshStandardMaterial({
      map: sleeveMap, normalMap: normalFromLuminance(sleeveMap, { strength: 1.1 }),
      roughness: 0.95, metalness: 0,
    });

    this.arms = {};
    for (const side of ['L', 'R']) {
      const s = side === 'L' ? -1 : 1;
      const arm = new THREE.Group();
      arm.position.set(0.24 * s, -0.3, -0.06);
      const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.049, 0.4, 10, 1, false), sleeveMat);
      forearm.rotation.x = Math.PI / 2;
      forearm.position.z = -0.2;
      forearm.scale.set(1, 1, 1);
      arm.add(forearm);
      const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.041, 0.012, 6, 14), sleeveMat);
      cuff.position.z = -0.012;
      arm.add(cuff);
      const hand = makeHand(s, gloveMat);
      hand.group.position.z = 0.0;
      arm.add(hand.group);
      this.rig.add(arm);
      this.arms[side] = {
        arm, forearm, cuff, hand, side: s,
        wrist: new THREE.Vector3(0.2 * s, -0.42, -0.44),
        wristT: new THREE.Vector3(0.2 * s, -0.42, -0.44),
        roll: -0.45 * s, rollT: -0.45 * s,
        curl: POSES.relax.map((v) => v), curlT: POSES.relax.map((v) => v),
        reach: 0, reachT: 0, visible: 1,
        length: 0.42,
      };
    }
    for (const A of Object.values(this.arms)) {
      A.arm.traverse((o) => { if (o.isMesh) o.visible = false; });
    }
    this.state = 'idle';
    this.stiffness = 9;
    this.itemAnchor = new THREE.Object3D();
    this.rig.add(this.itemAnchor);
    this.inspectAnchor = new THREE.Object3D();
    this.rig.add(this.inspectAnchor);
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._up = new THREE.Vector3(0, 1, 0);
    this._dir = new THREE.Vector3();
    this.aiReady = false;
    if (globalThis.__QK_AI_HANDS === true) this._loadAIHands();
  }

  async _loadAIHands() {
    const loader = new GLTFLoader();
    try {
      for (const key of ['L', 'R']) {
        const glb = await loader.loadAsync(AI_HAND_URL[key]);
        this._attachAIHand(key, glb.scene);
      }
      this.aiReady = true;
    } catch (e) {
      // 加载失败保留程序化手套手，流程不断
      console.warn('[hands] AI 手加载失败，使用程序化手', e);
    }
  }

  _attachAIHand(key, scene) {
    const A = this.arms[key];
    // 统一按左手骨骼对齐，右手实例整体镜像
    const prefix = 'LeftHand';
    const mirror = AI_HAND_MIRROR[key];
    const bones = {};
    let skinned = null;
    scene.traverse((o) => {
      if (o.isBone) bones[o.name] = o;
      if (o.isSkinnedMesh) {
        skinned = o;
        keepHandTriangles(o, prefix);
        o.castShadow = false;
        o.frustumCulled = false;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) {
          if (!m) continue;
          m.side = THREE.DoubleSide;
          m.metalness = 0.06;
          m.roughness = 1;
          if (m.metalnessMap) m.metalnessMap = null;
          m.needsUpdate = true;
        }
      }
    });
    const wrist = bones[prefix];
    const middle = bones[prefix + 'Middle1'];
    const index = bones[prefix + 'Index1'];
    const pinky = bones[prefix + 'Pinky1'];
    if (!wrist || !middle || !index || !pinky || !skinned) return;

    scene.updateMatrixWorld(true);
    const wPos = wrist.getWorldPosition(new THREE.Vector3());
    const mPos = middle.getWorldPosition(new THREE.Vector3());
    const iPos = index.getWorldPosition(new THREE.Vector3());
    const pPos = pinky.getWorldPosition(new THREE.Vector3());

    // AI 手局部基：fwd=腕→中指根，across=小指→食指，normal=掌心朝外
    const fwd = mPos.clone().sub(wPos).normalize();
    const across = iPos.clone().sub(pPos).normalize();
    const normal = new THREE.Vector3().crossVectors(across, fwd).normalize();
    // 目标基（hand.group 局部空间）：手指 +Z，掌心 -Y；统一按左手对齐，右手靠镜像翻转
    const tAcross = new THREE.Vector3(-1, 0, 0);
    const tNormal = new THREE.Vector3(0, -1, 0);
    const tFwd = new THREE.Vector3(0, 0, 1);
    const bAi = new THREE.Matrix4().makeBasis(across, normal, fwd);
    const bT = new THREE.Matrix4().makeBasis(tAcross, tNormal, tFwd);
    const q = new THREE.Quaternion().setFromRotationMatrix(bT.multiply(bAi.invert()));

    const handLen = mPos.distanceTo(wPos);
    const scale = 0.078 / Math.max(handLen, 1e-4);

    const wrap = new THREE.Group();
    wrap.name = 'aihand' + key;
    wrap.quaternion.copy(q);
    wrap.scale.set(mirror ? -scale : scale, scale, scale);
    // 腕部落在程序化掌心起点略后，袖口盖住前臂衔接处（镜像侧 x 取负）
    const wLocal = wPos.clone().multiply(new THREE.Vector3(mirror ? -scale : scale, scale, scale)).applyQuaternion(q);
    wrap.position.set(0, 0, 0.01).sub(wLocal);
    wrap.add(scene);
    A.hand.group.add(wrap);

    // 藏掉程序化手套外观，保留 grip/pinch 锚点与关节组（交互与姿态数学不变）
    for (const f of A.hand.fingers) f.root.traverse((o) => { if (o.isMesh) o.visible = false; });
    A.hand.thumb.root.traverse((o) => { if (o.isMesh) o.visible = false; });
    if (A.hand.palm) A.hand.palm.visible = false;
    A.hand.group.traverse((o) => {
      if (o.isMesh && !o.isSkinnedMesh && o.parent === A.hand.group) o.visible = false;
    });

    // 指骨驱动表：记录静止姿态，curl 作为增量叠加
    A.aiBones = AI_FINGERS.map((name) => {
      const chain = [];
      for (let i = 1; i <= 3; i++) {
        const b = bones[prefix + name + i];
        if (b) chain.push({ bone: b, restX: b.rotation.x });
      }
      return chain;
    });
  }

  pose(side, name) {
    const p = POSES[name] || POSES.relax;
    this.arms[side].curlT = p.slice();
  }

  both(name) { this.pose('L', name); this.pose('R', name); }

  // 世界坐标下的伸手目标；hand 可为 'L' 'R' 'both'
  reach(worldPoint, hand = 'R', { roll, curl = 'relax', spread = 0.05 } = {}) {
    this.camera.updateMatrixWorld();
    const local = this.rig.worldToLocal(worldPoint.clone());
    const clampD = Math.max(0.22, Math.min(0.62, local.length()));
    local.setLength(clampD);
    const arms = hand === 'both' ? ['L', 'R'] : [hand];
    for (const a of arms) {
      const A = this.arms[a];
      A.wristT.copy(local);
      if (a === 'both' || hand === 'both') A.wristT.x += (A.side * spread);
      if (roll !== undefined) A.rollT = roll;
      A.curlT = (POSES[curl] || POSES.relax).slice();
    }
    if (hand === 'both') {
      this.arms.L.wristT.x = Math.min(this.arms.L.wristT.x, -0.05);
      this.arms.R.wristT.x = Math.max(this.arms.R.wristT.x, 0.05);
    }
  }

  rest() {
    for (const a of ['L', 'R']) {
      const A = this.arms[a];
      A.wristT.set(0.19 * A.side, -0.4, -0.4);
      A.rollT = -0.5 * A.side;
      A.curlT = POSES.relax.slice();
    }
  }

  gripMatrix(side, out = new THREE.Matrix4()) {
    const A = this.arms[side];
    const anchor = A.hand.grip;
    anchor.updateMatrixWorld(true);
    return out.copy(anchor.matrixWorld);
  }

  update(dt, { t = 0, speed = 0, bob = 0, crouch = 0, breathing = 1 } = {}) {
    const rate = Math.min(1, dt * this.stiffness);
    for (const key of ['L', 'R']) {
      const A = this.arms[key];
      // 呼吸与走路摆臂
      const sw = Math.sin(bob + (key === 'L' ? 0 : Math.PI)) * Math.min(1, speed / 1.4);
      const idleY = Math.sin(t * 1.35 + (key === 'L' ? 0.8 : 0)) * 0.0045 * breathing;
      const target = A.wristT.clone();
      if (this.state === 'idle') {
        target.y += idleY - Math.abs(sw) * 0.02;
        target.z += sw * 0.05;
        target.x += -sw * 0.012;
      } else {
        target.y += idleY * 0.35;
        target.x += sw * 0.012;
      }
      A.wrist.lerp(target, rate);
      A.roll += (A.rollT - A.roll) * rate;

      const shoulder = new THREE.Vector3(0.235 * A.side, -0.285, -0.05);
      this._dir.copy(A.wrist).sub(shoulder);
      const dist = this._dir.length();
      const reachRatio = Math.min(1, dist / A.length);
      this._dir.normalize();
      A.arm.position.copy(shoulder);
      // 让 +Z 指向手腕目标
      this._q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), this._dir);
      A.arm.quaternion.copy(this._q);
      // 绕手臂轴滚动手掌朝向
      const rollQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), A.roll);
      A.arm.quaternion.multiply(rollQ);
      A.hand.group.position.z = Math.min(dist, A.length) * 0.98;
      // 肘部自然弯曲：伸得越直，手背越朝上
      A.hand.group.rotation.x = (1 - reachRatio) * 0.34 - 0.06;

      for (let i = 0; i < 4; i++) {
        const joints = A.hand.fingers[i].joints;
        const want = A.curlT[i] ?? 0.25;
        for (let j = 0; j < joints.length; j++) {
          const tgt = want * (j === 0 ? 1.15 : j === 1 ? 1.25 : 0.9);
          joints[j].rotation.x += (tgt - joints[j].rotation.x) * Math.min(1, dt * 14);
        }
      }
      const th = A.hand.thumb.joints;
      for (let j = 0; j < th.length; j++) {
        const tgt = (A.curlT[4] ?? 0.3) * (j === 0 ? 0.9 : 1.1);
        th[j].rotation.x += (tgt - th[j].rotation.x) * Math.min(1, dt * 13);
      }
      // AI 手指骨：同一组 curl 值叠加在静止姿态上
      if (A.aiBones) {
        for (let f = 0; f < A.aiBones.length; f++) {
          const want = A.curlT[f] ?? 0.25;
          const chain = A.aiBones[f];
          for (let j = 0; j < chain.length; j++) {
            const w = j === 0 ? 0.75 : j === 1 ? 0.9 : 0.6;
            const tgt = chain[j].restX + want * w;
            chain[j].bone.rotation.x += (tgt - chain[j].bone.rotation.x) * Math.min(1, dt * 14);
          }
        }
      }
      const forearmLength = Math.max(0.08, Math.min(dist, A.length));
      A.forearm.scale.z = forearmLength / 0.4;
      A.forearm.position.z = forearmLength / 2;
      A.cuff.position.z = forearmLength - 0.012;
    }
    this.itemAnchor.updateMatrixWorld();
    return this;
  }
}
