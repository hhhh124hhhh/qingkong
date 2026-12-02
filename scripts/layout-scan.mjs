// 布局扫描：同一套碰撞口径下，试几种房间尺寸/半径/分类箱位置，看哪个真正走得开。
// 只在页面里临时替换 colliders/radius 评分，不改动场景，跑完即恢复。
import { chromium } from 'playwright';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startDev } from './serve.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dev = startDev({ quiet: true });
await dev.ready;
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=default', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.goto(dev.url, { waitUntil: 'load' });
await page.waitForFunction('window.__qingkong && window.__qingkong.ready === true', null, { timeout: 120000 });
await page.click('#start');
await page.waitForTimeout(1000);

const out = await page.evaluate(async () => {
  const G = window.__qingkong, g = G.game, ap = G.autopilot;
  const { Nav } = await import('/src/game/nav.js');
  const { ROOM, FURNITURE_BOX, SORT_SPOTS } = await import('/src/world/spec.js');
  const keep = { cols: g.player.colliders.slice(), radius: g.player.radius };
  const walls = keep.cols.filter((c) => !c.owner);
  const furn = Object.entries(FURNITURE_BOX).map(([k, s]) => ({ x: s.x, z: s.z, hw: s.fw / 2, hd: s.fd / 2, h: s.h, owner: k }));
  const clusters = {
    '现状 2×2(-0.55/-0.08 × 0.72/1.19)': SORT_SPOTS.map((b) => ({ x: b.x, z: b.z, hw: 0.26, hd: 0.26, h: 0.28, owner: 'sort' })),
    '缩小间距 (-0.46/-0.04 × 0.62/1.04)': [{ x: -0.46, z: 0.62 }, { x: -0.04, z: 0.62 }, { x: -0.46, z: 1.04 }, { x: -0.04, z: 1.04 }].map((b) => ({ ...b, hw: 0.22, hd: 0.22, h: 0.28, owner: 'sort' })),
    '靠东一列 (0.55/0.97 × 0.35..1.2)': [{ x: 0.55, z: 0.35 }, { x: 0.97, z: 0.35 }, { x: 0.55, z: 0.77 }, { x: 0.97, z: 0.77 }].map((b) => ({ ...b, hw: 0.22, hd: 0.22, h: 0.28, owner: 'sort' })),
    '无箱（空房间上限）': [],
  };
  const results = [];
  for (const [name, boxes] of Object.entries(clusters)) {
    for (const radius of [0.245, 0.215]) {
      g.player.colliders = walls.concat(furn, boxes);
      g.player.radius = radius;
      const nav = new Nav({ player: g.player, cell: 0.12 });
      nav.build([]);
      let cells = 0;
      for (let i = 0; i < nav.grid.length; i++) cells += nav.grid[i];
      // 从出生点能到多少件遗物
      const spawn = [ROOM.x0 + 1.48, ROOM.z0 + 3.555];
      let reach = 0, noStand = 0;
      for (const item of g.items) {
        const sp = ap.standPoint(item.id);
        if (!sp) { noStand++; continue; }
        if (nav.path(spawn, [sp.stand.x, sp.stand.z])) reach++;
      }
      results.push({ name, radius, cells, pct: +(100 * cells / (nav.nx * nav.nz)).toFixed(1), reach, noStand, map: cells > 300 ? nav.ascii() : '' });
    }
  }
  g.player.colliders = keep.cols; g.player.radius = keep.radius;
  return results;
});

for (const r of out) console.log(`${r.pct.toFixed(1).padStart(5)}% 格子 ${String(r.cells).padStart(4)} · 够得着 ${r.reach}/40 (无站位 ${r.noStand}) · r=${r.radius} · ${r.name}`);
const best = out.filter((r) => r.reach === 40).sort((a, b) => b.cells - a.cells)[0];
console.log('\n最优: ' + JSON.stringify(best && { name: best.name, radius: best.radius, pct: best.pct }));
if (best && best.map) console.log(best.map);
await browser.close();
dev.stop();
