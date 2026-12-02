// 视觉取证：让自动驾驶走到各个机位，逐个落截图。看图一眼就能判断穿帮与否。
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startDev } from './serve.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dir = path.join(root, 'evidence', 'screens');
mkdirSync(dir, { recursive: true });

const STATIONS = [
  ['01-entry', 1.15, 1.72, -0.9, 1.2, -2.2, 500, '进门望向北墙'],
  ['02-desk', -0.9, -0.95, -0.9, 0.85, -1.95, 700, '窗下写字台'],
  ['03-window', -0.55, -1.1, -0.9, 1.5, -2.25, 600, '北窗与光柱'],
  ['04-wardrobe', -1.55, -0.5, -2.5, 1.1, 0.5, 700, '衣柜（推动前）'],
  ['05-chart', 0, 0, 0, 0, 0, 900, '推开衣柜后的身高线'],
  ['06-bed', 0.9, 0.7, 2.15, 0.5, 0.75, 700, '床与床头柜'],
  ['07-boxes', -0.1, 1.2, -0.4, 0.2, 0.4, 500, '四个分类箱'],
  ['08-sewing', 0.4, 1.05, 0.32, 0.85, 1.98, 700, '缝纫机'],
  ['09-shelf', -1.35, 1.15, -1.3, 1.1, 2.08, 700, '书架（相册/奖章/煤油灯）'],
  ['10-doorway', 1.1, 1.1, 1.15, 1.15, 2.2, 600, '门口回望'],
  ['11-underbed', 1.0, 1.0, 2.2, 0.15, 0.6, 800, '蹲下去看床底'],
  ['12-lampcord', 0.54, 0.59, 0.16, 1.98, 0.17, 800, '抬头看台灯拉绳（修复后可见可点）'],
];

const dev = startDev({ quiet: true });
await dev.ready;
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=default', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', (e) => console.log('[pageerror]', String(e && e.stack || e).slice(0, 300)));
await page.goto(dev.url, { waitUntil: 'load' });
await page.waitForFunction('window.__qingkong && window.__qingkong.ready === true', null, { timeout: 120000 });
await page.click('#start');
await page.waitForTimeout(1200);

for (const [name, x, z, tx, ty, tz, hold, note] of STATIONS) {
  const pos = name === '05-chart'
    ? await page.evaluate(async () => {
      const G = window.__qingkong, g = G.game, ap = G.autopilot, T = G.THREE;
      g.flow.goto(3);
      await ap.dragFurniture('wardrobe', { sec: 34 });
      const c = g.pop.chart.getWorldPosition(new T.Vector3());
      return [c.x + 1.3, c.z + 0.1, c.x, 1.0, c.z];
    })
    : name === '11-underbed'
      ? await page.evaluate(async () => {
        const G = window.__qingkong, ap = G.autopilot, T = G.THREE;
        ap.hold('KeyC', true); await ap.frames(30);
        return [1.0, 1.0, 2.25, 0.16, 0.55];
      })
      : [x, z, tx, ty, tz];
  await page.evaluate(async (p) => {
    const G = window.__qingkong, ap = G.autopilot, T = G.THREE;
    await ap.travelTo(p[0], p[1], { sec: 13 });
    await ap.frames(16);
    await ap.aimAt(new T.Vector3(p[2], p[3], p[4]), { sec: 0.5 });
    await ap.wait(p[5] / 1000);
  }, [...pos.slice(0, 5), hold]);
  if (name === '11-underbed') await page.evaluate(() => window.__qingkong.autopilot.hold('KeyC', false));
  await page.screenshot({ path: path.join(dir, `${name}.png`) });
  console.log(`${name}  ${note}`);
}
console.log('-> evidence/screens');
await browser.close();
dev.stop();
