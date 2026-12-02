import * as THREE from 'three';

const REACH = 1.62; // 站着够低处的抽屉要弯一点腰，3D 距离给到 1.6
// 手上拿着东西时，往地上的箱子/拉开的抽屉里放，不必贴到 1.4 米以内
const REACH_DROP = 2.0;
const DROP_TYPES = new Set(['sort', 'drawer', 'cabinet', 'lid']);
const _center = new THREE.Vector2(0, 0);

// 准星对准什么、能做什么、为什么不能。所有可交互物体都靠 userData.target 认领。
export class Interact {
  constructor({ camera, player, scene, carry, sorting, furniture, room, flow, audio, narrative }) {
    this.camera = camera; this.player = player; this.scene = scene;
    this.carry = carry; this.sorting = sorting; this.furniture = furniture;
    this.room = room; this.flow = flow; this.audio = audio; this.narrative = narrative;
    this.ray = new THREE.Raycaster();
    this.ray.far = REACH_DROP + 0.2;
    this.pickables = [];
    this.focus = null;
    this.hintKey = '';
  }

  register(object, target) {
    object.userData.target = target;
    if (!this.pickables.includes(object)) this.pickables.push(object);
    return object;
  }

  update() {
    const flow = this.flow;
    this.ray.setFromCamera(_center, this.camera);
    const hits = this.ray.intersectObjects(this.pickables, true);
    let found = null, foundH = null;
    for (const h of hits) {
      let o = h.object;
      while (o && !o.userData.target) o = o.parent;
      if (!o || o.userData.target.type === 'none') continue;
      const lim = this.carry.held && (DROP_TYPES.has(o.userData.target.type) || (o.userData.target.type === 'item' && o.userData.target.item && o.userData.target.item.isContainer)) ? REACH_DROP : REACH;
      if (h.distance > lim) continue;
      const td = o.userData.target;
      if (td.type === 'item' && (td.item.state === 'held' || td.item.state === 'boxed' || td.item.state === 'packed')) continue; // 已经收进箱子的不再抢准星
      // 盖着的盒子里面的东西不该被准星穿透抢走，先开盖
      if (td.type === 'item' && td.item.containerRef && !td.item.containerRef.open && td.item.state === 'home') continue;
      found = o.userData.target;
      found.distance = h.distance;
      found.point = h.point; foundH = h;
      break;
    }
    // 准星落在外壳上时往里让一层：家具外壳 → 开口的容器 → 容器里那件东西
    if (found && !this.carry.held) {
      const hostOpen = (it) => { for (let h = it.containerRef; h; h = h.containerRef) if (!h.open) return false; return true; };
      for (let guard = 0; guard < 3; guard++) {
        const base = found, baseH = foundH;
        const baseItem = base.item || null;
        // 外壳可以是遗物盒（item / lid），也可以是家具上拉开的抽屉、柜门
        const baseBox = base.container || (baseItem && baseItem.isContainer ? baseItem : null);
        const maxDelta = base.type === 'furniture' ? 1.05 : baseBox ? 0.62 : 0.34;
        let pick = null, pickH = null;
        for (const h of hits) {
          if (h.distance - base.distance > maxDelta) break;
          if (h.distance <= base.distance || h === baseH) continue;
          let o = h.object; while (o && !o.userData.target) o = o.parent;
          const t2 = o && o.userData.target;
          if (!t2 || t2.type !== 'item' || !t2.item || t2.item === baseItem || t2.item.state !== 'home') continue;
          // 里面还有没收走的东西时，掀开的匣身不该盖过匣子里那件（关盖去点盖子）
          if (t2.item.isContainer && t2.item.open && (t2.item.contents || []).some((c) => !c.packed && c.state === 'home')) continue;
          if (!hostOpen(t2.item)) continue;
          if (baseBox) {
            if (!baseBox.open) continue;
            // 家具容器外壳：拉开的抽屉挡在柜格前，柜格里的匣子照样够得着
            // 遗物盒的 kind 是资产名，家具容器才有 drawer/door；别拿 kind 当真凭据
            const ok2 = (baseBox.kind === 'drawer' || baseBox.kind === 'door')
              ? t2.item.furniture && baseBox.owner === t2.item.furniture
              : t2.item.containerRef === baseBox;
            if (!ok2) continue;
          }
          else if (base.type === 'furniture') {
            if (t2.item.furniture !== base.furniture) continue;
            // 推得动的家具要让"搬开它"优先，只有实心家具才伸手进去拿里面的东西
            if (base.furniture.spec && base.furniture.spec.moveMax > 0) continue;
          }
          else continue;
          pick = t2; pickH = h;
          break;
        }
        if (!pick) break;
        found = pick; foundH = pickH;
        found.distance = pickH.distance; found.point = pickH.point;
      }
    }
    this.focus = found ? this.describe(found) : null;
    if (this.carry.held && this.focus && this.focus.type === 'drop') this.focus = null;
    return this.focus;
  }

  describe(t) {
    const phase = this.flow.phase;
    if (this.carry.held) {
      if (t.type === 'sort') return { ...t, verb: `放进「${t.box.label}」`, ok: true };
      if ((t.type === 'drawer' || t.type === 'cabinet' || t.type === 'lid') && t.container && t.container.open) {
        return { ...t, verb: '放进去', ok: true };
      }
      if (t.type === 'item' && t.item.isContainer && t.item.open) return { ...t, verb: '放进去', ok: true };
      return { type: 'drop', verb: '按 F 放下', ok: false, target: t };
    }
    if (t.type === 'item') {
      const it = t.item;
      if (it.state === 'boxed' || it.state === 'packed') return null;
      if (it.phase > phase) return { ...t, verb: `${it.name}`, ok: false, why: '先把手面上的东西收进箱子' };
      if (it.isContainer) {
        if (it.locked && !it.unlocked && !this.flow.hasKey) return { ...t, verb: '上锁的木匣', ok: false, why: '锁着，得先找到钥匙' };
        // 对着关着的盒子按 E 就是掀盖，不用去瞄那几毫米厚的匣盖
        if (!it.open) return { ...t, verb: `掀开${it.name}`, ok: true };
        if ((it.contents || []).some((c) => !c.packed)) return { ...t, verb: `${it.name}`, ok: false, why: '里面的东西还没拿出来' };
      }
      return { ...t, verb: `拿起 ${it.name}`, ok: true };
    }
    if (t.type === 'drawer') {
      if (phase < 2) return { ...t, verb: `${t.container.label}`, ok: false, why: '台面清干净之前，抽屉先不动' };
      return { ...t, verb: t.container.open ? '推进去' : '拉开', ok: true };
    }
    if (t.type === 'cabinet') {
      if (phase < 2) return { ...t, verb: '衣柜', ok: false, why: '台面清干净之前，柜门先不动' };
      const anyOpen = t.furniture.containers.some((c) => c.kind === 'door' && c.open);
      return { ...t, verb: anyOpen ? '关上柜门' : '打开柜门', ok: true };
    }
    if (t.type === 'lid') {
      const it = t.item;
      if (it.locked && !it.unlocked) {
        return { ...t, verb: '上锁的木匣', ok: false, why: this.flow.hasKey ? '钥匙就在手上' : '锁着，得先找到钥匙' };
      }
      return { ...t, verb: it.open ? '合上匣盖' : '掀开匣盖', ok: true };
    }
    if (t.type === 'furniture') {
      const f = t.furniture;
      if (phase < 3) return { ...t, verb: `搬动 ${FURN_NAME[f.key]}`, ok: false, why: '东西搬空了，才腾得开手' };
      if (!(f.spec.moveMax > 0)) return { ...t, verb: `${FURN_NAME[f.key]}`, ok: false, why: '实心的，一个人推不动' };
      if (f.moved >= f.spec.moveMax) return { ...t, verb: `${FURN_NAME[f.key]}已经让开了`, ok: false };
      return { ...t, verb: `按住 E 搬开${FURN_NAME[f.key]}`, ok: true, hold: true };
    }
    if (t.type === 'roomDoor') {
      if (this.flow.finished) return null;
      if (!this.flow.canLeave) return { ...t, verb: '门', ok: false, why: `还有 ${this.flow.remaining} 件没归置` };
      return { ...t, verb: this.room.door.open ? '掩上门' : '拉开门', ok: true };
    }
    if (t.type === 'lamp') {
      if (!this.flow.canLeave) return { ...t, verb: '拉绳', ok: false, why: '活还没干完' };
      return { ...t, verb: this.flow.lampOff ? '拉起灯绳' : '关灯', ok: true };
    }
    return null;
  }

  // 掀盖 / 合盖：木匣和饼干盒共用一条路径
  openLid(it) {
    if (it.locked && !it.unlocked) {
      if (!this.flow.hasKey) { this.narrative?.deny('锁着，得先找到钥匙'); return true; }
      it.unlocked = true;
      this.audio.play('key_insert'); this.audio.play('lock_open', { delay: 0.35 });
      this.flow.keyUsed();
    }
    it.open = !it.open;
    it.lidTarget = it.open ? 1.15 : 0;
    this.audio.play(it.open ? 'wood_knock' : 'drawer_close');
    this.flow.opened(it);
    return true;
  }

  // 返回 true 表示这一按被消费掉了
  press() {
    const f = this.focus;
    if (!f) return false;
    if (!f.ok) {
      if (f.why) { this.audio.play('ui_tick', { gain: 0.5 }); this.narrative?.deny(f.why); }
      return !!f.why;
    }
    if (f.type === 'item' && f.item.isContainer && !f.item.open) return this.openLid(f.item);
    if (f.type === 'item') return this.carry.beginPick(f.item);
    if (this.carry.held && (f.type === 'sort' || (f.container && f.container.open) || (f.item && f.item.open))) {
      return this.carry.dropInto(f.box || f.container || f.item, f.type === 'sort' ? 'sort' : 'store');
    }
    if (f.type === 'drawer') {
      const c = f.container;
      c.target = c.open ? 0 : 1;
      this.audio.play(c.open ? 'drawer_close' : 'drawer_open');
      if (!c.open) this.flow.opened(c);
      return true;
    }
    if (f.type === 'cabinet') {
      const doors = f.furniture.containers.filter((c) => c.kind === 'door');
      const anyOpen = doors.some((d) => d.open);
      for (const d of doors) { d.target = anyOpen ? 0 : 1; }
      this.audio.play(anyOpen ? 'door_close' : 'door_open');
      if (!anyOpen) this.flow.opened(f.furniture.containers[0]);
      return true;
    }
    if (f.type === 'lid') return this.openLid(f.item);
    if (f.type === 'roomDoor') {
      this.room.door.swing();
      this.audio.play('door_open');
      return true;
    }
    if (f.type === 'lamp') {
      this.flow.toggleLamp();
      return true;
    }
    return false;
  }
}

export const FURN_NAME = {
  wardrobe: '衣柜', dresser: '五斗橱', desk: '写字台', chair: '椅子',
  bed: '床', nightstand: '床头柜', shelf: '书架', sewing: '缝纫机',
};
