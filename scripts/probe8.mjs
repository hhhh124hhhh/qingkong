// 通用可达性诊断：对任意遗物打印包围盒、候选站位、站定后准星上到底是谁。
import { chromium } from 'playwright';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startDev } from './serve.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const argv = process.argv.slice(2); const MOVE = argv.includes('--move'); const STRIP = argv.includes('--strip'); const LIVE = argv.includes('--live'); let ids = argv.filter((a) => !a.startsWith('--'));
const dev = startDev({ quiet: true });
await dev.ready;
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=default', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', (e) => console.log('[pageerror]', String(e && e.stack || e).slice(0, 300)));
await page.goto(dev.url, { waitUntil: 'load' });
await page.waitForFunction('window.__qingkong && window.__qingkong.ready === true', null, { timeout: 120000 });
await page.click('#start');
await page.waitForTimeout(1200);

const out = await page.evaluate(async ({ ids, move, strip }) => {
  const G = window.__qingkong, g = G.game, ap = G.autopilot, T = G.THREE;
  const F = (n) => +Number(n).toFixed(2);
  const log = [];
  g.flow.goto(3);
  g.flow.hasKey = true;
  if (strip) {
    for (const it of g.items) {
      if (ids.includes(it.id)) continue;
      if (it.isContainer || (it.containerRef && ids.includes(it.containerRef.id))) continue;
      it.state = 'packed'; it.packed = true; it.group.visible = false;
    }
    g.updateFlow ? g.updateFlow() : 0;
  }
  const fd = () => { const f = g.focus; return f ? { type: f.type, verb: f.verb, ok: f.ok, why: f.why || null, item: f.item ? f.item.id : null, fur: f.furniture ? f.furniture.key : null, cont: f.container ? f.container.label : null, d: +Number(f.distance || 0).toFixed(2) } : null; };
  if (move) for (const k of ['wardrobe', 'desk', 'chair']) { const f = g.furniture[k]; if (f && f.spec.moveMax > 0) { const r = await ap.dragFurniture(k, { sec: 30 }); log.push({ drag: k, ...r, focus: fd(), pos: [+Number(g.player.pos.x).toFixed(2), +Number(g.player.pos.z).toFixed(2)] }); } }
  for (const id of ids) {
    const it = g.pop.byId.get(id)?.item;
    if (!it) { log.push({ id, err: 'missing' }); continue; }
    if (it.containerRef && !it.containerRef.open) {
      const r = await ap.openContainerBy(it.containerRef);
      log.push({ id, openHost: r, cands: (ap.lastContainerTries || []).slice(0, 14) });
    }
    const bb = new T.Box3().setFromObject(it.group);
    const w = bb.getCenter(new T.Vector3());
    const sts = ap.standPoints(id);
    log.push({ id, at: [F(w.x), F(w.y), F(w.z)], size: [F(bb.max.x - bb.min.x), F(bb.max.y - bb.min.y), F(bb.max.z - bb.min.z)], visible: it.group.visible, state: it.state, crouch: sts[0] ? sts[0].crouch : null, n: sts.length });
    for (const st of sts.slice(0, 3)) {
      await ap.hold('KeyC', !!st.crouch);
      await ap.travelTo(st.stand.x, st.stand.z, { sec: 12 });
      await ap.frames(16);
      await ap.aimAt(st.target, { sec: 0.35 });
      await ap.frames(10);
      const eye = g.stage.camera.getWorldPosition(new T.Vector3());
      const ray = new T.Raycaster(eye, g.stage.camera.getWorldDirection(new T.Vector3()), 0, 3.4);
      const hits = ray.intersectObjects(g.interact.pickables, true).slice(0, 12).map((h) => {
        let o = h.object; while (o && !o.userData.target) o = o.parent;
        const t = o && o.userData.target;
        return [F(h.distance), h.object.name || 'anon', t ? t.type + ':' + (t.item ? t.item.id : t.container ? t.container.label : t.box ? t.box.label : t.furniture ? t.furniture.key : '?') : 'none'];
      });
      log.push({ id, aim: [F(eye.x), F(eye.y), F(eye.z)], d: F(eye.distanceTo(st.target)), focus: g.focus ? [g.focus.type, g.focus.item ? g.focus.item.id : '', g.focus.ok] : null, hits });
    }
    await ap.hold('KeyC', false);
  }
  return log;
}, { ids, move: MOVE, strip: STRIP });
for (const l of out) console.log(JSON.stringify(l));
await browser.close();
dev.stop();
