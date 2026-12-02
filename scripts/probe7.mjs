// 木匣盒盖聚焦诊断：打印候选站位数量，以及站定后准星第一个认领者到底是谁。
import { chromium } from 'playwright';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startDev } from './serve.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dev = startDev({ quiet: true });
await dev.ready;
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=default', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', (e) => console.log('[pageerror]', String(e && e.stack || e).slice(0, 300)));
await page.goto(dev.url, { waitUntil: 'load' });
await page.waitForFunction('window.__qingkong && window.__qingkong.ready === true', null, { timeout: 120000 });
await page.click('#start');
await page.waitForTimeout(1200);

const out = await page.evaluate(async () => {
  const G = window.__qingkong, g = G.game, ap = G.autopilot, T = G.THREE;
  const F = (n) => +Number(n).toFixed(2);
  const log = [];
  g.flow.goto(2);
  g.flow.hasKey = true;
  const box = g.pop.byId.get('wooden-box').item;
  const w = new T.Box3().setFromObject(box.lid).getCenter(new T.Vector3());
  const wb = box.group.getWorldPosition(new T.Vector3());
  log.push({ step: 'box', lid: [F(w.x), F(w.y), F(w.z)], grp: [F(wb.x), F(wb.y), F(wb.z)], open: box.open, lidName: box.lid && box.lid.name, furn: box.furniture && box.furniture.key });
  log.push({ step: 'doors', r: g.furniture.wardrobe.containers.map((c) => ({ k: c.kind, open: c.open, label: c.label })) });
  const od = await ap.openContainerBy(g.furniture.wardrobe.containers.find((c) => c.kind === 'door'));
  log.push({ step: 'openDoor', od });
  // 直接复制 focusContainer 的候选生成，看数量与站位
  const node = box.front || box.panel || box.pivot || box.lid;
  const bb = new T.Box3().setFromObject(node);
  const c = bb.getCenter(new T.Vector3());
  const owner = box.owner || box.furniture;
  const yaw = owner && owner.yaw !== undefined ? owner.yaw : 0;
  const ignore = owner && owner.key ? [owner.key] : [];
  const cands = [];
  for (const mode of [0, 1]) {
    for (const rad of [0.52, 0.68, 0.86, 1.04]) {
      for (let s = -3; s <= 3; s++) {
        const ang = Math.atan2(Math.sin(yaw) * 1, Math.cos(yaw) * 1) + s * 0.32;
        const x = c.x + Math.sin(ang) * rad, z = c.z + Math.cos(ang) * rad;
        if (!ap.free(x, z, 0.1, mode ? ignore : [])) continue;
        if (Math.hypot(rad, ap.p.eye - c.y) > 1.58) continue;
        cands.push({ x, z, mode, rad, s });
      }
      if (cands.length) break;
    }
    if (cands.length) break;
  }
  log.push({ step: 'cands', n: cands.length, yaw: F(yaw), list: cands.slice(0, 6).map((q) => [F(q.x), F(q.z), q.mode, F(q.rad), q.s]) });
  for (const q of cands.slice(0, 3)) {
    await ap.travelTo(q.x, q.z, { sec: 12 });
    await ap.frames(16);
    await ap.aimAt(new T.Vector3(c.x, c.y, c.z), { sec: 0.35 });
    await ap.frames(10);
    const eye = g.stage.camera.getWorldPosition(new T.Vector3());
    const ray = new T.Raycaster(eye, g.stage.camera.getWorldDirection(new T.Vector3()), 0, 3.4);
    const hits = ray.intersectObjects(g.interact.pickables, true).slice(0, 4).map((h) => {
      let o = h.object; while (o && !o.userData.target) o = o.parent;
      const t = o && o.userData.target;
      return [F(h.distance), t ? t.type + (t.container ? ':' + t.container.label : '') + (t.item ? ':' + t.item.id : '') : 'none'];
    });
    log.push({ step: 'aim', at: [F(q.x), F(q.z)], mode: q.mode, dist: F(eye.distanceTo(c)), focus: g.focus ? [g.focus.type, g.focus.ok, g.focus.container ? g.focus.container.label : g.focus.item ? g.focus.item.id : ''] : null, hits });
  }
  return log;
});
for (const l of out) console.log(JSON.stringify(l));
await browser.close();
dev.stop();
