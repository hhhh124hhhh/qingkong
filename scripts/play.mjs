// 实机通关：全程只用输入事件驱动游戏（与验收、录像同一条路径），记录每件遗物的处理结果。
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startDev } from './serve.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const shots = path.join(root, 'evidence', 'screens');
mkdirSync(shots, { recursive: true });
mkdirSync(path.join(root, 'reports'), { recursive: true });

const dev = startDev({ quiet: true });
await dev.ready;
const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=default', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errs = [];
page.on('pageerror', (e) => errs.push(String(e && e.stack || e).slice(0, 400)));
page.on('framenavigated', (f) => errs.push('NAVIGATED ' + f.url()));
await page.goto(dev.url, { waitUntil: 'load' });
await page.waitForFunction('window.__qingkong && window.__qingkong.ready === true', null, { timeout: 120000 });
await page.click('#start');
await page.waitForTimeout(1200);

const val = (f, d) => { const i = process.argv.indexOf('--' + f); return i >= 0 ? process.argv[i + 1] : d; };
const budget = +val('budget', 26), insp = +val('inspect', 1.3);
const job = page.evaluate(async ({ budget, insp }) => {
  const G = window.__qingkong;
  G.__prog = { step: 0, note: 'start', packed: 0 };
  const log = [];
  const ap = G.autopilot, g = G.game;
  const orig = ap.frames.bind(ap);
  let n = 0;
  ap.frames = async (k) => { n++; if (n % 240 === 0) G.__prog = { step: n, note: g.focus && g.focus.verb || '', packed: g.packedCount() }; return orig(k); };
  const items = await ap.playthrough({ perItemSec: budget, inspectHero: insp, inspectPlain: Math.min(0.5, insp) });
  const finale = await ap.finale();
  return { budget, items, finale, packed: g.packedCount(), total: g.items.length, phase: g.flow.phase, moved: [...g.flow.moved], memories: g.narrative.entries.length, finished: g.flow.finished, lampOff: g.flow.lampOff,
    unpacked: g.items.filter((i) => !i.packed).map((i) => ({ id: i.id, host: i.containerRef ? (i.containerRef.id || i.containerRef.label) : null, hostOpen: !!(i.containerRef && i.containerRef.open), fur: i.furniture ? i.furniture.key : null, state: i.state, vis: i.group.visible })) };
}, { budget, insp });

const t0 = Date.now();
let last = -1;
const poll = setInterval(async () => {
  try {
    const s = await page.evaluate(() => window.__qingkong.state());
    if (s.packed !== last) {
      last = s.packed;
      console.log(`  [${((Date.now() - t0) / 1000).toFixed(0).padStart(4)}s] 已装 ${s.packed}/${s.total} · 阶段 ${s.phase} · 记忆 ${s.memories} · 搬开 ${s.moved.join(',') || '-'}`);
      if (s.packed % 10 === 0 && s.packed > 0) await page.screenshot({ path: path.join(shots, `play-${String(s.packed).padStart(2, '0')}.png`) });
    }
  } catch (e) { return; }
}, 2000);

const out = await job;
clearInterval(poll);
out.seconds = +((Date.now() - t0) / 1000).toFixed(1);
out.pageerrors = errs;
writeFileSync(path.join(root, 'reports', 'playthrough.json'), JSON.stringify(out, null, 2));
await page.screenshot({ path: path.join(shots, 'play-end.png') });

const failed = out.items.filter((i) => i.id && !i.packed && !i.dropped);
console.log(`\n通关结果：装箱 ${out.packed}/${out.total} · 用时 ${out.seconds}s · 搬开家具 ${out.moved.length} 件 · 记忆 ${out.memories} 条 · 结局 ${out.finished ? '已走完' : '未走完'}`);
if (failed.length) console.log('过程失败：', failed.map((f) => `${f.id}(${f.took ? 'packed-fail' : 'no-take'})`).join(' '));
if (out.unpacked && out.unpacked.length) console.log('仍未装箱：', JSON.stringify(out.unpacked));
console.log('-> reports/playthrough.json');
await browser.close();
dev.stop();
process.exit(out.finished && out.packed === out.total ? 0 : 1);
