import * as THREE from 'three';
import { Stage } from './core/renderer.js';
import { Input } from './core/input.js';
import { Foley } from './core/audio.js';
import { Player } from './player/controller.js';
import { Hands } from './player/hands.js';
import { buildRoom } from './world/room.js';
import { buildFurniture } from './world/furniture.js';
import { populate } from './world/populate.js';
import { loadClothTiger } from './world/items.js';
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
