// 把当前场景（房间 + 家具 + 遗物）导出为 glb，作为资产复核与存档用。
// 注意：贴图是运行时 CanvasTexture，导出时会带上烘焙后的位图；实例化网格在 glb 里会被展开。
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync, createWriteStream } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startDev } from './serve.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const outDir = path.join(root, 'exports');
mkdirSync(outDir, { recursive: true });
const only = process.argv.includes('--empty') ? true : false;

const dev = startDev({ quiet: true });
await dev.ready;
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=default', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', (e) => console.log('[pageerror]', String(e && e.stack || e).slice(0, 300)));
await page.goto(dev.url, { waitUntil: 'load' });
await page.waitForFunction('window.__qingkong && window.__qingkong.ready === true', null, { timeout: 120000 });
await page.click('#start');
await page.waitForTimeout(1200);

const meta = await page.evaluate(async ({ empty }) => {
  const g = window.__qingkong.game;
  const { GLTFExporter } = await import('/src/tools/gltf-exporter.js');
  if (empty) {
    g.items.forEach((i) => { if (i.group.parent) i.group.parent.remove(i.group); });
    for (const k of ['chair', 'bed', 'nightstand', 'shelf', 'sewing', 'desk', 'dresser']) { if (g.furniture[k]) g.furniture[k].group.visible = false; }
  }
  const buf = await new GLTFExporter().parseAsync(g.scene, { binary: true, onlyVisible: true });
  let tris = 0, meshes = 0;
  g.scene.traverse((o) => { if (o.isMesh && o.visible) { meshes++; const idx = o.geometry.index; tris += (idx ? idx.count : o.geometry.attributes.position.count) / 3; } });
  // 整包 base64 一次返回会把 Node 的字符串上限撑爆（贴图全在里面），改成留在页面里分块取
  window.__glb = new Uint8Array(buf);
  return { bytes: buf.byteLength, tris: Math.round(tris), meshes, drawTris: g.stage.renderer.info.render.triangles };
}, { empty: only });

const CHUNK = 4 << 20;
const name = only ? 'qingkong-room-empty.glb' : 'qingkong-room.glb';
const file = path.join(outDir, name);
const ws = createWriteStream(file);
let written = 0;
for (let off = 0; off < meta.bytes; off += CHUNK) {
  const b64 = await page.evaluate((o) => {
    const u = window.__glb.subarray(o, Math.min(o + 4194304, window.__glb.length));
    let s = '';
    for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
    return btoa(s);
  }, off);
  const buf = Buffer.from(b64, 'base64');
  ws.write(buf);
  written += buf.length;
  process.stdout.write(`\r  导出 ${((written / meta.bytes) * 100).toFixed(0)}%`);
}
await new Promise((r) => ws.end(r));
writeFileSync(path.join(root, 'reports', 'glb-export.json'), JSON.stringify({ ...meta, written, file: path.relative(root, file), empty: only }, null, 2));
console.log(`\n${name}: ${(written / 1e6).toFixed(1)}MB · 场景网格 ${meta.meshes} · 面数 ${meta.tris.toLocaleString()}`);
await browser.close();
dev.stop();
