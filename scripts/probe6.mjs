// 装箱失败诊断：拿起指定遗物，走到 0 号分类箱站位，逐步扫俯仰，打印每一步准星认领到什么。
import { chromium } from 'playwright';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startDev } from './serve.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const id = process.argv[2] || 'cloth-tiger';
const dev = startDev({ quiet: true });
await dev.ready;
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=default', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', (e) => console.log('[pageerror]', String(e && e.stack || e).slice(0, 300)));
await page.goto(dev.url, { waitUntil: 'load' });
await page.waitForFunction('window.__qingkong && window.__qingkong.ready === true', null, { timeout: 120000 });
await page.click('#start');
await page.waitForTimeout(1200);

const out = await page.evaluate(async (id) => {
  const G = window.__qingkong, g = G.game, ap = G.autopilot, T = G.THREE;
  const F = (n) => +Number(n).toFixed(2);
  const log = [];
  g.flow.goto(3);
  g.flow.hasKey = true;
  const host = g.pop.byId.get(id)?.item?.containerRef;
  if (host) log.push({ step: 'openHost', r: await ap.openContainerBy(host) });
  const tk = await ap.take(id, { inspectSec: 0.1 });
  log.push({ step: 'take', tk: { ok: tk.ok, got: tk.got } });
  if (!g.carry.held) return { log, err: 'not-held' };
  const box = g.sorting.boxes[0];
  const bw = box.group.getWorldPosition(new T.Vector3());
  log.push({ step: 'boxWorld', at: [F(bw.x), F(bw.y), F(bw.z)], half: box.group.children.length });
  const st = ap.boxStations(box);
  log.push({ step: 'stations', n: st.length, first: st[0] ? [F(st[0].stand.x), F(st[0].stand.z), F(st[0].target.y)] : null });
  const s = st[0];
  await ap.travelTo(s.stand.x, s.stand.z, { sec: 12 });
  await ap.hold('KeyC', true);
  await ap.frames(20);
  const eye = g.stage.camera.getWorldPosition(new T.Vector3());
  const d = eye.distanceTo(s.target);
  log.push({ step: 'stance', pos: [F(ap.p.pos.x), F(ap.p.pos.z)], eye: F(ap.p.eye), pitch: F(ap.p.pitch), target: [F(s.target.x), F(s.target.y), F(s.target.z)], dist: F(d), reach: 2.0 });
  // 扫一遍俯仰，看谁在准星上
  for (const dy of [0.0, -0.1, -0.2, 0.1]) {
    await ap.aimAt(new T.Vector3(s.target.x, s.target.y + dy, s.target.z), { sec: 0.3 });
    await ap.frames(8);
    const f = g.focus;
    const ray = new T.Raycaster(eye, g.stage.camera.getWorldDirection(new T.Vector3()), 0, 3.2);
    const hits = ray.intersectObjects(g.interact.pickables, true).slice(0, 4).map((h) => {
      let o = h.object; while (o && !o.userData.target) o = o.parent;
      const t = o && o.userData.target;
      return [F(h.distance), t ? (t.type + (t.box ? ':' + t.box.label : '') + (t.item ? ':' + t.item.id + '/' + t.item.state : '')) : 'none', o ? !!o.visible : false];
    });
    log.push({ step: 'sweep', dy, focus: f ? [f.type, f.box ? f.box.label : '', f.ok] : null, hits });
  }
  await ap.hold('KeyC', false);
  return { log };
}, id);
for (const l of out.log) console.log(JSON.stringify(l));
if (out.err) console.log('ERR', out.err);
await browser.close();
dev.stop();
