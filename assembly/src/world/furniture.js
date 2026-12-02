import * as THREE from 'three';
import { woodGrain, fabricWeave, metalBrushed, normalFromLuminance, roughnessFromLuminance } from '../core/textures.js';
import { FURNITURE_BOX, YAW } from './spec.js';

const cacheMat = {};
export function woodMat(tone, seed, wear = 0.55) {
  const k = tone + seed + wear;
  if (cacheMat[k]) return cacheMat[k];
  const map = woodGrain({ tone, wear, seed });
  map.anisotropy = 4;
  const m = new THREE.MeshStandardMaterial({
    map, normalMap: normalFromLuminance(map, { strength: 0.7 }),
    roughnessMap: roughnessFromLuminance(map, { bias: 0.14 }),
    roughness: 1, metalness: 0.02,
  });
  cacheMat[k] = m;
  return m;
}
export function clothMat(color, seed, scale = 16) {
  const k = 'c' + color + seed;
  if (cacheMat[k]) return cacheMat[k];
  const map = fabricWeave({ color, scale, fuzz: 0.6, seed });
  cacheMat[k] = new THREE.MeshStandardMaterial({ map, roughness: 0.96, metalness: 0 });
  return cacheMat[k];
}
const brass = () => {
  if (!cacheMat.brass) cacheMat.brass = new THREE.MeshStandardMaterial({ color: 0xa8853f, roughness: 0.36, metalness: 0.8, map: metalBrushed({ tone: '#a08850', seed: 71 }) });
  return cacheMat.brass;
};
const darkIron = () => {
  if (!cacheMat.iron) cacheMat.iron = new THREE.MeshStandardMaterial({ color: 0x6d6a63, roughness: 0.38, metalness: 0.55 });
  return cacheMat.iron;
};

function b(parent, mat, w, h, d, x, y, z, name) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = true; m.receiveShadow = true;
  if (name) m.name = name;
  parent.add(m);
  return m;
}

function drawer(parent, { w, h, d, x, y, z, dir, tone, seed, label }) {
  const pivot = new THREE.Group();
  pivot.position.set(x, y, z);
  parent.add(pivot);
  const mat = woodMat(tone, seed, 0.6);
  const front = b(pivot, mat, w, h, 0.022, 0, 0, dir > 0 ? d / 2 + 0.011 : -d / 2 - 0.011, 'drawer-front');
  const inner = new THREE.Group();
  inner.position.set(0, 0, 0);
  pivot.add(inner);
  const inMat = woodMat('#8a7050', seed + 1, 0.2);
  b(inner, inMat, w - 0.05, 0.014, d - 0.06, 0, -h / 2 + 0.03, 0);
  b(inner, inMat, 0.018, h - 0.04, d - 0.06, -(w / 2 - 0.03), 0, 0);
  b(inner, inMat, 0.018, h - 0.04, d - 0.06, (w / 2 - 0.03), 0, 0);
  b(inner, inMat, w - 0.05, h - 0.04, 0.016, 0, 0, dir > 0 ? -(d / 2 - 0.03) : (d / 2 - 0.03));
  const pull = b(pivot, brass(), Math.min(0.1, w * 0.3), 0.016, 0.02, 0, 0, dir > 0 ? d / 2 + 0.026 : -d / 2 - 0.026);
  const anchor = new THREE.Object3D();
  anchor.position.set(0, -h / 2 + 0.05, 0);
  inner.add(anchor);

  const c = {
    kind: 'drawer', label, pivot, front, anchor, dir, travel: Math.min(0.34, d * 0.7),
    pulled: 0, target: 0, locked: false, open: false,
    handleWorld: new THREE.Vector3(),
    update(dt) {
      this.target = Math.max(0, Math.min(1, this.target));
      this.pulled += (this.target - this.pulled) * Math.min(1, dt * 10);
      pivot.position.z = z + this.dir * this.pulled * this.travel;
      this.open = this.pulled > 0.12;
    },
  };
  return c;
}

function door(parent, { h, w, d, x, y, z, hinge, tone, seed }) {
  const pivot = new THREE.Group();
  pivot.position.set(x + hinge * w / 2, y, z + (d > 0 ? d / 2 : 0));
  parent.add(pivot);
  const panel = b(pivot, woodMat(tone, seed, 0.5), w, h, 0.02, -hinge * w / 2, 0, 0.01, 'door-panel');
  const knob = b(pivot, brass(), 0.03, 0.03, 0.03, -hinge * (w - 0.08), 0, 0.035);
  const inner = new THREE.Object3D();
  inner.position.set(-hinge * w / 2, 0, -0.02);
  pivot.add(inner);
  return {
    kind: 'door', pivot, panel, knob, anchor: inner, hinge, swing: 0, target: 0, open: false, locked: false,
    maxAngle: 1.62,
    update(dt) {
      this.target = Math.max(0, Math.min(1, this.target));
      this.swing += (this.target * this.maxAngle - this.swing) * Math.min(1, dt * 7);
      pivot.rotation.y = -this.hinge * this.swing;
      this.open = this.swing > 0.12;
    },
  };
}

// ---------------- 各家具 ----------------

function wardrobe({ tone = '#6b4f34', seed = 101 } = {}) {
  const g = new THREE.Group();
  const W = 1.62, H = 2.14, D = 0.62, T = 0.026;
  const m = woodMat(tone, seed);
  b(g, m, T, H, D, -W / 2, H / 2, 0);
  b(g, m, T, H, D, W / 2, H / 2, 0);
  b(g, m, W, T, D, 0, H - T / 2, 0);
  b(g, m, W, 0.06, D, 0, 0.03, 0);
  b(g, m, W - 0.04, T, D - 0.04, 0, H / 2 + 0.22, 0);
  b(g, m, W, H - 0.5, T, 0, (H - 0.5) / 2 + 0.25, -D / 2 + T / 2);
  b(g, m, W - 0.1, 0.05, 0.05, 0, H - 0.28, -0.02); // 挂衣杆座
  const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, W - 0.14, 8), brass());
  rail.rotation.z = Math.PI / 2; rail.position.set(0, H - 0.26, -0.02);
  g.add(rail);
  // 底部抽屉
  const dr = drawer(g, { w: W - 0.08, h: 0.24, d: D - 0.1, x: 0, y: 0.16, z: 0, dir: 1, tone, seed: seed + 2, label: '衣柜抽屉' });
  const dL = door(g, { w: W / 2 - 0.02, h: H - 0.55, d: D, x: -W / 4, y: (H - 0.55) / 2 + 0.28, z: 0, hinge: -1, tone, seed: seed + 3 });
  const dR = door(g, { w: W / 2 - 0.02, h: H - 0.55, d: D, x: W / 4, y: (H - 0.55) / 2 + 0.28, z: 0, hinge: 1, tone, seed: seed + 3 });
  const hang = new THREE.Object3D(); hang.position.set(0, H - 0.3, -0.02); g.add(hang);
  const cabin = new THREE.Object3D(); cabin.position.set(0, 0.075, 0.02); g.add(cabin);
  const top = new THREE.Object3D(); top.position.set(0, H + 0.01, 0); g.add(top);
  return { group: g, containers: [dL, dR, dr], anchors: { hang, cabin, top }, size: [W, H, D] };
}

function dresser({ tone = '#7a5636', seed = 111 } = {}) {
  const g = new THREE.Group();
  const W = 1.12, H = 0.96, D = 0.52, T = 0.024;
  const m = woodMat(tone, seed);
  b(g, m, T, H, D, -W / 2, H / 2, 0);
  b(g, m, T, H, D, W / 2, H / 2, 0);
  b(g, m, W, T, D, 0, H - T / 2, 0);
  b(g, m, W, 0.07, D, 0, 0.035, 0);
  b(g, m, W - 0.04, H - 0.1, T, 0, H / 2, -D / 2 + T / 2);
  b(g, m, W - 0.04, T * 2, D - 0.04, 0, H / 2 + 0.02, 0);
  const conts = [];
  const rows = [0.19, 0.42, 0.65, 0.86];
  rows.forEach((y, i) => {
    conts.push(drawer(g, { w: W - 0.07, h: 0.19, d: D - 0.1, x: 0, y, z: 0, dir: 1, tone, seed: seed + i, label: `第${'一二三四'[i]}格抽屉` }));
  });
  const topAnchor = new THREE.Object3D(); topAnchor.position.set(0, H + 0.005, 0); g.add(topAnchor);
  return { group: g, containers: conts, anchors: { top: topAnchor }, size: [W, H, D] };
}

function desk({ tone = '#6f5134', seed = 121 } = {}) {
  const g = new THREE.Group();
  const W = 1.24, H = 0.77, D = 0.6;
  const m = woodMat(tone, seed);
  b(g, m, W, 0.035, D, 0, H - 0.017, 0);
  b(g, m, 0.05, H - 0.05, D - 0.06, -W / 2 + 0.03, (H - 0.05) / 2, 0);
  const conts = [];
  // 右侧三小抽屉
  for (let i = 0; i < 3; i++) {
    conts.push(drawer(g, { w: 0.38, h: 0.16, d: D - 0.12, x: W / 2 - 0.24, y: 0.14 + i * 0.19, z: 0, dir: 1, tone, seed: seed + i, label: '写字台抽屉' }));
  }
  b(g, m, 0.05, H - 0.05, 0.05, W / 2 - 0.03, (H - 0.05) / 2, -D / 2 + 0.05);
  b(g, m, 0.05, H - 0.05, 0.05, W / 2 - 0.03, (H - 0.05) / 2, D / 2 - 0.05);
  b(g, m, W - 0.1, 0.02, 0.3, -0.1, 0.62, -0.05); // 膝部搁板
  const top = new THREE.Object3D(); top.position.set(0, H + 0.005, 0); g.add(top);
  return { group: g, containers: conts, anchors: { top }, size: [W, H, D] };
}

function chair({ tone = '#6b4a2c', seed = 131 } = {}) {
  const g = new THREE.Group();
  const m = woodMat(tone, seed);
  const S = 0.42, H = 0.44;
  b(g, m, S, 0.03, S, 0, H, 0);
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    b(g, m, 0.035, H, 0.035, x * (S / 2 - 0.03), H / 2, z * (S / 2 - 0.03));
  }
  b(g, m, S, 0.03, 0.04, 0, H + 0.42, -S / 2 + 0.03);
  b(g, m, 0.032, 0.44, 0.032, -S / 2 + 0.03, H + 0.22, -S / 2 + 0.03);
  b(g, m, 0.032, 0.44, 0.032, S / 2 - 0.03, H + 0.22, -S / 2 + 0.03);
  b(g, m, S - 0.06, 0.1, 0.022, 0, H + 0.3, -S / 2 + 0.045);
  const seat = new THREE.Object3D(); seat.position.set(0, H + 0.02, 0); g.add(seat);
  return { group: g, containers: [], anchors: { seat }, size: [S, 0.9, S] };
}

function bed({ tone = '#6d4f31', seed = 141 } = {}) {
  const g = new THREE.Group();
  const W = 1.0, L = 2.0, H = 0.34;
  const m = woodMat(tone, seed);
  b(g, m, 0.06, H + 0.16, L, -W / 2 - 0.02, (H + 0.16) / 2, 0); // 床帮只要压过床垫，别砌成一堵墙
  b(g, m, 0.06, H + 0.12, L, W / 2 + 0.02, (H + 0.12) / 2, 0);
  b(g, m, W + 0.12, 0.62, 0.06, 0, H + 0.22, -L / 2 - 0.01); // 床头板
  b(g, m, W + 0.12, 0.16, 0.05, 0, H + 0.06, L / 2 + 0.01);
  for (let i = 0; i < 6; i++) b(g, m, W - 0.04, 0.02, 0.05, 0, H - 0.02, -L / 2 + 0.2 + i * 0.32);
  // 床垫 + 被褥
  const mattress = b(g, clothMat('#c8bda6', 151), W - 0.02, 0.16, L - 0.06, 0, H + 0.08, 0);
  mattress.name = 'mattress';
  const quiltMat = clothMat('#9b5b52', 152, 10);
  const quilt = new THREE.Mesh(new THREE.BoxGeometry(W - 0.04, 0.075, L * 0.6), quiltMat);
  quilt.position.set(0, H + 0.19, 0.28);
  const fold = new THREE.Mesh(new THREE.BoxGeometry(W - 0.06, 0.05, 0.2), quiltMat);
  fold.position.set(0, H + 0.245, -0.02);
  g.add(fold);
  quilt.castShadow = true; quilt.receiveShadow = true;
  g.add(quilt);
  const pillow = new THREE.Mesh(new THREE.SphereGeometry(0.5, 14, 10), clothMat('#ddd6c4', 153));
  pillow.scale.set(0.42, 0.13, 0.24);
  pillow.position.set(0, H + 0.21, -L / 2 + 0.26);
  pillow.castShadow = true;
  g.add(pillow);
  const under = new THREE.Object3D(); under.position.set(0, 0.06, 0); g.add(under);
  const top = new THREE.Object3D(); top.position.set(0, H + 0.25, 0); g.add(top);
  return { group: g, containers: [], anchors: { under, top, quilt, pillow }, size: [W, H + 0.6, L], soft: { quilt, pillow } };
}

function nightstand({ tone = '#75543a', seed = 161 } = {}) {
  const g = new THREE.Group();
  const W = 0.46, H = 0.62, D = 0.42;
  const m = woodMat(tone, seed);
  b(g, m, W, 0.028, D, 0, H - 0.014, 0);
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) b(g, m, 0.032, H - 0.03, 0.032, x * (W / 2 - 0.03), (H - 0.03) / 2, z * (D / 2 - 0.03));
  b(g, m, W - 0.06, 0.02, D - 0.06, 0, 0.2, 0);
  const conts = [drawer(g, { w: W - 0.06, h: 0.16, d: D - 0.1, x: 0, y: 0.44, z: 0, dir: 1, tone, seed: seed + 1, label: '床头柜抽屉' })];
  const top = new THREE.Object3D(); top.position.set(0, H + 0.005, 0); g.add(top);
  const low = new THREE.Object3D(); low.position.set(0, 0.22, 0); g.add(low);
  return { group: g, containers: conts, anchors: { top, low }, size: [W, H, D] };
}

function shelf({ tone = '#6a4a2e', seed = 171 } = {}) {
  const g = new THREE.Group();
  const W = 0.9, H = 1.72, D = 0.3;
  const m = woodMat(tone, seed);
  b(g, m, 0.026, H, D, -W / 2, H / 2, 0);
  b(g, m, 0.026, H, D, W / 2, H / 2, 0);
  b(g, m, W, 0.024, D, 0, H - 0.012, 0);
  b(g, m, W - 0.04, H - 0.06, 0.014, 0, H / 2, -D / 2 + 0.01);
  const levels = [0.06, 0.5, 0.96, 1.4];
  for (const y of levels) b(g, m, W - 0.04, 0.022, D - 0.02, 0, y, 0);
  const anchors = {};
  levels.forEach((y, i) => {
    const a = new THREE.Object3D(); a.position.set(0, y + 0.02, 0.02); g.add(a); anchors['L' + i] = a;
  });
  anchors.top = new THREE.Object3D(); anchors.top.position.set(0, H + 0.01, 0); g.add(anchors.top);
  return { group: g, containers: [], anchors, size: [W, H, D] };
}

function sewing({ tone = '#5f4529', seed = 181 } = {}) {
  const g = new THREE.Group();
  const W = 0.72, D = 0.5, H = 0.78;
  const m = woodMat(tone, seed);
  // 机座木柜
  b(g, m, W, H - 0.1, D, 0, (H - 0.1) / 2, 0);
  b(g, woodMat('#8a6a44', seed + 1), W + 0.06, 0.03, D + 0.05, 0, H - 0.05, 0);
  const iron = darkIron();
  const body = b(g, iron, 0.1, 0.075, 0.4, 0, H + 0.04, 0.02);
  const arm = b(g, iron, 0.075, 0.19, 0.075, 0, H + 0.15, -0.15);
  const head = b(g, iron, 0.07, 0.14, 0.08, 0, H + 0.19, 0.15);
  const needle = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.002, 0.1, 5), brass());
  needle.position.set(0, H + 0.1, 0.16); g.add(needle);
  const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.008, 6, 18), iron);
  wheel.position.set(0.075, H + 0.1, -0.02); wheel.rotation.y = Math.PI / 2; g.add(wheel);
  const spool = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.03, 8), clothMat('#b23a3a', 182));
  spool.position.set(0, H + 0.29, -0.1); g.add(spool);
  const top = new THREE.Object3D(); top.position.set(0, H + 0.02, 0); g.add(top);
  return { group: g, containers: [], anchors: { top }, size: [W, H + 0.3, D], parts: [body, arm, head] };
}

const MAKERS = { wardrobe, dresser, desk, chair, bed, nightstand, shelf, sewing };

export function buildFurniture(stage, world, keys = Object.keys(FURNITURE_BOX)) {
  const out = {};
  for (const key of keys) {
    const spec = FURNITURE_BOX[key];
    const f = MAKERS[key]();
    f.group.name = 'furniture:' + key;
    f.group.position.set(spec.x, 0, spec.z);
    const yaw = YAW[spec.facing] ?? 0;
    f.group.rotation.y = yaw;
    world.add(f.group);
    f.key = key;
    f.spec = spec;
    f.base = { x: spec.x, z: spec.z };
    f.moved = 0;
    f.yaw = yaw;
    f.collider = { x: spec.x, z: spec.z, hw: spec.fw / 2, hd: spec.fd / 2, h: spec.h, owner: key };
    f.update = (dt) => { for (const c of f.containers) c.update(dt); };
    out[key] = f;
  }
  return out;
}
