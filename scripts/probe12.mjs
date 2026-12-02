// 关灯那一拍为什么瞄不上：站位是否被纸箱占掉 + 实际 focus 落到谁身上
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
  const G = window.__qingkong, g = G.game, ap = G.autopilot, T = G.THREE;
  const wait = (s) => ap.frames(Math.round(s * 60));
  g.flow.goto(3);
  g.flow.readyToLeave();
  const pull = g.room.lamp && g.room.lamp.pull;
  const bb = new T.Box3().setFromObject(pull);
  const w = bb.getCenter(new T.Vector3());
  const rings = {};
  for (const rad of [0.62, 0.8, 1.0, 1.25]) {
    let n = 0;
    for (let k = 0; k < 24; k++) {
      const ang = (k / 24) * Math.PI * 2;
      if (ap.free(w.x + Math.sin(ang) * rad, w.z + Math.cos(ang) * rad, 0.1)) n++;
    }
    rings[rad] = n;
  }
  const rows = [];
  for (const rad of [0.62, 0.8, 1.0, 1.25, 1.5]) {
    for (let k = 0; k < 8; k++) {
      const ang = (k / 8) * Math.PI * 2;
      const x = w.x + Math.sin(ang) * rad, z = w.z + Math.cos(ang) * rad;
      if (!ap.free(x, z, 0.1)) continue;
      await ap.travelTo(x, z, { sec: 9 });
      await ap.frames(10);
      for (const hy of [w.y, w.y + 0.16, w.y - 0.2]) {
        await ap.aimAt(new T.Vector3(w.x, hy, w.z), { sec: 0.2 });
        await ap.frames(6);
        const f = g.focus;
        rows.push({ rad: +rad.toFixed(2), ang: Math.round(ang * 57), hy: +hy.toFixed(2), eye: +ap.p.eye.toFixed(2),
          focus: f ? [f.type, f.container ? 'c' : '', f.ok, +(f.distance || 0).toFixed(2), f.why || ''] : null });
        if (f && f.type === 'lamp' && f.ok) { ap.tap('KeyE'); await wait(1.0); break; }
      }
      if (g.flow.lampOff) break;
    }
    if (g.flow.lampOff) break;
  }
  return { pullBox: [bb.min.toArray(), bb.max.toArray()], lampPos: [g.room.lamp.group.position.x, g.room.lamp.group.position.y, g.room.lamp.group.position.z],
    freeByRing: rings, lampOff: g.flow.lampOff, picked: g.interact.pickables.length, rows: rows.slice(-14) };
});
console.log(JSON.stringify(out, null, 1));
if (errs.length) console.log('errors', errs.slice(0, 3));
await browser.close();
dev.stop();
