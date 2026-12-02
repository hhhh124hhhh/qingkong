// 动线审计：把房间的可行走栅格画出来，并逐件检查「站得下 / 走得通」。
// 房间只有 4.7×3.95 米，家具一挤就容易把地面切断——这个脚本就是那道闸门。
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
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

const r = await page.evaluate(async () => {
  const G = window.__qingkong, g = G.game, ap = G.autopilot;
  const { Nav } = await import('/src/game/nav.js');
  const nav = new Nav({ player: g.player, cell: 0.12 });
  nav.build([]);
  const spawn = [g.player.pos.x, g.player.pos.z];
  const F = (n) => +Number(n).toFixed(2);
  const rows = g.items.map((item) => {
    const sp = ap.standPoint(item.id);
    if (!sp) return { id: item.id, phase: item.phase, stand: null, walk: false };
    const p = nav.path(spawn, [sp.stand.x, sp.stand.z]);
    return { id: item.id, phase: item.phase, stand: [F(sp.stand.x), F(sp.stand.z)], walk: !!p, cells: p ? p.length : 0, crouch: !!sp.crouch };
  });
  const boxes = g.sorting.boxes.map((b) => {
    const st = ap.boxStations(b);
    const p = st.length ? nav.path(spawn, [st[0].stand.x, st[0].stand.z]) : null;
    return { label: b.label, stations: st.length, walk: !!p };
  });
  // 连通块编号：一眼看出地面被切成几块
  const comp = new Int32Array(nav.grid.length).fill(-1);
  let nc = 0;
  for (let k = 0; k < nav.grid.length; k++) {
    if (!nav.grid[k] || comp[k] >= 0) continue;
    const st = [k]; comp[k] = nc;
    while (st.length) {
      const cur = st.pop(), ci = cur % nav.nx, cj = (cur - ci) / nav.nx;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const i = ci + di, j = cj + dj;
        if (i < 0 || j < 0 || i >= nav.nx || j >= nav.nz) continue;
        const kk = j * nav.nx + i;
        if (nav.grid[kk] && comp[kk] < 0) { comp[kk] = nc; st.push(kk); }
      }
    }
    nc++;
  }
  const compOf = (x, z) => { const i = nav.iOf(x), j = nav.jOf(z); return comp[j * nav.nx + i]; };
  const sizes = Array.from({ length: nc }, (_, c) => comp.reduce((a, v) => a + (v === c ? 1 : 0), 0));
  for (const row of rows) row.comp = row.stand ? compOf(row.stand[0], row.stand[1]) : -9;
  const spawnComp = compOf(g.player.pos.x, g.player.pos.z);
  const NL = String.fromCharCode(10);
  const cmap = (() => { const out = []; for (let j = nav.nz - 1; j >= 0; j--) { let s = ''; for (let i = 0; i < nav.nx; i++) { const v = comp[j * nav.nx + i]; s += v < 0 ? '#' : ('0123456789abcdef')[Math.min(15, v)]; } out.push(s); } return out.join(NL); })();
  return { map: nav.ascii(), cmap, rows, boxes, nc, sizes, spawnComp, free: nav.grid.reduce((a, b) => a + b, 0), total: nav.nx * nav.nz };
});

const bad = r.rows.filter((x) => !x.walk);
console.log(`可行走格子: ${r.free}/${r.total} (${(100 * r.free / r.total).toFixed(0)}%)`);
console.log(r.map);
console.log('\n分类箱站: ' + r.boxes.map((b) => `${b.label} ${b.stations}站/${b.walk ? '通' : '不通'}`).join(' · '));
console.log(`\n走不到的遗物 ${bad.length}/${r.rows.length}:`);
for (const b of bad) console.log(`  ${b.id} (phase ${b.phase}) ${b.stand ? '站位 ' + b.stand : '无站位'}`);
mkdirSync(path.join(root, 'reports'), { recursive: true });
writeFileSync(path.join(root, 'reports', 'nav.json'), JSON.stringify(r, null, 2));
console.log('-> reports/nav.json');
await browser.close();
dev.stop();
process.exit(bad.length ? 1 : 0);
