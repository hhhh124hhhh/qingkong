import * as THREE from 'three';
import { Stage } from './core/renderer.js';
import { Input } from './core/input.js';
import { Foley } from './core/audio.js';
import { Player } from './player/controller.js';
import { Hands } from './player/hands.js';
import { buildRoom } from './world/room.js';
import { buildFurniture } from './world/furniture.js';
import { populate } from './world/populate.js';
import { loadClothTiger, loadV2FunItem } from './world/items.js';
import { ROOM, SPAWN, FURNITURE_BOX } from './world/spec.js';
import { buildSorting } from './game/sorting.js';
import { Interact, FURN_NAME } from './game/interact.js';
import { Carry } from './game/carry.js';
import { Mover } from './game/move.js';
import { Narrative } from './game/narrative.js';
import { Flow } from './game/flow.js';
import { Hud } from './game/hud.js';
import { Autopilot } from './game/autopilot.js';

const MODEL_URL = new URL('models/cloth-tiger.glb', document.baseURI).href;

// 参赛版 V2Fun 深度化：把程序化占位件换成 AI 网格。
// 每项 = [遗物 id, 模型文件, 目标最长边(米), 交互参数]
// 程序化物件的 group 原点在底部，AI 网格原点是几何中心，所以默认抬高半个高度；
// yOffset:'center' 表示该件原本就是中心对齐，不需要补偿。
const V2FUN_SWAPS = [
  ['radio', 'models/radio-1972.glb', 0.42, { grip: { type: 'palm', offset: [0, -0.02, 0] }, mass: 2.2, materialCue: 'wood_knock' }],
  ['shoes-his', 'models/shoes-his-2011.glb', 0.27, { grip: { type: 'two', offset: [0, -0.02, 0] }, mass: 0.5, materialCue: 'leather' }],
  // 钥匙：AI 输出长边在 Y 轴，原程序化在 X 轴，需绕 Z 转 -90°；且原实现就是中心对齐
  ['key-brass', 'models/key-brass-1975.glb', 0.06, {
    grip: { type: 'pinch', offset: [0, -0.004, 0] }, mass: 0.03,
    yOffset: 'center', rotate: [0, 0, -Math.PI / 2],
  }],
  // 挂钟：AI 输出是平躺的（宽 1.74 在 X、长 1.8 在 Z、厚 0.86 在 Y），
  // 要立起来贴墙 → 绕 X 转 -90°，把 Z（钟高）转成 Y，厚度留在 Z 轴
  ['wall-clock', 'models/wall-clock-1989.glb', 0.46, {
    grip: { type: 'palm', offset: [0, -0.02, 0] }, mass: 1.2,
    rotate: [-Math.PI / 2, 0, 0],
  }],
  // 老花镜：AI 输出镜腿朝上竖着（长边在 Y），要平放在写字台上 → 绕 X 转 90°
  ['glasses-read', 'models/glasses-read-1996.glb', 0.14, {
    grip: { type: 'palm', offset: [0, -0.01, 0] }, mass: 0.03,
    rotate: [Math.PI / 2, 0, 0],
  }],
  // 手表：AI 输出是表带平铺的长条，正好平放在床头柜抽屉里
  ['watch-his', 'models/watch-his-2011.glb', 0.22, {
    grip: { type: 'palm', offset: [0, -0.01, 0] }, mass: 0.05,
    rotate: [0, 0, 0],
  }],
  // 搪瓷缸：AI 输出高 1.8（Y 轴），杯身比例正常，直立即可
  ['mug-award', 'models/mug-award-1978.glb', 0.095, {
    grip: { type: 'palm', offset: [0, -0.01, 0] }, mass: 0.3,
  }],
  // 煤油灯：AI 输出高 1.8（Y 轴），灯罩/油壶/底座都直立
  ['lamp-oil', 'models/lamp-oil-1955.glb', 0.32, {
    grip: { type: 'palm', offset: [0, -0.03, 0] }, mass: 0.6,
  }],
  // 旧皮箱：AI 比例偏方（1.8:1.33:1.44），缩到 0.55 让它在衣柜顶上不突兀
  ['suitcase', 'models/suitcase-1972.glb', 0.55, {
    grip: { type: 'two', offset: [0, -0.03, 0] }, mass: 3.0,
  }],
  // 奖章：AI 输出是绶带垂下 1.8、章体直径 0.57，按绶带总长缩到 0.15
  ['medal', 'models/medal-1983.glb', 0.15, {
    grip: { type: 'pinch', offset: [0, -0.01, 0] }, mass: 0.08,
  }],
  // 他的衬衫：是挂在衣柜横杆上的（不是平放），AI 输出长边在 X，需绕 Z 转 90° 让它竖挂
  ['shirt-his', 'models/shirt-his-2003.glb', 0.62, {
    grip: { type: 'two', offset: [0, -0.03, 0] }, mass: 0.4,
    rotate: [0, 0, Math.PI / 2],
  }],
  // 顶针：AI 输出带离群顶点（bbox 1.8³），必须用鲁棒包围盒，否则主体会被压成米粒
  ['thimble', 'models/thimble-1965.glb', 0.022, {
    grip: { type: 'pinch', offset: [0, -0.006, 0] }, mass: 0.02,
    robustBox: true,
  }],
];
// 木匣（wooden-box）不参与 AI 化：它是有开合动画的容器（lid 独立枢轴 + 锁扣 + 内容锚点），
// AI 网格一体成型、盖子无法分离，替换会断掉 b-box 节拍与取布老虎的流程。

export class Game {
  constructor(canvas) {
    this.canvas = canvas;
    this.hud = new Hud();
    this.stage = new Stage(canvas);
    this.input = new Input(canvas);
    this.input.enabled = false;
    this.audio = new Foley();
    this.clock = new THREE.Clock();
    this.running = false;
    this.t = 0;
    this._prevVel = new THREE.Vector3();
    this._accel = 0;
    this._strafe = 0;
    this.tigerReady = false;
  }

  async init() {
    const scene = this.stage.scene;
    this.scene = scene;
    this.room = buildRoom(this.stage, { onDoorSwing: (dir) => this.audio.play(dir > 0 ? 'door_open' : 'door_close', { gain: 0.6 }) });
    scene.add(this.room.group);
    this.furniture = buildFurniture(this.stage, scene, Object.keys(FURNITURE_BOX));

    // 缝纫机上真的摆一台机器模型
    this.pop = populate({ scene, room: this.room, furniture: this.furniture, itemRoot: scene, loaders: {} });
    this.items = this.pop.list;

    this.sorting = buildSorting({ scene });
    const colliders = this.room.colliders.concat(
      Object.values(this.furniture).map((f) => f.collider),
      this.sorting.colliders,
    );

    this.player = new Player(this.stage.camera, this.input, {
      onStep: (side, speed) => this.audio.play(this.player.groundKind() === 'rug' ? 'step_soft' : 'step_wood', { gain: 0.35 + Math.min(0.4, speed / 5) }),
    });
    this.player.spawn(SPAWN.x, SPAWN.z, SPAWN.yaw);
    this.player.setColliders(colliders);
    this.hands = new Hands(this.stage.camera);
    this.hands.rest();

    this.narrative = new Narrative({ hud: this.hud, audio: this.audio, scene });
    this.carry = new Carry({
      hands: this.hands, camera: this.stage.camera, scene, audio: this.audio,
      hooks: {
        grabbed: (item) => { this.flow.grabbed(item); this.narrative.mark(item); },
        examining: (item) => { this.narrative.mark(item); this.narrative.reveal(item); },
        placed: (item, kind) => this.flow.placed(item, kind),
      },
    });
    this.flow = new Flow({
      items: this.items, chart: this.pop.chart, sorting: this.sorting, narrative: this.narrative,
      hud: this.hud, audio: this.audio, stage: this.stage, room: this.room, player: this.player,
      carry: this.carry, interact: null,
    });
    this.interact = new Interact({ camera: this.stage.camera, player: this.player, scene, carry: this.carry, sorting: this.sorting, furniture: this.furniture, room: this.room, flow: this.flow, audio: this.audio, narrative: this.narrative });
    this.flow.interact = this.interact;
    this.mover = new Mover({ player: this.player, hands: this.hands, audio: this.audio, flow: this.flow, scene, narrative: this.narrative });
    this.narrative.onBeat = () => this.setCounter();

    this.registerTargets();

    // V2Fun 生成的布老虎：真正参与游戏，锁在木匣里，是最后一件被拿起来的遗物
    loadClothTiger(MODEL_URL).then((rec) => {
      this.tigerRec = rec;
      this.tigerReady = true;
      const slot = this.pop.byId.get('cloth-tiger');
      const box = this.pop.byId.get('wooden-box');
      if (slot && box) {
        const item = slot.item;
        const g = rec.group;
        g.name = 'item:cloth-tiger';
        item.group.parent.remove(item.group);
        item.group = g;
        g.userData.target = { type: 'item', item };
        item.size = rec.size;
        item.half = [rec.size[0] / 2, rec.size[1] / 2, rec.size[2] / 2];
        item.mass = rec.mass;
        item.grip = { type: 'palm', offset: [0, 0, 0] };
        item.materialCue = 'cloth_rustle';
        const anchor = box.item.anchor || box.item.group;
        anchor.add(g);
        g.position.set(-0.05, 0.035, 0.01);
        g.rotation.set(0, 0.5, 0);
        g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
        this.registerTargets();
        window.__qingkong = window.__qingkong || {};
        window.__qingkong.tiger = { ok: true, tris: rec.tris, size: rec.size, source: 'v2fun_ai3d' };
      }
    }).catch((err) => {
      console.warn('cloth tiger unavailable', err);
      window.__qingkong = window.__qingkong || {};
      window.__qingkong.tiger = { ok: false, error: String(err && err.message || err) };
    });

    // 参赛版：把程序化占位件换成 V2Fun 生成的 AI 网格（原地替换，保留位置与朝向）
    for (const [id, path, maxDim, opts] of V2FUN_SWAPS) {
      const url = new URL(path, document.baseURI).href;
      loadV2FunItem(url, maxDim, opts).then((rec) => {
        const slot = this.pop.byId.get(id);
        if (!slot) return;
        const item = slot.item;
        const old = item.group;
        const parent = old.parent;
        const pos = old.position.clone();
        const quat = old.quaternion.clone();
        parent.remove(old);
        const g = rec.group;
        g.name = `item:${id}`;
        g.position.copy(pos);
        // 程序化物件原点在底部，AI 网格原点在几何中心：抬半个高度让底部贴合
        if (opts.yOffset !== 'center') g.position.y += rec.size[1] / 2;
        g.quaternion.copy(quat);
        // 个别件 AI 输出的主轴和原实现不一致（如钥匙长边在 Y 轴），补一个附加旋转
        if (opts.rotate) {
          const extra = new THREE.Quaternion().setFromEuler(new THREE.Euler(...opts.rotate));
          g.quaternion.multiply(extra);
        }
        g.userData.target = { type: 'item', item };
        parent.add(g);
        item.group = g;
        item.size = rec.size;
        item.half = [rec.size[0] / 2, rec.size[1] / 2, rec.size[2] / 2];
        item.mass = rec.mass;
        item.grip = rec.grip;
        if (rec.materialCue) item.materialCue = rec.materialCue;
        g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
        this.registerTargets();
        window.__qingkong = window.__qingkong || {};
        window.__qingkong.v2fun = window.__qingkong.v2fun || {};
        window.__qingkong.v2fun[id] = { ok: true, tris: rec.tris, size: rec.size, maxDim };
      }).catch((err) => {
        console.warn(`v2fun asset ${id} unavailable`, err);
        window.__qingkong = window.__qingkong || {};
        window.__qingkong.v2fun = window.__qingkong.v2fun || {};
        window.__qingkong.v2fun[id] = { ok: false, error: String(err && err.message || err) };
      });
    }

    window.addEventListener('resize', () => this.stage.resize());
    return this;
  }

  registerTargets() {
    const it = this.interact;
    for (const item of this.items) {
      if (item.group.userData.target) it.register(item.group, item.group.userData.target);
      if (item.lid && item.lid.userData.target) it.register(item.lid, item.lid.userData.target);
    }
    for (const f of Object.values(this.furniture)) {
      for (const c of f.containers) {
        const hit = c.front || c.panel;
        if (hit && hit.userData.target) it.register(hit, hit.userData.target);
      }
      it.register(f.group, { type: 'furniture', furniture: f });
    }
    for (const b of this.sorting.boxes) it.register(b.group, b.group.userData.target);
    it.register(this.room.door.panel, { type: 'roomDoor' });
    const pull = this.room.lamp && this.room.lamp.pull;
    if (pull) pull.traverse((o) => { if (o.isMesh) o.visible = true; });
    if (pull) it.register(pull, { type: 'lamp' });
  }

  start() {
    this.running = true;
    this.input.enabled = true;
    this.audio.resume();
    this.audio.startAmbience?.();
    this.hud.show(true);
    this.setCounter();
    this.stage.setPhase(0.06);
    this.hud.phase('清空', '周秀兰的房间 · 1943—2026');
    this.player.locked = false;
  }

  totalPackable() { return this.items.length; }

  packedCount() { return this.items.filter((i) => i.packed).length; }

  setCounter() { this.hud.setCounter(this.packedCount(), this.totalPackable()); }

  get remaining() { return this.items.filter((i) => !i.packed).length; }

  frame() {
    const dt = Math.min(0.05, this.clock.getDelta());
    this.t += dt;
    if (!this.running) { this.stage.render(); return dt; }

    const p = this.player;
    const looking = this.input.consumeLook();
    const examining = !!this.carry.held && (this.input.dragging('rclick') || this.input.isDown('r'));
    this.carry.setExamine(examining);
    p.ignoreLook = examining;
    p.update(dt);
    if (examining) {
      this.carry.driveExamine(looking.x / 0.0022, looking.y / 0.0022, this.input.consumeWheel());
    } else {
      this.input.consumeWheel();
    }

    const vel = new THREE.Vector3(p.vel.x, 0, p.vel.z);
    this._accel = THREE.MathUtils.clamp((vel.length() - this._prevVel.length()) * 0.6, -1, 1);
    const right = new THREE.Vector3(Math.cos(p.yaw), 0, -Math.sin(p.yaw));
    this._strafe = THREE.MathUtils.clamp(right.dot(vel) * 0.7, -1, 1);
    this._prevVel.copy(vel);

    this.focus = this.interact.update();
    this.mover.update(dt, this.focus);
    this.carry.update(dt, { speed: p.speed, accel: this._accel, strafe: this._strafe, t: this.t });
    this.room.update(dt);
    for (const f of Object.values(this.furniture)) f.update(dt);
    this.syncContainers(dt);
    this.flow.update(dt);
    this.hands.update(dt, { t: this.t, speed: p.speed, bob: p.bob, crouch: p.crouch, breathing: this.carry.held ? 0.5 : 1 });
    this.handleKeys();
    this.updateUi();
    this.stage.render();
    this.input.endFrame();
    return dt;
  }

  syncContainers(dt = 0.016) {
    for (const f of Object.values(this.furniture)) {
      for (const c of f.containers) {
        if (!c.contents) continue;
        const vis = c.open || c.pulled > 0.05 || c.swing > 0.05;
        for (const item of c.contents) {
          if (item.state === 'home') item.group.visible = vis;
        }
      }
    }
    for (const item of this.items) {
      if (!item.anchor || item.state !== 'home') continue;
      const open = item.open;
      item.anchor.children.forEach((ch) => { if (ch.userData.itemRef) ch.userData.itemRef.group.visible = open || ch.userData.itemRef.state !== 'home'; });
      if (item.lid) {
        const want = item.open ? -2.05 : 0;
        const cur = item.lid.rotation.x;
        item.lid.rotation.x = cur + (want - cur) * Math.min(1, dt * 7);
      }
    }
  }

  handleKeys() {
    const i = this.input;
    if (i.tapped('e') || i.tapped('click')) {
      const f = this.focus;
      if (f && f.type === 'furniture' && f.ok) {
        if (!this.mover.active) this.mover.start(f.furniture);
      } else if (f && f.type === 'roomDoor' && this.flow.canLeave) {
        this.flow.leave();
      } else {
        this.interact.press();
      }
    }
    if ((i.tapped('f') || i.tapped('q')) && this.carry.held) this.carry.putDown(); // 提示写的是 F，Q 留着当别名
    if (i.tapped('r') && this.carry.held && !i.dragging('rclick')) this.carry.tapFlip();
    if (i.tapped('j')) {
      const open = this.hud.toggleJournal();
      this.audio.play('journal');
      this.input.enabled = !open;
      this.player.ignoreLook = !!open;
    }
    if (i.tapped('escape') && this.hud.journalOpen) {
      this.hud.toggleJournal(false);
      this.input.enabled = true;
    }
  }

  updateUi() {
    const f = this.focus;
    if (this.carry.held) {
      this.hud.reticleState('holding');
      const name = this.carry.held.item.name;
      if (f && f.ok) this.hud.setHint('E', `${f.verb} · ${name}`);
      else this.hud.setHint('Q', `${name} · 右键翻看，R 翻面`);
    } else if (f && f.verb) {
      this.hud.reticleState(f.ok ? (f.type === 'item' ? 'grabbable' : 'actionable') : '');
      this.hud.setHint(f.ok ? (f.hold ? 'E' : 'E') : '', f.verb);
    } else {
      this.hud.reticleState(this.input.locked ? '' : '');
      this.hud.setHint('', '');
    }
  }
}

let game = null;

async function boot() {
  const canvas = document.getElementById('gl');
  game = new Game(canvas);
  await game.init();
  game.setCounter();

  let errShown = 0;
  const loop = () => {
    try { game.frame(); } catch (e) {
      if (errShown++ < 3) { console.error('frame error', e); game.hud.error('frame: ' + (e && e.message || e)); }
    }
    requestAnimationFrame(loop);
  };
  loop();

  const begin = () => {
    game.input.requestLock();
    game.hud.bootDone();
    game.room.door.setOpen(true);
    game.audio.play('door_latch');
    setTimeout(() => game.start(), 260);
  };
  document.getElementById('start').addEventListener('click', begin);
  document.getElementById('restart').addEventListener('click', () => location.reload());

  window.__qingkong = {
    THREE,
    game,
    autopilot: new Autopilot(game),
    state: () => ({
      phase: game.flow.phase, packed: game.packedCount(), total: game.items.length,
      remaining: game.remaining, memories: game.narrative.entries.length,
      held: game.carry.held ? game.carry.held.item.id : null,
      focus: game.focus ? { type: game.focus.type, verb: game.focus.verb, ok: !!game.focus.ok } : null,
      player: { x: +game.player.pos.x.toFixed(3), z: +game.player.pos.z.toFixed(3), yaw: +game.player.yaw.toFixed(3) },
      moved: [...game.flow.moved], finished: game.flow.finished, tiger: game.tigerReady,
    }),
    itemIds: () => game.items.map((i) => i.id),
  };
  window.__qingkong.ready = true;

  window.addEventListener('error', (e) => game.hud.error(String(e.message || e)));
}

boot().catch((err) => {
  console.error(err);
  const el = document.getElementById('error');
  if (el) { el.style.display = 'block'; el.textContent = '启动失败: ' + (err && err.stack || err); }
});
