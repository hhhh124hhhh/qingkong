import { chromium } from 'playwright';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startDev } from './serve.mjs';
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dev = startDev({ quiet: true }); await dev.ready;
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=default', '--enable-unsafe-swiftshader'] });
const page = await b.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', (e) => console.log('[pageerror]', String(e && e.stack || e).slice(0, 300)));
await page.goto(dev.url); await page.waitForFunction('window.__qingkong && window.__qingkong.ready');
await page.click('#start'); await page.waitForTimeout(900);
const ids = process.argv.slice(2);
const r = await page.evaluate(async (ids) => {
  const G = window.__qingkong, g = G.game, ap = G.autopilot, T = G.THREE;
  const F = (n) => +Number(n).toFixed(2);
  g.flow.goto(3);
  g.flow.hasKey = true; // 当作钥匙已经拿到，单独验木匣这一链
  const out = [];
  for (const id of ids) {
    const it = g.pop.byId.get(id).item;
    ap.deadline = performance.now() + 40000;
    const rec = { id };
    const host = it.containerRef || null;
    if (host && !(host.open || host.pulled > 0.1 || host.swing > 0.1)) rec.host = await ap.openContainerBy(host);
    if (host && host.isContainer) rec.hostItem = await ap.openContainerBy(host);
    else if (!host && it.furniture && it.furniture.containers.some((c) => c.kind === 'door')) {
      const door = it.furniture.containers.find((c) => c.kind === 'door');
      rec.door = await ap.openContainerBy(door);
      if (rec.door && rec.door.ok) rec.swing = F(door.swing);
    }
    rec.tk = await ap.take(id, { inspectSec: 0.2 });
    if (rec.tk.ok) rec.pk = await ap.pack(rec.tk.id, { boxIndex: 0 });
    if (g.carry.held) { await ap.tap('KeyF'); await ap.frames(24); }
    ap.deadline = 0;
    out.push(rec);
  }
  return out;
}, ids);
console.log(JSON.stringify(r));
await b.close(); dev.stop();
