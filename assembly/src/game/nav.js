import { ROOM } from '../world/spec.js';

// 0.12 米见格的可行走栅格：房间小，粗粗一算就能保证「每个点位都走得通」。
// 碰撞口径与玩家控制器一致（圆 vs 扩张 AABB），家具挪动后重算一次即可。
export class Nav {
  constructor({ player, cell = 0.12 }) {
    this.player = player;
    this.cell = cell;
    this.nx = Math.floor(ROOM.w / cell);
    this.nz = Math.floor(ROOM.d / cell);
    this.grid = new Uint8Array(this.nx * this.nz);
    this.build();
  }

  xOf(i) { return ROOM.x0 + (i + 0.5) * this.cell; }
  zOf(j) { return ROOM.z0 + (j + 0.5) * this.cell; }
  iOf(x) { return Math.max(0, Math.min(this.nx - 1, Math.floor((x - ROOM.x0) / this.cell))); }
  jOf(z) { return Math.max(0, Math.min(this.nz - 1, Math.floor((z - ROOM.z0) / this.cell))); }

  build(ignore = []) {
    const p = this.player, cell = this.cell;
    const eye = p.eye;
    this.grid.fill(0);
    for (let j = 0; j < this.nz; j++) {
      for (let i = 0; i < this.nx; i++) {
        const x = this.xOf(i), z = this.zOf(j);
        if (x < ROOM.x0 + p.radius + 0.03 || x > ROOM.x1 - p.radius - 0.03) continue;
        if (z < ROOM.z0 + p.radius + 0.05 || z > ROOM.z1 - p.radius - 0.03) continue;
        let ok = 1;
        for (const col of p.colliders) {
          if (col.disabled || col.blocked === false) continue;
          if (ignore.includes(col.owner)) continue;
          const minY = col.y ?? 0;
          if (eye - minY < 0.3 && col.h !== undefined && col.h > 0 && col.stand !== false) continue;
          if (Math.abs(x - col.x) < col.hw + p.radius && Math.abs(z - col.z) < col.hd + p.radius) { ok = 0; break; }
        }
        if (ok) this.grid[j * this.nx + i] = 1;
      }
    }
    return this;
  }

  freeAt(x, z) {
    const i = this.iOf(x), j = this.jOf(z);
    return this.grid[j * this.nx + i] === 1;
  }

  // 目标点站不下时，就近吸附一个能站的格子
  snap(x, z, maxRing = 8) {
    const i0 = this.iOf(x), j0 = this.jOf(z);
    if (this.grid[j0 * this.nx + i0]) return [i0, j0];
    for (let r = 1; r <= maxRing; r++) {
      for (let dj = -r; dj <= r; dj++) {
        for (let di = -r; di <= r; di++) {
          if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
          const i = i0 + di, j = j0 + dj;
          if (i < 0 || j < 0 || i >= this.nx || j >= this.nz) continue;
          if (this.grid[j * this.nx + i]) return [i, j];
        }
      }
    }
    return null;
  }

  path(from, to) {
    const a = this.snap(from[0], from[1]);
    const b = this.snap(to[0], to[1]);
    if (!a || !b) return null;
    const N = this.nx * this.nz;
    const prev = new Int32Array(N).fill(-2);
    const q = [a[1] * this.nx + a[0]];
    prev[q[0]] = -1;
    const goal = b[1] * this.nx + b[0];
    const D = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
    let head = 0;
    while (head < q.length) {
      const cur = q[head++];
      if (cur === goal) break;
      const ci = cur % this.nx, cj = (cur - ci) / this.nx;
      for (const [di, dj] of D) {
        const i = ci + di, j = cj + dj;
        if (i < 0 || j < 0 || i >= this.nx || j >= this.nz) continue;
        if (di && dj && !this.grid[cj * this.nx + i] && !this.grid[j * this.nx + ci]) continue; // 不许切家具角
        const k = j * this.nx + i;
        if (this.grid[k] && prev[k] === -2) { prev[k] = cur; q.push(k); }
      }
    }
    if (prev[goal] === -2) return null;
    const cells = [];
    for (let k = goal; k >= 0; k = prev[k]) cells.push([k % this.nx, (k - (k % this.nx)) / this.nx]);
    cells.reverse();
    return this.smooth(cells);
  }

  // 拉直：能看见的远处路点直接跳过，走出来的弧线才像人走的
  smooth(cells) {
    if (cells.length <= 2) return cells.map(([i, j]) => [this.xOf(i), this.zOf(j)]);
    const pts = cells.map(([i, j]) => [this.xOf(i), this.zOf(j)]);
    const clear = (a, b) => {
      const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (this.cell * 0.6));
      for (let s = 0; s <= steps; s++) {
        const u = steps ? s / steps : 0;
        if (!this.freeAt(a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u)) return false;
      }
      return true;
    };
    const out = [pts[0]];
    let i = 0;
    while (i < pts.length - 1) {
      let best = i + 1;
      for (let k = pts.length - 1; k > i; k--) { if (clear(pts[i], pts[k])) { best = k; break; } }
      out.push(pts[best]);
      i = best;
    }
    return out;
  }

  ascii() {
    const rows = [];
    for (let j = this.nz - 1; j >= 0; j--) {
      let s = '';
      for (let i = 0; i < this.nx; i++) s += this.grid[j * this.nx + i] ? '·' : '#';
      rows.push(s);
    }
    return rows.join('\n');
  }
}
