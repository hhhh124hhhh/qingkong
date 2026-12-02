import * as THREE from 'three';
import { FURN_NAME } from './interact.js';

// 大件家具要真的用手推开：手按在板上、人跟着后退，家具沿预定方向滑开，露出身后的墙面。
export class Mover {
  constructor({ player, hands, audio, flow, scene, narrative }) {
    this.player = player; this.hands = hands; this.audio = audio;
    this.flow = flow; this.scene = scene; this.narrative = narrative;
    this.active = null;
    this._dust = this.buildDust();
    this._strain = 0;
  }

  buildDust() {
    const N = 90;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    const mat = new THREE.PointsMaterial({
      color: 0xd9cbb0, size: 0.05, transparent: true, opacity: 0, depthWrite: false,
      blending: THREE.NormalBlending, sizeAttenuation: true,
    });
    const pts = new THREE.Points(geo, mat);
    pts.raycast = () => {};
    pts.frustumCulled = false;
    pts.userData.vel = new Float32Array(N * 3);
    pts.userData.life = new Float32Array(N);
    this.scene.add(pts);
    return pts;
  }

  puff(at, amount = 40) {
    const pos = this._dust.geometry.attributes.position;
    const vel = this._dust.userData.vel;
    const life = this._dust.userData.life;
    let n = 0;
    for (let i = 0; i < life.length && n < amount; i++) {
      if (life[i] > 0) continue;
      pos.setXYZ(i, at.x + (Math.random() - 0.5) * 0.3, 0.03 + Math.random() * 0.12, at.z + (Math.random() - 0.5) * 0.3);
      vel[i * 3] = (Math.random() - 0.5) * 0.28;
      vel[i * 3 + 1] = 0.09 + Math.random() * 0.16;
      vel[i * 3 + 2] = (Math.random() - 0.5) * 0.28;
      life[i] = 0.9 + Math.random() * 0.9;
      n++;
    }
    pos.needsUpdate = true;
  }

  start(f) {
    if (this.active) return false;
    this.active = { f, dir: new THREE.Vector2(f.spec.moveDir[0], f.spec.moveDir[1]).normalize(), t: 0, moved0: f.moved, handle: null };
    this.hands.state = 'pushing';
    this.hands.both('flat');
    this.audio.play('wood_knock');
    this.handle = this.audio.play('furniture_drag', { loop: true });
    this.player.input.injectKey('e', true);
    return true;
  }

  stop(reason) {
    if (!this.active) return;
    const f = this.active.f;
    if (this.handle && this.handle.stop) this.handle.stop();
    this.audio.play('furniture_stop');
    if (f.moved >= (f.spec.moveMax || 0) - 0.001) this.audio.play('furniture_settle');
    this.active = null;
    this.hands.state = 'idle';
    this.hands.rest();
    this.player.input.injectKey('e', false);
    if (reason === 'done') this.flow.furnitureMoved(f);
  }

  update(dt, focus) {
    const A = this.active;
    if (A) {
      const f = A.f;
      const holding = this.player.input.isDown('e');
      if (!holding) this.stop(f.moved >= (f.spec.moveMax || 0) - 0.005 ? 'done' : 'release');
      else {
        const speed = 0.2 * (1 - 0.25 * Math.sin(A.t * 9));
        const nx = f.group.position.x + A.dir.x * speed * dt;
        const nz = f.group.position.z + A.dir.y * speed * dt;
        const max = f.moved + speed * dt;
        const limit = f.spec.moveMax || 0;
        const step = Math.max(0, Math.min(speed * dt, limit - f.moved));
        f.group.position.x = f.base.x + A.dir.x * (f.moved + step);
        f.group.position.z = f.base.z + A.dir.y * (f.moved + step);
        f.moved += step;
        f.collider.x = f.group.position.x;
        f.collider.z = f.group.position.z;
        // 人后退，保持按住的手距
        this.player.pos.x += A.dir.x * step * 0.92;
        this.player.pos.z += A.dir.y * step * 0.92;
        this.puff(new THREE.Vector3(f.group.position.x + A.dir.x * (f.spec.fw / 2), 0, f.group.position.z + A.dir.y * (f.spec.fd / 2)), 2);
        A.t += dt;
        this._strain = Math.min(1, this._strain + dt * 2);
        // 手按在家具正面
        const p = new THREE.Vector3(f.group.position.x - A.dir.x * (f.spec.fw / 2 + 0.02), 1.0, f.group.position.z - A.dir.y * (f.spec.fd / 2 + 0.02));
        this.hands.reach(p, 'both', { curl: 'flat', spread: 0.14 });
        this.hands.arms.L.wristT.y += Math.sin(A.t * 22) * 0.0022 * this._strain;
        this.hands.arms.R.wristT.y += Math.sin(A.t * 22 + 1.1) * 0.0022 * this._strain;
        if (f.moved >= limit - 0.002) {
          this.stop('done');
          this.narrative?.onFurnitureSettled?.(f);
        }
      }
    } else if (focus && focus.type === 'furniture' && focus.ok) {
      this._strain = Math.min(1, this._strain + dt * 0.6);
    } else {
      this._strain = Math.max(0, this._strain - dt * 2);
    }

    // 灰尘
    const pos = this._dust.geometry.attributes.position;
    const vel = this._dust.userData.vel;
    const life = this._dust.userData.life;
    let live = 0;
    for (let i = 0; i < life.length; i++) {
      if (life[i] <= 0) continue;
      life[i] -= dt;
      live++;
      pos.setXYZ(i, pos.getX(i) + vel[i * 3] * dt, pos.getY(i) + vel[i * 3 + 1] * dt, pos.getZ(i) + vel[i * 3 + 2] * dt);
      vel[i * 3 + 1] -= dt * 0.05;
    }
    pos.needsUpdate = true;
    this._dust.material.opacity += ((live > 0 ? 0.42 : 0) - this._dust.material.opacity) * Math.min(1, dt * 4);
    return this;
  }
}

export { FURN_NAME };
