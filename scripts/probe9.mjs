// 真机态诊断：先按正常流程自动驾驶通关，然后对「仍然卡住的遗物」打印
// 宿主容器的站位候选、准星实际咬住的物件、以及 12 层命中链。
// 与 probe8 的区别：不 strip、不模拟，房间就是通关失败那一刻的样子。
// 用法：node scripts/probe9.mjs [--budget 30]
import { chromium } from 'playwright';
import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startDev } from './serve.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
mkdirSync(path.join(root, 'reports'), { recursive: true });
const argv = process.argv.slice(2);
const val = (f, d) => { const i = argv.indexOf('--' + f); return i >= 0 ? argv[i + 1] : d; };
const budget = +val('budget', 30);

const dev = startDev({ quiet: true });
await dev.ready;
const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=default', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', (e) => console.log('[pageerror]', String(e && e.stack || e).slice(0, 300)));
await page.goto(dev.url, { waitUntil: 'load' });
await page.waitForFunction('window.__qingkong && window.__qingkong.ready === true', null, { timeout: 120000 });
await page.click('#start');
await page.waitForTimeout(1200);

const out = await page.evaluate(async ({ budget }) => {
  const G = window.__qingkong, g = G.game, ap = G.autopilot, T = G.THREE;
  const F = (n) => +Number(n).toFixed(2);
  const chain = (to, deep = 12) => {
    const eye = g.stage.camera.getWorldPosition(new T.Vector3());
    const dir = g.stage.camera.getWorldDirection(new T.Vector3());
    const ray = new T.Raycaster(eye, dir, 0, 3.6);
    const hits = ray.intersectObjects(g.interact.pickables, true).slice(0, deep).map((h) => {
      let o = h.object; while (o && !o.userData.target) o = o.parent;
      const t = o && o.userData.target;
      return [F(h.distance), h.object.name || 'anon', t ? t.type + ':' + (t.item ? t.item.id : t.container ? (t.container.label || t.container.kind) : t.box ? 'box' : t.furniture ? t.furniture.key : '?') : 'none'];
    });
    return { eye: [F(eye.x), F(eye.y), F(eye.z)], d: F(eye.distanceTo(to)), hits };
  };
  const log = { budget, run: null, left: [] };
  const items = await ap.playthrough({ perItemSec: budget, inspectHero: 1.3, inspectPlain: 0.45 });
  log.run = { packed: g.packedCount(), total: g.items.length, finished: g.flow.finished, lampOff: g.flow.lampOff, moved: [...g.flow.moved], memories: g.narrative.entries.length };
  ap.deadline = 0;
  for (const it of g.items.filter((i) => !i.packed)) {
    const e = { id: it.id, name: it.name, phase: it.phase, furniture: it.furniture && it.furniture.key, host: it.containerRef && it.containerRef.id };
    const bb = new T.Box3().setFromObject(it.group);
    e.at = [F(bb.getCenter(new T.Vector3()).x), F(bb.min.y), F(bb.max.y)];
    e.stances = ap.standPoints(it.id).length;
    if (it.containerRef) {
      const c = it.containerRef;
      const node = c.front || c.panel || c.pivot || c.lid || (c.item && c.item.lid);
      e.hostKind = c.kind; e.hostOpen = !!c.open; e.hostPulled = F(c.pulled || 0); e.hostSwing = F(c.swing || 0);
      e.hostOwner = (c.owner || c.furniture) && ((c.owner || c.furniture).key || null);
      e.hostNode = !!node;
      if (node) {
        const cb = new T.Box3().setFromObject(node);
        e.hostAt = [F(cb.getCenter(new T.Vector3()).x), F(cb.getCenter(new T.Vector3()).y), F(cb.getCenter(new T.Vector3()).z)];
      }
      // 站位候选能不能算出来（focusContainer 的 cands 是私有的，这里用同一套几何口径重算）
      if (node && e.hostAt) {
        const w = new T.Vector3(...e.hostAt);
        const owner = c.owner || c.furniture || null;
        const yaw = owner && owner.yaw !== undefined ? owner.yaw : 0;
        const face = [Math.sin(yaw) * (c.kind === 'drawer' ? (c.dir || 1) : 1), Math.cos(yaw) * (c.kind === 'drawer' ? (c.dir || 1) : 1)];
        const cands = [];
        for (const mode of [0, 1]) {
          for (const rad of [0.52, 0.68, 0.86, 1.04]) {
            for (let s = -3; s <= 3; s++) {
              const ang = Math.atan2(face[0], face[1]) + s * 0.32;
              const x = w.x + Math.sin(ang) * rad, z = w.z + Math.cos(ang) * rad;
              if (!ap.free(x, z, 0.1, mode && owner && owner.key ? [owner.key] : [])) continue;
              if (Math.hypot(rad, ap.p.eye - w.y) > 1.58) continue;
              cands.push([F(x), F(z), F(rad), mode]);
            }
            if (cands.length) break;
          }
          if (cands.length) break;
        }
        e.hostCands = cands.length;
        e.hostCandTop = cands.slice(0, 4);
        e.eyeNow = F(ap.p.eye);
        // 从当前位置瞄容器正面，看准星上是谁
        await ap.aimAt(w, { sec: 0.3 }); await ap.frames(8);
        e.hostAim = { focus: g.focus ? [g.focus.type, g.focus.item ? g.focus.item.id : g.focus.container ? (g.focus.container.label || g.focus.container.kind) : g.focus.furniture ? g.focus.furniture.key : '', !!g.focus.ok, g.focus.why || ''] : null, ...chain(w) };
        e.hostOpenTry = await ap.openContainerBy(c);
        e.hostAfter = { open: !!c.open, pulled: F(c.pulled || 0), swing: F(c.swing || 0) };
      }
    }
    e.openHost = await ap.focusOn(it.id, { anyItem: true });
    if (e.openHost) { const f = g.focus; e.focusNow = f && [f.type, f.item ? f.item.id : '', f.ok]; }
    log.left.push(e);
  }
  log.finalPacked = g.packedCount();
  return log;
}, { budget });

writeFileSync(path.join(root, 'reports', 'probe9.json'), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out.run), '->', 'still', out.left.length, 'left');
for (const e of out.left) console.log(JSON.stringify(e));
await browser.close();
dev.stop();
