import * as THREE from 'three';

const ONE = { palm: { pos: [0, 0.006, 0.006], rot: [0, 0, 0] }, pinch: { pos: [0, 0, 0.004], rot: [-0.3, 0, 0] } };
const TWO = { pos: [0, -0.19, 0.44], rot: [0.12, 0, 0] };
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();

// 拿、握、翻转查看、放下、投进纸箱。手先伸到物件上，抓到之后才把它挂到手心锚点。
export class Carry {
  constructor({ hands, camera, scene, audio, hooks = {} }) {
    this.hands = hands; this.camera = camera; this.scene = scene; this.audio = audio;
    this.hooks = hooks;
    this.held = null;
    this.pending = null;
    this.examine = false;
    this.insp = new THREE.Vector3();
    this.inspT = new THREE.Vector3();
    this.delta = new THREE.Vector3();
    this.flip = 0; this.flipT = 0;
    this._toss = [];
    this.holdLift = 0;
  }

  get busy() { return !!this.pending || !!this.held || this._toss.length > 0; }

  gripWorldPoint(item) {
    item.group.updateMatrixWorld(true);
    const off = item.grip.offset || [0, 0, 0];
    return _v.set(off[0], off[1] + item.size[1] * 0.42, off[2]).applyMatrix4(item.group.matrixWorld).clone();
  }

  beginPick(item) {
    if (this.held || this.pending) return false;
    const two = item.grip.type === 'two' || item.mass > 1.5;
    this.pending = { item, t: 0, two, point: this.gripWorldPoint(item) };
    this.hands.state = 'reaching';
    if (two) this.hands.reach(this.pending.point, 'both', { curl: 'open', spread: Math.max(0.09, item.size[0] * 0.42) });
    else this.hands.reach(this.pending.point, 'R', { curl: 'open', roll: -1.05 });
    return true;
  }

  attach() {
    const { item, two } = this.pending;
    if (two) {
      this.hands.itemAnchor.position.set(...TWO.pos);
      this.hands.itemAnchor.rotation.set(...TWO.rot);
      this.hands.itemAnchor.updateMatrixWorld(true);
      _v.setFromMatrixPosition(this.hands.itemAnchor.matrixWorld);
      item.group.parent && item.group.parent.remove(item.group);
      this.hands.itemAnchor.add(item.group);
      item.group.position.set(0, 0, 0);
      item.group.rotation.set(0, 0, 0);
      item.holdMode = 'two';
    } else {
      const anchorName = item.grip.type === 'pinch' ? 'pinch' : 'grip';
      const hand = this.hands.arms.R.hand[anchorName];
      hand.add(item.group);
      const base = ONE[item.grip.type] || ONE.palm;
      item.holdBase = base;
      item.group.position.set(base.pos[0], base.pos[1], base.pos[2]);
      item.group.rotation.set(base.rot[0], base.rot[1], base.rot[2]);
      item.holdMode = 'one';
    }
    this.held = { item, two, sway: new THREE.Vector3() };
    item.state = 'held';
    this.insp.set(0, 0, 0); this.inspT.set(0, 0, 0); this.delta.set(0, 0, 0);
    this.flip = 0; this.flipT = 0;
    const curl = item.grip.type === 'pinch' ? 'pinch' : 'hold';
    this.hands.pose('R', curl);
    if (two) this.hands.pose('L', curl);
    this.pending = null;
    this.hands.state = 'holding';
    this.audio.play('pick', { mass: item.mass });
    if (this.hooks.grabbed) this.hooks.grabbed(item);
    return this.held;
  }

  // 点一下：把物件翻到背面，看补丁、刻字、停住的表针
  tapFlip() {
    if (!this.held) return;
    this.flipT += Math.PI;
    this.audio.play('cloth_shift', { soft: 1, gain: 0.4 });
  }

  setExamine(on) {
    const next = !!on && !!this.held;
    if (next === this.examine) return;
    this.examine = next;
    this.hands.state = next ? 'inspecting' : 'holding';
    if (next && this.held && this.hooks.examining) this.hooks.examining(this.held.item);
  }

  detachToScene() {
    const item = this.held.item;
    item.group.getWorldPosition(_v);
    item.group.getWorldQuaternion(this._q || (this._q = new THREE.Quaternion()));
    item.group.parent.remove(item.group);
    this.scene.add(item.group);
    item.group.position.copy(_v);
    item.group.quaternion.copy(this._q);
    return item;
  }

  dropInto(boxOrContainer, kind) {
    if (!this.held) return false;
    const item = this.detachToScene();
    const targetObj = kind === 'sort' ? boxOrContainer.inner : (boxOrContainer.anchor || boxOrContainer.group);
    const local = kind === 'sort'
      ? boxOrContainer.nextSlot()
      : [((item.id.length % 3) - 1) * 0.07, 0.014, ((item.id.charCodeAt(1) || 3) % 5 - 2) * 0.04];
    targetObj.updateMatrixWorld(true);
    const end = new THREE.Vector3(local[0], local[1], local[2]).applyMatrix4(targetObj.matrixWorld);
    this._toss.push({
      item, kind, box: boxOrContainer, targetObj, local, end,
      start: item.group.position.clone(), startQ: item.group.quaternion.clone(),
      landQ: new THREE.Quaternion().setFromEuler(new THREE.Euler((local[0] - 0.05) * 1.4, local[0] * 9, local[2] * 1.2)),
      t: 0, dur: kind === 'sort' ? 0.44 : 0.34, arc: kind === 'sort' ? 0.09 : 0.025,
    });
    this.held = null;
    this.examine = false;
    this.hands.state = 'idle';
    this.hands.pose('R', 'open'); this.hands.pose('L', 'open');
    this.hands.rest();
    return true;
  }

  putDown(point) {
    if (!this.held) return null;
    const item = this.detachToScene();
    const p = point || _v2.set(0, -0.34, -0.5).applyMatrix4(this.camera.matrixWorld).clone();
    const y = item.size[1] * 0.5 + 0.004;
    item.group.position.set(p.x, Math.max(0.02, p.y > 0.15 ? p.y : y), p.z);
    if (item.group.position.y < 0.02) item.group.position.y = y;
    item.group.rotation.set(0, this.camera.rotation.y + 0.4, 0);
    item.state = 'dropped';
    this.held = null;
    this.examine = false;
    this.hands.state = 'idle';
    this.hands.rest();
    this.audio.play(this.materialCue(item), { mass: item.mass });
    return item;
  }

  materialCue(item) {
    const k = item.kind;
    if (['waterGlass', 'vase', 'mirror', 'bottle', 'glass'].includes(k)) return 'glass_clink';
    if (['mug', 'bowl', 'cup', 'teacaddy'].includes(k)) return 'ceramic';
    if (['tinBox', 'radio', 'watch', 'key', 'badge', 'medal', 'stamp', 'scissors', 'thimble', 'tape', 'suitcase', 'wallClock'].includes(k)) return 'metal';
    if (['clothFold', 'hanging', 'pillow', 'clothTiger', 'shoes', 'slippers', 'hair'].includes(k)) return 'cloth_rustle';
    if (['paper', 'envelope', 'photo', 'photoLoose', 'ration', 'tickets', 'certificate'].includes(k)) return 'paper';
    if (['book', 'notebook', 'album', 'woodenBox', 'comb', 'lamp', 'thermos'].includes(k)) return 'wood_knock';
    return 'place';
  }

  update(dt, ctx = {}) {
    if (this.pending) {
      const P = this.pending;
      P.t += dt / (P.two ? 0.4 : 0.28);
      this.hands.reach(P.point, P.two ? 'both' : 'R', { curl: 'open', roll: -1.05, spread: Math.max(0.09, P.item.size[0] * 0.42) });
      if (P.t >= 1) this.attach();
    }

    for (let i = this._toss.length - 1; i >= 0; i--) {
      const T = this._toss[i];
      T.t += dt / T.dur;
      const k = Math.min(1, T.t), e = k * k * (3 - 2 * k);
      T.item.group.position.lerpVectors(T.start, T.end, e);
      T.item.group.position.y += Math.sin(e * Math.PI) * T.arc;
      T.item.group.quaternion.slerpQuaternions(T.startQ, T.landQ, e);
      if (k >= 1) {
        if (T.kind === 'sort') T.box.put(T.item);
        else {
          T.targetObj.add(T.item.group);
          T.item.group.position.set(T.local[0], T.local[1], T.local[2]);
          T.item.state = 'stored';
        }
        this._toss.splice(i, 1);
        this.audio.play(T.kind === 'sort' ? 'box_drop' : this.materialCue(T.item), { mass: T.item.mass });
        if (this.hooks.placed) this.hooks.placed(T.item, T.kind, T.box);
      }
    }

    if (this.held) {
      const item = this.held.item;
      const speed = ctx.speed || 0;
      const accel = THREE.MathUtils.clamp((ctx.accel || 0) * 0.6, -1, 1);
      const strafe = THREE.MathUtils.clamp((ctx.strafe || 0) * 0.6, -1, 1);
      const t = ctx.t || 0;
      this.holdLift += ((this.examine ? 1 : 0) - this.holdLift) * Math.min(1, dt * 7);
      const target = _v.set(strafe * -0.007, -accel * 0.011 + Math.sin(t * 1.9) * 0.0015, accel * 0.006);
      item.heldSwing = item.heldSwing || new THREE.Vector3();
      item.heldSwing.lerp(target, Math.min(1, dt * 8));

      if (this.examine) {
        this.inspT.add(this.delta);
        this.inspT.x = THREE.MathUtils.clamp(this.inspT.x, -1.4, 1.4);
        this.inspT.z = THREE.MathUtils.clamp(this.inspT.z, -1.1, 1.1);
        this.delta.set(0, 0, 0);
      } else {
        this.inspT.multiplyScalar(Math.max(0, 1 - dt * 5));
      }
      this.flip += (this.flipT - this.flip) * Math.min(1, dt * 7.5);
      this.insp.lerp(this.inspT, Math.min(1, dt * 11));

      if (item.holdMode === 'two') {
        const a = this.hands.itemAnchor;
        a.position.set(TWO.pos[0] + item.heldSwing.x, TWO.pos[1] + item.heldSwing.y + this.holdLift * 0.05, TWO.pos[2]);
        a.rotation.set(TWO.rot[0] + this.insp.x, TWO.rot[1] + this.insp.y, TWO.rot[2] + this.insp.z + this.flip);
        item.group.position.set(0, 0, 0);
        item.group.rotation.set(0, 0, 0);
        // 两只手跟上物件的两侧
        a.updateMatrixWorld(true);
        const half = Math.max(0.05, item.size[0] * 0.4);
        this.hands.reach(_v2.set(-half, 0, 0).applyMatrix4(a.matrixWorld), 'L', { curl: item.grip.type === 'pinch' ? 'pinch' : 'hold', roll: 0.5 });
        this.hands.reach(_v2.set(half, 0, 0).applyMatrix4(a.matrixWorld), 'R', { curl: item.grip.type === 'pinch' ? 'pinch' : 'hold', roll: -0.5 });
      } else {
        const base = item.holdBase || ONE.palm;
        item.group.position.set(base.pos[0] + item.heldSwing.x, base.pos[1] + item.heldSwing.y + this.holdLift * 0.045, base.pos[2]);
        item.group.rotation.set(base.rot[0] + this.insp.x + this.flip, base.rot[1] + this.insp.y, base.rot[2] + this.insp.z + Math.sin(t * 1.1) * 0.015);
        if (this.examine) {
          // 检查时手把物件端稳，掌心朝上
          this.hands.arms.R.wristT.set(0.075, -0.2, -0.4);
          this.hands.arms.R.rollT = -0.2;
          if (item.mass > 0.4) this.hands.reach(_v2.set(0, 0, 0).applyMatrix4(this.hands.arms.L.hand.grip.matrixWorld), 'L', { curl: 'relax' });
        }
      }
      if (speed > 0.6 && item.mass < 1.2 && Math.random() < dt * 0.5) this.audio.play(this.materialCue(item), { soft: 1, gain: 0.2 });
    }
    return this;
  }

  driveExamine(dx, dy, roll) {
    this.delta.x += dy * 0.0055;
    this.delta.y += dx * 0.0062;
    this.delta.z += (roll || 0) * 0.5;
  }
}
