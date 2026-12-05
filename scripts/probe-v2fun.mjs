// 验证 V2Fun 替换件：
//  - 挂钟这类"本来就在墙上/抽屉里"的件，直接从房间内看向它的真实位置
//  - 其余件临时摆到空地拍特写，拍完还原（位置 + 可见性）
import { chromium } from 'playwright';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startDev } from './serve.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dir = path.join(root, 'evidence', 'screens');

const dev = startDev({ quiet: true });
await dev.ready;
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=default', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', (e) => console.log('[pageerror]', String(e && e.stack || e).slice(0, 200)));

await page.goto(dev.url, { waitUntil: 'load' });
await page.waitForFunction('window.__qingkong && window.__qingkong.ready === true', null, { timeout: 120000 });
await page.click('#start');
await page.waitForTimeout(2500);

// 1) 挂钟：站在房间中间看西墙上的它
await page.evaluate(async () => {
  const G = window.__qingkong, ap = G.autopilot, T = G.THREE;
  const g = G.game.pop.byId.get('wall-clock').item.group;
  const p = g.getWorldPosition(new T.Vector3());
  console.log('wall-clock at', p.x.toFixed(2), p.y.toFixed(2), p.z.toFixed(2));
  await ap.travelTo(p.x + 1.6, p.z + 0.4, { sec: 9 });
  await ap.frames(14);
  await ap.aimAt(new T.Vector3(p.x, p.y, p.z), { sec: 0.8 });
  await ap.wait(0.5);
});
await page.screenshot({ path: path.join(dir, 'v2f-wall-clock-onwall.png') });
console.log('v2f-wall-clock-onwall');

// 2) 其余件：摆到空地拍
const POSE = {
  'glasses-read': { pos: [0.85, 0.05, 1.45], look: [0.85, 0.08, 1.45], back: 0.5 },
  'watch-his': { pos: [0.85, 0.05, 1.45], look: [0.85, 0.07, 1.45], back: 0.45 },
};
for (const id of Object.keys(POSE)) {
  const p = POSE[id];
  await page.evaluate(async ([id, p]) => {
    const G = window.__qingkong, ap = G.autopilot, T = G.THREE;
    const g = G.game.pop.byId.get(id).item.group;
    g.userData.__home = { parent: g.parent, pos: g.position.clone(), quat: g.quaternion.clone(), vis: g.visible };
    G.game.scene.attach(g);
    g.position.set(p.pos[0], p.pos[1], p.pos[2]);
    g.visible = true;
    g.updateMatrixWorld(true);
    await ap.travelTo(p.pos[0], p.pos[2] + p.back, { sec: 8 });
    await ap.frames(14);
    await ap.aimAt(new T.Vector3(p.look[0], p.look[1], p.look[2]), { sec: 0.7 });
    await ap.wait(0.5);
  }, [id, p]);
  await page.screenshot({ path: path.join(dir, `v2f-${id}-closeup.png`) });
  console.log(`v2f-${id}-closeup`);
  await page.evaluate((id) => {
    const G = window.__qingkong;
    const g = G.game.pop.byId.get(id).item.group;
    const h = g.userData.__home;
    h.parent.add(g);
    g.position.copy(h.pos);
    g.quaternion.copy(h.quat);
    g.visible = h.vis;
    g.updateMatrixWorld(true);
  }, id);
}

await browser.close();
dev.stop();
