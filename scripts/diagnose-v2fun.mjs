// 诊断 V2Fun 替换件：打印每件的世界位置、尺寸、父级是否有效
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
page.on('console', (m) => { if (m.type() === 'warning' || m.type() === 'error') console.log('[console]', m.text().slice(0, 220)); });

await page.goto(dev.url, { waitUntil: 'load' });
await page.waitForFunction('window.__qingkong && window.__qingkong.ready === true', null, { timeout: 120000 });
await page.click('#start');
await page.waitForTimeout(3000);

const out = await page.evaluate(() => {
  const G = window.__qingkong, T = G.THREE;
  const res = { v2fun: G.v2fun || {}, items: {} };
  for (const id of ['radio', 'shoes-his', 'key-brass', 'wall-clock', 'glasses-read', 'watch-his', 'mug-award', 'lamp-oil', 'suitcase', 'medal', 'shirt-his', 'thimble', 'wooden-box', 'cloth-tiger']) {
    const slot = G.game.pop.byId.get(id);
    if (!slot) { res.items[id] = 'no-slot'; continue; }
    const it = slot.item;
    const g = it.group;
    const wp = g.getWorldPosition(new T.Vector3());
    const bb = new T.Box3().setFromObject(g);
    const sz = bb.getSize(new T.Vector3());
    res.items[id] = {
      parent: g.parent ? (g.parent.name || g.parent.type) : null,
      world: [+wp.x.toFixed(3), +wp.y.toFixed(3), +wp.z.toFixed(3)],
      bbox: [+sz.x.toFixed(3), +sz.y.toFixed(3), +sz.z.toFixed(3)],
      inScene: !!g.parent,
      visible: g.visible,
    };
  }
  return res;
});
console.log(JSON.stringify(out, null, 1));

await browser.close();
dev.stop();
