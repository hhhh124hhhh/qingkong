import * as THREE from 'three';
import { ROOM, EYE, RUG, SPAWN } from '../world/spec.js';

const WALK = 1.28, RUN = 2.15, ACCEL = 12, DAMP = 11;

export class Player {
  constructor(camera, input, { onStep, onLand } = {}) {
    this.camera = camera;
    this.input = input;
    this.pos = new THREE.Vector3(SPAWN.x, EYE.stand, SPAWN.z);
    this.vel = new THREE.Vector3();
    this.yaw = SPAWN.yaw; this.pitch = -0.06;
    this.eye = EYE.stand; this.crouch = false;
    this.bob = 0; this.bobAmp = 0; this.stepFlag = 0;
    this.colliders = [];
    this.radius = 0.215;
    this.speed = 0;
    this.locked = false;   // 剧本锁步（开场/结尾）
    this.ignoreLook = false; // 手里翻看时视角让位给物件
    this.onStep = onStep || (() => {});
    this.onLand = onLand || (() => {});
    this.lean = 0;
    this._tmp = new THREE.Vector3();
  }

  setColliders(list) { this.colliders = list; }
  spawn(x, z, yaw) { this.pos.set(x, this.eye, z); this.yaw = yaw; this.vel.set(0, 0, 0); }

  lookAt(dx, dy, sens = 0.0022) {
    this.yaw -= dx * sens;
    this.pitch -= dy * sens;
    this.pitch = Math.max(-1.32, Math.min(1.15, this.pitch));
  }

  update(dt) {
    const l = this.input.consumeLook();
    if (this.input.enabled && !this.locked && !this.ignoreLook) this.lookAt(l.x / 0.0022, l.y / 0.0022, 0.0022);

    const wantCrouch = this.input.isDown('c');
    this.crouch += ((wantCrouch ? 1 : 0) - this.crouch) * Math.min(1, dt * 11);

    let ix = 0, iz = 0;
    if (!this.locked && this.input.enabled) {
      if (this.input.isDown('w')) iz -= 1;
      if (this.input.isDown('s')) iz += 1;
      if (this.input.isDown('a')) ix -= 1;
      if (this.input.isDown('d')) ix += 1;
    }
    const run = this.input.isDown('shift');
    const maxSpeed = run ? RUN : WALK;
    const len = Math.hypot(ix, iz);
    if (len > 0) { ix /= len; iz /= len; }
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    const wishX = ix * c + iz * s, wishZ = -ix * s + iz * c;
    this.vel.x += wishX * maxSpeed * ACCEL * dt;
    this.vel.z += wishZ * maxSpeed * ACCEL * dt;
    const damp = Math.exp(-DAMP * dt);
    if (len === 0) { this.vel.x *= damp; this.vel.z *= damp; }
    const sp = Math.hypot(this.vel.x, this.vel.z);
    if (sp > maxSpeed) { this.vel.x *= maxSpeed / sp; this.vel.z *= maxSpeed / sp; }
    this.speed = Math.hypot(this.vel.x, this.vel.z);

    const nx = this.pos.x + this.vel.x * dt;
    const nz = this.pos.z + this.vel.z * dt;
    this.pos.x = nx; this.pos.z = nz;
    this.collide();

    const { x0, x1, z0, z1 } = ROOM;
    this.pos.x = Math.max(x0 + 0.2, Math.min(x1 - 0.2, this.pos.x));
    this.pos.z = Math.max(z0 + 0.2, Math.min(z1 + 0.16, this.pos.z));

    // 起伏与步态
    const prev = this.bob;
    this.bob += this.speed * dt * 3.1;
    this.bobAmp += ((this.speed > 0.25 ? 1 : 0) - this.bobAmp) * Math.min(1, dt * 8);
    const crossed = Math.floor(this.bob / Math.PI) !== Math.floor(prev / Math.PI);
    if (crossed && this.speed > 0.3) this.onStep(this.bob % (Math.PI * 2) < Math.PI ? 'L' : 'R', this.speed);

    this.eye = EYE.stand - this.crouch * (EYE.stand - EYE.crouch);
    const bobY = Math.sin(this.bob * 2) * 0.016 * this.bobAmp;
    const bobX = Math.cos(this.bob) * 0.011 * this.bobAmp;
    this.lean += (this.speed > 0.25 ? Math.sin(this.bob) * 0.012 : -this.lean * 0.1) * Math.min(1, dt * 9);

    this.camera.position.set(this.pos.x + bobX * Math.cos(this.yaw), this.eye + bobY, this.pos.z - bobX * Math.sin(this.yaw));
    this.camera.rotation.set(this.pitch, this.yaw, this.lean * 0.5, 'YXZ');
    return this;
  }

  // 圆形玩家 vs 展开的 AABB，沿最小穿透轴推出
  collide() {
    const r = this.radius;
    const eye = this.eye;
    for (const col of this.colliders) {
      if (col.disabled) continue;
      const minY = col.y ?? 0;
      if (eye - minY < 0.3 && col.h !== undefined && col.h > 0 && col.stand !== false) continue;
      const hw = col.hw + r, hd = col.hd + r;
      const dx = this.pos.x - col.x, dz = this.pos.z - col.z;
      if (Math.abs(dx) >= hw || Math.abs(dz) >= hd) continue;
      const px = hw - Math.abs(dx), pz = hd - Math.abs(dz);
      if (px < pz) this.pos.x = col.x + Math.sign(dx || 1) * hw;
      else this.pos.z = col.z + Math.sign(dz || 1) * hd;
    }
  }

  forward(out = new THREE.Vector3()) {
    return out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
  }

  groundKind() {
    const { x, z } = this.pos;
    if (Math.abs(x - RUG.x) < RUG.w / 2 && Math.abs(z - RUG.z) < RUG.d / 2) return 'rug';
    return 'wood';
  }
}
