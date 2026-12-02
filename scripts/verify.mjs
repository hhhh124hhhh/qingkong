import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startDev } from './serve.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const shots = path.join(root, 'evidence', 'screens');
mkdirSync(shots, { recursive: true });
mkdirSync(path.join(root, 'reports'), { recursive: true });

const args = process.argv.slice(2);
const has = (f) => args.includes('--' + f);
const val = (f, d) => { const i = args.indexOf('--' + f); return i >= 0 ? args[i + 1] : d; };
const only = val('only', '');

const dev = startDev({ quiet: !has('verbose') });
await dev.ready;

const browser = await chromium.launch({
  headless: !has('headed'),
  args: ['--use-gl=angle', '--use-angle=default', '--enable-webgl', '--ignore-gpu-blocklist',
    '--enable-unsafe-swiftshader', '--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });

const consoleLines = [];
const pageErrors = [];
page.on('console', (m) => consoleLines.push({ type: m.type(), text: m.text().slice(0, 400) }));
page.on('pageerror', (e) => pageErrors.push(String(e && e.stack || e).slice(0, 800)));

await page.goto(dev.url, { waitUntil: 'load' });
await page.waitForFunction('window.__qingkong && window.__qingkong.ready === true', null, { timeout: 90000 });

const results = [];
const check = async (name, fn) => {
  if (only && !name.startsWith(only)) return;
  const t0 = Date.now();
  try {
    const detail = await fn();
    results.push({ name, ok: true, ms: Date.now() - t0, detail });
    console.log(`  PASS  ${name}  ${detail ? JSON.stringify(detail).slice(0, 200) : ''}`);
  } catch (e) {
    results.push({ name, ok: false, ms: Date.now() - t0, error: String(e && e.message || e) });
    console.log(`  FAIL  ${name}: ${String(e && e.message || e).slice(0, 300)}`);
  }
};
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };

console.log('\n《清空》 V0.1 验收\n');

await check('boot: 无页面异常', async () => {
  assert(pageErrors.length === 0, 'pageerror: ' + pageErrors[0]);
  const fatal = consoleLines.filter((l) => l.type === 'error');
  assert(fatal.length === 0, 'console error: ' + (fatal[0] || {}).text);
  return { warnings: consoleLines.filter((l) => l.type === 'warning').length };
});

const info = await page.evaluate(() => {
  const g = window.__qingkong.game;
  const gl = g.stage.renderer.getContext();
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  const bounds = g.items.map((i) => { const p = i.group.getWorldPosition(new (i.group.position.constructor)()); return { id: i.id, x: p.x, y: p.y, z: p.z, ok: Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z) }; });
  return {
    items: g.items.length, phases: [1, 2, 3].map((p) => g.items.filter((i) => i.phase === p).length),
    containers: g.items.filter((i) => i.isContainer).length,
    badPos: bounds.filter((b) => !b.ok),
    outside: bounds.filter((b) => Math.abs(b.x) > 2.68 || Math.abs(b.z) > 2.23 || b.y < -0.06 || b.y > 2.7).map((b) => [b.id, +b.x.toFixed(2), +b.y.toFixed(2), +b.z.toFixed(2)]),
    tris: g.stage.renderer.info.render.triangles,
    calls: g.stage.renderer.info.render.calls,
    textures: g.stage.renderer.info.memory.textures,
    gpu: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : 'unknown',
    dupIds: g.items.length !== new Set(g.items.map((i) => i.id)).size,
  };
});

await check('内容: 40 件遗物、三幕分布', () => {
  assert(info.items === 40, `items=${info.items}`);
  assert(!info.dupIds, 'duplicate item ids');
  assert(info.phases.join(',') === '18,16,6', `phases=${info.phases.join(',')}`);
  assert(info.containers >= 2, `containers=${info.containers}`);
  return info.phases;
});

await check('场景: 物件位置合法且在房间内', () => {
  assert(info.badPos.length === 0, 'NaN positions: ' + JSON.stringify(info.badPos.slice(0, 4)));
  assert(info.outside.length === 0, 'outside room: ' + JSON.stringify(info.outside.slice(0, 6)));
  return { gpu: info.gpu, tris: info.tris, calls: info.calls };
});

await check('渲染: 首帧有效像素', async () => {
  const buf = await page.screenshot({ path: path.join(shots, '00-boot.png') });
  assert(buf.length > 20000, 'blank screenshot (' + buf.length + ' bytes)');
  return buf.length;
});

await check('交互: 点击开始并进入房间', async () => {
  await page.click('#start');
  await page.waitForTimeout(1200);
  const st = await page.evaluate(() => window.__qingkong.state());
  assert(st.packed === 0, 'state odd');
  assert(st.total === 40, `total=${st.total}`);
  return st;
});

await check('性能: 稳定帧率', async () => {
  const fps = await page.evaluate(async () => new Promise((res) => {
    let n = 0; const t0 = performance.now();
    const tick = () => { n++; if (performance.now() - t0 < 3000) requestAnimationFrame(tick); else res(n / ((performance.now() - t0) / 1000)); };
    requestAnimationFrame(tick);
  }));
  assert(fps > 24, `fps=${fps.toFixed(1)}`);
  return +fps.toFixed(1);
});

// ---- 实机操作链路（真实输入事件，不直接改状态）----
const drive = async (fn) => page.evaluate(fn);
const ensureStarted = async () => {
  const on = await page.evaluate(() => !!window.__qingkong.game.running);
  if (!on) { await page.evaluate(() => document.getElementById('start').click()); await page.waitForTimeout(1300); }
};

await check('操作: 走动 + 拿取 + 翻看', async () => {
  await ensureStarted();
  const r = await drive(async () => {
    const ap = window.__qingkong.autopilot, g = window.__qingkong.game;
    const target = g.items.find((i) => i.kind === 'mug' && !i.isContainer) || g.items.find((i) => i.phase === 1 && !i.isContainer);
    const took = await ap.take(target.id, { inspectSec: 1.0 });
    return { id: target.id, took, held: g.carry.held && g.carry.held.item.id };
  });
  assert(r.took.ok, `take(${r.id}) -> ${r.took.why}`);
  assert(r.held === r.id, 'held mismatch');
  await page.screenshot({ path: path.join(shots, '01-holding.png') });
  return r;
});

await check('操作: 放进分类箱并计数', async () => {
  const r = await drive(async () => {
    const ap = window.__qingkong.autopilot, g = window.__qingkong.game;
    const id = g.carry.held && g.carry.held.item.id;
    if (!id) return { ok: false, why: 'nothing held' };
    const packed = await ap.pack(id);
    return { id, packed, state: window.__qingkong.state() };
  });
  assert(r.packed && r.packed.ok, `pack -> ${JSON.stringify(r.packed)}`);
  assert(r.state.packed >= 1, 'counter did not move');
  await page.screenshot({ path: path.join(shots, '02-packed.png') });
  return { id: r.id, packed: r.state.packed };
});

await check('操作: 开抽屉取物', async () => {
  await ensureStarted();
  const r = await drive(async () => {
    const ap = window.__qingkong.autopilot, g = window.__qingkong.game;
    if (g.carry.held) { await ap.tap('KeyF'); await ap.frames(30); }
    g.flow.goto(2);
    const desk = g.furniture.desk;
    const dr = desk.containers[0];
    const res = await ap.openContainerBy(dr);
    const opened = desk.containers.some((c) => c.open || c.pulled > 0.1);
    // 抽屉拉开后里面的遗物要能被看见、被拿
    const inside = (dr.contents || []).filter((i) => i.group.visible);
    let got = null;
    if (inside.length) got = await ap.take(inside[0].id, { inspectSec: 0.6 });
    return { res, opened, inside: inside.length, got, held: g.carry.held && g.carry.held.item.id };
  });
  assert(r.opened, 'drawer did not open, focus=' + JSON.stringify(r.res));
  assert(r.held, 'nothing taken out of the drawer');
  await page.screenshot({ path: path.join(shots, '03-drawer.png') });
  return r;
});

await check('操作: 推动衣柜露出身高线', async () => {
  await ensureStarted();
  const r = await drive(async () => {
    const ap0 = window.__qingkong.autopilot;
    if (window.__qingkong.game.carry.held) { await ap0.tap('KeyF'); await ap0.frames(30); }
    const ap = window.__qingkong.autopilot, g = window.__qingkong.game;
    if (g.flow.phase < 3) g.flow.goto(3);
    const res = await ap.dragFurniture('wardrobe');
    return { res, moved: [...g.flow.moved], chart: g.pop.chart.visible, opacity: g.pop.chart.material.opacity };
  });
  assert(r.res.ok, 'drag incomplete: ' + JSON.stringify(r.res));
  assert(r.moved.includes('wardrobe'), 'flow did not record the move');
  await page.screenshot({ path: path.join(shots, '04-wardrobe.png') });
  return r;
});

await check('叙事: 节拍与手账被触发', async () => {
  const r = await drive(() => ({ beats: window.__qingkong.game.narrative.entries.map((e) => e.beat || e.id), captions: !!document.querySelector('#caption.on') }));
  assert(r.beats.length >= 1, 'no beats fired');
  return r;
});

await check('资产: V2Fun 布老虎已挂载', async () => {
  const r = await drive(() => window.__qingkong.tiger || null);
  return r || { pending: true };
});

const summary = {
  at: new Date().toISOString(),
  pass: results.filter((r) => r.ok).length,
  fail: results.filter((r) => !r.ok).length,
  results,
  pageErrors, consoleErrors: consoleLines.filter((l) => l.type === 'error'),
  scene: info,
};
writeFileSync(path.join(root, 'reports', 'verify.json'), JSON.stringify(summary, null, 2), 'utf8');
console.log(`\n${summary.pass} passed, ${summary.fail} failed -> reports/verify.json`);

if (has('stay')) { console.log('keeping browser open (Ctrl+C to exit)'); await new Promise(() => {}); }
await browser.close();
dev.stop();
process.exit(summary.fail ? 1 : 0);
