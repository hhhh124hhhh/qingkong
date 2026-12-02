// 容器站位网格解剖：对指定家具的每个抽屉，逐 (半径, 角度) 打印
// free(mode0/mode1)、斜距、以及真站过去+蹲下之后准星上到底是谁。
// 用法：node scripts/probe10.mjs                 # 默认 desk+dresser 全部抽屉
//      node scripts/probe10.mjs dresser:0 desk:0 # 只看某几个
import { chromium } from 'playwright';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startDev } from './serve.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const sel = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const dev = startDev({ quiet: true });
await dev.ready;
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=default', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', (e) => console.log('[pageerror]', String(e && e.stack || e).slice(0, 300)));
await page.goto(dev.url, { waitUntil: 'load' });
await page.waitForFunction('window.__qingkong && window.__qingkong.ready === true', null, { timeout: 120000 });
await page.click('#start');
await page.waitForTimeout(1200);

const out = await page.evaluate(async ({ sel }) => {
  const G = window.__qingkong, g = G.game, ap = G.autopilot, T = G.THREE;
  const F = (n) => +Number(n).toFixed(2);
  const v = (x, y, z) => new T.Vector3(x, y, z);
  const chain = () => {
    const eye = g.stage.camera.getWorldPosition(new T.Vector3());
    const dir = g.stage.camera.getWorldDirection(new T.Vector3());
    const ray = new T.Raycaster(eye, dir, 0, 3.6);
    return ray.intersectObjects(g.interact.pickables, true).slice(0, 10).map((h) => {
      let o = h.object; while (o && !o.userData.target) o = o.parent;
      const t = o && o.userData.target;
      return [F(h.distance), h.object.name || 'anon', t ? t.type + ':' + (t.item ? t.item.id : t.container ? (t.container.label || t.container.kind) : t.furniture ? t.furniture.key : '?') : 'none'];
    });
  };
  ap.deadline = 0;
  g.flow.goto(3);
  g.flow.hasKey = true;
  const rows = [];
  const targets = sel.length ? sel : ['desk:0', 'desk:1', 'desk:2', 'dresser:0', 'dresser:1', 'dresser:2', 'dresser:3'];
  for (const key of targets) {
    const [fk, di] = key.split(':');
    const f = g.furniture[fk];
    if (!f) { rows.push({ key, err: 'no-furniture' }); continue; }
    const c = f.containers.filter((x) => x.kind === 'drawer')[Number(di)];
    if (!c) { rows.push({ key, err: 'no-drawer' }); continue; }
    const node = c.front || c.panel;
    const bb = new T.Box3().setFromObject(node);
    const w = bb.getCenter(new T.Vector3());
    const yaw = f.yaw !== undefined ? f.yaw : 0;
    const face = [Math.sin(yaw) * (c.kind === 'drawer' ? (c.dir || 1) : 1), Math.cos(yaw) * (c.kind === 'drawer' ? (c.dir || 1) : 1)];
    const base = { key, label: c.label, at: [F(w.x), F(w.y), F(w.z)], open: !!c.open, eyeStand: F(ap._eyeStand || Math.max(ap.p.eye, 1.5)) };
    // 站位网格：和 focusContainer 同一套口径，但把每一项的通过/失败都记下来
    const grid = [];
    for (const rad of [0.52, 0.68, 0.86, 1.04]) {
      for (let s = -3; s <= 3; s++) {
        const ang = Math.atan2(face[0], face[1]) + s * 0.32;
        const x = w.x + Math.sin(ang) * rad, z = w.z + Math.cos(ang) * rad;
        const f0 = ap.free(x, z, 0.1, []);
        const f1 = ap.free(x, z, 0.1, [f.key]);
        grid.push([F(rad), s, F(x), F(z), f0 ? 1 : 0, f1 ? 1 : 0, F(Math.hypot(rad, Math.max(ap.p.eye, 1.5) - w.y))]);
      }
    }
    base.grid = grid;
    base.free0 = grid.filter((r) => r[4]).length;
    base.free1 = grid.filter((r) => r[5]).length;
    base.reachOk = grid.filter((r) => r[5] && r[6] <= 1.58).length;
    rows.push(base);
    // 实际走位试验：站直 / 蹲下各一次
    for (const mode of [0, 1]) {
      for (const s of [0, 1, 2, -1, -2]) {
        const rad = 0.68, ang = Math.atan2(face[0], face[1]) + s * 0.32;
        const x = w.x + Math.sin(ang) * rad, z = w.z + Math.cos(ang) * rad;
        if (!ap.free(x, z, 0.1, mode ? [f.key] : [])) continue;
        for (const cr of [false, true]) {
          await ap.travelTo(x, z, { sec: 10 });
          await ap.frames(10);
          ap.hold('KeyC', cr);
          await ap.frames(20);
          await ap.aimAt(w, { sec: 0.4 });
          await ap.frames(10);
          const fc = g.focus;
          rows.push({ key, mode, s, crouch: cr, stand: [F(ap.p.pos.x), F(ap.p.pos.z)], eye: F(ap.p.eye), d: F(ap.p.pos.distanceTo(v(w.x, ap.p.eye, w.z))), focus: fc ? [fc.type, fc.item ? fc.item.id : fc.container ? fc.container.label : fc.furniture ? fc.furniture.key : '', !!fc.ok, fc.why || ''] : null, hits: chain() });
          ap.hold('KeyC', false);
        }
        await ap.frames(8);
      }
    }
  }
  return rows;
}, { sel });

for (const r of out) console.log(JSON.stringify(r));
await browser.close();
dev.stop();
