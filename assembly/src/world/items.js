import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  paperA4, photoFade, enamel as enamelTex, fabricWeave, woodGrain, rust, metalBrushed,
  normalFromLuminance, roughnessFromLuminance, notePaper,
} from '../core/textures.js';

const M = {};
function memo(key, fn) { return M[key] || (M[key] = fn()); }

export const mat = {
  enamel(color, mark, seed = 1) {
    return memo('en' + color + mark + seed, () => {
      const map = enamelTex({ base: color, mark, seed });
      return new THREE.MeshStandardMaterial({ map, roughnessMap: roughnessFromLuminance(map, { bias: 0.05 }), roughness: 0.55, metalness: 0.05 });
    });
  },
  paper(seed = 6, age = 0.6) {
    return memo('pp' + seed + age, () => {
      const map = paperA4({ seed, age });
      return new THREE.MeshStandardMaterial({ map, roughness: 0.95, metalness: 0 });
    });
  },
  photo(seed = 8) {
    return memo('ph' + seed, () => new THREE.MeshStandardMaterial({ map: photoFade({ seed }), roughness: 0.62, metalness: 0 }));
  },
  note(text, seed = 7, hand = 1) {
    return new THREE.MeshStandardMaterial({ map: notePaper({ text, seed, hand }), roughness: 0.92, metalness: 0 });
  },
  cloth(color, seed = 4, scale = 14) {
    return memo('cl' + color + seed, () => {
      const map = fabricWeave({ color, scale, fuzz: 0.6, seed });
      return new THREE.MeshStandardMaterial({ map, normalMap: normalFromLuminance(map, { strength: 0.8 }), roughness: 0.96, metalness: 0 });
    });
  },
  wood(tone, seed = 3, wear = 0.6) {
    return memo('wd' + tone + seed, () => {
      const map = woodGrain({ tone, wear, seed });
      return new THREE.MeshStandardMaterial({ map, normalMap: normalFromLuminance(map, { strength: 0.5 }), roughness: 0.85, metalness: 0.02 });
    });
  },
  metal(color = 0xb9b2a6, rough = 0.35, met = 0.85) {
    return memo('mt' + color + rough, () => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: met, map: metalBrushedTex() }));
  },
  glass: () => memo('gl', () => new THREE.MeshPhysicalMaterial({ color: 0xdfe7ea, transmission: 0.85, thickness: 0.01, roughness: 0.12, metalness: 0, transparent: true, opacity: 0.55, ior: 1.5 })),
  plastic(color = 0xd8cdb6) {
    return memo('pl' + color, () => new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0 }));
  },
  rusted(seed = 12) {
    return memo('ru' + seed, () => new THREE.MeshStandardMaterial({ map: rust({ seed }), roughness: 0.92, metalness: 0.2 }));
  },
  dark: (c = 0x2b2825) => memo('dk' + c, () => new THREE.MeshStandardMaterial({ color: c, roughness: 0.7, metalness: 0.2 })),
};

function metalBrushedTex() {
  return memo('mbt', () => {
    const t = metalBrushed({ tone: '#b8b0a4', tarnish: 0.55, seed: 11 });
    t.repeat.set(1, 1);
    return t;
  });
}

function mesh(geo, m, x = 0, y = 0, z = 0, parent) {
  const o = new THREE.Mesh(geo, m);
  o.position.set(x, y, z);
  o.castShadow = true; o.receiveShadow = true;
  if (parent) parent.add(o);
  return o;
}
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const cyl = (rt, rb, h, s = 12) => new THREE.CylinderGeometry(rt, rb, h, s);
const lathe = (pts, s = 16) => new THREE.LatheGeometry(pts.map((p) => new THREE.Vector2(p[0], p[1])), s);

// ---------------- 器物工厂 ----------------

function mug({ color = '#eae4d6', mark = '奖', h = 0.095, r = 0.036, handle = true } = {}) {
  const g = new THREE.Group();
  const body = mesh(lathe([[0, 0], [r * 0.92, 0], [r, h * 0.12], [r, h], [r * 0.96, h], [r * 0.86, h * 0.9], [r * 0.86, h * 0.06], [0, h * 0.04]]), mat.enamel(color, mark), 0, 0, 0, g);
  if (handle) {
    const hd = new THREE.Mesh(new THREE.TorusGeometry(0.026, 0.006, 6, 12, Math.PI * 1.2), mat.enamel(color, ''));
    hd.position.set(r * 0.95, h * 0.55, 0);
    hd.rotation.set(Math.PI / 2, 0, Math.PI * 0.4);
    hd.castShadow = true; g.add(hd);
  }
  return { group: g, size: [r * 2.4, h, r * 2], grip: { type: 'palm', offset: [0, -0.02, 0] }, mass: 0.3 };
}

function bottle({ h = 0.18, r = 0.035, color = '#dfe3dd', cap = '#8a1f1f', liquid = null, label = true } = {}) {
  const g = new THREE.Group();
  const pts = [[0, 0], [r, 0], [r, h * 0.62], [r * 0.85, h * 0.72], [r * 0.42, h * 0.84], [r * 0.4, h], [0, h]];
  const body = mesh(lathe(pts, 18), liquid ? mat.glass() : mat.plastic(color), 0, 0, 0, g);
  if (liquid) {
    const w = mesh(cyl(r * 0.94, r * 0.94, h * 0.5, 18), mat.cloth('#7d6a4a', 91, 30), 0, h * 0.26, 0, g);
    w.material = new THREE.MeshStandardMaterial({ color: 0x7a5f36, roughness: 0.25, transparent: true, opacity: 0.85 });
  }
  const cp = mesh(cyl(r * 0.44, r * 0.46, h * 0.09, 12), mat.plastic(cap), 0, h + h * 0.03, 0, g);
  if (label) {
    const lp = mesh(cyl(r * 1.005, r * 1.005, h * 0.34, 18), mat.paper(64, 0.5), 0, h * 0.34, 0, g);
    lp.material.side = THREE.FrontSide;
  }
  return { group: g, size: [r * 2.2, h * 1.1, r * 2.2], grip: { type: 'palm', offset: [0, -0.02, 0] }, mass: 0.25 };
}

function book({ w = 0.18, h = 0.03, d = 0.25, color = '#5d6b52', title = '' } = {}) {
  const g = new THREE.Group();
  const cover = mesh(box(w, h, d), mat.cloth(color, 33 + w * 100 | 0, 20), 0, h / 2, 0, g);
  const pages = mesh(box(w * 0.955, h * 0.78, d * 0.965), mat.paper(65, 0.75), w * 0.012, h / 2 + 0.001, 0, g);
  const spine = mesh(box(w * 0.06, h * 1.02, d * 1.01), mat.cloth(color, 33, 20), -w / 2, h / 2, 0, g);
  if (title) {
    const t = mesh(box(w * 0.5, 0.001, d * 0.1), mat.dark(0xd8c48a), w * 0.08, h + 0.001, -d * 0.2, g);
    t.material = new THREE.MeshStandardMaterial({ color: 0xc9ab6a, roughness: 0.6, metalness: 0.1 });
  }
  return { group: g, size: [w, h, d], grip: { type: 'palm', offset: [0, -0.015, 0] }, mass: 0.5 };
}

function paperSheet({ w = 0.19, h = 0.006, d = 0.26, text = '', seed = 7, hand = 1, curl = 0.02 } = {}) {
  const g = new THREE.Group();
  const p = new THREE.Mesh(new THREE.PlaneGeometry(w, d, 8, 8), text ? mat.note(text, seed, hand) : mat.paper(seed, 0.55));
  p.rotation.x = -Math.PI / 2;
  p.position.y = h / 2;
  p.receiveShadow = true;
  const pos = p.geometry.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setZ(i, Math.sin(pos.getX(i) * 22) * curl);
  g.add(p);
  return { group: g, size: [w, h, d], grip: { type: 'pinch', offset: [0, -0.004, 0] }, mass: 0.05 };
}

function photoFrame({ w = 0.15, h = 0.11, d = 0.02, seed = 8, cracked = false } = {}) {
  const g = new THREE.Group();
  const fr = mesh(box(w, h, d), mat.wood('#6b4f30', 81), 0, h / 2, 0, g);
  const pic = mesh(box(w * 0.82, h * 0.82, d * 0.4), mat.photo(seed), 0, h / 2, d * 0.32, g);
  const glass = mesh(box(w * 0.86, h * 0.86, 0.002), mat.glass(), 0, h / 2, d * 0.52, g);
  glass.castShadow = false;
  if (cracked) {
    const cr = mesh(box(0.0016, h * 0.8, 0.004), mat.dark(0x101010), w * 0.18, h / 2, d * 0.55, g);
    cr.rotation.z = 0.5;
  }
  const stand = mesh(box(w * 0.5, 0.006, 0.05), mat.wood('#5a4228', 82), 0, h * 0.28, -d * 0.9, g);
  stand.rotation.x = -0.5;
  return { group: g, size: [w, h, d * 2], grip: { type: 'palm', offset: [0, -0.02, 0] }, mass: 0.4 };
}

function clothFold({ w = 0.28, h = 0.09, d = 0.22, color = '#8a5a4a', seed = 91, layers = 3 } = {}) {
  const g = new THREE.Group();
  for (let i = 0; i < layers; i++) {
    const t = 1 - i * 0.06;
    const m = mesh(box(w * t, h / layers, d * t), mat.cloth(color, seed + i), (i % 2 ? 0.006 : -0.004), (i + 0.5) * (h / layers), (i % 2 ? -0.005 : 0.004), g);
    m.geometry = box(w * t, h / layers * 0.92, d * t);
  }
  const top = mesh(box(w * 1.01, 0.004, d * 0.2), mat.cloth(color, seed + 9), 0, h + 0.002, d * 0.35, g);
  return { group: g, size: [w, h, d], grip: { type: 'palm', offset: [0, -0.03, 0] }, mass: 0.6, soft: true };
}

function hangingClothes({ w = 0.42, h = 0.62, color = '#4a5468', seed = 101, small = false } = {}) {
  const g = new THREE.Group();
  const body = mesh(box(w, h, 0.09), mat.cloth(color, seed), 0, -h / 2, 0, g);
  const l = mesh(box(w * 0.26, h * 0.72, 0.075), mat.cloth(color, seed + 1), -w * 0.42, -h * 0.36, 0.01, g);
  const r = mesh(box(w * 0.26, h * 0.72, 0.075), mat.cloth(color, seed + 1), w * 0.42, -h * 0.36, 0.01, g);
  const hanger = new THREE.Mesh(new THREE.TorusGeometry(w * 0.28, 0.005, 4, 12, Math.PI), mat.metal(0xb9b2a6, 0.4, 0.8));
  hanger.position.y = -0.01; hanger.rotation.z = Math.PI;
  g.add(hanger);
  const hook = mesh(cyl(0.004, 0.004, 0.07, 6), mat.metal(0xb9b2a6, 0.4, 0.8), 0, 0.03, 0, g);
  if (small) g.scale.setScalar(0.78);
  return { group: g, size: [w, h, 0.12], grip: { type: 'palm', offset: [0, 0.02, 0] }, mass: 0.7, hanger: true };
}

function shoes({ pair = true, color = '#3a2a20', seed = 111, cloth = false, size = 0.26 } = {}) {
  const g = new THREE.Group();
  const mk = (x, flip) => {
    const s = new THREE.Group();
    const body = mesh(box(size * 0.4, size * 0.15, size * 0.94), cloth ? mat.cloth(color, seed) : mat.wood(color === '#3a2a20' ? '#3a2a20' : color, seed), 0, size * 0.085, 0, s);
    const toe = new THREE.Mesh(new THREE.SphereGeometry(size * 0.2, 12, 9), cloth ? mat.cloth(color, seed) : mat.wood('#3a2a20', seed));
    toe.scale.set(0.98, 0.46, 1.1);
    toe.position.set(0, size * 0.1, size * 0.44);
    toe.rotation.x = -0.12;
    toe.castShadow = true; s.add(toe);
    const sole = mesh(box(size * 0.44, 0.014, size * 1.02), mat.dark(0x241f1c), 0, 0.007, 0, s);
    const ankle = mesh(cyl(size * 0.14, size * 0.16, size * 0.14, 10), cloth ? mat.cloth(color, seed + 2) : mat.wood('#4a3423', seed), 0, size * 0.2, -size * 0.26, s);
    s.position.x = x; s.rotation.y = flip ? -0.16 : 0.16;
    g.add(s);
  };
  if (pair) { mk(-size * 0.28, false); mk(size * 0.28, true); } else mk(0, false);
  return { group: g, size: [size * 0.8, size * 0.4, size * 1.1], grip: { type: 'palm', offset: [0, -0.03, 0] }, mass: 0.8 };
}

function tinBoxFn({ w = 0.24, h = 0.11, d = 0.17, color = 0x8a7a5a, seed = 121, lid = true } = {}) {
  const g = new THREE.Group();
  const body = mesh(box(w, h, d), new THREE.MeshStandardMaterial({ map: rust({ seed, base: '#7a6440' }), roughness: 0.85, metalness: 0.35 }), 0, h / 2, 0, g);
  const lidG = new THREE.Group();
  lidG.position.set(0, h, 0);
  g.add(lidG);
  if (lid) {
    const l = mesh(box(w * 1.02, 0.018, d * 1.02), mat.metal(color, 0.55, 0.6), 0, 0.009, 0, lidG);
    const rim = mesh(box(w * 1.02, 0.02, 0.008), mat.metal(color, 0.5, 0.6), 0, -0.004, d * 0.5, lidG);
  }
  const inner = new THREE.Object3D();
  inner.position.set(0, 0.012, 0);
  g.add(inner);
  return { group: g, size: [w, h, d], grip: { type: 'palm', offset: [0, -0.02, 0] }, mass: 1.0, lid: lidG, anchor: inner, container: true };
}

function suitcase({ w = 0.62, h = 0.22, d = 0.42 } = {}) {
  const g = new THREE.Group();
  const body = mesh(box(w, h, d), mat.cloth('#5a3a28', 131, 8), 0, h / 2, 0, g);
  for (const x of [-w * 0.3, w * 0.3]) mesh(box(0.04, h * 1.02, d * 1.02), mat.dark(0x3a2a1e), x, h / 2, 0, g);
  const clasp = mesh(box(0.05, 0.02, 0.03), mat.metal(0xb08d4f, 0.4, 0.8), 0, h * 0.98, d * 0.5, g);
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.008, 5, 12, Math.PI), mat.dark(0x2e241c));
  handle.rotation.set(0, Math.PI / 2, 0);
  handle.position.set(0, h + 0.03, 0);
  handle.castShadow = true; g.add(handle);
  return { group: g, size: [w, h + 0.05, d], grip: { type: 'palm', offset: [0, -0.03, 0] }, mass: 4.5, big: true };
}

function glasses({ color = 0xb08d4f, wide = 0.135, worn = true } = {}) {
  const g = new THREE.Group();
  const ringMat = mat.metal(color, 0.45, 0.6);
  for (const s of [-1, 1]) {
    const r = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.0028, 5, 16), ringMat);
    r.position.set(s * wide * 0.42, 0, 0);
    r.castShadow = true; g.add(r);
    const lens = mesh(cyl(0.031, 0.031, 0.0016, 16), mat.glass(), s * wide * 0.42, 0, 0, g);
    lens.rotation.x = Math.PI / 2;
    lens.castShadow = false;
    if (worn) {
      const sc = mesh(box(0.02, 0.0018, 0.0018), new THREE.MeshStandardMaterial({ color: 0xd8d2c8, roughness: 0.9, transparent: true, opacity: 0.5 }), s * wide * 0.42 + 0.008, 0.001, 0.001, g);
    }
    const temple = mesh(box(0.004, 0.003, 0.13), ringMat, s * wide * 0.42, 0, -0.066, g);
    temple.rotation.x = 0.12 * s;
  }
  const bridge = mesh(box(wide * 0.24, 0.003, 0.004), ringMat, 0, 0.006, 0, g);
  return { group: g, size: [wide, 0.07, 0.14], grip: { type: 'pinch', offset: [0, -0.006, 0] }, mass: 0.05 };
}

function watch({ stoppedAt = 10 * 60 + 47 } = {}) {
  const g = new THREE.Group();
  const c = mesh(cyl(0.019, 0.019, 0.008, 20), mat.metal(0xc0b8a8, 0.28, 0.9), 0, 0, 0, g);
  c.rotation.x = Math.PI / 2;
  const face = mesh(cyl(0.0165, 0.0165, 0.0012, 20), mat.enamel('#f2ead6', '', 5), 0, 0, 0.0046, g);
  face.rotation.x = Math.PI / 2;
  const handMat = mat.dark(0x222018);
  const mins = stoppedAt % 60, hrs = Math.floor(stoppedAt / 60) % 12;
  const h1 = mesh(box(0.0016, 0.009, 0.0008), handMat, 0, 0.0035, 0.0054, g); h1.rotation.z = -(hrs / 12) * Math.PI * 2;
  const h2 = mesh(box(0.0012, 0.013, 0.0008), handMat, 0, 0.005, 0.0056, g); h2.rotation.z = -(mins / 60) * Math.PI * 2;
  for (const s of [-1, 1]) {
    const st = mesh(box(0.017, 0.052, 0.0026), mat.cloth('#4a3323', 141, 22), 0, s * 0.036, 0, g);
    st.rotation.x = s * 0.25;
  }
  return { group: g, size: [0.04, 0.1, 0.012], grip: { type: 'pinch', offset: [0, -0.005, 0] }, mass: 0.08 };
}

function keyObj({ color = 0xb08d4f } = {}) {
  const g = new THREE.Group();
  const m = mat.metal(color, 0.35, 0.85);
  const bow = new THREE.Mesh(new THREE.TorusGeometry(0.014, 0.0035, 5, 14), m);
  bow.position.set(-0.026, 0, 0); bow.castShadow = true; g.add(bow);
  mesh(box(0.046, 0.005, 0.004), m, 0, 0, 0, g);
  mesh(box(0.006, 0.01, 0.004), m, 0.021, -0.006, 0, g);
  mesh(box(0.005, 0.007, 0.004), m, 0.014, -0.005, 0, g);
  return { group: g, size: [0.06, 0.03, 0.008], grip: { type: 'pinch', offset: [0, -0.004, 0] }, mass: 0.03 };
}

function magnifier() {
  const g = new THREE.Group();
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.006, 6, 20), mat.metal(0x8a7a5a, 0.4, 0.8));
  ring.castShadow = true; g.add(ring);
  const lens = mesh(cyl(0.044, 0.044, 0.002, 20), mat.glass(), 0, 0, 0, g);
  lens.rotation.x = Math.PI / 2; lens.castShadow = false;
  const handle = mesh(cyl(0.009, 0.011, 0.09, 10), mat.wood('#4a3323', 151), 0, -0.088, 0, g);
  return { group: g, size: [0.1, 0.19, 0.03], grip: { type: 'palm', offset: [0, 0.06, 0] }, mass: 0.15 };
}

function radio({ w = 0.34, h = 0.2, d = 0.16 } = {}) {
  const g = new THREE.Group();
  const cab = mesh(box(w, h, d), mat.wood('#5f4425', 161), 0, h / 2, 0, g);
  const grille = mesh(box(w * 0.6, h * 0.5, 0.008), mat.cloth('#6b5a3a', 162, 26), -w * 0.16, h * 0.58, d / 2 + 0.005, g);
  const dial = mesh(box(w * 0.3, h * 0.2, 0.006), mat.enamel('#e8dcc0', '', 3), w * 0.3, h * 0.66, d / 2 + 0.005, g);
  for (let i = 0; i < 2; i++) {
    const k = mesh(cyl(0.016, 0.016, 0.014, 12), mat.plastic(0x2b2825), w * 0.26 + i * 0.05, h * 0.28, d / 2 + 0.008, g);
    k.rotation.x = Math.PI / 2;
  }
  const feet = mesh(box(w * 0.9, 0.012, d * 0.9), mat.dark(0x2a241e), 0, 0.006, 0, g);
  const antenna = mesh(cyl(0.0018, 0.0012, 0.24, 5), mat.metal(0xb9b2a6, 0.3, 0.9), w * 0.4, h + 0.1, -d * 0.2, g);
  antenna.rotation.z = -0.35;
  return { group: g, size: [w, h + 0.24, d], grip: { type: 'palm', offset: [0, -0.03, 0] }, mass: 2.2 };
}

function sewingKit({ r = 0.15, h = 0.07 } = {}) {
  const g = new THREE.Group();
  const basket = mesh(lathe([[0, 0], [r * 0.9, 0], [r, h * 0.2], [r * 1.05, h], [r * 0.98, h], [r * 0.9, h * 0.3], [0, h * 0.28]]), mat.cloth('#8a6a3a', 171, 9), 0, 0, 0, g);
  const cushion = mesh(cyl(r * 0.5, r * 0.55, 0.035, 12), mat.cloth('#a33b3b', 172), -r * 0.35, h * 0.55, 0.01, g);
  for (let i = 0; i < 7; i++) {
    const p = mesh(cyl(0.0012, 0.0012, 0.026, 4), mat.metal(0xcfd3d6, 0.3, 0.9),
      -r * 0.35 + (Math.sin(i * 2.3) * r * 0.3), h * 0.55 + 0.02, Math.cos(i * 1.7) * r * 0.3, g);
    p.rotation.set(Math.sin(i) * 0.4, 0, Math.cos(i) * 0.4);
  }
  for (let i = 0; i < 3; i++) {
    const sp = mesh(cyl(0.012, 0.012, 0.02, 8), mat.cloth(['#b23a3a', '#3a5a8a', '#c8a04a'][i], 173 + i), r * 0.4, h * 0.45 + i * 0.022, -r * 0.3 + i * 0.02, g);
    sp.rotation.z = Math.PI / 2;
  }
  const scissors = shears().group;
  scissors.position.set(r * 0.2, h * 0.5, r * 0.4); scissors.rotation.y = 0.6; scissors.scale.setScalar(0.8);
  g.add(scissors);
  return { group: g, size: [r * 2.1, h + 0.03, r * 2.1], grip: { type: 'palm', offset: [0, -0.02, 0] }, mass: 0.5 };
}

function shears() {
  const g = new THREE.Group();
  const m = mat.metal(0xc4c8cc, 0.3, 0.9);
  for (const s of [-1, 1]) {
    const blade = mesh(box(0.008, 0.002, 0.09), m, s * 0.006, 0, 0.05, g);
    blade.rotation.y = s * 0.06;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.017, 0.0035, 5, 12), m);
    ring.position.set(s * 0.02, 0, -0.05);
    ring.rotation.y = s * 0.3;
    ring.castShadow = true; g.add(ring);
  }
  mesh(cyl(0.004, 0.004, 0.006, 8), mat.dark(0x333028), 0, 0, 0, g).rotation.x = Math.PI / 2;
  return { group: g, size: [0.05, 0.01, 0.15], grip: { type: 'pinch', offset: [0, -0.004, 0] }, mass: 0.1 };
}

function thimble() {
  const g = new THREE.Group();
  const t = mesh(lathe([[0, 0], [0.009, 0], [0.0095, 0.008], [0.007, 0.014], [0, 0.016]], 12), mat.metal(0xb0a482, 0.4, 0.85), 0, 0, 0, g);
  return { group: g, size: [0.02, 0.017, 0.02], grip: { type: 'pinch', offset: [0, -0.003, 0] }, mass: 0.01 };
}

function tapeMeasure() {
  const g = new THREE.Group();
  const body = mesh(box(0.07, 0.02, 0.06), mat.plastic(0x8a3a2a), 0, 0.01, 0, g);
  const wheel = mesh(cyl(0.022, 0.022, 0.016, 14), mat.metal(0xd0d4d0, 0.4, 0.7), 0, 0.01, 0.032, g);
  wheel.rotation.x = Math.PI / 2;
  const tail = mesh(box(0.05, 0.001, 0.012), mat.paper(181, 0.3), 0.045, 0.002, 0, g);
  return { group: g, size: [0.12, 0.03, 0.07], grip: { type: 'palm', offset: [0, -0.01, 0] }, mass: 0.15 };
}

function comb() {
  const g = new THREE.Group();
  const m = mat.plastic(0x3a2a24);
  mesh(box(0.12, 0.006, 0.014), m, 0, 0.003, 0, g);
  for (let i = 0; i < 16; i++) mesh(box(0.0022, 0.022, 0.0022), m, -0.056 + i * 0.0075, -0.011, 0, g);
  const hair = mesh(box(0.03, 0.001, 0.001), mat.cloth('#6a5a4a', 191, 30), 0.02, 0.007, 0.004, g);
  hair.rotation.z = 0.3;
  return { group: g, size: [0.12, 0.03, 0.016], grip: { type: 'pinch', offset: [0, -0.005, 0] }, mass: 0.05 };
}

function handMirror() {
  const g = new THREE.Group();
  const disc = mesh(cyl(0.055, 0.055, 0.004, 20), mat.metal(0xd8dcd8, 0.12, 0.95), 0, 0.06, 0, g);
  disc.rotation.x = Math.PI / 2;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.056, 0.004, 5, 20), mat.metal(0xb08d4f, 0.35, 0.85));
  rim.position.y = 0.06; rim.rotation.x = Math.PI / 2; rim.castShadow = true; g.add(rim);
  mesh(box(0.014, 0.09, 0.006), mat.wood('#4a2f1e', 201), 0, -0.005, 0, g);
  return { group: g, size: [0.12, 0.17, 0.02], grip: { type: 'palm', offset: [0, 0.03, 0] }, mass: 0.2 };
}

function stampObj() {
  const g = new THREE.Group();
  mesh(cyl(0.011, 0.013, 0.05, 12), mat.wood('#5a2f22', 211), 0, 0.035, 0, g);
  mesh(cyl(0.016, 0.016, 0.008, 12), mat.wood('#5a2f22', 211), 0, 0.006, 0, g);
  mesh(cyl(0.015, 0.015, 0.004, 12), mat.plastic(0xa02a2a), 0, 0.001, 0, g);
  return { group: g, size: [0.032, 0.06, 0.032], grip: { type: 'pinch', offset: [0, -0.01, 0] }, mass: 0.05 };
}

function medal() {
  const g = new THREE.Group();
  const disc = mesh(cyl(0.03, 0.03, 0.004, 20), mat.metal(0xc8a860, 0.3, 0.9), 0, 0, 0, g);
  disc.rotation.x = Math.PI / 2;
  const ribbon = mesh(box(0.03, 0.07, 0.001), mat.cloth('#2f4d8a', 221, 24), 0, 0.05, 0, g);
  return { group: g, size: [0.06, 0.1, 0.008], grip: { type: 'pinch', offset: [0, -0.01, 0] }, mass: 0.08 };
}

function badge() {
  const g = new THREE.Group();
  mesh(box(0.075, 0.05, 0.003), mat.paper(231, 0.35), 0, 0, 0, g);
  const holder = mesh(box(0.077, 0.052, 0.001), mat.plastic(0xd8d2c0), 0, 0, 0.002, g);
  holder.material.transparent = true; holder.material.opacity = 0.6;
  const hole = mesh(new THREE.TorusGeometry(0.006, 0.0015, 4, 10), mat.metal(0xb9b2a6, 0.4, 0.8), 0, 0.03, 0, g);
  const cord = mesh(box(0.002, 0.16, 0.001), mat.cloth('#3a4a6a', 232, 30), 0, 0.13, 0, g);
  return { group: g, size: [0.08, 0.22, 0.008], grip: { type: 'pinch', offset: [0, -0.01, 0] }, mass: 0.03 };
}

function oilLamp() {
  const g = new THREE.Group();
  const base = mesh(lathe([[0, 0], [0.055, 0], [0.06, 0.02], [0.045, 0.09], [0.03, 0.12], [0.026, 0.14], [0, 0.14]]), mat.metal(0xa89a6a, 0.45, 0.7), 0, 0, 0, g);
  const chimney = mesh(lathe([[0, 0], [0.03, 0.005], [0.036, 0.06], [0.026, 0.14], [0.024, 0.16], [0, 0.16]]), mat.glass(), 0, 0.14, 0, g);
  chimney.castShadow = false;
  const wick = mesh(cyl(0.008, 0.008, 0.02, 8), mat.cloth('#2a241c', 241), 0, 0.15, 0, g);
  return { group: g, size: [0.12, 0.32, 0.12], grip: { type: 'palm', offset: [0, -0.03, 0] }, mass: 0.6 };
}

function thermos() {
  const g = new THREE.Group();
  const shell = mesh(lathe([[0, 0], [0.055, 0], [0.06, 0.02], [0.06, 0.24], [0.055, 0.27], [0.03, 0.3], [0, 0.3]], 18), mat.cloth('#9a8a5a', 251, 7), 0, 0, 0, g);
  const cup = mesh(lathe([[0, 0], [0.04, 0], [0.042, 0.05], [0.036, 0.05], [0.034, 0.008], [0, 0.006]], 14), mat.enamel('#e8e2d2', '', 6), 0, 0.3, 0, g);
  return { group: g, size: [0.13, 0.36, 0.13], grip: { type: 'palm', offset: [0, -0.04, 0] }, mass: 1.4 };
}

function wallClock({ stoppedAt = 10 * 60 + 47, r = 0.15 } = {}) {
  const g = new THREE.Group();
  const body = mesh(cyl(r, r, 0.045, 24), mat.wood('#5a3f26', 261), 0, 0, 0, g);
  body.rotation.x = Math.PI / 2;
  const face = mesh(cyl(r * 0.86, r * 0.86, 0.004, 24), mat.enamel('#f0e8d4', '', 7), 0, 0, 0.024, g);
  face.rotation.x = Math.PI / 2;
  const hm = mat.dark(0x241f18);
  const mins = stoppedAt % 60, hrs = Math.floor(stoppedAt / 60) % 12;
  const h1 = mesh(box(0.008, r * 0.44, 0.003), hm, 0, r * 0.22, 0.028, g); h1.rotation.z = -(hrs / 12 + mins / 720) * Math.PI * 2;
  const h2 = mesh(box(0.005, r * 0.66, 0.003), hm, 0, r * 0.33, 0.03, g); h2.rotation.z = -(mins / 60) * Math.PI * 2;
  const pend = mesh(box(0.012, 0.16, 0.004), hm, 0, -r * 0.6, 0.03, g);
  const bob = mesh(cyl(0.022, 0.022, 0.006, 14), mat.metal(0xb08d4f, 0.35, 0.85), 0, -r * 0.6 - 0.08, 0.03, g);
  bob.rotation.x = Math.PI / 2;
  return { group: g, size: [r * 2, r * 2 + 0.2, 0.06], grip: { type: 'two', offset: [0, -0.05, 0] }, mass: 1.8, wall: true };
}

function hairTress() {
  const g = new THREE.Group();
  const b1 = new THREE.Mesh(new THREE.TorusGeometry(0.028, 0.011, 6, 14), mat.cloth('#4a4038', 271, 34));
  b1.rotation.x = Math.PI / 2; b1.scale.set(1, 1, 0.6); b1.castShadow = true; g.add(b1);
  const cord = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.003, 4, 12), mat.cloth('#a83232', 272, 30));
  cord.rotation.x = Math.PI / 2; cord.position.y = 0.004; cord.castShadow = true; g.add(cord);
  return { group: g, size: [0.07, 0.03, 0.07], grip: { type: 'pinch', offset: [0, -0.008, 0] }, mass: 0.04 };
}

function woodenBox({ w = 0.3, h = 0.12, d = 0.22, locked = true } = {}) {
  const g = new THREE.Group();
  const m = mat.wood('#6a4a24', 281, 0.4);
  mesh(box(w, h, d), m, 0, h / 2, 0, g);
  const lidG = new THREE.Group();
  lidG.position.set(0, h, -d / 2);
  g.add(lidG);
  const lid = mesh(box(w, 0.022, d), mat.wood('#7a5630', 282, 0.35), 0, 0.011, d / 2, lidG);
  const plate = mesh(box(0.04, 0.026, 0.004), mat.metal(0xb08d4f, 0.4, 0.85), 0, h * 0.62, d / 2 + 0.003, g);
  const lockHole = mesh(cyl(0.005, 0.005, 0.006, 8), mat.dark(0x1a1612), 0, h * 0.62, d / 2 + 0.005, g);
  lockHole.rotation.x = Math.PI / 2;
  const inner = new THREE.Object3D();
  inner.position.set(0, h * 0.28, 0);
  g.add(inner);
  return { group: g, size: [w, h + 0.03, d], grip: { type: 'two', offset: [0, -0.03, 0] }, mass: 1.6, lid: lidG, lock: plate, anchor: inner, locked };
}

function rationBundle({ count = 8 } = {}) {
  const g = new THREE.Group();
  for (let i = 0; i < count; i++) {
    const c = mesh(box(0.062, 0.0012, 0.028), mat.paper(291 + (i % 3), 0.8), (Math.random() - 0.5) * 0.008, 0.001 + i * 0.0014, (Math.random() - 0.5) * 0.008, g);
    c.rotation.y = (Math.random() - 0.5) * 0.25;
  }
  const string = mesh(cyl(0.0008, 0.0008, 0.09, 4), mat.cloth('#8a3a2a', 294, 40), 0.02, 0.006, 0, g);
  string.rotation.z = Math.PI / 2;
  return { group: g, size: [0.07, 0.014, 0.035], grip: { type: 'pinch', offset: [0, -0.004, 0] }, mass: 0.04 };
}

function ticketBundle({ count = 4 } = {}) {
  const g = new THREE.Group();
  for (let i = 0; i < count; i++) {
    const t = mesh(box(0.09, 0.001, 0.036), mat.paper(301 + i, 0.55), 0, 0.001 + i * 0.0012, i * 0.002, g);
    t.rotation.y = (i - 1) * 0.05;
  }
  return { group: g, size: [0.09, 0.008, 0.04], grip: { type: 'pinch', offset: [0, -0.003, 0] }, mass: 0.02 };
}

function envelope({ text = '' } = {}) {
  const g = new THREE.Group();
  const e = mesh(box(0.16, 0.003, 0.1), mat.paper(311, 0.4), 0, 0, 0, g);
  const flap = mesh(box(0.155, 0.0012, 0.05), mat.paper(312, 0.45), 0, 0.0022, -0.024, g);
  flap.rotation.x = 0.06;
  if (text) {
    const t = mesh(new THREE.PlaneGeometry(0.06, 0.03), mat.note(text, 313, 0.6), 0.03, 0.0035, 0.02, g);
    t.rotation.x = -Math.PI / 2;
  }
  return { group: g, size: [0.16, 0.006, 0.1], grip: { type: 'pinch', offset: [0, -0.003, 0] }, mass: 0.02 };
}

function pillowFold({ w = 0.4, h = 0.12, d = 0.28, color = '#d8d0bc' } = {}) {
  const g = new THREE.Group();
  const p = new THREE.Mesh(new THREE.CapsuleGeometry(h * 0.42, w * 0.7, 4, 10), mat.cloth(color, 321, 12));
  p.rotation.z = Math.PI / 2;
  p.scale.set(1, 1, d / (h * 0.84));
  p.castShadow = true; p.receiveShadow = true;
  g.add(p);
  return { group: g, size: [w, h, d], grip: { type: 'two', offset: [0, -0.04, 0] }, mass: 0.9, soft: true };
}

function sewingMachineModel() {
  const g = new THREE.Group();
  const body = mesh(box(0.14, 0.1, 0.44), mat.metal(0x2f2c28, 0.45, 0.6), 0, 0.05, 0, g);
  const arm = mesh(box(0.11, 0.16, 0.12), mat.metal(0x2f2c28, 0.45, 0.6), 0, 0.16, -0.16, g);
  const head = mesh(box(0.1, 0.12, 0.1), mat.metal(0x2f2c28, 0.45, 0.6), 0, 0.18, 0.16, g);
  const gold = mesh(box(0.142, 0.008, 0.06), mat.metal(0xb08d4f, 0.4, 0.8), 0, 0.07, 0.05, g);
  return { group: g, size: [0.16, 0.26, 0.46], grip: { type: 'two', offset: [0, -0.05, 0] }, mass: 7, big: true };
}

function waterGlass() {
  const g = new THREE.Group();
  const glass = mesh(lathe([[0, 0], [0.032, 0], [0.034, 0.004], [0.036, 0.09], [0.033, 0.09], [0.031, 0.006], [0, 0.004]], 16), mat.glass(), 0, 0, 0, g);
  glass.castShadow = false;
  const water = mesh(cyl(0.0325, 0.0325, 0.042, 16), new THREE.MeshStandardMaterial({ color: 0x9fb6b8, roughness: 0.08, metalness: 0, transparent: true, opacity: 0.75 }), 0, 0.023, 0, g);
  return { group: g, size: [0.07, 0.09, 0.07], grip: { type: 'palm', offset: [0, -0.02, 0] }, mass: 0.3, liquid: true };
}


// 布老虎：程序化占位版（V2Fun 生成的 GLB 加载成功后整体替换掉这个 group）
function clothTigerPlaceholder() {
  const g = new THREE.Group();
  const orange = mat.cloth('#b9713a', 71, 22);
  const cream = mat.cloth('#e3d5b8', 72, 22);
  const ink = mat.cloth('#3a2a22', 73, 26);

  const body = mesh(new THREE.SphereGeometry(0.075, 16, 13), orange, 0, 0.062, -0.008, g);
  body.scale.set(0.95, 1.05, 1.18);
  const belly = mesh(new THREE.SphereGeometry(0.056, 14, 11), cream, 0, 0.055, 0.038, g);
  belly.scale.set(0.85, 0.92, 0.6);

  const head = mesh(new THREE.SphereGeometry(0.056, 16, 13), orange, 0, 0.148, 0.012, g);
  head.scale.set(1.06, 0.96, 0.98);
  const muzzle = mesh(new THREE.SphereGeometry(0.028, 12, 9), cream, 0, 0.128, 0.056, g);
  muzzle.scale.set(1.15, 0.8, 0.8);
  mesh(new THREE.SphereGeometry(0.009, 8, 6), ink, 0, 0.136, 0.078, g);
  for (const sx of [-1, 1]) {
    const ear = mesh(cyl(0.018, 0.022, 0.012, 10), orange, sx * 0.042, 0.192, 0.004, g);
    ear.rotation.z = sx * 0.5; ear.rotation.x = -0.2;
    mesh(new THREE.SphereGeometry(0.006, 8, 6), ink, sx * 0.021, 0.146, 0.052, g);
    // 额头的"王"字：三横一竖
    for (let i = 0; i < 3; i++) mesh(box(0.03 - i * 0.005, 0.004, 0.004), ink, sx * 0, 0.163 + i * 0.009, 0.056 - i * 0.004, g);
    // 背条纹
    mesh(box(0.055, 0.006, 0.014), ink, sx * 0.038, 0.075 + Math.abs(sx) * 0.0, -0.02, g);
  }
  mesh(box(0.004, 0.028, 0.004), ink, 0, 0.181, 0.049, g);

  const pawGeo = cyl(0.021, 0.024, 0.05, 10);
  const paws = [];
  for (const [sx, sz] of [[-1, 0.055], [1, 0.055], [-1, -0.062], [1, -0.062]]) {
    const paw = mesh(pawGeo, orange, sx * 0.05, 0.024, sz, g);
    paw.rotation.x = sz > 0 ? 0.1 : -0.1;
    const sole = mesh(cyl(0.02, 0.02, 0.006, 12), null, sx * 0.05, 0.001, sz + 0.004, g);
    sole.material = new THREE.MeshStandardMaterial({ map: fabricWeave({ color: '#cbb896', scale: 24, fuzz: 0.8, seed: 74 }), roughness: 0.98 });
    sole.rotation.x = Math.PI / 2;
    paws.push({ paw, sole });
  }
  // 右脚底绣着一个"静"字——那是三十年前她自己缝的
  const patch = mesh(box(0.026, 0.002, 0.026), mat.note('静', 75, 0.55), 0.05, 0.0, 0.059, g);
  patch.rotation.x = Math.PI / 2;
  const tail = mesh(new THREE.TorusGeometry(0.03, 0.009, 6, 14, Math.PI * 1.25), orange, 0, 0.05, -0.095, g);
  tail.rotation.set(1.2, 0, 0.4);

  const tris = (() => { let n = 0; g.traverse((o) => { if (o.isMesh) n += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; }); return Math.round(n); })();
  return { group: g, size: [0.17, 0.21, 0.19], mass: 0.18, grip: { type: 'palm', offset: [0, 0.06, 0] }, tris, placeholder: true };
}

export const MAKERS = {
  mug: (o) => mug(o),
  cup: () => mug({ color: '#e6e0cf', mark: '', h: 0.06, r: 0.032, handle: false }),
  bowl: () => mug({ color: '#dfe0d8', mark: '', h: 0.07, r: 0.06, handle: false }),
  bottle: (o) => bottle(o),
  pillbox: () => {
    const g = new THREE.Group();
    mesh(box(0.11, 0.024, 0.07), mat.plastic(0xd8d2bc), 0, 0.012, 0, g);
    for (let i = 0; i < 7; i++) mesh(box(0.012, 0.02, 0.058), mat.plastic(0xcfc8ae), -0.045 + i * 0.015, 0.026, 0, g);
    const lid = mesh(box(0.112, 0.008, 0.072), mat.plastic(0xe2dcc8), 0, 0.03, 0, g);
    lid.material.transparent = true; lid.material.opacity = 0.72;
    for (let i = 0; i < 4; i++) mesh(new THREE.SphereGeometry(0.006, 6, 5), mat.plastic([0xf0e0d0, 0xd8c8a0, 0xb8c8d8][i % 3]), -0.03 + i * 0.02, 0.03, 0.012, g);
    return { group: g, size: [0.11, 0.04, 0.07], grip: { type: 'palm', offset: [0, -0.015, 0] }, mass: 0.12 };
  },
  glasses: (o) => glasses(o),
  watch: (o) => watch(o),
  key: (o) => keyObj(o),
  magnifier: () => magnifier(),
  thimble: () => thimble(),
  scissors: () => shears(),
  comb: () => comb(),
  tape: () => tapeMeasure(),
  mirror: () => handMirror(),
  stamp: () => stampObj(),
  medal: () => medal(),
  badge: () => badge(),
  radio: (o) => radio(o),
  lamp: () => oilLamp(),
  thermos: () => thermos(),
  vase: () => bottle({ h: 0.22, r: 0.05, color: '#cfd8d2', cap: '#7a8a7a', label: false }),
  teacaddy: () => {
    const g = new THREE.Group();
    mesh(cyl(0.055, 0.055, 0.13, 18), mat.metal(0x9a8a5a, 0.5, 0.6), 0, 0.065, 0, g);
    mesh(cyl(0.057, 0.057, 0.02, 18), mat.metal(0x8a7a4a, 0.45, 0.65), 0, 0.14, 0, g);
    const lab = mesh(cyl(0.056, 0.056, 0.07, 18), mat.paper(331, 0.7), 0, 0.07, 0, g);
    return { group: g, size: [0.11, 0.15, 0.11], grip: { type: 'palm', offset: [0, -0.03, 0] }, mass: 0.4 };
  },
  book: (o) => book(o),
  notebook: () => book({ w: 0.15, h: 0.028, d: 0.21, color: '#6a6a52' }),
  album: () => book({ w: 0.24, h: 0.05, d: 0.3, color: '#4a3a2a' }),
  paper: (o) => paperSheet(o),
  envelope: (o) => envelope(o),
  photo: (o) => photoFrame(o),
  photoLoose: () => {
    const g = new THREE.Group();
    for (let i = 0; i < 4; i++) {
      const p = mesh(box(0.085, 0.0008, 0.062), mat.photo(8 + i), (i % 2) * 0.006, i * 0.0009, Math.floor(i / 2) * 0.005, g);
      p.rotation.y = (Math.random() - 0.5) * 0.4;
    }
    return { group: g, size: [0.09, 0.005, 0.07], grip: { type: 'pinch', offset: [0, -0.003, 0] }, mass: 0.02 };
  },
  certificate: () => {
    const g = new THREE.Group();
    mesh(box(0.42, 0.006, 0.3), mat.wood('#6a4f2c', 341), 0, 0.003, 0, g);
    const p = mesh(box(0.39, 0.002, 0.27), mat.note('先进生产者', 342, 0.4), 0, 0.007, 0, g);
    return { group: g, size: [0.42, 0.01, 0.3], grip: { type: 'two', offset: [0, -0.02, 0] }, mass: 0.8, wall: true };
  },
  clothFold: (o) => clothFold(o),
  hanging: (o) => hangingClothes(o),
  shoes: (o) => shoes(o),
  slippers: (o) => shoes({ color: o.color || '#8a3a3a', cloth: true, size: o.size || 0.24 }),
  suitcase: () => suitcase(),
  tinBox: (o) => tinBoxFn(o),
  woodenBox: (o) => woodenBox(o),
  sewingKit: () => sewingKit(),
  ration: () => rationBundle(),
  tickets: () => ticketBundle(),
  hair: () => hairTress(),
  pillow: (o) => pillowFold(o),
  waterGlass: () => waterGlass(),
  wallClock: (o) => wallClock(o),
  machine: () => sewingMachineModel(),
  clothTiger: () => clothTigerPlaceholder(),
};

let _hitPad = null;
function hitPadMat() {
  if (!_hitPad) _hitPad = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  return _hitPad;
}

export function createItem(kind, opts = {}) {
  const fn = MAKERS[kind];
  if (!fn) throw new Error('unknown item kind: ' + kind);
  const r = fn(opts);
  r.kind = kind;
  r.group.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  const bb = new THREE.Box3().setFromObject(r.group);
  r.center = bb.getCenter(new THREE.Vector3());
  r.half = bb.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  r.grip = r.grip || { type: 'palm', offset: [0, -0.02, 0] };
  // 隐形命中体：顶针、钥匙这类小件不必像素级瞄准，准星差两三度也算对上了
  r.group.updateWorldMatrix(true, false);
  const pad = new THREE.Mesh(
    new THREE.BoxGeometry(Math.max(0.086, r.half.x * 2.4 + 0.02), Math.max(0.086, r.half.y * 2.4 + 0.02), Math.max(0.086, r.half.z * 2.4 + 0.02)),
    hitPadMat());
  pad.position.copy(r.group.worldToLocal(r.center.clone()));
  pad.name = 'hitpad';
  pad.visible = false;
  r.group.add(pad);
  r.pad = pad;
  return r;
}

// 某些 AI 输出会带离群的杂散顶点，把包围盒撑成大立方体（例如顶针：主体很小，
// bbox 却是 1.8³）。用顶点分位数裁掉两端各 1%，估出主体真实尺寸。
function robustBox(root, trim = 0.01) {
  const vals = [[], [], []];
  root.traverse((o) => {
    if (!o.isMesh) return;
    const p = o.geometry.attributes.position;
    if (!p) return;
    for (let i = 0; i < p.count; i++) {
      vals[0].push(p.getX(i));
      vals[1].push(p.getY(i));
      vals[2].push(p.getZ(i));
    }
  });
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let a = 0; a < 3; a++) {
    const arr = vals[a];
    if (!arr.length) return null;
    arr.sort((x, y) => x - y);
    min[a] = arr[Math.floor(arr.length * trim)];
    max[a] = arr[Math.floor(arr.length * (1 - trim))];
  }
  return { min, max };
}

export async function loadV2FunItem(url, targetMaxDim, opts = {}) {
  const {
    grip = { type: 'palm', offset: [0, -0.03, 0] },
    mass = 0.3,
    kind = 'v2fun',
    materialCue = null,
    robustBox: useRobustBox = false,
  } = opts;
  const loader = new GLTFLoader();
  const glb = await loader.loadAsync(url);
  const root = glb.scene;
  let tris = 0;
  root.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry;
    if (!g.attributes.normal) g.computeVertexNormals();
    if (g.index) tris += g.index.count / 3;
    else if (g.attributes.position) tris += g.attributes.position.count / 3;
    o.castShadow = true; o.receiveShadow = true;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) {
      if (!m) continue;
      m.side = THREE.DoubleSide;
      // 场景没有环境贴图，PBR 金属会发黑，统一压掉
      m.metalness = 0.06;
      m.roughness = 1;
      if (m.metalnessMap) { m.metalnessMap = null; }
      m.needsUpdate = true;
    }
  });
  const bb = new THREE.Box3().setFromObject(root);
  let size = bb.getSize(new THREE.Vector3());
  if (useRobustBox) {
    const rb = robustBox(root);
    if (rb) {
      const rs = new THREE.Vector3(rb.max[0] - rb.min[0], rb.max[1] - rb.min[1], rb.max[2] - rb.min[2]);
      // 鲁棒尺寸明显小于原始 bbox 时才采纳（说明确实有离群点）
      if (rs.length() > 0 && rs.length() < size.length() * 0.92) {
        size = rs;
        const shift = new THREE.Vector3(
          (rb.min[0] + rb.max[0]) / 2 - (bb.min.x + bb.max.x) / 2,
          (rb.min[1] + rb.max[1]) / 2 - (bb.min.y + bb.max.y) / 2,
          (rb.min[2] + rb.max[2]) / 2 - (bb.min.z + bb.max.z) / 2,
        );
        root.position.add(shift);
      }
    }
  }
  const maxDim = Math.max(size.x, size.y, size.z);
  // V2Fun 输出最长边固定 1.8，这里按目标最长边重缩放
  const s = targetMaxDim / maxDim;
  root.scale.setScalar(s);
  root.updateMatrixWorld(true);
  const bb2 = new THREE.Box3().setFromObject(root);
  const c2 = bb2.getCenter(new THREE.Vector3());
  root.position.sub(c2);
  const wrap = new THREE.Group();
  wrap.add(root);
  const finalSize = bb2.getSize(new THREE.Vector3());
  return {
    group: wrap,
    size: [finalSize.x, finalSize.y, finalSize.z],
    grip, mass, kind, materialCue,
    source: 'v2fun_ai3d',
    inner: root,
    rawSize: size,
    tris: Math.round(tris),
  };
}

export async function loadClothTiger(url) {
  return loadV2FunItem(url, 0.26, {
    grip: { type: 'two', offset: [0, -0.03, 0] },
    mass: 0.3,
    kind: 'clothTiger',
    materialCue: 'cloth_rustle',
  });
}
