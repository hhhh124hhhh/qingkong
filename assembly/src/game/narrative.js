import * as THREE from 'three';
import { BEATS, PERSON } from '../world/layout.js';
import { FURN_NAME } from './interact.js';

// 声音线索只能用引擎里已有的音效，节拍表里的名字在这里落地。
const SOUND = {
  loom: ['wood_knock', 'paper'], radio: ['radio_tone'], train: ['door_latch', 'paper'],
  page: ['paper'], pen: ['paper', 'metal'], clock: ['clock_tick', 'glass_clink'],
  opera: ['radio_static'], lullaby: ['cloth_rustle'], key: ['key_jingle'],
  tiger: ['cloth_rustle', 'breath'], pencil: ['wood_knock'],
};

// 128px 的独立小渲染器：把刚看过的物件拍成一张缩略图，贴进「她的一生」清单。
class ThumbCam {
  constructor(size = 128) {
    this.size = size;
    try {
      this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    } catch (e) { this.renderer = null; return; }
    this.renderer.setSize(size, size, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.01, 6);
    this.camera.position.set(0, 0, 1);
    const key = new THREE.DirectionalLight(0xfff0d8, 2.6); key.position.set(0.6, 1.1, 1.4);
    const fill = new THREE.DirectionalLight(0xbfd0e8, 1.1); fill.position.set(-1.2, 0.2, 0.6);
    const rim = new THREE.DirectionalLight(0xffd9a0, 1.4); rim.position.set(0.2, -0.6, -1.2);
    this.scene.add(key, fill, rim, new THREE.AmbientLight(0xe8e0d0, 0.85));
    this.box = new THREE.Box3();
  }
  capture(object) {
    if (!this.renderer) return null;
    let clone;
    try {
      clone = object.clone(true);
      clone.scale.setScalar(1); clone.rotation.set(0, 0, 0); clone.position.set(0, 0, 0);
      this.scene.add(clone);
      this.box.setFromObject(clone);
      const size = this.box.getSize(new THREE.Vector3());
      const center = this.box.getCenter(new THREE.Vector3());
      const r = Math.max(size.x, size.y, size.z, 0.01);
      const d = (r * 0.62) / Math.tan((this.camera.fov * Math.PI) / 360) + r * 0.7;
      clone.position.sub(center);
      this.camera.position.set(r * 0.34, r * 0.3, d);
      this.camera.lookAt(0, 0, 0);
      this.renderer.render(this.scene, this.camera);
      const url = this.renderer.domElement.toDataURL('image/png');
      this.scene.remove(clone);
      clone.traverse?.((o) => { if (o.geometry && o.userData.__own) o.geometry.dispose(); });
      return url;
    } catch (e) { return null; }
  }
}

export class Narrative {
  constructor({ hud, audio, scene }) {
    this.hud = hud; this.audio = audio; this.scene = scene;
    this.fired = new Set();
    this.examined = new Set();
    this.thumbs = new ThumbCam(128);
    this.entries = [];
    this.onBeat = null;
  }

  mark(item) {
    if (!item || this.examined.has(item.id)) return false;
    this.examined.add(item.id);
    item.examined = true;
    for (const b of BEATS) {
      if (this.fired.has(b.id)) continue;
      if (!b.items.length) continue;
      if (b.items.every((id) => this.examined.has(id))) this.fire(b, item);
    }
    return true;
  }

  fire(beat, item) {
    if (this.fired.has(beat.id)) return;
    this.fired.add(beat.id);
    const cues = SOUND[beat.sound] || [];
    this.audio.play('discover');
    cues.forEach((c, i) => this.audio.play(c, { delay: 0.35 + i * 0.28 }));
    const thumb = item ? this.thumbs.capture(item.group) : null;
    const entry = { year: beat.year, title: beat.title, line: beat.line, thumb, beat: beat.id };
    this.entries.push(entry);
    this.hud.addJournal(entry);
    this.hud.caption(beat.line, 4.4, 'memory');
    if (this.onBeat) this.onBeat(beat);
    return entry;
  }

  // 翻到背面才会看见的细节
  reveal(item) {
    if (!item || !item.reveal || item.revealed) return;
    item.revealed = true;
    this.hud.caption(item.reveal, 4.6, 'detail');
    this.audio.play('journal', { gain: 0.6 });
  }

  deny(text) { this.hud.caption(text, 2.4, 'deny'); }

  onFurnitureSettled(f) {
    const name = FURN_NAME[f.key] || '家具';
    if (f.key === 'wardrobe') {
      const beat = BEATS.find((b) => b.id === 'b-wall');
      if (beat) this.fire(beat, null);
      this.hud.caption('衣柜后面，墙上是一排铅笔线。', 4.2, 'memory');
    } else if (f.key === 'bed') {
      this.hud.caption('床底下有东西。', 3.0, 'detail');
    } else if (f.key === 'desk') {
      this.hud.caption('桌面上压出一圈比周围浅的印子。', 3.4, 'detail');
    } else {
      this.hud.caption(`${name}让开了半尺，露出墙上更深的颜色。`, 3.2, 'detail');
    }
    this.audio.play('breath', { gain: 0.5 });
  }

  person() { return PERSON; }
}
