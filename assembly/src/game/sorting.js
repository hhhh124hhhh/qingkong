import * as THREE from 'three';
import { cardboardBox } from '../core/textures.js';
import { SORT_SPOTS } from '../world/spec.js';

const W = 0.44, H = 0.31, D = 0.36;
const tapeMat = new THREE.MeshStandardMaterial({ color: 0xc7b189, roughness: 0.72, metalness: 0 });

// 四个分类纸箱：留下 / 捐赠 / 回收 / 丢弃。物品放进去就堆在箱内，看得见越装越满。
export function buildSorting({ scene }) {
  const matCache = {};
  const matFor = (label, seed) => {
    if (!matCache[label]) {
      const map = cardboardBox({ label, seed, tape: true, worn: 0.5 });
      matCache[label] = new THREE.MeshStandardMaterial({ map, roughness: 0.95, metalness: 0, side: THREE.DoubleSide });
    }
    return matCache[label];
  };

  const boxes = SORT_SPOTS.map((spot, i) => {
    const g = new THREE.Group();
    g.position.set(spot.x, 0, spot.z);
    g.rotation.y = (i - 1.5) * 0.05;
    const m = matFor(spot.label, 500 + i);
    const add = (w, h, d, x, y, z, mat) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat || m);
      mesh.position.set(x, y, z);
      mesh.castShadow = true; mesh.receiveShadow = true;
      g.add(mesh);
      return mesh;
    };
    add(W, 0.012, D, 0, 0.006, 0);
    add(W, H, 0.01, 0, H / 2, D / 2);
    add(W, H, 0.01, 0, H / 2, -D / 2);
    add(0.01, H, D, W / 2, H / 2, 0);
    add(0.01, H, D, -W / 2, H / 2, 0);
    add(W * 0.62, 0.008, D * 0.34, -W * 0.19, H + 0.006, D * 0.62, tapeMat).rotation.x = 0.16;
    const inner = new THREE.Object3D();
    inner.position.set(0, 0.016, 0);
    g.add(inner);
    scene.add(g);

    const box = {
      id: spot.id, label: spot.label, group: g, inner, items: [],
      w: W - 0.09, d: D - 0.09, h: H, level: 0,
      nextSlot() {
        const per = 4, idx = this.items.length;
        const layer = Math.floor(idx / per), k = idx % per;
        const j = ((idx * 37) % 11) / 11 - 0.5;
        return [((k % 2) - 0.5) * this.w * 0.6 + j * 0.05, layer * 0.1 + 0.02, (Math.floor(k / 2) - 0.5) * this.d * 0.6 - j * 0.04];
      },
      put(item) {
        const p = this.nextSlot();
        if (item.group.parent) item.group.parent.remove(item.group);
        this.inner.add(item.group);
        const s = seedOf(item.id);
        item.group.position.set(p[0], p[1], p[2]);
        item.group.rotation.set((s - 0.5) * 0.3, s * 6.2, (s - 0.5) * 0.2);
        item.state = 'boxed';
        item.boxedIn = this.id;
        this.items.push(item);
        this.level = Math.min(1, this.items.length / 10);
      },
    };
    g.userData.target = { type: 'sort', box };
    return box;
  });

  const colliders = boxes.map((b) => ({ x: b.group.position.x, z: b.group.position.z, hw: W / 2 + 0.02, hd: D / 2 + 0.02, h: H, owner: 'sort' }));
  return { boxes, colliders, size: [W, H, D] };
}

function seedOf(id) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) & 0xffff;
  return (h % 1000) / 1000;
}
