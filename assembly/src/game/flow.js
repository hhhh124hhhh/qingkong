import * as THREE from 'three';
import { BEATS } from '../world/layout.js';

const PHASE_TITLE = [
  { t: '台面', s: '先把看得见的东西收进箱子' },
  { t: '抽屉与柜门', s: '拉开来，里面的东西更旧' },
  { t: '大件', s: '把柜子床挪开——房间还有话要说' },
];

export class Flow {
  constructor({ items, chart, sorting, narrative, hud, audio, stage, room, player, carry, interact }) {
    this.items = items; this.sorting = sorting; this.narrative = narrative;
    this.hud = hud; this.audio = audio; this.stage = stage; this.room = room;
    this.player = player; this.carry = carry; this.interact = interact;
    this.total = items.filter((i) => i.state !== 'n/a').length;
    this.packed = 0;
    this.phase = 1;
    this.lampOn = true; this.lampOff = false;
    this.canLeave = false; this.finished = false; this.ending = 0;
    this.hasKey = false;
    this.openedCount = 0;
    this.chart = chart;
    this.startAt = performance.now();
    this.moved = new Set();
    this.lampLevel = 1;
    items.forEach((i) => { if (i.id === 'key-brass') i.keyItem = true; });
  }

  grabbed(item) {
    if (item.keyItem && !this.hasKey) {
      this.hasKey = true;
      this.hud.caption('一把很旧的黄铜钥匙，还拴着一截红绳。', 3.4, 'detail');
    }
  }

  opened() { this.openedCount++; }

  keyUsed() { this.hud.caption('锁开了。匣子里是几样不舍得分开的东西。', 3.6, 'detail'); }

  placed(item, kind) {
    if (kind !== 'sort') return;
    item.packed = true;
    item.state = 'boxed';
    this.packed = this.items.filter((i) => i.packed).length;
    this.hud.setCounter(this.packed, this.total);
    const ratio = this.packed / this.total;
    this.stage.setPhase(Math.min(1, 0.06 + ratio * 0.98));
    this.audio.setProgress(ratio);
    this.checkPhase();
    if (this.packed === this.total) this.readyToLeave();
    if (this.packed % 6 === 0) this.audio.play('breath', { gain: 0.4 });
  }

  checkPhase() {
    const left = (p) => this.items.filter((i) => i.phase === p && !i.packed).length;
    if (this.phase === 1 && left(1) === 0) this.goto(2);
    else if (this.phase === 2 && left(2) === 0) this.goto(3);
  }

  goto(p) {
    if (p <= this.phase) return;
    this.phase = p;
    const info = PHASE_TITLE[p - 1];
    this.hud.phase(info.t, info.s);
    this.audio.play('journal');
    if (p === 3) this.audio.play('clock_chime_far');
  }

  readyToLeave() {
    if (this.canLeave) return;
    this.canLeave = true;
    this.hud.phase('收工', '关灯，把门带上');
    this.audio.play('discover');
    this.hud.caption('都装好了。灯还亮着。', 4.2, 'memory');
    for (const b of BEATS) {
      if (!this.narrative.fired.has(b.id)) this.narrative.fire(b, null);
    }
  }

  furnitureMoved(f) {
    if (this.moved.has(f.key)) return;
    this.moved.add(f.key);
    if (f.key === 'wardrobe' && this.chart) {
      this.chart.visible = true;
      this.chartFade = { el: this.chart, t: 0 };
    }
  }

  toggleLamp() {
    this.lampOff = !this.lampOff;
    this.lampOn = !this.lampOff;
    this.audio.play('lamp_switch');
    if (this.lampOff) {
      this.audio.play('door_latch', { gain: 0.4 });
      this.hud.caption('屋里只剩窗外的天光。', 3.2, 'memory');
    }
  }

  leave() {
    if (this.finished || this.ending) return;
    this.ending = 0.001;
    this.player.locked = true;
    this.carry.held && this.carry.putDown();
    this.room.door.setOpen(false);
    this.audio.play('door_shut_end');
    this.audio.duck(1.6);
    this.hud.fade(1, 2.4);
  }

  update(dt) {
    if (this.chartFade) {
      const c = this.chartFade.el;
      this.chartFade.t += dt / 1.6;
      c.material.opacity = Math.min(0.92, this.chartFade.t);
      if (this.chartFade.t >= 1) this.chartFade = null;
    }
    if (!this.lampFadeGuard) {
      const want = this.lampOn ? 1 : 0;
      this.lampLevel += (want - this.lampLevel) * Math.min(1, dt * (this.lampOff ? 1.6 : 6));
      this.room.lamp.set?.(this.lampLevel);
    }
    if (this.ending) {
      this.ending += dt;
      if (this.ending > 2.9 && !this.finished) {
        this.finished = true;
        const mins = Math.round((performance.now() - this.startAt) / 60000);
        this.hud.end({
          packed: this.packed, total: this.total,
          memories: this.narrative.entries.length, minutes: mins,
          person: this.narrative.person(),
        });
      }
    }
    return this;
  }
}
