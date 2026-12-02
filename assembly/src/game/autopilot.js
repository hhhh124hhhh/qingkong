import * as THREE from 'three';
import { ROOM } from '../world/spec.js';
import { Nav } from './nav.js';

const v = (x, y, z) => new THREE.Vector3(x, y, z);

// 自动驾驶：把"人怎么玩"翻译成输入事件，供验收脚本与实机录像共用。
export class Autopilot {
  constructor(game) {
    this.game = game;
    this.frameMs = 1000 / 60;
  }

  over() { return this.deadline && performance.now() > this.deadline; }

  get p() { return this.game.player; }
  get input() { return this.game.input; }

  frames(n = 1) {
    return new Promise((res) => {
      let i = 0;
      const step = () => (++i >= n ? res() : requestAnimationFrame(step));
      requestAnimationFrame(step);
    });
  }

  async wait(sec) { await this.frames(Math.max(1, Math.round((sec * 1000) / this.frameMs))); }

  hold(code, down) { this.input.injectKey(code, down); }

  async tap(code, ms = 90) {
    this.hold(code, true);
    await this.frames(2);
    this.hold(code, false);
    await this.wait(ms / 1000);
  }

  async click(ms = 120) {
    this.input.injectButton(0);
    await this.frames(2);
    await this.wait(ms / 1000);
  }

  // 视线平滑转向目标点
  async aimAt(point, { sec = 0.3, pitch = true } = {}) {
    const p = this.p;
    const eye = v(p.pos.x, p.eye, p.pos.z);
    const want = Math.atan2(-(point.x - eye.x), -(point.z - eye.z));
    const d = Math.hypot(point.x - eye.x, point.z - eye.z);
    const wantPitch = pitch ? Math.atan2(point.y - p.eye, Math.max(0.05, d)) : p.pitch;
    const steps = Math.max(2, Math.round((sec * 1000) / this.frameMs));
    let dy = ((want - p.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    for (let i = 0; i < steps; i++) {
      const k = dy / (steps - i);
      p.yaw += k;
      dy -= k;
      p.pitch += (wantPitch - p.pitch) * (1 / (steps - i));
      p.pitch = Math.max(-1.32, Math.min(1.15, p.pitch));
      await this.frames(1);
    }
  }

  // 候选点是否站得下（沿用控制器的碰撞口径）
  free(x, z, pad = 0.1, ignore = []) {
    const eye = this.p.eye;
    for (const col of this.p.colliders) {
      if (col.disabled) continue;
      if (ignore.length && ignore.includes(col.owner)) continue;
      const minY = col.y ?? 0;
      if (eye - minY < 0.3 && col.h !== undefined && col.h > 0 && col.stand !== false) continue;
      if (Math.abs(x - col.x) < col.hw + this.p.radius + pad && Math.abs(z - col.z) < col.hd + this.p.radius + pad) return false;
    }
    return x > ROOM.x0 + 0.28 && x < ROOM.x1 - 0.28 && z > ROOM.z0 + 0.3 && z < ROOM.z1 - 0.28;
  }

  // 真实走动：朝目标推进，前方被挡就沿切线绕，绕不过去就退回开阔处
  async walkTo(tx, tz, { sec = 14 } = {}) {
    const p = this.p;
    const t0 = performance.now();
    let turnSide = 0, avoidUntil = 0, lastD = p.pos.distanceTo(new THREE.Vector3(tx, p.pos.y, tz));
    let stall = 0, via = null;
    this.hold('KeyW', true);
    while (performance.now() - t0 < sec * 1000 && !this.over()) {
      let gx = tx, gz = tz;
      if (via && Math.hypot(via[0] - p.pos.x, via[1] - p.pos.z) < 0.24) via = null;
      if (via) { gx = via[0]; gz = via[1]; }
      const d = Math.hypot(gx - p.pos.x, gz - p.pos.z);
      if (!via && d < 0.2 && this.free(tx, tz, 0.02)) break;
      if (!via && d < 0.5 && stall > 40) break;
      let want = Math.atan2(-(gx - p.pos.x), -(gz - p.pos.z));
      if (performance.now() < avoidUntil) {
        // 绕行期间：沿侧向切线走
        want += turnSide * 0.95;
      } else {
        const fx = p.pos.x - Math.sin(p.yaw) * 0.42, fz = p.pos.z - Math.cos(p.yaw) * 0.42;
        if (!this.free(fx, fz)) {
          turnSide = turnSide || (this._flip = -(this._flip || 1));
          avoidUntil = performance.now() + 260;
        }
      }
      if (stall > 26 && !via) {
        // L 形绕行：先走成正交角上那个拐点
        const opts = [[tx, p.pos.z], [p.pos.x, tz]].filter(([x, z]) => this.free(x, z, 0.06));
        if (opts.length) { via = opts[0]; stall = 0; }
      }
      const err = ((want - p.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      p.yaw += THREE.MathUtils.clamp(err, -0.14, 0.14);
      await this.frames(1);
      if (lastD - d < 0.006) { if (++stall > 10) { turnSide = -(turnSide || this._flip || 1); avoidUntil = performance.now() + 420; stall = 0; } } else stall = 0;
      lastD = d;
    }
    this.hold('KeyW', false);
    await this.frames(4);
    return Math.hypot(tx - p.pos.x, tz - p.pos.z);
  }

  // 视觉中心（不是组原点）：杯子这类小件，瞄底部会擦着桌面过去
  worldOf(id) {
    const rec = this.game.pop.byId.get(id);
    if (!rec) return null;
    const grp = rec.item.group;
    if (!this._box) { this._box = new THREE.Box3(); this._ray = new THREE.Raycaster(); }
    try { this._box.setFromObject(grp); } catch (e) { return grp.getWorldPosition(new THREE.Vector3()); }
    if (!Number.isFinite(this._box.min.x)) return grp.getWorldPosition(new THREE.Vector3());
    return this._box.getCenter(new THREE.Vector3());
  }

  // 从这个眼睛位置看过去，第一个认领交互的是不是它
  sees(from, target, obj) {
    const dir = target.clone().sub(from);
    const dist = dir.length();
    dir.normalize();
    this._ray.set(from, dir);
    this._ray.far = dist - 0.02;
    const hits = this._ray.intersectObjects(this.game.interact.pickables, true);
    for (const h of hits) {
      let o = h.object;
      while (o && !o.userData.target) o = o.parent;
      if (!o || o.userData.target.type === 'none') continue;
      return o === obj;
    }
    return false;
  }

  // 分类箱站：2×2 挤在一起，逐个半径绕圈找站得下的那一侧
  boxStations(box) {
    const w = box.group.getWorldPosition(new THREE.Vector3());
    w.y += 0.16;
    if (!this._box) { this._box = new THREE.Box3(); this._ray = new THREE.Raycaster(); }
    const out = [];
    for (const rad of [0.62, 0.78, 0.95]) {
      for (let k = 0; k < 24; k++) {
        const ang = (k / 24) * Math.PI * 2 + 0.13;
        const x = w.x + Math.sin(ang) * rad, z = w.z + Math.cos(ang) * rad;
        if (!this.free(x, z, 0.06)) continue;
        out.push({ stand: v(x, 0, z), target: w, score: Math.hypot(x - this.p.pos.x, z - this.p.pos.z) + (rad - 0.62) * 2 });
      }
      if (out.length) break;
    }
    out.sort((a, b) => a.score - b.score);
    return out;
  }

  standPoint(id) { const list = this.standPoints(id); return list[0] || null; }

  // 站在物件前：一圈圈半径 + 24 个方向里找站得下、够得着、看得见的落点（按好坏排序，供逐个试）
  standPoints(id) {
    const w = this.worldOf(id);
    if (!w) {
      const box = (this.game.sorting?.boxes || []).find((b) => 'box-' + b.label === id);
      if (box) return this.boxStations(box);
      return [];
    }
    const item = this.game.pop.byId.get(id).item;
    const ignore = [];
    if (item.furniture && item.furniture.key) ignore.push(item.furniture.key);
    const cr = item.containerRef;
    if (cr) { const ow = cr.owner || cr.furniture; if (ow && ow.key) ignore.push(ow.key); }
    // 地上的东西得蹲下去才够得着，蹲着视线 0.98，够得着的水平半径反而更大
    // 站位判定用"站直的眼高"，否则上一件蹲过之后这一件的蹲下判定会被带歪
    const standEye = this._eyeStand || (this._eyeStand = Math.max(this.p.eye, 1.5));
    const crouch = standEye - w.y > 0.95;
    const eye = crouch ? 0.98 : standEye;
    const base = (item.def && item.def.stand) || 0.86;
    const best = [];
    // 先按严格口径（不忽略任何家具）找站位：这样 walkTo 才真走得进去，
    // 也不会站进家具体积里被同一家具上的小件挡住视线。找不到才放宽。
    for (const mode of [0, 1]) {
      for (const rad of [base, 0.58, 0.72, base * 1.25, 1.05]) {
        for (let k = 0; k < 24; k++) {
          const ang = (k / 24) * Math.PI * 2 + 0.13;
          const x = w.x + Math.sin(ang) * rad, z = w.z + Math.cos(ang) * rad;
          if (!this.free(x, z, 0.12, mode ? ignore : [])) continue;
          if (Math.hypot(rad, eye - w.y) > 1.58) continue;
          const dist = Math.hypot(x - this.p.pos.x, z - this.p.pos.z);
          best.push({ stand: v(x, 0, z), dist, rad, crouch, score: dist + Math.abs(rad - base) * 1.6 + mode * 3 });
        }
        if (best.length) break;
      }
      if (best.length) break;
    }
    if (!best.length) return [];
    best.sort((a, b) => a.score - b.score);
    const eyeV = v(0, eye, 0);
    const seen = [], blind = [];
    for (const cand of best.slice(0, 14)) {
      eyeV.x = cand.stand.x; eyeV.z = cand.stand.z;
      const one = { stand: cand.stand, target: w, item, crouch };
      (this.sees(eyeV, w, item.group) ? seen : blind).push(one);
    }
    return seen.concat(blind);
  }

  async faceItem(id, { sec = 0.25 } = {}) {
    const sp = this.standPoint(id);
    if (!sp) return false;
    await this.aimAt(sp.target, { sec });
    return true;
  }

  // 直线是否走得通
  lineClear(x0, z0, x1, z1, pad = 0.02) {
    for (let u = 0; u <= 1.0001; u += 0.1) {
      if (!this.free(x0 + (x1 - x0) * u, z0 + (z1 - z0) * u, pad)) return false;
    }
    return true;
  }

  get nav() {
    if (!this._nav) this._nav = new Nav({ player: this.p, cell: 0.12 });
    return this._nav;
  }

  // 栅格寻路：房间里的家具会把地面切成几块，只有 BFS 能保证「走得到」
  async travelTo(x, z, { sec = 12 } = {}) {
    const nav = this.nav;
    nav.build(this._navIgnore || []);
    const pts = nav.path([this.p.pos.x, this.p.pos.z], [x, z]);
    if (!pts || pts.length < 2) return this.walkTo(x, z, { sec });
    let prev = [this.p.pos.x, this.p.pos.z];
    for (const [px, pz] of pts.slice(1)) {
      if (this.over()) break;
      // 每一段的预算按段长给，转弯要花时间，均分会把人半路丢下
      const leg = Math.hypot(px - prev[0], pz - prev[1]);
      await this.walkTo(px, pz, { sec: Math.min(9, Math.max(2.2, leg / 0.8 + 1.6)) });
      prev = [px, pz];
      if (Math.hypot(px - this.p.pos.x, pz - this.p.pos.z) > 0.55) break;
    }
    return Math.hypot(x - this.p.pos.x, z - this.p.pos.z);
  }

  async approachItem(id, { sec = 12 } = {}) {
    const sp = this.standPoint(id);
    if (!sp) return false;
    this.hold('KeyC', !!sp.crouch);
    await this.frames(16);
    const cur = Math.hypot(sp.stand.x - this.p.pos.x, sp.stand.z - this.p.pos.z);
    if (cur > 0.34) await this.travelTo(sp.stand.x, sp.stand.z, { sec });
    await this.frames(14); // 等滑步与下蹲停住，否则瞄好的角度会飘
    return true;
  }

  // 闭环瞄准：边走边收，直到准星真的咬住目标
  async aimAtItem(id, { tries = 6 } = {}) {
    const want = this.game.pop.byId.get(id)?.item;
    for (let i = 0; i < tries && !this.over(); i++) {
      const w = this.worldOf(id);
      if (!w) return false;
      await this.aimAt(w, { sec: i ? 0.07 : 0.16 });
      await this.frames(i ? 3 : 6);
      const f = this.game.focus;
      if (f && (f.item === want || (want && f.furniture === want))) return true;
    }
    return false;
  }

  // 容器（抽屉/柜门/匣盖）：站到它正面朝房间的那一侧，直到准星认领它
  async focusContainer(c, { tries = 3 } = {}) {
    const node = c.front || c.panel || c.pivot || c.lid || (c.item && c.item.lid);
    if (!node) return false;
    if (!this._box) { this._box = new THREE.Box3(); this._ray = new THREE.Raycaster(); }
    this._box.setFromObject(node);
    const w = this._box.getCenter(new THREE.Vector3());
    const owner = c.owner || c.furniture || (c.item && c.item.furniture) || null;
    // 正面方向：家具朝向（局部 +Z 转 yaw），抽屉再按开合方向
    const yaw = owner && owner.yaw !== undefined ? owner.yaw : 0;
    const face = [Math.sin(yaw) * (c.kind === 'drawer' ? (c.dir || 1) : 1), Math.cos(yaw) * (c.kind === 'drawer' ? (c.dir || 1) : 1)];
    const standEye = this._eyeStand || (this._eyeStand = Math.max(this.p.eye, 1.5));
    const cands = [];
    // 低抽屉站直了斜距顶到 1.58 上限就没站位了，蹲下（视线 0.98）才够得着——真人就是这么开的
    for (const cr of [false, true]) {
      const eye = cr ? 0.98 : standEye;
      for (const rad of [0.52, 0.68, 0.86, 1.04]) {
        if (Math.hypot(rad, eye - w.y) > 1.58) continue;
        for (let s = -3; s <= 3; s++) {
          const ang = Math.atan2(face[0], face[1]) + s * 0.32;
          const x = w.x + Math.sin(ang) * rad, z = w.z + Math.cos(ang) * rad;
          let mode = -1;
          for (const m of [0, 1]) { if (this.free(x, z, 0.1, m && owner && owner.key ? [owner.key] : [])) { mode = m; break; } }
          if (mode < 0) continue;
          cands.push({ stand: v(x, 0, z), crouch: cr, score: Math.hypot(x - this.p.pos.x, z - this.p.pos.z) + Math.abs(s) * 0.25 + (rad - 0.52) * 1.4 + mode * 4 + (cr ? 2.4 : 0) });
        }
      }
    }
    cands.sort((a, b) => a.score - b.score);
    const trace = (this.lastContainerTries = []);
    for (const cd of cands.slice(0, 8)) {
      this._budget(9000);
      if (this.over()) break;
      // 没真站到位就别瞄：从房间另一头瞄一块三厘米厚的抽屉面板没有意义
      const arrived = await this.travelTo(cd.stand.x, cd.stand.z, { sec: 13 });
      if (arrived > 0.7) continue;
      this.hold('KeyC', !!cd.crouch);
      await this.frames(22);
      let closed = 0;
      // 抽屉面板只差几厘米，站姿稍有偏差准星就会咬到上下相邻那一格：
      // 在面板高度上小幅上下挪着瞄，再把挡道的同家具抽屉推回去
      const jys = [0, 0.05, -0.05, 0.09, -0.09];
      for (let i = 0; i < 5; i++) {
        const jy = jys[i];
        const pt = v(w.x, w.y + jy, w.z);
        await this.aimAt(pt, { sec: i ? 0.07 : 0.18 });
        await this.frames(i ? 3 : 6);
        let f = this.game.focus;
        const rec = (tag, fo) => trace.push({
          stand: [+cd.stand.x.toFixed(2), +cd.stand.z.toFixed(2)], crouch: !!cd.crouch, want: c.label, tag,
          aim: [+pt.x.toFixed(2), +pt.y.toFixed(2), +pt.z.toFixed(2)],
          got: fo && fo.container ? (fo.container === c ? 'THIS' : owner && owner.containers ? 'idx' + owner.containers.indexOf(fo.container) + (fo.container.open ? '-open' : '-shut') : 'other') : fo ? fo.type + ':' + (fo.item ? fo.item.id : '') : null,
          d: fo ? +Number(fo.distance || 0).toFixed(2) : null, ok: fo ? !!fo.ok : null,
        });
        rec('aim', f);
        if (f && (f.container === c || f.item === c)) { this.hold('KeyC', false); return true; }
        while (f && f.container && f.container !== c && f.container.owner === owner && closed < 4) {
          closed++;
          await this.tap('KeyE');
          await this.frames(44);
          await this.aimAt(pt, { sec: 0.12 });
          await this.frames(8);
          f = this.game.focus;
          rec('close' + closed, f);
          if (f && (f.container === c || f.item === c)) { this.hold('KeyC', false); return true; }
        }
      }
    }
    this.hold('KeyC', false);
    return false;
  }

  async openContainerBy(c) {
    if (c.open || c.pulled > 0.12 || c.swing > 0.12 || (c.locked && !c.unlocked && !this.game.flow.hasKey)) {
      if (c.open || c.pulled > 0.12 || c.swing > 0.12) return { ok: true, already: true };
    }
    // 盒子里的盒盖：先把柜门/抽屉拉开才看得见（只对遗物盒做，避免柜门互相递归）
    const carrier = c.isContainer ? (c.owner || c.furniture) : null;
    if (carrier && carrier.containers) {
      for (const d of carrier.containers) {
        if (d !== c && d.kind === 'door' && !d.open) await this.openContainerBy(d);
      }
    }
    if (!(await this.focusContainer(c))) return { ok: false, why: 'no-focus' };
    await this.tap('KeyE');
    await this.frames(46);
    this.hold('KeyC', false);
    return { ok: !!(c.open || c.pulled > 0.1 || c.swing > 0.1 || (c.lidTarget || 0) > 0) };
  }

  async packSpot(box) {
    this.hold('KeyC', true);
    await this.frames(18);
    for (const st of this.boxStations(box).slice(0, 5)) {
      this._budget(9000);
      if (this.over()) break;
      const arrived = await this.travelTo(st.stand.x, st.stand.z, { sec: 12 });
      if (arrived > 0.7) continue;
      await this.frames(18);
      for (let i = 0; i < 4; i++) {
        await this.aimAt(st.target, { sec: i ? 0.07 : 0.16 });
        await this.frames(i ? 3 : 6);
        const f = this.game.focus;
        if (f && f.box) { this.hold('KeyC', false); return f.box; }
      }
    }
    this.hold('KeyC', false);
    return null;
  }

  // 反复换站位，直到准星真的锁定目标
  async focusOn(id, { tries = 6, anyItem = false } = {}) {
    const want = this.game.pop.byId.get(id)?.item;
    const hit = () => {
      const f = this.game.focus;
      if (!f) return false;
      if (anyItem && f.type === 'item' && f.ok) return true;
      return f.item === want;
    };
    const list = this.standPoints(id);
    for (const cand of list.slice(0, tries)) {
      this._budget(9000);
      if (this.over()) break;
      const cur = Math.hypot(cand.stand.x - this.p.pos.x, cand.stand.z - this.p.pos.z);
      const arrived = cur > 0.34 ? await this.travelTo(cand.stand.x, cand.stand.z, { sec: 13 }) : 0;
      if (arrived > 0.7) continue;
      this.hold('KeyC', !!cand.crouch);
      await this.frames(18);
      for (let k = 0; k < 4 && !this.over(); k++) {
        await this.aimAt(cand.target, { sec: k ? 0.07 : 0.2 });
        await this.frames(k ? 3 : 6);
        if (hit()) return true;
      }
    }
    this.hold('KeyC', false);
    return hit();
  }

  // 单件时间预算是给"卡死"兜底的，不该让走位把后面的取物、装箱饿死
  // 换候选站位算一次有效推进，预算能续；但单件有硬顶，不让一件卡死的耗光整局
  _budget(sec = 16000) {
    if (!this.deadline) return;
    const now = performance.now();
    if (now <= this.deadline - 9000) return;
    const cap = this._itemStart ? this._itemStart + (this._cap || 90000) : Infinity;
    this.deadline = Math.min(now + sec, Math.max(cap, now + 1500));
  }

  async take(id, { inspectSec = 0 } = {}) {
    this._budget();
    if (!(await this.focusOn(id, { anyItem: true }))) return { ok: false, why: 'no-focus', id };
    await this.tap('KeyE');
    await this.frames(20);
    const held = this.game.carry.held;
    this.hold('KeyC', false);
    await this.frames(10);
    if (!held) return { ok: false, why: 'not-held', id };
    // 桌面上两件东西只差一厘米时，准星会先咬住旁边那件——那就先收它
    const got = held.item.id;
    if (inspectSec > 0) await this.inspect(inspectSec);
    return { ok: true, id: got, wanted: id, instead: got !== id };
  }

  // 在手里翻看：按住右键转视角 -> 物件自转；再 R 翻到背面
  async inspect(sec = 1.2, { flip = true } = {}) {
    const steps = Math.round((sec * 1000) / this.frameMs);
    this.hold('KeyR', false);
    this.input.buttons.add(2);
    for (let i = 0; i < steps; i++) {
      this.input.injectLook(9 * Math.sin(i / 9), 4 * Math.cos(i / 14));
      await this.frames(1);
    }
    this.input.buttons.delete(2);
    await this.frames(2);
    if (flip) { await this.tap('KeyR'); await this.frames(26); await this.tap('KeyR'); }
    await this.frames(10);
  }

  async pack(id, { boxIndex = 0, sec = 9 } = {}) {
    this._budget();
    const want = this.game.sorting.boxes[boxIndex] || this.game.sorting.boxes[0];
    if (!want) return { ok: false, why: 'no-box' };
    const spot = await this.packSpot(want);
    if (spot) { await this.tap('KeyE'); await this.frames(44); }
    const item = this.game.pop.byId.get(id).item;
    return { ok: item.packed, id, boxed: item.boxedIn, aimed: !!spot, focus: this.game.focus && this.game.focus.type };
  }

  async openContainer(id) {
    if (!(await this.focusOn(id, { anyItem: true }))) return { ok: false, why: 'no-focus', id };
    await this.tap('KeyE');
    await this.frames(40);
    return { ok: true, id };
  }

  // 大件要真的站到位、按住 E 才推得动：尾侧一排候选站位逐个试
  async dragFurniture(key, { sec = 40 } = {}) {
    const f = this.game.furniture[key];
    if (!f) return { ok: false, why: 'no-furniture', key };
    const d = f.spec.moveDir;
    const low = f.key === 'bed' || f.key === 'chair';
    const grip = (back = 0) => {
      const w = f.group.getWorldPosition(new THREE.Vector3());
      return v(w.x - d[0] * (f.spec.fw / 2 + 0.03 + back * 0), low ? 0.62 : 1.0, w.z - d[1] * (f.spec.fd / 2 + 0.03));
    };
    const g0 = grip();
    const cands = [];
    for (const back of [0.66, 0.86, 1.02]) {
      for (const side of [0, -0.34, 0.34]) {
        const x = g0.x - d[0] * back + (d[1] ? side : 0);
        const z = g0.z - d[1] * back + (d[0] ? side : 0);
        if (x < ROOM.x0 + 0.3 || x > ROOM.x1 - 0.3 || z < ROOM.z0 + 0.32 || z > ROOM.z1 - 0.3) continue;
        cands.push(v(x, 0, z));
      }
    }
    let grabbed = false, last = 'no-stand';
    for (const cd of cands) {
      this._budget(11000);
      if (this.over()) break;
      const cur = Math.hypot(cd.x - this.p.pos.x, cd.z - this.p.pos.z);
      const arrived = cur > 0.34 ? await this.travelTo(cd.x, cd.z, { sec: 13 }) : 0;
      if (arrived > 0.7) { last = 'walk-stuck'; continue; }
      this.hold('KeyC', false);
      await this.frames(16);
      // 桌面/椅背上摆着东西时准星会先咬住那件遗物——真人也是往侧板上伸手，
      // 所以从扶手高度往下试几个瞄点，而不是死盯同一个点
      const g1 = grip();
      const hMid = Math.max(0.34, Math.min(1.24, (f.spec.h || 0.8) * 0.56));
      const lat = [0, 0.17, -0.17];
      const aims = [];
      for (const hy of [hMid, hMid * 0.62, g1.y]) {
        for (const la of lat) aims.push(v(g1.x + (d[1] ? la : 0), hy, g1.z + (d[0] ? la : 0)));
      }
      for (const gp of aims) {
        await this.aimAt(gp, { sec: 0.14 });
        await this.frames(5);
        const fc = this.game.focus;
        if (fc && fc.type === 'furniture' && fc.furniture === f && fc.ok) { grabbed = true; break; }
        last = fc ? fc.type + ':' + (fc.why || (fc.ok ? 'wrong-target' : 'not-ok')) : 'no-focus';
      }
      if (grabbed) break;
    }
    if (!grabbed) return { ok: false, why: last, key };
    this.hold('KeyE', true);
    await this.frames(4);
    if (!this.game.mover.active) { this.hold('KeyE', false); return { ok: false, why: 'mover-not-started', key }; }
    const t0 = performance.now();
    while (performance.now() - t0 < sec * 1000 && this.game.mover.active && !this.over()) {
      await this.frames(1);
      await this.aimAt(grip(), { sec: 0.03 });
    }
    this.hold('KeyE', false);
    await this.frames(24);
    return { ok: f.moved >= (f.spec.moveMax || 0) - 0.02, key, moved: +f.moved.toFixed(2), recorded: this.game.flow.moved.has(f.key) };
  }

  // 开容器 + 把里面的东西先收走；返回给 playthrough 记账
  async openHost(item, { inspectHero = 1.3, inspectPlain = 0.45 } = {}) {
    const g = this.game, out = {};
    this._budget();
    if (item.isContainer) {
      // 还拿着钥匙才打得开的匣子，这一趟先放过去：硬试会把单件预算全烧在撬锁上
      if (item.locked && !item.unlocked && !g.flow.hasKey) { out.deferred = 'locked'; return out; }
      out.opened = (await this.openContainerBy(item)).ok;
      await this.frames(26);
      // 匣子里堆着好几件：大的压在上面，先拿走最大的才够得着下面的
      const kids = (item.contents || []).filter((c) => !c.packed)
        .sort((a, b) => (b.size[0] * b.size[1] * b.size[2]) - (a.size[0] * a.size[1] * a.size[2]));
      out.kids = [];
      for (const kid of kids) {
        this._budget();
        if (this.over()) break;
        const kt = await this.take(kid.id, { inspectSec: kid.def && kid.def.hero ? inspectHero : inspectPlain });
        const kp = kt.ok ? (await this.pack(kt.id, { boxIndex: g.packedCount() % g.sorting.boxes.length, sec: 14 })).ok : false;
        out.kids.push({ id: kid.id, took: kt.ok, packed: kp });
        if (!kt.ok && g.carry.held) { await this.tap('KeyF'); await this.frames(20); }
      }
      return out;
    }
    if (item.containerRef && !item.containerRef.open) {
      out.openHost = (await this.openContainerBy(item.containerRef)).ok;
      await this.frames(30);
      return out;
    }
    if (item.furniture && item.furniture.containers) {
      // 挂在衣柜里、摆在柜前的东西，柜门关着就看不见也拿不着
      const shut = item.furniture.containers.filter((c) => c.kind === 'door' && !c.open);
      if (shut.length) { out.openD = (await this.openContainerBy(shut[0])).ok; await this.frames(30); }
    }
    return out;
  }

  // 失败现场：宿主容器到底开没开、站位候选上准星咬着谁——没有这份数据只能靠猜
  diag(item) {
    const h = item.containerRef;
    const f = this.game.focus;
    return {
      host: h ? (h.label || h.id || h.kind) : null,
      hostState: h ? { open: !!h.open, pulled: +(h.pulled || 0).toFixed(2), swing: +(h.swing || 0).toFixed(2), locked: !!h.locked } : null,
      focus: f ? [f.type, f.container ? f.container.label || 'c' : '', f.item ? f.item.id : '', !!f.ok, +(f.distance || 0).toFixed(2)] : null,
      stand: [+this.p.pos.x.toFixed(2), +this.p.pos.z.toFixed(2)], eye: +this.p.eye.toFixed(2),
      tries: (this.lastContainerTries || []).slice(0, 14),
    };
  }

  // 三幕顺序：台面 → 抽屉柜门 → 挪大件；每件都拿起来看一眼再装箱
  async playthrough({ inspectHero = 1.3, inspectPlain = 0.45, perItemSec = 34 } = {}) {
    const out = [];
    const g = this.game;
    const order = g.items.slice().sort((a, b) => (a.phase - b.phase) || (a.year - b.year));
    for (const item of order) {
      if (item.packed) continue;
      this.deadline = performance.now() + perItemSec * 1000;
      this._itemStart = performance.now(); this._cap = perItemSec * 3000;
      const hero = !!item.def && !!item.def.hero;
      const rec = { id: item.id, name: item.name, phase: item.phase };
      // 容器先开盖、先清里面的东西，盒子本身才装得走
      Object.assign(rec, await this.openHost(item, { inspectHero, inspectPlain }));
      const took = await this.take(item.id, { inspectSec: hero ? inspectHero : inspectPlain });
      rec.took = took.ok; rec.got = took.id; rec.instead = !!took.instead;
      if (!rec.took && item.phase === 3) {
        // 大件挡路：先把它挪开
        for (const k of ['wardrobe', 'dresser', 'desk', 'bed', 'nightstand', 'shelf', 'sewing', 'chair']) {
          const f = g.furniture[k];
          if (f && !g.flow.moved.has(f.key) && f.spec.phase <= g.flow.phase) { rec.dragged = (await this.dragFurniture(f.key)).ok; break; }
        }
        rec.took = (await this.take(item.id, { inspectSec: 0.4 })).ok;
      }
      if (rec.took) {
        const pk = await this.pack(rec.got || item.id, { boxIndex: g.packedCount() % g.sorting.boxes.length, sec: perItemSec });
        rec.packed = pk.ok;
        if (rec.instead && pk.ok) { const back = await this.take(item.id, { inspectSec: 0.3 }); if (back.ok) rec.also = (await this.pack(back.id, { boxIndex: g.packedCount() % g.sorting.boxes.length })).ok; }
      }
      if (!rec.packed) rec.diag = this.diag(item);
      if (!rec.packed && g.carry.held) { await this.tap('KeyF'); await this.frames(30); rec.dropped = true; }
      out.push(rec);
    }
    // 第三幕先把能推的家具让开：床底、柜后、墙上的东西被外壳挡着，绕不过去
    this.deadline = 0; this._itemStart = 0; this._cap = 0;
    for (const k of ['wardrobe', 'desk', 'chair']) {
      const f = g.furniture[k];
      if (f && !g.flow.moved.has(f.key)) { g.flow.goto(3); out.push({ drag: k, ...(await this.dragFurniture(k, { sec: 34 })) }); }
    }
    // 剩下的补三轮：钥匙到手后木匣才打得开，盒里的东西要等盒盖开了才够得着
    for (let pass = 0; pass < 3; pass++) {
      const left = g.items.filter((i) => !i.packed);
      if (!left.length) break;
      let before = g.packedCount();
      for (const item of left) {
        this.deadline = performance.now() + perItemSec * 1000;
        this._itemStart = performance.now(); this._cap = perItemSec * 3000;
        const r = { id: item.id, retry: pass + 1 };
        Object.assign(r, await this.openHost(item, { inspectHero: 1.3, inspectPlain: 0.3 }));
        const tk = await this.take(item.id, { inspectSec: 0.3 });
        r.took = tk.ok; r.got = tk.id;
        if (r.took) r.packed = (await this.pack(r.got, { boxIndex: g.packedCount() % g.sorting.boxes.length })).ok;
        if (!r.packed) r.diag = this.diag(item);
        if (!r.packed && g.carry.held) { await this.tap('KeyF'); await this.frames(24); }
        out.push(r);
      }
      if (g.packedCount() === before) break;
    }
    // 大件全部让开，墙上的痕迹才看得见
    this.deadline = 0; this._itemStart = 0; this._cap = 0;
    for (const k of ['wardrobe', 'desk', 'chair']) {
      const f = g.furniture[k];
      if (f && !g.flow.moved.has(f.key)) { g.flow.goto(3); out.push({ drag: k, ...(await this.dragFurniture(f.key)) }); }
    }
    return out;
  }

  // 收尾：拉灯绳、带上门
  async finale({ sec = 60 } = {}) {
    const g = this.game, out = {};
    const pull = g.room.lamp && g.room.lamp.pull;
    if (pull) {
      const bb = new THREE.Box3().setFromObject(pull);
      const w = bb.getCenter(new THREE.Vector3());
      const cands = [];
      for (const rad of [0.62, 0.8, 1.0]) for (let k = 0; k < 24; k++) {
        const ang = (k / 24) * Math.PI * 2;
        const x = w.x + Math.sin(ang) * rad, z = w.z + Math.cos(ang) * rad;
        if (this.free(x, z, 0.1)) cands.push([x, z, Math.hypot(x - this.p.pos.x, z - this.p.pos.z) + rad]);
      }
      cands.sort((a, b) => a[2] - b[2]);
      // 灯绳只有半指粗，站着的眼高又常把地上那堆纸箱咬进准星，
      // 所以一圈站位配三个高度试，落空就换下一圈，别在一处死盯
      for (const [x, z] of cands.slice(0, 8)) {
        if (g.flow.lampOff) break;
        await this.travelTo(x, z, { sec: 10 });
        await this.frames(12);
        for (const hy of [w.y, w.y + 0.16, w.y - 0.18]) {
          await this.aimAt(v(w.x, hy, w.z), { sec: 0.24 });
          await this.frames(7);
          const f = g.focus;
          if (f && f.type === 'lamp' && f.ok) { await this.tap('KeyE'); await this.frames(50); break; }
        }
      }
      out.lampOff = g.flow.lampOff;
    }
    const panel = g.room.door.panel;
    const bb = new THREE.Box3().setFromObject(panel);
    const w = bb.getCenter(new THREE.Vector3());
    for (const [x, z] of [[w.x, w.z + 1.0], [w.x, w.z + 0.75], [w.x + 0.5, w.z + 0.9]]) {
      await this.travelTo(x, Math.min(z, ROOM.z1 - 0.32), { sec: 10 });
      await this.frames(12);
      for (let i = 0; i < 3; i++) {
        await this.aimAt(v(w.x, 1.05, w.z), { sec: i ? 0.08 : 0.26 });
        await this.frames(6);
        if (g.focus && g.focus.type === 'roomDoor') { await this.tap('KeyE'); break; }
      }
      if (g.flow.ending) break;
    }
    out.ending = !!g.flow.ending;
    const t0 = performance.now();
    while (performance.now() - t0 < sec * 1000 && !g.flow.finished) await this.frames(1);
    out.finished = g.flow.finished;
    out.packed = g.packedCount();
    return out;
  }

  // 核心体验片段：80 秒左右，进门→翻看→开箱→取布老虎→装箱→挪衣柜→关灯带门
  async showcase() {
    const g = this.game, out = { beats: [] };
    const beat = async (name, fn, ms = 0) => {
      const t0 = performance.now();
      const r = await fn();
      out.beats.push({ name, ms: Math.round(performance.now() - t0), ok: r !== false, r: typeof r === 'object' ? r : undefined });
      if (ms) await this.wait(ms / 1000);
      return r;
    };
    await beat('环视', async () => {
      await this.aimAt(v(0.62, 1.2, 1.99), { sec: 0.9 });
      await this.wait(0.7);
      for (let i = 0; i < 40; i++) { this.input.injectLook(11, 0); await this.frames(1); }
      await this.wait(0.5);
      return true;
    });
    await beat('搪瓷缸', async () => {
      const ok = await this.take('mug-award', { inspectSec: 1.6 });
      if (!ok.ok) return false;
      await this.wait(0.5);
      return (await this.pack('mug-award', { boxIndex: 0 })).ok;
    });
    await beat('收音机', async () => {
      const ok = await this.take('radio', { inspectSec: 0.7 });
      if (!ok.ok) return false;
      return (await this.pack('radio', { boxIndex: 2 })).ok;
    });
    g.flow.goto(2);
    await beat('开衣柜门', async () => await this.openContainerBy(g.furniture.wardrobe.containers[0]));
    await beat('抽屉里的钥匙', async () => {
      const key = g.pop.byId.get('key-brass').item;
      if (key.containerRef) await this.openContainerBy(key.containerRef);
      const ok = await this.take('key-brass', { inspectSec: 0.8 });
      if (!ok.ok) return false;
      await this.pack('key-brass', { boxIndex: 0 });
      return true;
    });
    await beat('上锁的木匣', async () => await this.openContainerBy(g.pop.byId.get('wooden-box').item));
    await beat('V2Fun 布老虎', async () => {
      const ok = await this.take('cloth-tiger', { inspectSec: 2.4 });
      if (!ok.ok) return false;
      await this.wait(0.8);
      const packed = await this.pack('cloth-tiger', { boxIndex: 0 });
      out.tiger = { tris: g.pop.byId.get('cloth-tiger').item.tris || null };
      return packed.ok;
    }, 400);
    g.flow.goto(3);
    await beat('推开衣柜', async () => await this.dragFurniture('wardrobe', { sec: 30 }));
    await beat('身高线', async () => {
      const w = g.pop.chart.getWorldPosition(new THREE.Vector3());
      await this.travelTo(w.x + 0.95, w.z + 0.1, { sec: 8 });
      await this.aimAt(v(w.x + 0.05, 1.05, w.z), { sec: 0.5 });
      await this.wait(2.0);
      return true;
    });
    // 单条只收 5 件，flow.canLeave 还是 false，灯绳和门都会被「活还没干完」挡下——
    // 硬凑结局只能改状态假装通关。所以这条停在门口回望变空的房间，真结局见完整通关录像。
    await beat('空出来的房间', async () => {
      await this.travelTo(1.05, 1.5, { sec: 9 });
      for (const [p, hold] of [[[ -0.38, 0.36, 0.42], 1.1], [[-0.9, 0.9, -2.2], 1.1], [[0, 1.15, 0], 1.4]]) {
        await this.aimAt(v(p[0], p[1], p[2]), { sec: 0.7 });
        await this.wait(hold);
      }
      return true;
    });
    out.packed = g.packedCount();
    out.finished = g.flow.finished;
    return out;
  }
}
