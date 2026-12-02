// 实机录像：canvas.captureStream + WebAudio 输出流，页面内 MediaRecorder 直接编码。
// 画面与声音都来自正在运行的游戏；驱动方式与验收一致——只发输入事件，不改游戏状态。
import { chromium } from 'playwright';
import { createWriteStream, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startDev } from './serve.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const args = process.argv.slice(2);
const val = (f, d) => { const i = args.indexOf('--' + f); return i >= 0 ? args[i + 1] : d; };
const mode = val('mode', 'full');
const outDir = path.join(root, 'evidence', 'video');
mkdirSync(outDir, { recursive: true });
mkdirSync(path.join(root, 'reports'), { recursive: true });
const out = path.join(outDir, val('out', mode === 'full' ? 'qingkong-full-playthrough.webm' : 'qingkong-showcase.webm'));
const fps = +val('fps', 30);
const perItem = +val('budget', 30);
const inspect = +val('inspect', 1.3);
const bitrate = +val('bitrate', 3_600_000);

const dev = startDev({ quiet: true });
await dev.ready;
const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=default', '--enable-unsafe-swiftshader',
    '--autoplay-policy=no-user-gesture-required', '--enable-media-stream'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
const errs = [];
page.on('pageerror', (e) => errs.push(String(e && e.stack || e).slice(0, 300)));
let booted = false;
page.on('framenavigated', (f) => { if (booted) errs.push('NAVIGATED ' + f.url()); });
await page.goto(dev.url, { waitUntil: 'load' });
booted = true;
await page.waitForFunction('window.__qingkong && window.__qingkong.ready === true', null, { timeout: 120000 });

const info = await page.evaluate(async ({ fps, bitrate }) => {
  const canvas = document.getElementById('gl');
  const g = window.__qingkong.game;
  const vs = canvas.captureStream(fps);
  const as = g.audio.getAudioStream ? g.audio.getAudioStream() : null;
  if (as) as.getAudioTracks().forEach((t) => vs.addTrack(t));
  const mimeType = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']
    .find((t) => MediaRecorder.isTypeSupported(t)) || '';
  const rec = new MediaRecorder(vs, { mimeType, videoBitsPerSecond: bitrate });
  window.__rec = { parts: [], bytes: 0, rec, startedAt: performance.now() };
  rec.ondataavailable = (e) => {
    if (!e.data || !e.data.size) return;
    window.__rec.bytes += e.data.size;
    e.data.arrayBuffer().then((b) => window.__rec.parts.push(b));
  };
  rec.start(4000);
  return { mimeType, audioTracks: as ? as.getAudioTracks().length : 0, startedAt: performance.now() };
}, { fps, bitrate });
await page.evaluate(() => { window.__rec.startedAtWall = Date.now(); });
console.log(`录制 ${info.mimeType || '默认'} · ${(bitrate / 1e6).toFixed(1)}Mbps · ${fps}fps · 音频轨 ${info.audioTracks} -> ${path.relative(root, out)}`);
if (!info.audioTracks) console.log('警告：没拿到音频轨，成片将没有声音');

const ws = createWriteStream(out);
let drained = 0;
const drain = async (max = 3) => page.evaluate((n) => {
  const R = window.__rec;
  if (!R || !R.parts.length) return null;
  return R.parts.splice(0, n).map((b) => {
    const u = new Uint8Array(b);
    let s = '';
    for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
    return btoa(s);
  });
}, max).catch(() => null);
const pump = setInterval(async () => {
  const batch = await drain();
  if (!batch) return;
  for (const b64 of batch) { const buf = Buffer.from(b64, 'base64'); ws.write(buf); drained += buf.length; }
}, 1500);

const job = page.evaluate(async ({ m, perItem, inspect }) => {
  const G = window.__qingkong, g = G.game, ap = G.autopilot;
  document.getElementById('start').click();
  await ap.wait(1.4);
  if (m === 'showcase') return await ap.showcase();
  const items = await ap.playthrough({ perItemSec: perItem, inspectHero: inspect, inspectPlain: Math.min(0.5, inspect) });
  const finale = await ap.finale();
  return { items, finale, unpacked: g.items.filter((i) => !i.packed).map((i) => i.id), packed: g.packedCount(), total: g.items.length, finished: g.flow.finished, moved: [...g.flow.moved], memories: g.narrative.entries.length };
}, { m: mode, perItem, inspect });

const stop = setInterval(async () => {
  try {
    const s = await page.evaluate(() => window.__qingkong.state());
    process.stdout.write(`\r  已装 ${s.packed}/${s.total} · 阶段 ${s.phase} · 已落盘 ${(drained / 1e6).toFixed(0)}MB      `);
  } catch (e) { /* 主线程正在跑长任务，下一轮再读 */ }
}, 3000);

const timeline = [];
const mark = setInterval(async () => {
  try {
    const s = await page.evaluate(() => {
      const g = window.__qingkong.game;
      const wall = (window.__rec && window.__rec.startedAtWall) || Date.now();
      return { t: +((Date.now() - wall) / 1000).toFixed(1), packed: g.packedCount(), phase: g.flow.phase, moved: [...g.flow.moved], lampOff: g.flow.lampOff, ending: !!g.flow.ending, held: g.carry.held && g.carry.held.item.id, focus: g.focus && g.focus.type };
    });
    timeline.push(s);
  } catch (e) { /* 页面正忙 */ }
}, 2000);

const result = await job;
clearInterval(mark);
await page.waitForTimeout(3000);
clearInterval(stop);
await page.evaluate(() => { window.__rec.rec.stop(); }).catch(() => {});
await page.waitForTimeout(1200);
for (let i = 0; i < 40; i++) {
  const batch = await drain(4);
  if (!batch) break;
  for (const b64 of batch) { const buf = Buffer.from(b64, 'base64'); ws.write(buf); drained += buf.length; }
  await new Promise((r) => setTimeout(r, 400));
}
await new Promise((r) => ws.end(r));
clearInterval(pump);

const seconds = +((await page.evaluate(() => performance.now() - window.__rec.startedAt)) / 1000).toFixed(1);
const summary = { mode, file: path.relative(root, out), bytes: drained, mb: +(drained / 1e6).toFixed(1), seconds, fps, bitrate, timeline, ...result, pageerrors: errs };
writeFileSync(path.join(root, 'reports', `record-${mode}.json`), JSON.stringify(summary, null, 2));
console.log(`\n录完 ${summary.mb}MB / ${seconds}s · 装箱 ${result.packed}/${result.total} · 走完结局 ${result.finished}`);
if (errs.length) console.log('页面异常：', errs.slice(0, 3));
console.log('-> ' + out);
await browser.close();
dev.stop();
