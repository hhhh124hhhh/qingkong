import * as THREE from 'three';
import { LAYOUT } from './layout.js';
import { createItem } from './items.js';
import { ROOM, WINDOW } from './spec.js';
import { wallDecalHeightChart } from '../core/textures.js';

// 把 layout.js 的内容表变成场景里的物体，并解析每一件物品挂靠在哪个锚点上。
export function populate({ scene, room, furniture, itemRoot, loaders = {} }) {
  const list = [];
  const byId = new Map();
  const anchors = new Map();

  const wallAnchor = (which) => {
    if (anchors.has('wall.' + which)) return anchors.get('wall.' + which);
    const a = new THREE.Object3D();
    if (which === 'north') a.position.set(0, 0, ROOM.z0 + 0.062);
    else if (which === 'west') a.position.set(ROOM.x0 + 0.062, 0, 0);
    else if (which === 'east') a.position.set(ROOM.x1 - 0.062, 0, 0);
    else a.position.set(0, 0, ROOM.z1 - 0.062);
    scene.add(a);
    anchors.set('wall.' + which, a);
    return a;
  };
  const sillAnchor = () => {
    if (!anchors.has('window.sill')) {
      const a = new THREE.Object3D();
      a.position.set(WINDOW.x, 0, ROOM.z0 + 0.05);
      scene.add(a); anchors.set('window.sill', a);
    }
    return anchors.get('window.sill');
  };

  function resolve(at) {
    const [head, tail] = at.split('.');
    if (head === 'floor') return { object: scene, furnitureOwner: null };
    if (head === 'wall') return { object: wallAnchor(tail), furnitureOwner: null };
    if (head === 'window') return { object: sillAnchor(), furnitureOwner: null };
    if (head === 'box') return resolveItemAnchor('wooden-box');
    const f = furniture[head];
    if (f) {
      if (/^d\d$/.test(tail)) {
        // dN 指第 N 个抽屉；衣柜的 containers 里柜门排在抽屉前面，不能直接按数组下标取
        const drawers = f.containers.filter((c) => c.kind === 'drawer');
        const c = drawers[Number(tail.slice(1))] || drawers[0] || f.containers[0];
        return { object: c.anchor, container: c, furnitureOwner: f };
      }
      if (/^b\d$/.test(tail)) {
        const doors = f.containers.filter((c) => c.kind === 'door');
        const c = doors[Number(tail.slice(1))] || doors[0];
        if (c) return { object: c.anchor, container: c, furnitureOwner: f };
      }
      const a = f.anchors[tail];
      if (a) return { object: a, furnitureOwner: f };
      return { object: f.group, furnitureOwner: f };
    }
    return resolveItemAnchor(head);
  }
  function resolveItemAnchor(id) {
    const owner = byId.get(id);
    if (!owner) return { pending: id };
    // 容器引用统一指向"盒主"这件遗物本身：装箱拦截和开盖聚焦都按它算
    return { object: owner.rec.anchor || owner.rec.group, container: owner.item, furnitureOwner: owner.item.furniture };
  }

  // 抽屉 / 柜门的可点击标记
  for (const key of Object.keys(furniture)) {
    const f = furniture[key];
    for (const c of f.containers) {
      const hit = c.front || c.panel;
      const tgt = { type: c.kind === 'drawer' ? 'drawer' : 'cabinet', container: c, furniture: f };
      if (hit) hit.userData.target = tgt;
      if (c.pivot && c.pivot !== hit) c.pivot.userData.target = tgt; // 拉手、内盒都算这个容器
      c.owner = f;
      c.contents = [];
    }
    if (f.movable === undefined) f.movable = true;
  }

  const deferred = [];
  for (const def of LAYOUT) {
    let target = resolve(def.at);
    if (target.pending) { deferred.push(def); continue; }
    place(def, target);
  }
  for (const def of deferred) {
    const target = resolve(def.at);
    if (target.pending) throw new Error('Anchor not found for ' + def.id + ' -> ' + def.at);
    place(def, target);
  }

  function place(def, target) {
    let rec;
    rec = createItem(def.kind, def.opts || {});
    if (def.kind === 'clothTiger' && loaders.tiger) rec = loaders.tiger();
    const g = rec.group;
    g.name = 'item:' + def.id;
    const item = {
      id: def.id, def, name: def.name, kind: def.kind, cat: def.cat, year: def.year,
      phase: def.phase || 1, group: g, size: rec.size, half: [rec.size[0] / 2, rec.size[1] / 2, rec.size[2] / 2],
      mass: rec.mass || 0.3, grip: rec.grip || { type: 'palm', offset: [0, 0, 0] },
      parentObject: target.object, furniture: target.furnitureOwner || null,
      containerRef: target.container || null, support: target.container || null,
      state: 'home', examined: false, packed: false, boxedIn: null,
      isContainer: !!rec.lid || !!def.container, lid: rec.lid || null,
      anchor: rec.anchor || null, locked: !!def.locked, unlocked: false,
      open: false, contents: [], beat: def.beat || null, reveal: def.reveal || null,
      hidden: !!def.hidden, wall: !!def.wallMount,
    };
    if (item.anchor) { anchors.set(def.id + '.anchor', item.anchor); }
    item.homeLocal = { pos: (def.off || [0, 0, 0]).slice(), rot: (def.rot || [0, 0, 0]).slice() };
    g.position.set(...item.homeLocal.pos);
    g.rotation.set(...item.homeLocal.rot);
    (target.object || scene).add(g);
    g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    g.userData.target = { type: 'item', item };
    if (item.lid) item.lid.userData.target = { type: 'lid', item };
    byId.set(def.id, { rec, item });
    list.push(item);
    const host = item.containerRef;
    // 盒中盒：登记到盒主的 contents，interact 才拦得住"里面还有东西就装箱"
    if (host && host.contents && host !== item) host.contents.push(item);
    return item;
  }

  // 衣柜后面被挡了三十年的一墙铅笔线
  const chart = (() => {
    const t = wallDecalHeightChart({ seed: 14, years: ['1968', '1972', '1976', '1980', '1984', '1994'] });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 1.5), new THREE.MeshStandardMaterial({ map: t, transparent: true, opacity: 0.0, depthWrite: false, roughness: 0.94, metalness: 0 }));
    m.position.set(ROOM.x0 + 0.068, 0.95, -0.08);
    m.rotation.y = Math.PI / 2;
    m.visible = false;
    scene.add(m);
    return m;
  })();

  return { list, byId, anchors, chart, scene };
}
