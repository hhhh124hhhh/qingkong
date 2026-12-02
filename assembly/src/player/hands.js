import * as THREE from 'three';
import { fabricWeave, normalFromLuminance } from '../core/textures.js';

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

  const palm = new THREE.Mesh(new THREE.BoxGeometry(0.078, 0.026, 0.082), mat);
  palm.geometry.translate(0, 0, 0.041);
  g.add(palm);
  const palmTop = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.012, 0.05), mat);
  palmTop.position.set(0, 0.016, 0.06);
  g.add(palmTop);
  const knuckles = new THREE.Mesh(new THREE.BoxGeometry(0.076, 0.02, 0.02), mat);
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
        arm, forearm, hand, side: s,
        wrist: new THREE.Vector3(0.2 * s, -0.42, -0.44),
        wristT: new THREE.Vector3(0.2 * s, -0.42, -0.44),
        roll: -0.45 * s, rollT: -0.45 * s,
        curl: POSES.relax.map((v) => v), curlT: POSES.relax.map((v) => v),
        reach: 0, reachT: 0, visible: 1,
        length: 0.42,
      };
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
      A.forearm.scale.z = Math.max(0.55, reachRatio);
      A.forearm.position.z = -0.2 * Math.max(0.55, reachRatio);
    }
    this.itemAnchor.updateMatrixWorld();
    return this;
  }
}
