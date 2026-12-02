// 从一镜到底的实机录像里切出 60–90s 核心体验片段。
// 素材全部是同一段真实游玩画面（不补拍、不预渲染），只做时间轴裁剪与拼接。
// 用法：node scripts/cut-showcase.mjs            # 按 reports/record-full.json 的时间轴自动挑
//      node scripts/cut-showcase.mjs --print     # 只打印将要执行的 ffmpeg 命令
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const recFile = path.join(root, 'reports', 'record-full.json');
if (!existsSync(recFile)) { console.log('缺少 reports/record-full.json，先跑 node scripts/record.mjs --mode full'); process.exit(1); }
const rec = JSON.parse(readFileSync(recFile, 'utf-8'));
const src = path.join(root, rec.file);
const tl = rec.timeline || [];
const printOnly = process.argv.includes('--print');

// 关键节点：第一次拿起、第一次翻看、第一次装箱、开容器、推家具、关灯出门
const marks = [];
const byPacked = new Map();
for (const s of tl) if (!byPacked.has(s.packed)) byPacked.set(s.packed, s.t);
const at = (n, d = 0) => (byPacked.has(n) ? byPacked.get(n) : (byPacked.get([...byPacked.keys()].sort((a, b) => Math.abs(a - n) - Math.abs(b - n))[0]) ?? d)) + d;
const firstMove = (tl.find((s) => s.moved && s.moved.length) || {}).t ?? null;
const last = tl.length ? tl[tl.length - 1].t : 0;
// 时间轴最后一个标记往往比成片早几秒（结局动画还在放），收尾段按成片长度取
const tailEnd = Math.max(last, (rec.seconds || last) - 1);

const raw = [
  ['进门', 0, 8],
  ['拿起并翻看', at(1, -2), at(1, 12)],
  ['放进分类箱', at(2, -1), at(3, 4)],
  ['开抽屉取物', at(6, -2), at(7, 6)],
  ['推开衣柜露出身高线', firstMove != null ? firstMove - 3 : at(20, -3), firstMove != null ? firstMove + 14 : at(20, 12)],
  ['收尾关灯带门', tailEnd - 22, tailEnd],
].sort((a, b) => a[1] - b[1]);

// 段与段不许重叠：时间轴是按装箱数反查的，相邻两个节拍很容易撞在一起，
// 撞了就把后一段的起点推到前一段之后，否则成片里同五秒会播两遍
const segs = [];
for (const [n, a, b] of raw) {
  const s = Math.max(0, segs.length ? Math.max(a, segs[segs.length - 1].end + 0.4) : a);
  const e = Math.min(tailEnd, b);
  if (e - s < 1) continue;
  segs.push({ name: n, start: +s.toFixed(1), end: +e.toFixed(1), dur: +(e - s).toFixed(1) });
}

let total = segs.reduce((a, s) => a + s.dur, 0);
// 超时长就从中间最长的段收；最后一段只往前收起点——关灯带门是收尾，砍尾巴就没结局了
while (total > 88) {
  const tail = segs.length - 1;
  const pool = segs.slice(0, tail).filter((s) => s.dur > 6);
  const pick = pool.length ? pool.reduce((b, s) => (s.dur > b.dur ? s : b), pool[0]) : segs[tail];
  const i = segs.indexOf(pick);
  const floor = i === tail ? 6 : 4;
  const cut = Math.min(pick.dur - floor, +(total - 88).toFixed(1));
  if (cut <= 0) break;
  if (i === tail) segs[i].start = +(segs[i].start + cut).toFixed(1);
  else segs[i].end = +(segs[i].end - cut).toFixed(1);
  segs[i].dur = +(segs[i].end - segs[i].start).toFixed(1);
  total = +(total - cut).toFixed(1);
}
console.log('片段计划（总时长 ' + total.toFixed(1) + 's）：');
for (const s of segs) console.log(`  ${s.name.padEnd(14)} ${s.start.toFixed(1)}s → ${s.end.toFixed(1)}s  (${s.dur}s)`);

const outDir = path.join(root, 'evidence', 'video');
mkdirSync(outDir, { recursive: true });
const parts = [];
segs.forEach((s, i) => {
  const f = path.join(outDir, `_cut${String(i).padStart(2, '0')}.mp4`);
  parts.push(f);
  const cmd = ['ffmpeg', '-y', '-ss', String(s.start), '-i', src, '-t', String(s.dur), '-c:v', 'libx264', '-crf', '20', '-preset', 'veryfast', '-c:a', 'aac', '-movflags', '+faststart', f];
  if (printOnly) console.log(cmd.join(' '));
  else execFileSync(cmd[0], cmd.slice(1), { stdio: 'inherit' });
});
const list = path.join(outDir, '_concat.txt');
writeFileSync(list, parts.map((p) => `file '${p.replace(/\\/g, '/')}'`).join('\n'), 'utf-8');
const out = path.join(outDir, 'qingkong-showcase.mp4');
const cmd2 = ['ffmpeg', '-y', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', out];
if (printOnly) console.log(cmd2.join(' '));
else { execFileSync(cmd2[0], cmd2.slice(1), { stdio: 'inherit' }); console.log('-> ' + out); }
