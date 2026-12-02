import * as THREE from 'three';
import { ROOM, WINDOW, DOOR, RUG, WALL_THICK } from './spec.js';
import {
  plasterWall, woodFloor, woodGrain, fabricWeave, rugOrMat, normalFromLuminance, roughnessFromLuminance,
} from '../core/textures.js';

const aniso = (t, n = 4) => { if (t) t.anisotropy = n; return t; };

function solid(mat, w, h, d, x, y, z, parent) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = true; m.receiveShadow = true;
  parent.add(m);
  return m;
}

function wallMaterial({ tone, seed, patch, stain }) {
  const map = aniso(plasterWall({ tone, seed, patch, stain, repeat: 1 }));
  const normal = aniso(normalFromLuminance(map, { strength: 0.55 }));
  const rough = aniso(roughnessFromLuminance(map, { bias: 0.12 }));
  return new THREE.MeshStandardMaterial({ map, normalMap: normal, roughnessMap: rough, roughness: 0.95, metalness: 0 });
}

export function buildRoom(stage, { onDoorSwing } = {}) {
  const g = new THREE.Group();
  g.name = 'room';
  const colliders = [];
  const { x0, x1, z0, z1, h } = ROOM;

  // ---------- 地板 ----------
  const floorMap = aniso(woodFloor({ tone: '#8b6a45', planks: 9, seed: 21, repeat: 1 }), 8);
  const floorMat = new THREE.MeshStandardMaterial({
    map: floorMap,
    normalMap: aniso(normalFromLuminance(floorMap, { strength: 0.8 })),
    roughnessMap: aniso(roughnessFromLuminance(floorMap, { bias: 0.1 })),
    roughness: 1, metalness: 0,
  });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(ROOM.w, ROOM.d), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  floor.name = 'floor';
  g.add(floor);

  // ---------- 天花 ----------
  const ceilMap = aniso(plasterWall({ tone: '#e6e0d4', seed: 31, patch: false, stain: true, crack: true }));
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(ROOM.w, ROOM.d), new THREE.MeshStandardMaterial({
    map: ceilMap, roughnessMap: aniso(roughnessFromLuminance(ceilMap, { bias: 0.2 })), roughness: 1, metalness: 0,
  }));
  ceil.rotation.x = Math.PI / 2;
  ceil.position.y = h;
  ceil.receiveShadow = true;
  g.add(ceil);

  // ---------- 墙体 ----------
  const upperMat = wallMaterial({ tone: '#d9cfbc', seed: 11, patch: true, stain: true });
  const lowerMat = new THREE.MeshStandardMaterial({
    map: aniso(woodGrain({ tone: '#5c4630', wear: 0.7, seed: 41 })),
    roughnessMap: aniso(roughnessFromLuminance(aniso(woodGrain({ tone: '#5c4630', wear: 0.7, seed: 41 })), { bias: 0.15 })),
    roughness: 0.9, metalness: 0,
  });
  const trimMat = new THREE.MeshStandardMaterial({ map: aniso(woodGrain({ tone: '#4e3a26', wear: 0.85, seed: 42 })), roughness: 0.75, metalness: 0 });

  const WAIST = 1.06; // 墙裙高度
  function wallSegment(cx, cy, cz, w, d, isXWall) {
    const up = solid(upperMat, isXWall ? WALL_THICK : w, h - WAIST, isXWall ? d : WALL_THICK, cx, WAIST + (h - WAIST) / 2, cz, g);
    // 墙裙铺满整段（原来留 2% 缝，墙角会漏出外面的黑）
    const lo = solid(lowerMat, isXWall ? WALL_THICK * 0.8 : w + WALL_THICK, WAIST, isXWall ? d + WALL_THICK : WALL_THICK * 0.8, cx, WAIST / 2, cz, g);
    up.receiveShadow = true; lo.receiveShadow = true;
    return [up, lo];
  }

  // 北墙（窗）
  const winL = WINDOW.x - WINDOW.w / 2, winR = WINDOW.x + WINDOW.w / 2;
  const winB = WINDOW.sill, winT = WINDOW.sill + WINDOW.h;
  wallSegment((x0 + winL) / 2, 0, z0 - WALL_THICK / 2, winL - x0, WALL_THICK, false);
  wallSegment((winR + x1) / 2, 0, z0 - WALL_THICK / 2, x1 - winR, WALL_THICK, false);
  solid(upperMat, WINDOW.w, winB, WALL_THICK, WINDOW.x, winB / 2, z0 - WALL_THICK / 2, g);
  solid(upperMat, WINDOW.w, h - winT, WALL_THICK, WINDOW.x, (h + winT) / 2, z0 - WALL_THICK / 2, g);

  // 南墙（门）
  const drL = DOOR.x - DOOR.w / 2, drR = DOOR.x + DOOR.w / 2;
  wallSegment((x0 + drL) / 2, 0, z1 + WALL_THICK / 2, drL - x0, WALL_THICK, false);
  wallSegment((drR + x1) / 2, 0, z1 + WALL_THICK / 2, x1 - drR, WALL_THICK, false);
  solid(upperMat, DOOR.w, h - DOOR.h, WALL_THICK, DOOR.x, (h + DOOR.h) / 2, z1 + WALL_THICK / 2, g);

  // 东西墙
  wallSegment(x0 - WALL_THICK / 2, 0, 0, WALL_THICK, ROOM.d, true);
  wallSegment(x1 + WALL_THICK / 2, 0, 0, WALL_THICK, ROOM.d, true);

  // ---------- 门外 ----------
  // 门一开不能是虚空：一条旧公寓的走廊，尽头有冷白的声控灯。结尾「带上门」也要看得见门。
  const hallMat = new THREE.MeshStandardMaterial({ map: aniso(plasterWall({ tone: '#b3aa9c', seed: 51, patch: true, stain: true })), roughness: 0.98, metalness: 0 });
  const hallFloorMat = new THREE.MeshStandardMaterial({ map: aniso(woodFloor({ tone: '#6d5941', planks: 7, seed: 52, repeat: 1 })), roughness: 1, metalness: 0 });
  const hallDepth = 3.4;
  const hallW = DOOR.w + 1.5;
  const hf = new THREE.Mesh(new THREE.PlaneGeometry(hallW, hallDepth), hallFloorMat);
  hf.rotation.x = -Math.PI / 2; hf.position.set(DOOR.x, 0.001, z1 + hallDepth / 2); hf.receiveShadow = true;
  g.add(hf);
  solid(hallMat, WALL_THICK, h, hallDepth, DOOR.x - hallW / 2, h / 2, z1 + hallDepth / 2, g);
  solid(hallMat, WALL_THICK, h, hallDepth, DOOR.x + hallW / 2, h / 2, z1 + hallDepth / 2, g);
  solid(hallMat, hallW, h, WALL_THICK, DOOR.x, h / 2, z1 + hallDepth, g);
  solid(hallMat, hallW, 0.1, hallDepth, DOOR.x, h - 0.05, z1 + hallDepth / 2, g);
  const hallBulb = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), new THREE.MeshBasicMaterial({ color: 0xe8eef2, toneMapped: false }));
  hallBulb.position.set(DOOR.x, h - 0.22, z1 + hallDepth * 0.72);
  g.add(hallBulb);
  const hallLight = new THREE.PointLight(0xdce6ee, 5.2, 5.5, 2);
  hallLight.position.set(DOOR.x, h - 0.3, z1 + hallDepth * 0.72);
  g.add(hallLight);

  // 踢脚线
  for (const [w, d, x, z] of [
    [ROOM.w, 0.03, 0, z0 + 0.015], [ROOM.w, 0.03, 0, z1 - 0.015],
    [0.03, ROOM.d, x0 + 0.015, 0], [0.03, ROOM.d, x1 - 0.015, 0],
  ]) solid(trimMat, w, 0.1, d, x, 0.05, z, g);

  // 门框 / 窗框
  const frameMat = new THREE.MeshStandardMaterial({ map: aniso(woodGrain({ tone: '#6b5236', wear: 0.6, seed: 43 })), roughness: 0.8, metalness: 0 });
  solid(frameMat, 0.07, DOOR.h + 0.07, WALL_THICK + 0.04, drL - 0.035, (DOOR.h + 0.07) / 2, z1, g);
  solid(frameMat, 0.07, DOOR.h + 0.07, WALL_THICK + 0.04, drR + 0.035, (DOOR.h + 0.07) / 2, z1, g);
  solid(frameMat, DOOR.w + 0.14, 0.07, WALL_THICK + 0.04, DOOR.x, DOOR.h + 0.035, z1, g);

  // ---------- 窗 ----------
  const winGroup = new THREE.Group();
  winGroup.position.set(WINDOW.x, 0, z0 - WALL_THICK / 2);
  g.add(winGroup);
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0xdfe9ef, transmission: 0.72, thickness: 0.02, roughness: 0.28, metalness: 0,
    transparent: true, opacity: 0.5, ior: 1.5,
  });
  const mull = new THREE.MeshStandardMaterial({ map: aniso(woodGrain({ tone: '#7a6042', wear: 0.8, seed: 44 })), roughness: 0.85 });
  for (const [w, hh, x, y] of [
    [WINDOW.w + 0.1, 0.06, 0, winB - 0.03], [WINDOW.w + 0.1, 0.06, 0, winT + 0.03],
    [0.06, WINDOW.h, winL - WINDOW.x - 0.03, (winB + winT) / 2], [0.06, WINDOW.h, winR - WINDOW.x + 0.03, (winB + winT) / 2],
    [0.035, WINDOW.h, 0, (winB + winT) / 2], [WINDOW.w, 0.035, 0, (winB + winT) / 2],
  ]) solid(mull, w, hh, 0.09, x, y, 0, winGroup);

  // 窗外：一片被虚化的天光与对面楼顶，避免窗外是纯黑
  const skyMat = new THREE.MeshBasicMaterial({ color: 0xcfdce6, toneMapped: false });
  const sky = new THREE.Mesh(new THREE.PlaneGeometry(WINDOW.w * 2.6, WINDOW.h * 2.6), skyMat);
  sky.position.set(0, (winB + winT) / 2, z0 - 0.9); // 必须在墙外，否则一块蓝天挡住房间中段
  g.add(sky);
  const roofMat = new THREE.MeshBasicMaterial({ color: 0x8d8b86, toneMapped: false });
  for (let i = 0; i < 3; i++) {
    const r = new THREE.Mesh(new THREE.PlaneGeometry(0.9 + i * 0.3, 0.4 + (i % 2) * 0.25), roofMat);
    r.position.set(WINDOW.x - 0.62 + i * 0.62, winB + 0.1 + (i % 2) * 0.12, z0 - 0.86 - i * 0.03); // 也在墙外，是对面楼的屋顶线
    g.add(r);
  }

  const sill = solid(frameMat, WINDOW.w + 0.2, 0.05, 0.24, WINDOW.x, winB - 0.02, z0 + 0.06, g);
  sill.receiveShadow = true;

  // ---------- 窗帘 ----------
  const curtainMat = new THREE.MeshStandardMaterial({
    map: aniso(fabricWeave({ color: '#c9b79a', scale: 14, fuzz: 0.35, seed: 51 })),
    roughness: 0.95, metalness: 0, side: THREE.DoubleSide, transparent: false,
  });
  const curtains = [];
  for (const side of [-1, 1]) {
    const geo = new THREE.PlaneGeometry(0.52, 1.72, 14, 2);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i);
      pos.setZ(i, Math.sin(x * 22) * 0.035 * (0.35 + 0.65 * (0.5 - y / 1.72)));
    }
    geo.computeVertexNormals();
    const c = new THREE.Mesh(geo, curtainMat);
    c.position.set(WINDOW.x + side * 0.5, winB + WINDOW.h / 2 + 0.12, z0 + 0.1);
    c.castShadow = true; c.receiveShadow = true;
    g.add(c);
    curtains.push(c);
  }
  const rail = solid(new THREE.MeshStandardMaterial({ color: 0x6a5a44, roughness: 0.6, metalness: 0.4 }), WINDOW.w + 0.5, 0.03, 0.03, WINDOW.x, winT + 0.12, z0 + 0.1, g);

  // ---------- 门 ----------
  const doorPivot = new THREE.Group();
  doorPivot.position.set(drL, 0, z1 + 0.02);
  const doorMat = new THREE.MeshStandardMaterial({ map: aniso(woodGrain({ tone: '#6a4c2e', wear: 0.5, seed: 45 })), roughness: 0.8, metalness: 0 });
  const doorPanel = new THREE.Mesh(new THREE.BoxGeometry(DOOR.w, DOOR.h, 0.045), doorMat);
  doorPanel.position.set(DOOR.w / 2, DOOR.h / 2, 0);
  doorPanel.castShadow = true; doorPanel.receiveShadow = true;
  doorPivot.add(doorPanel);
  for (const [py, ph] of [[0.5, 0.62], [1.3, 0.52]]) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(DOOR.w - 0.24, ph, 0.012), new THREE.MeshStandardMaterial({ color: 0x5a4028, roughness: 0.75 }));
    p.position.set(DOOR.w / 2, py + ph / 2, 0.028);
    doorPivot.add(p);
  }
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.028, 16, 12), new THREE.MeshStandardMaterial({ color: 0xb08d4f, roughness: 0.32, metalness: 0.85 }));
  knob.position.set(DOOR.w - 0.09, 1.02, 0.05);
  doorPivot.add(knob);
  g.add(doorPivot);

  let doorAngle = 0, doorTarget = 0;
  const door = {
    pivot: doorPivot, panel: doorPanel, knob,
    get open() { return doorTarget > 0.1; },
    setOpen(v) { doorTarget = v ? 1.9 : 0; },
    swing() { doorTarget = doorTarget > 0.1 ? 0 : 1.9; },
    update(dt) {
      const prev = doorAngle;
      doorAngle += (doorTarget - doorAngle) * Math.min(1, dt * 5.5);
      doorPivot.rotation.y = -doorAngle;
      const dv = doorAngle - prev;
      if (Math.abs(dv) > 0.02 && onDoorSwing) onDoorSwing(Math.sign(dv));
      return doorAngle;
    },
  };

  // ---------- 顶灯 ----------
  const lampGroup = new THREE.Group();
  lampGroup.position.set(0.1, h, 0.15);
  g.add(lampGroup);
  const cord = solid(new THREE.MeshStandardMaterial({ color: 0x2a2622, roughness: 0.9 }), 0.012, 0.42, 0.012, 0, -0.21, 0, lampGroup);
  const shadeMat = new THREE.MeshStandardMaterial({ color: 0xf2e6c8, emissive: 0xffc98a, emissiveIntensity: 0.0, roughness: 0.6, side: THREE.DoubleSide });
  const shade = new THREE.Mesh(new THREE.ConeGeometry(0.19, 0.17, 20, 1, true), shadeMat);
  shade.position.y = -0.5;
  lampGroup.add(shade);
  const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffe0a8, toneMapped: false });
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 10), bulbMat);
  bulb.position.y = -0.55;
  lampGroup.add(bulb);
  stage.lamp.position.set(0.1, h - 0.58, 0.15);
  // 灯绳：从灯罩底下垂到站着能够到的地方
  const pullMat = new THREE.MeshStandardMaterial({ color: 0x3a3228, roughness: 0.85 });
  const chain = solid(pullMat, 0.005, 0.56, 0.005, 0.06, -0.86, 0.02, lampGroup);
  const bead = new THREE.Mesh(new THREE.SphereGeometry(0.014, 10, 8), new THREE.MeshStandardMaterial({ color: 0xc8b48a, roughness: 0.5 }));
  bead.position.set(0.06, -1.15, 0.02);
  bead.castShadow = true;
  lampGroup.add(bead);
  const pull = new THREE.Group();
  pull.add(chain.clone(true)); pull.add(bead);
  chain.visible = false;
  // 漏了这一句：pull 从没挂进场景，灯绳既看不见也点不着（关灯那一拍根本没法完成）
  lampGroup.add(pull);
  const lamp = {
    shade, bulb, shadeMat, bulbMat, pull, group: lampGroup, k: 1,
    set(v) {
      const k = Math.max(0, Math.min(1, v));
      this.k = k;
      shadeMat.emissiveIntensity = k * 1.5;
      bulbMat.color.setRGB(1, 0.88 - (1 - k) * 0.35, 0.66 - (1 - k) * 0.4);
      stage.lampK = k;
      stage.lamp.intensity = stage.lampBase * 6.2 * k;
    },
  };

  // ---------- 尘埃与光柱 ----------
  const dustGeo = new THREE.BufferGeometry();
  const N = 900;
  const dp = new Float32Array(N * 3);
  const dv = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    dp[i * 3] = x0 + Math.random() * ROOM.w;
    dp[i * 3 + 1] = 0.15 + Math.random() * (h - 0.3);
    dp[i * 3 + 2] = z0 + Math.random() * ROOM.d;
    dv[i] = 0.3 + Math.random();
  }
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dp, 3));
  dustGeo.setAttribute('aSpeed', new THREE.BufferAttribute(dv, 1));
  const dustMat = new THREE.PointsMaterial({
    size: 0.012, color: 0xffe9c8, transparent: true, opacity: 0.5,
    depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true,
    map: (() => {
      // 磨旧的地毯：踩上去脚步声不一样，也让房间像被人住过
  {
    const rugMap = rugOrMat({ color: '#6d5a49', seed: 13 });
    const rug = new THREE.Mesh(new THREE.PlaneGeometry(RUG.w, RUG.d, 1, 1), new THREE.MeshStandardMaterial({
      map: rugMap, normalMap: normalFromLuminance(rugMap, { strength: 0.7 }), roughness: 0.98, metalness: 0,
    }));
    rug.rotation.x = -Math.PI / 2;
    rug.position.set(RUG.x, 0.006, RUG.z);
    rug.receiveShadow = true;
    rug.name = 'rug';
    rug.raycast = () => {};
    g.add(rug);
  }

  const c = document.createElement('canvas'); c.width = c.height = 32;
      const x = c.getContext('2d');
      const grd = x.createRadialGradient(16, 16, 0, 16, 16, 16);
      grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.4, 'rgba(255,240,210,0.5)'); grd.addColorStop(1, 'rgba(255,240,210,0)');
      x.fillStyle = grd; x.fillRect(0, 0, 32, 32);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
    })(),
  });
  const dust = new THREE.Points(dustGeo, dustMat);
  dust.frustumCulled = false;
  dust.raycast = () => {};
  g.add(dust);

  const shaftMat = new THREE.MeshBasicMaterial({
    color: 0xffe3b0, transparent: true, opacity: 0.055, blending: THREE.AdditiveBlending,
    depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
  });
  const shafts = [];
  for (let i = 0; i < 3; i++) {
    const s = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 3.4), shaftMat);
    s.position.set(WINDOW.x + 0.1 + i * 0.2, 1.15, z0 + 1.05 + i * 0.12);
    s.rotation.set(-0.62, 0.16 - i * 0.05, 0.1);
    s.raycast = () => {};
    g.add(s); shafts.push(s);
  }

  // ---------- 碰撞 ----------
  const wallH = 2.2;
  const push = (cx, cz, hw, hd) => colliders.push({ x: cx, z: cz, hw, hd, h: wallH });
  push(0, z0 - WALL_THICK / 2, ROOM.w / 2 + WALL_THICK, WALL_THICK);
  push(0, z1 + WALL_THICK / 2, ROOM.w / 2 + WALL_THICK, WALL_THICK);
  push(x0 - WALL_THICK / 2, 0, WALL_THICK, ROOM.d / 2 + WALL_THICK);
  push(x1 + WALL_THICK / 2, 0, WALL_THICK, ROOM.d / 2 + WALL_THICK);
  // 门洞两侧的短墙（允许站在门口但不穿墙）
  colliders.doorGap = { x: DOOR.x, z: z1, w: DOOR.w };

  let t = 0;
  return {
    group: g, colliders, door, lamp, curtains, rail, sill, sky,
    floor,
    update(dt) {
      t += dt;
      door.update(dt);
      const pos = dustGeo.attributes.position;
      const spd = dustGeo.attributes.aSpeed;
      for (let i = 0; i < N; i++) {
        let y = pos.getY(i) + Math.sin(t * 0.35 + i) * 0.0006 * spd.getX(i);
        let x = pos.getX(i) + Math.cos(t * 0.22 + i * 1.7) * 0.0009;
        if (y < 0.12) y = h - 0.2; if (y > h - 0.1) y = 0.2;
        pos.setY(i, y); pos.setX(i, x);
      }
      pos.needsUpdate = true;
      const glow = Math.max(0, 1 - stage.phase * 1.15);
      for (const s of shafts) s.material.opacity = 0.055 * glow;
      skyMat.color.setRGB(0.81 * (0.25 + 0.75 * glow) + 0.06, 0.86 * (0.22 + 0.78 * glow) + 0.07, 0.9 * (0.2 + 0.8 * glow) + 0.1);
      for (const c of curtains) c.rotation.y = Math.sin(t * 0.5) * 0.02;
    },
  };
}
