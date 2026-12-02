import { chromium } from 'playwright';
import { startDev } from './serve.mjs';
const dev = startDev({ quiet: true });
await dev.ready;
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=default', '--enable-unsafe-swiftshader'] });
const page = await b.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', (e) => console.log('[pageerror]', String(e.stack || e).slice(0, 300)));
await page.goto(dev.url);
await page.waitForFunction('window.__qingkong && window.__qingkong.ready');
await page.click('#start');
await page.waitForTimeout(1000);
const r = await page.evaluate(async () => {
  const g = window.__qingkong.game, ap = window.__qingkong.autopilot;
  const F = (n) => +Number(n).toFixed(2);
  const colliders = g.player.colliders.filter((c) => !c.disabled).map((c) => ({
    o: c.owner || '?', x: F(c.x), z: F(c.z), hw: F(c.hw), hd: F(c.hd), h: F(c.h ?? -1), stand: c.stand,
  }));
  const item = g.items.find((i) => i.kind === 'mug');
  const w = ap.worldOf(item.id);
  const sp = ap.standPoint(item.id);
  const ring = [];
  for (const rad of [0.6, 0.86, 1.1]) for (let k = 0; k < 8; k++) {
    const ang = (k / 8) * Math.PI * 2;
    const x = w.x + Math.sin(ang) * rad, z = w.z + Math.cos(ang) * rad;
    ring.push([F(rad), k, ap.free(x, z, 0.12) ? 1 : 0]);
  }
  const trace = [];
  const iv = setInterval(() => trace.push([F(ap.p.pos.x), F(ap.p.pos.z), F(ap.p.yaw)]), 400);
  const rest = await ap.travelTo(sp.stand.x, sp.stand.z, { sec: 10 });
  clearInterval(iv);
  await ap.aimAt(sp.target, { sec: 0.35 });
  await ap.frames(10);
  const ray = new g.interact.ray.constructor();
  ray.setFromCamera({ x: 0, y: 0 }, g.stage.camera);
  const chain = ray.intersectObjects(g.interact.pickables, true).slice(0, 4).map((h) => {
    let o = h.object; while (o && !o.userData.target) o = o.parent;
    return { d: F(h.distance), hit: h.object.name || h.object.type, target: o ? o.name + ':' + o.userData.target.type : 'NO-TARGET' };
  });
  return {
    itemWorld: [F(w.x), F(w.y), F(w.z)], eye: F(ap.p.eye), radius: F(g.player.radius),
    stand: [F(sp.stand.x), F(sp.stand.z)], rest: F(rest), reachMax: g.interact.ray.far,
    ring: ring.filter((r) => r[2] === 0).slice(0, 12),
    trace, colliders,
    focus: g.focus && { type: g.focus.type, verb: g.focus.verb, ok: g.focus.ok, d: F(g.focus.distance || 0) }, chain,
  };
});
console.log(JSON.stringify(r));
await b.close(); dev.stop();
