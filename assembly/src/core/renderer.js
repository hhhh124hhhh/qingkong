import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

function mix(a, b, t) {
  return a + (b - a) * t;
}

// 下午 → 黄昏 → 傍晚。房间随整理进度变空，光也走完一个下午。
const PHASES = [
  { at: 0.0, sunAz: -0.62, sunEl: 0.72, sunI: 3.1, sunC: 0xfff0d4, sky: 0xbcd0dd, ground: 0x6b5a45, hemiI: 0.62, fog: 0xd8c9ae, fogD: 0.028, exposure: 1.02, env: 0.42, lamp: 0.0 },
  { at: 0.45, sunAz: -0.95, sunEl: 0.34, sunI: 2.5, sunC: 0xffd9a2, sky: 0xd7c3a6, ground: 0x6a5340, hemiI: 0.48, fog: 0xd9c19c, fogD: 0.033, exposure: 1.03, env: 0.32, lamp: 0.0 },
  { at: 0.75, sunAz: -1.25, sunEl: 0.1, sunI: 1.35, sunC: 0xffab6b, sky: 0x9c8474, ground: 0x4a3b30, hemiI: 0.3, fog: 0xa88a70, fogD: 0.045, exposure: 1.0, env: 0.2, lamp: 0.55 },
  { at: 1.0, sunAz: -1.45, sunEl: -0.06, sunI: 0.18, sunC: 0x7f90b4, sky: 0x2f3646, ground: 0x241f1c, hemiI: 0.14, fog: 0x3a3730, fogD: 0.05, exposure: 0.96, env: 0.12, lamp: 1.0 },
];

function samplePhase(t) {
  const p = clamp01(t);
  let i = 0;
  while (i < PHASES.length - 2 && p > PHASES[i + 1].at) i++;
  const a = PHASES[i], b = PHASES[i + 1];
  const k = (p - a.at) / Math.max(1e-6, b.at - a.at);
  const out = {};
  for (const key of Object.keys(a)) {
    if (key === 'at') continue;
    if (typeof a[key] === 'number' && key.endsWith('C') || key === 'sky' || key === 'ground' || key === 'fog') {
      out[key] = new THREE.Color(a[key]).lerp(new THREE.Color(b[key]), k);
    } else {
      out[key] = mix(a[key], b[key], k);
    }
  }
  return out;
}

export class Stage {
  constructor(canvas, { width = 1280, height = 720 } = {}) {
    this.renderer = new THREE.WebGLRenderer({
      canvas, antialias: true, alpha: false, powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    this.renderer.setSize(width, height, false);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.6));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(66, width / height, 0.05, 60);
    this.camera.rotation.order = 'YXZ';
    // 手等第一人称附件挂在相机下，相机必须在场景图里它们才会被渲染
    this.scene.add(this.camera);

    this.world = new THREE.Group();
    this.world.name = 'world';
    this.scene.add(this.world);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = 0.42;
    pmrem.dispose();

    this.fog = new THREE.FogExp2(0xd8c9ae, 0.028);
    this.scene.fog = this.fog;

    this.hemi = new THREE.HemisphereLight(0xbcd0dd, 0x6b5a45, 0.62);
    this.scene.add(this.hemi);

    this.sun = new THREE.DirectionalLight(0xfff0d4, 3.1);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.near = 0.5;
    this.sun.shadow.camera.far = 18;
    const s = 4.6;
    Object.assign(this.sun.shadow.camera, { left: -s, right: s, top: s, bottom: -s });
    this.sun.shadow.bias = -0.0009;
    this.sun.shadow.normalBias = 0.022;
    this.sunTarget = new THREE.Object3D();
    this.sunTarget.position.set(0.4, 0.9, 0.2);
    this.scene.add(this.sunTarget);
    this.sun.target = this.sunTarget;
    this.scene.add(this.sun);

    this.lamp = new THREE.PointLight(0xffb26b, 0, 5.5, 2);
    this.lampBase = 0; this.lampK = 1;
    this.lamp.castShadow = false;
    this.scene.add(this.lamp);

    this.bounce = new THREE.DirectionalLight(0xffe9cf, 0.25);
    this.bounce.position.set(1.6, 1.2, 2.4);
    this.scene.add(this.bounce);

    this.clock = new THREE.Clock();
    this.phase = 0;
    this._size = { width, height };
    this._onResize = () => this.fitToWindow();
    window.addEventListener('resize', this._onResize);
  }

  setPixelRatio(r) {
    this.renderer.setPixelRatio(r);
    this.renderer.setSize(this._size.width, this._size.height, false);
  }

  setSize(width, height) {
    this._size = { width, height };
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  }

  fitToWindow() {
    this.setSize(window.innerWidth, window.innerHeight);
  }

  setPhase(t) {
    const p = samplePhase(t);
    this.phase = clamp01(t);
    const dist = 7.5;
    this.sun.position.set(
      this.sunTarget.position.x + Math.cos(p.sunEl) * Math.sin(p.sunAz) * dist,
      this.sunTarget.position.y + Math.sin(p.sunEl) * dist,
      this.sunTarget.position.z + Math.cos(p.sunEl) * Math.cos(p.sunAz) * dist
    );
    this.sun.intensity = p.sunI;
    this.sun.color.copy(p.sunC);
    this.hemi.color.copy(p.sky);
    this.hemi.groundColor.copy(p.ground);
    this.hemi.intensity = p.hemiI;
    this.fog.color.copy(p.fog);
    this.fog.density = p.fogD;
    this.renderer.toneMappingExposure = p.exposure;
    this.scene.environmentIntensity = p.env;
    this.lampBase = p.lamp;
    this.lamp.intensity = p.lamp * 6.2 * this.lampK;
    this.bounce.intensity = 0.25 * (1 - this.phase * 0.55);
    return p;
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }

  get delta() {
    return Math.min(this.clock.getDelta(), 0.05);
  }
}
