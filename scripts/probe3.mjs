// 单件锁定诊断：走完整 approach+aim 流程，打印站位、眼睛高度、射线第一个认领者。
// 带 --pack 时再走一遍「拿起→装箱」，把每一步的返回都打出来。
import { chromium } from 'playwright';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startDev } from './serve.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const args = process.argv.slice(2);
const doPack = args.includes('--pack');
const nums = args.filter((a) => /^-?\d+$/.test(a)).map(Number);
const from = nums.length ? nums[0] : 0;
const to = nums.length > 1 ? nums[1] : from + 1;

const dev = startDev({ quiet: true });
await dev.ready;
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=default', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', (e) => console.log('[pageerror]', String(e && e.stack || e).slice(0, 300)));
await page.goto(dev.url, { waitUntil: 'load' });
await page.waitForFunction('window.__qingkong && window.__qingkong.ready === true', null, { timeout: 120000 });
await page.click('#start');
await page.waitForTimeout(1200);

const rows = await page.evaluate(async ({ from, to, doPack }) => {
  const G = window.__qingkong, g = G.game, ap = G.autopilot, T = G.THREE;
  const F = (n) => +Number(n).toFixed(2);
  const order = g.items.slice().sort((a, b) => (a.phase - b.phase) || (a.year - b.year));
  const out = [];
  for (let i = from; i < Math.min(to, order.length); i++) {
    const item = order[i];
    const t0 = performance.now();
    ap.deadline = t0 + 30000;
    const rec = { i, id: item.id, phase: item.phase };
    const sp = ap.standPoint(item.id);
    rec.stand = sp ? [F(sp.stand.x), F(sp.stand.z)] : null;
    rec.crouch = !!(sp && sp.crouch);
    rec.focus = await ap.focusOn(item.id);
    if (rec.focus) {
      await ap.tap('KeyE');
      await ap.frames(24);
      rec.held = g.carry.held && g.carry.held.item.id;
      if (doPack && g.carry.held) {
        const pk = await ap.pack(item.id, { boxIndex: 0 });
        rec.pack = { ok: pk.ok, aimed: pk.aimed, boxed: pk.boxed, focus: pk.focus };
        rec.packed = g.packedCount();
      }
      if (g.carry.held) { await ap.tap('KeyF'); await ap.frames(24); }
    } else {
      const cam = g.stage.camera, cw = cam.getWorldPosition(new T.Vector3());
      const ray = new T.Raycaster(cw, cam.getWorldDirection(new T.Vector3()), 0, 4);
      rec.pos = [F(ap.p.pos.x), F(ap.p.pos.z)];
      rec.eye = F(ap.p.eye);
      rec.pitch = F(ap.p.pitch);
      const w = ap.worldOf(item.id);
      rec.want = [F(w.x), F(w.y), F(w.z)];
      rec.dist = F(w.distanceTo(cw));
      rec.chain = ray.intersectObjects(g.interact.pickables, true).slice(0, 3).map((h) => {
        let o = h.object; while (o && !o.userData.target) o = o.parent;
        return [F(h.distance), o ? o.name : 'none', o && o.userData.target ? o.userData.target.type : '-'];
      });
    }
    ap.deadline = 0;
    rec.ms = Math.round(performance.now() - t0);
    out.push(rec);
  }
  return out;
}, { from, to, doPack });

for (const r of rows) console.log(JSON.stringify(r));
const boxes = await page.evaluate(() => {
  const G = window.__qingkong, g = G.game, ap = G.autopilot;
  const F = (n) => +Number(n).toFixed(2);
  return g.sorting.boxes.map((b) => {
    const st = ap.boxStations(b);
    const w = b.group.getWorldPosition(new G.THREE.Vector3());
    return { label: b.label, at: [F(w.x), F(w.z)], n: st.length, first: st[0] ? [F(st[0].stand.x), F(st[0].stand.z)] : null, pos: [F(ap.p.pos.x), F(ap.p.pos.z)] };
  });
});
console.log('BOXES ' + JSON.stringify(boxes));
await browser.close();
dev.stop();
