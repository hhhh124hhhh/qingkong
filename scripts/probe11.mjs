// 空手能不能把拉开的抽屉/柜门推回去（直接同步调 press，不等 rAF 覆盖 focus）
// + 拉开的抽屉会不会抢走相邻那格的准星
import { startDev } from './serve.mjs';
import { chromium } from 'playwright';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dev = startDev({ quiet: true });
await dev.ready;
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=default', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1100, height: 700 } });
const errs = [];
page.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
await page.goto(dev.url, { waitUntil: 'load' });
await page.waitForFunction('window.__qingkong && window.__qingkong.ready === true', null, { timeout: 120000 });
await page.evaluate(() => document.getElementById('start').click());
await page.waitForTimeout(1500);

const out = await page.evaluate(async () => {
  const G = window.__qingkong, g = G.game, ap = G.autopilot;
  const wait = (s) => ap.frames(Math.round(s * 60));
  const log = [];
  const press = (f) => { g.interact.focus = f; const r = g.interact.press(); g.interact.focus = null; return r; };
  const desk = g.furniture.desk;
  g.flow.phase = 3;
  for (const c of desk.containers) {
    const opened = press({ type: 'drawer', container: c, furniture: desk, ok: true, verb: '拉开', distance: 0.6 });
    await wait(1.0);
    const isOpen = !!c.open;
    const closed = press({ type: 'drawer', container: c, furniture: desk, ok: true, verb: '推进去', distance: 0.6 });
    await wait(1.2);
    log.push({ t: 'empty-hand-toggle', label: c.label, pressOpen: !!opened, isOpen, pressClose: !!closed, isShut: !c.open });
  }
  // 柜门
  const wd = g.furniture.wardrobe;
  const door = wd.containers.find((c) => c.kind === 'door');
  press({ type: 'cabinet', furniture: wd, container: door, ok: true, verb: '打开柜门', distance: 0.8 });
  await wait(1.2);
  const anyOpen = wd.containers.some((c) => c.open);
  press({ type: 'cabinet', furniture: wd, container: door, ok: true, verb: '关上柜门', distance: 0.8 });
  await wait(1.2);
  log.push({ t: 'empty-hand-door', opened: anyOpen, shut: !wd.containers.some((c) => c.open) });
  // 真走位：拉开第 3 格后瞄第 1 格
  const d0 = desk.containers[0], d2 = desk.containers[2];
  d2.target = 1; await wait(1.2);
  const ok = await ap.focusContainer(d0);
  const f = g.focus;
  log.push({
    t: 'aim-shut-sibling', d2open: !!d2.open, focusOk: ok,
    got: f && f.container ? 'idx' + desk.containers.indexOf(f.container) + (f.container.open ? '-open' : '-shut') : f && f.type,
    tries: (ap.lastContainerTries || []).slice(-5),
  });
  d2.target = 0; await wait(0.8);
  return log;
});
console.log(JSON.stringify(out, null, 1));
if (errs.length) console.log('errors', errs.slice(0, 3));
await browser.close();
dev.stop();
