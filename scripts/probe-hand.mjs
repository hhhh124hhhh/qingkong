// 探针：验证 grandma-leftarm.glb（V2Fun 生成 + 绑骨 + 裁剪的左臂/左手）
// 能否替代程序化手套手：
//  1. 静态外观（正/侧/俯 3 视角截图）
//  2. 手指骨骼能否被程序化姿态驱动（对 5 根手指施加 curl，对比截图）
//  3. 蒙皮在 curl 下是否撕裂（目测 + 顶点包围盒变化）
// 产物：evidence/screens/hand-probe-*.png + 控制台报告
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const outDir = path.join(root, 'evidence', 'screens');

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.glb': 'model/gltf-binary', '.png': 'image/png' };
const server = http.createServer((req, res) => {
  const p = path.join(root, decodeURIComponent(req.url.split('?')[0]));
  if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { console.log('[404]', req.url); res.writeHead(404); return res.end('nf'); }
  res.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

const HTML = `<!doctype html><meta charset="utf-8"><style>body{margin:0}</style>
<script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js","three/addons/":"/node_modules/three/examples/jsm/"}}</script>
<script type="module">
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(960, 720); renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x3a3f46);
scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.2));
const dl = new THREE.DirectionalLight(0xffffff, 2.2); dl.position.set(1.5, 2.5, 2); scene.add(dl);
const camera = new THREE.PerspectiveCamera(40, 960 / 720, 0.01, 50);

let gltf;
try {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  gltf = await loader.loadAsync('/assembly/public/models/worker-hand-R.glb');
} catch (e) {
  window.__loadError = String(e && e.stack || e);
  window.__ready = true;
  throw e;
}
scene.add(gltf.scene);
const skinned = []; let tris = 0;
gltf.scene.traverse((o) => { if (o.isSkinnedMesh) skinned.push(o); if (o.isMesh) tris += o.geometry.index.count / 3; });
const bones = {}; gltf.scene.traverse((o) => { if (o.isBone) bones[o.name] = o; });

const box = new THREE.Box3().setFromObject(gltf.scene);
const size = box.getSize(new THREE.Vector3());
const center = box.getCenter(new THREE.Vector3());
window.__probe = {
  tris, boneCount: Object.keys(bones).length, skinned: skinned.length,
  size: size.toArray().map((v) => +v.toFixed(3)),
  anims: gltf.animations.map((a) => ({ name: a.name, dur: +a.duration.toFixed(2), tracks: a.tracks.length })),
};

const FINGERS = ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'];
window.__curl = (amount, axis = 'x') => {
  for (const f of FINGERS) {
    for (let i = 1; i <= 4; i++) {
      const b = bones['RightHand' + f + i] || bones['LeftHand' + f + i];
      if (b) b.rotation[axis] = amount * (i === 1 ? 0.8 : 1.0);
    }
  }
  gltf.scene.updateMatrixWorld(true);
};
window.__bbox = () => {
  gltf.scene.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(gltf.scene);
  return b.getSize(new THREE.Vector3()).toArray().map((v) => +v.toFixed(4));
};
window.__shot = (az, el, dist) => {
  const t = center.clone();
  camera.position.set(t.x + Math.sin(az) * Math.cos(el) * dist, t.y + Math.sin(el) * dist, t.z + Math.cos(az) * Math.cos(el) * dist);
  camera.lookAt(t);
  renderer.render(scene, camera);
};
window.__ready = true;
</script>`;

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=default', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 960, height: 720 } });
page.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 300)));
page.on('console', (m) => { if (m.type() === 'error') console.log('[console.error]', m.text().slice(0, 200)); });

await page.route('**/probe-hand.html', (r) => r.fulfill({ contentType: 'text/html', body: HTML }));
await page.goto(`http://127.0.0.1:${port}/probe-hand.html`, { waitUntil: 'load' });
await page.waitForFunction('window.__ready === true', null, { timeout: 60000 });
const loadError = await page.evaluate('window.__loadError || null');
if (loadError) { console.log('[loadError]', loadError.slice(0, 500)); await browser.close(); server.close(); process.exit(1); }

const info = await page.evaluate('window.__probe');
console.log('mesh:', JSON.stringify(info));

const dist = Math.max(...info.size) * 1.9;
const shots = [['front', 0, 0.15], ['side', Math.PI / 2, 0.15], ['top', 0, 1.2]];
for (const [name, az, el] of shots) {
  await page.evaluate(([a, e, d]) => window.__shot(a, e, d), [az, el, dist]);
  await page.screenshot({ path: path.join(outDir, `hand-probe-rest-${name}.png`) });
}
console.log('bbox rest:', JSON.stringify(await page.evaluate('window.__bbox()')));

for (const [axis, amount] of [['x', 1.5], ['z', 1.5]]) {
  await page.evaluate(([a, m]) => window.__curl(m, a), [axis, amount]);
  await page.evaluate(([a, e, d]) => window.__shot(a, e, d), [0.6, 0.35, dist]);
  await page.screenshot({ path: path.join(outDir, `hand-probe-curl-${axis}.png`) });
  await page.evaluate(([a, e, d]) => window.__shot(a, e, d), [-0.9, -0.3, dist * 0.55]);
  await page.screenshot({ path: path.join(outDir, `hand-probe-curl-${axis}-close.png`) });
  console.log(`bbox curl-${axis}:`, JSON.stringify(await page.evaluate('window.__bbox()')));
  await page.evaluate((a) => window.__curl(0, a), axis);
}

await browser.close();
server.close();
console.log('done ->', outDir);
