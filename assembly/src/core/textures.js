// Procedural Canvas2D textures for 《清空》V0.1 — stylized realism, every surface used and aged.
// Deterministic (own seeded PRNG, never Math.random) and memoized so each map exists on the GPU exactly once.
import * as THREE from 'three';

/* ------------------------------------------------------------------ *
 * deterministic core + colour maths
 * ------------------------------------------------------------------ */

function mulberry32(a) {
  let t = (a >>> 0) || 1;
  return function () {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const fade = (t) => t * t * (3 - 2 * t);
const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const light = (c, t) => mix(c, [255, 250, 238], t);
const dark = (c, t) => mix(c, [38, 30, 24], t);
const warm = (c, t) => mix(c, [214, 156, 92], t);
const cool = (c, t) => mix(c, [126, 140, 152], t);

function hex2rgb(c) {
  if (Array.isArray(c)) return c;
  let h = String(c).trim().replace('#', '');
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  const n = parseInt(h, 16) || 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const css = (c, a = 1) => (a >= 1 ? `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})` : `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`);
const shade = (c, k) => [clamp(c[0] * k, 0, 255), clamp(c[1] * k, 0, 255), clamp(c[2] * k, 0, 255)];

/* ------------------------------------------------------------------ *
 * cache + canvas surface
 * ------------------------------------------------------------------ */

const cache = new Map();
let uid = 0;

function key(name, o) {
  const p = [];
  for (const k of Object.keys(o).sort()) {
    const v = o[k];
    p.push(k + '=' + (Array.isArray(v) ? v.join('\u0001') : String(v)));
  }
  return name + '|' + p.join(';');
}
function memo(k, build) {
  let t = cache.get(k);
  if (!t) { t = build(); t.userData.cacheKey = k; cache.set(k, t); }
  return t;
}
function idOf(tex) {
  if (!tex || !tex.userData) throw new Error('textures: derived maps need a THREE.Texture');
  if (tex.userData.texId == null) tex.userData.texId = ++uid;
  return tex.userData.texId;
}

function begin(size, seed, h = size) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(2, size | 0);
  canvas.height = Math.max(2, h | 0);
  // willReadFrequently: every map gets read back, here or by the derived passes.
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  return { canvas, ctx, w: canvas.width, h: canvas.height, rand: mulberry32(seed), uid: ++uid };
}

const rnd = (s) => s.rand();
const rr = (s, a, b) => a + (b - a) * s.rand();
const rs = (s, a) => (s.rand() - 0.5) * 2 * a;
const pick = (s, arr) => arr[(s.rand() * arr.length) | 0];
const X = (s, a = 0, b = 1) => rr(s, a * s.w, b * s.w);
const Y = (s, a = 0, b = 1) => rr(s, a * s.h, b * s.h);
const toRad = (v) => (Math.abs(v) > 1.2 ? (v * Math.PI) / 180 : v); // accepts degrees or radians

function finish(s, { srgb = true, repeat = 1 } = {}) {
  const t = new THREE.CanvasTexture(s.canvas);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(Number.isFinite(repeat) && repeat > 0 ? repeat : 1, Number.isFinite(repeat) && repeat > 0 ? repeat : 1);
  t.anisotropy = 4;
  return t;
}

function pixels(s, cb) {
  const img = s.ctx.getImageData(0, 0, s.w, s.h);
  cb(img.data, s.w, s.h);
  s.ctx.putImageData(img, 0, 0);
}

/* ------------------------------------------------------------------ *
 * painting primitives
 * ------------------------------------------------------------------ */

const fill = (s, style) => { s.ctx.fillStyle = style; s.ctx.fillRect(0, 0, s.w, s.h); };
const rect = (s, x, y, w, h, c, a = 1) => { s.ctx.fillStyle = css(c, a); s.ctx.fillRect(x, y, w, h); };
const disc = (s, x, y, r, c, a = 1) => { const g = s.ctx; g.fillStyle = css(c, a); g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); };
const ell = (s, x, y, rx, ry, rot, c, a = 1) => { const g = s.ctx; g.fillStyle = css(c, a); g.beginPath(); g.ellipse(x, y, rx, ry, rot, 0, TAU); g.fill(); };
const arcS = (s, x, y, r, a0, a1, c, a, w) => { const g = s.ctx; g.strokeStyle = css(c, a); g.lineWidth = w; g.beginPath(); g.arc(x, y, r, a0, a1); g.stroke(); };
const ellS = (s, x, y, rx, ry, rot, a0, a1, c, a, w) => { const g = s.ctx; g.strokeStyle = css(c, a); g.lineWidth = w; g.beginPath(); g.ellipse(x, y, rx, ry, rot, a0, a1); g.stroke(); };

function polyLine(s, pts, color, alpha, width) {
  const c = s.ctx;
  c.strokeStyle = css(color, alpha);
  c.lineWidth = width;
  c.lineCap = 'round';
  c.beginPath();
  c.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
  c.stroke();
}

// Closed irregular polygon (a patch of repaint, a chip of blown enamel).
function blobPoly(s, cx, cy, rx, ry, jMin, jMax, steps, fillC, fillA, strokeC, strokeA, rot = 0) {
  const c = s.ctx, pts = [];
  for (let j = 0; j < steps; j++) {
    const a = (j / steps) * TAU, k = rr(s, jMin, jMax);
    pts.push([cx + Math.cos(a + rot) * rx * k, cy + Math.sin(a + rot) * ry * k]);
  }
  c.beginPath();
  c.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
  c.closePath();
  c.fillStyle = css(fillC, fillA);
  c.fill();
  if (strokeC) { c.strokeStyle = css(strokeC, strokeA); c.lineWidth = 1.4; c.stroke(); }
  return pts;
}

// Soft radial blotch, mirrored onto the opposite edge so tiled maps keep no seam.
function blob(s, x, y, r, color, alpha = 0.5, squash = 1, rot = 0) {
  const c = s.ctx, rad = Math.max(0.5, r), xs = [0], ys = [0];
  if (x - rad < 0) xs.push(s.w);
  if (x + rad > s.w) xs.push(-s.w);
  if (y - rad < 0) ys.push(s.h);
  if (y + rad > s.h) ys.push(-s.h);
  for (const ox of xs) for (const oy of ys) {
    c.save();
    c.translate(x + ox, y + oy);
    c.rotate(rot);
    c.scale(1, squash || 1);
    const g = c.createRadialGradient(0, 0, 0, 0, 0, rad);
    g.addColorStop(0, css(color, alpha));
    g.addColorStop(0.55, css(color, alpha * 0.55));
    g.addColorStop(1, css(color, 0));
    c.fillStyle = g;
    c.beginPath();
    c.arc(0, 0, rad, 0, TAU);
    c.fill();
    c.restore();
  }
}

function vGrad(s, stops, horiz = false) {
  const g = horiz ? s.ctx.createLinearGradient(0, 0, s.w, 0) : s.ctx.createLinearGradient(0, 0, 0, s.h);
  for (const [p, c, a] of stops) g.addColorStop(p, css(hex2rgb(c), a));
  s.ctx.fillStyle = g;
  s.ctx.fillRect(0, 0, s.w, s.h);
}

function edgeBand(s, side, width, color, alpha) {
  const c = s.ctx, horiz = side === 'l' || side === 'b';
  const start = side === 'l' || side === 't' ? 0 : horiz ? s.w : s.h;
  const dir = side === 'l' || side === 't' ? 1 : -1;
  const w = Math.min(horiz ? s.w : s.h, Math.max(2, width));
  const g = c.createLinearGradient(horiz ? start : 0, horiz ? 0 : start, horiz ? start + dir * w : 0, horiz ? 0 : start + dir * w);
  g.addColorStop(0, css(color, alpha));
  g.addColorStop(1, css(color, 0));
  c.fillStyle = g;
  c.fillRect(0, 0, s.w, s.h);
}

/* ---- reusable layers ---- */

// 1px fibre / pore / dust dashes
function speck(s, n, a, b, len = [1, 4], thick = 1, al = [0.03, 0.12]) {
  for (let i = 0; i < n; i++) {
    s.ctx.fillStyle = css(rnd(s) > 0.5 ? a : b, rr(s, al[0], al[1]));
    s.ctx.fillRect(X(s), Y(s), rr(s, len[0], len[1]), thick);
  }
}
// field of soft blotches; cols is one colour or a palette
function spots(s, n, r, cols, al = [0.05, 0.2], sq = [0.4, 1.2]) {
  const pal = Array.isArray(cols[0]) ? cols : [cols];
  for (let i = 0; i < n; i++) blob(s, X(s), Y(s), rr(s, r[0], r[1]), pick(s, pal), rr(s, al[0], al[1]), rr(s, sq[0], sq[1]), rr(s, 0, TAU));
}
// directional scuffs; dir 0 random, 1 along u, 2 along v
function scuffs(s, n, L, a, b, al = [0.04, 0.2], wd = [0.5, 1.6], dir = 0) {
  for (let i = 0; i < n; i++) {
    const x = X(s), y = Y(s), len = rr(s, L[0], L[1]);
    const a2 = dir === 1 ? rs(s, 0.06) : dir === 2 ? Math.PI / 2 + rs(s, 0.28) : rr(s, 0, TAU);
    polyLine(s, [[x, y], [x + Math.cos(a2) * len, y + Math.sin(a2) * len]], rnd(s) > 0.5 ? a : b, rr(s, al[0], al[1]), rr(s, wd[0], wd[1]));
  }
}
// vertical stain runs, fading out downward
function drips(s, n, color, alpha = 0.16, len = [0.08, 0.4]) {
  for (let i = 0; i < n; i++) {
    const x = X(s), y0 = Y(s, 0, 0.55), L = rr(s, len[0], len[1]) * s.h, wid = rr(s, 2, 9);
    const g = s.ctx.createLinearGradient(0, y0, 0, y0 + L);
    g.addColorStop(0, css(color, alpha));
    g.addColorStop(0.7, css(color, alpha * 0.55));
    g.addColorStop(1, css(color, 0));
    s.ctx.fillStyle = g;
    s.ctx.fillRect(x, y0, wid, L);
    blob(s, x + wid / 2, y0 + L, rr(s, 4, 12), color, alpha * 0.8);
  }
}
// tide ring left by an evaporated drop
function rings(s, n, color, alpha = 0.13) {
  for (let i = 0; i < n; i++) {
    const x = X(s), y = Y(s), r = rr(s, s.w * 0.03, s.w * 0.12);
    blob(s, x, y, r, color, alpha);
    ellS(s, x, y, r * 0.8, r * 0.55, 0, rr(s, 0, TAU), rr(s, 2, 5), color, alpha, rr(s, 1.5, 3.5));
  }
}
// hairline crack with an offset light lip, so it reads as relief
function crackLine(s, x, y, len, ang, color, alpha, width = 1, depth = 1) {
  const pts = [[x, y]];
  let a = ang, px = x, py = y;
  const steps = Math.max(6, (len / 8) | 0);
  for (let i = 0; i < steps; i++) {
    a += rs(s, 0.45);
    pts.push([px += Math.cos(a) * (len / steps), py += Math.sin(a) * (len / steps)]);
  }
  polyLine(s, pts, dark(color, 0.55), alpha, width);
  polyLine(s, pts.map(([p, q]) => [p + 0.8, q + 1.1]), light(color, 0.5), alpha * 0.5, width * 0.8);
  if (depth > 0 && rnd(s) > 0.45) {
    const i0 = (rnd(s) * (pts.length - 2)) | 0;
    crackLine(s, pts[i0][0], pts[i0][1], len * 0.35, a + rs(s, 1.2), color, alpha * 0.7, Math.max(0.6, width * 0.7), depth - 1);
  }
}

/* ---- pixel layers ---- */

function grainPass(s, amount, tint = 0) {
  const r = s.rand;
  pixels(s, (d) => {
    for (let i = 0; i < d.length; i += 4) {
      const n = (r() - 0.5) * amount;
      d[i] = clamp(d[i] + n + tint, 0, 255);
      d[i + 1] = clamp(d[i + 1] + n, 0, 255);
      d[i + 2] = clamp(d[i + 2] + n - tint, 0, 255);
    }
  });
}
function tintPass(s, nfn, darkC, lightC, amount) {
  pixels(s, (d, w, h) => {
    let i = 0;
    for (let y = 0; y < h; y++) {
      const v = y / h;
      for (let x = 0; x < w; x++, i += 4) {
        const n = (nfn(x / w, v) - 0.5) * amount;
        const t = n >= 0 ? n : -n, tgt = n >= 0 ? lightC : darkC;
        d[i] += (tgt[0] - d[i]) * t;
        d[i + 1] += (tgt[1] - d[i + 1]) * t;
        d[i + 2] += (tgt[2] - d[i + 2]) * t;
      }
    }
  });
}
// seamless (periodic) value noise on a wrapped lattice
function noise2D(s, cells) {
  const n = Math.max(2, cells | 0), g = new Float32Array(n * n);
  for (let i = 0; i < g.length; i++) g[i] = s.rand();
  const w = (i) => ((i % n) + n) % n;
  return (u, v) => {
    const fx = u * n, fy = v * n, x0 = Math.floor(fx), y0 = Math.floor(fy);
    const sx = fade(fx - x0), sy = fade(fy - y0);
    return lerp(lerp(g[w(y0) * n + w(x0)], g[w(y0) * n + w(x0 + 1)], sx), lerp(g[w(y0 + 1) * n + w(x0)], g[w(y0 + 1) * n + w(x0 + 1)], sx), sy);
  };
}
function fbm(s, cells, octaves = 4) {
  const ns = [], ws = [];
  let sum = 0;
  for (let i = 0; i < octaves; i++) { ns.push(noise2D(s, cells << i)); const w = 1 / (1 << i); ws.push(w); sum += w; }
  return (u, v) => { let t = 0; for (let i = 0; i < ns.length; i++) t += ws[i] * ns[i](u, v); return t / sum; };
}

// Paint on a tiny canvas, upscale with smoothing: a blur with no filter dependency.
function softScale(s, { paint = null, src = null, dst = null, factor = 6, alpha = 1 }) {
  const ref = src || dst || { x: 0, y: 0, w: s.w, h: s.h };
  const t = begin(Math.max(6, (ref.w / factor) | 0), s.uid * 977 + factor, Math.max(6, (ref.h / factor) | 0));
  if (paint) paint(t);
  else t.ctx.drawImage(s.canvas, src.x, src.y, src.w, src.h, 0, 0, t.w, t.h);
  const d = dst || { x: 0, y: 0, w: s.w, h: s.h };
  s.ctx.save();
  s.ctx.globalAlpha = alpha;
  s.ctx.imageSmoothingEnabled = true;
  s.ctx.drawImage(t.canvas, d.x, d.y, d.w, d.h);
  s.ctx.restore();
}

/* ---- Chinese handwriting-ish text ---- */

const FONT_CN = '"Microsoft YaHei", "SimHei", "KaiTi", "STKaiti", sans-serif';
let probe = null;
function measure(px, str) {
  if (!probe) probe = document.createElement('canvas').getContext('2d');
  probe.font = `${px}px ${FONT_CN}`;
  return probe.measureText(str).width;
}
// Every glyph is placed, tilted and inked on its own: the wobble of a hand, not a font.
function writeCn(s, text, x, y, px, color, o = {}) {
  const c = s.ctx, hand = o.hand == null ? 1 : o.hand, alpha = o.alpha == null ? 0.8 : o.alpha;
  const passes = o.passes || 1, track = (o.tracking == null ? 0.1 : o.tracking) * px;
  c.save();
  c.translate(x, y);
  c.rotate(o.tilt || 0);
  c.font = `${px}px ${FONT_CN}`;
  c.textBaseline = 'alphabetic';
  c.fillStyle = css(color, 1);
  let cx = 0, maxW = 0;
  for (const ch of String(text == null ? '' : text)) {
    if (ch === '\n') { maxW = Math.max(maxW, cx); cx = 0; c.translate(0, px * (o.lineGap || 1.4)); continue; }
    const w = c.measureText(ch).width || px;
    c.save();
    c.translate(cx + w / 2, rs(s, px * 0.05 * hand));
    c.rotate(rs(s, 0.045 * hand));
    for (let p = 0; p < passes; p++) { // second pass = graphite/ink pressed unevenly
      c.globalAlpha = clamp(alpha * (1 - p * 0.55) * (0.72 + rnd(s) * 0.28 * (0.3 + hand)), 0, 1);
      c.fillText(ch, -w / 2 + rs(s, px * 0.03 * hand * p), rs(s, px * 0.02 * hand * p));
    }
    c.restore();
    cx += w + track;
  }
  c.restore();
  return Math.max(maxW, cx);
}
function wrapCn(text, px, boxW, maxLines) {
  const out = [];
  for (const raw of String(text == null ? '' : text).split('\n')) {
    let cur = '';
    for (const ch of raw) { if (cur && measure(px, cur + ch) > boxW) { out.push(cur); cur = ch; } else cur += ch; }
    out.push(cur);
  }
  return out.slice(0, maxLines);
}

/* ------------------------------------------------------------------ *
 * shared painter: aged lime-plaster wall
 * ------------------------------------------------------------------ */

function paintPlaster(s, base, { patches = true, stains = true, cracks = true, trowel = true, band = false } = {}) {
  fill(s, css(shade(base, 0.985)));
  tintPass(s, fbm(s, 3, 4), shade(base, 0.76), light(base, 0.18), 0.6);   // room-scale damp and soot
  tintPass(s, fbm(s, 9, 3), shade(base, 0.8), light(base, 0.16), 0.44);   // mid-scale trowel patches
  tintPass(s, fbm(s, 40, 2), shade(base, 0.86), light(base, 0.12), 0.26); // the sand in the lime
  if (band) vGrad(s, [[0, '#fff0d4', 0.08], [0.5, '#000000', 0], [1, '#2e2620', 0.14]]); // decals are not tiled: light top, grime below

  if (patches) {
    for (let i = 0; i < 3; i++) { // later, thinner repaints that never quite matched
      const c = i === 0 ? cool(base, 0.16) : warm(base, 0.14);
      const x = X(s, 0.1, 0.9), y = Y(s, 0.1, 0.9), r = rr(s, s.w * 0.14, s.w * 0.3);
      blobPoly(s, x, y, r, r * 0.72, 0.6, 1.05, 9, light(c, 0.07), 0.5, null, 0, rr(s, 0, TAU));
      spots(s, 14, [r * 0.2, r * 0.5], light(c, 0.12), [0.12, 0.2]);
      scuffs(s, 22, [r * 0.3, r * 0.55], light(base, 0.3), shade(base, 0.85), [0.03, 0.06], [2, 6]);
    }
    const wx = X(s, 0.15, 0.65), ww = rr(s, s.w * 0.07, s.w * 0.13), wp = mix(base, [198, 170, 130], 0.62); // old wallpaper left behind
    const wg = s.ctx.createLinearGradient(wx - ww * 0.25, 0, wx + ww * 1.25, 0);
    wg.addColorStop(0, css(wp, 0)); wg.addColorStop(0.22, css(wp, 0.4)); wg.addColorStop(0.78, css(wp, 0.4)); wg.addColorStop(1, css(wp, 0));
    s.ctx.fillStyle = wg; s.ctx.fillRect(wx - ww * 0.25, 0, ww * 1.5, s.h);
    for (let y = 0; y < s.h; y += 6) {
      rect(s, wx + rs(s, 1.5), y, 2, 6, [226, 210, 178], 0.3);
      rect(s, wx + ww - 1 + rs(s, 1.5), y, 2, 6, shade(base, 0.7), 0.18);
    }
    tintPass(s, (u) => { const a = clamp((u * s.w - wx) / ww, 0, 1); return 0.5 + 0.5 * Math.sin(a * Math.PI); }, [0, 0, 0], warm(base, 0.4), 0.12);
    spots(s, 44, [4, 22], [140, 108, 68], [0.06, 0.14], [0.6, 1.2]);
  }
  if (stains) {
    spots(s, 9, [s.w * 0.04, s.w * 0.16], [[124, 92, 58], [88, 96, 78]], [0.1, 0.26], [0.6, 1.2]);
    rings(s, 6, [112, 84, 52]);
    drips(s, 16, [110, 86, 58], 0.16);
    if (band) vGrad(s, [[0.8, '#5a4a38', 0], [0.93, '#4e4030', 0.12], [1, '#3f3226', 0.22]]); // rising damp
  }
  if (cracks) {
    for (let i = 0; i < 4; i++) crackLine(s, X(s), Y(s, 0, 0.7), rr(s, s.w * 0.1, s.w * 0.3), rr(s, 0.4, 2.6), base, 0.3, 1.1);
    for (let i = 0; i < 9; i++) crackLine(s, X(s), Y(s), rr(s, 12, 46), rr(s, 0, TAU), base, 0.16, 0.8, 0);
  }
  if (trowel) scuffs(s, 110, [20, 90], light(base, 0.45), shade(base, 0.8), [0.02, 0.04], [3, 12]);

  for (let i = 0; i < 12; i++) { // nail holes and door-stop dings
    const x = X(s), y = Y(s), r = rr(s, 2, 5);
    blob(s, x, y, r * 2.4, shade(base, 0.9), 0.4);
    disc(s, x, y, r, [58, 48, 40], 0.6);
    arcS(s, x, y - 0.8, r + 1.2, Math.PI * 0.15, Math.PI * 0.9, light(base, 0.4), 0.35, 1.2);
  }
  grainPass(s, 16, 4);
}

/* ------------------------------------------------------------------ *
 * colour maps
 * ------------------------------------------------------------------ */

export function plasterWall({ tone = '#d8cfc0', patch = true, stain = true, crack = true, seed = 1, repeat = 1 } = {}) {
  const o = { tone, patch, stain, crack, seed, repeat };
  return memo(key('plasterWall', o), () => {
    const s = begin(1024, seed);
    paintPlaster(s, hex2rgb(tone), { patches: !!patch, stains: !!stain, cracks: !!crack });
    return finish(s, { repeat });
  });
}

export function woodFloor({ tone = '#8a6a44', planks = 6, seed = 2, repeat = 1 } = {}) {
  const o = { tone, planks, seed, repeat };
  return memo(key('woodFloor', o), () => {
    const s = begin(1024, seed);
    const n = clamp(Math.round(planks) || 6, 2, 16), base = hex2rgb(tone), pw = s.w / n;
    fill(s, css(shade(base, 0.9)));

    for (let i = 0; i < n; i++) {
      const x0 = i * pw, sx = i ? x0 : s.w - 1.2, c = shade(warm(base, rr(s, -0.12, 0.18)), rr(s, 0.86, 1.12)); // each plank its own board
      s.ctx.fillStyle = css(c);
      s.ctx.fillRect(x0, 0, pw + 1, s.h);
      for (let g = 0, lines = (pw / 2.2) | 0; g < lines; g++) { // grain, integer sine periods => seamless v
        const gx = x0 + rr(s, 1, pw - 1), amp = rr(s, 1, pw * 0.14), per = (rr(s, 1, 3) | 0) || 1, ph = rr(s, 0, TAU);
        const gc = g % 9 === 0 ? dark(c, 0.45) : g % 3 ? dark(c, 0.22) : light(c, 0.18);
        s.ctx.strokeStyle = css(gc, rr(s, 0.06, 0.26));
        s.ctx.lineWidth = rr(s, 0.6, 2.4);
        s.ctx.beginPath();
        for (let y = 0; y <= s.h; y += 5) {
          const xx = gx + Math.sin((y / s.h) * TAU * per + ph) * amp;
          y ? s.ctx.lineTo(xx, y) : s.ctx.moveTo(xx, y);
        }
        s.ctx.stroke();
      }
      for (let p = 0, po = (pw * 2.4) | 0; p < po; p++) { // open pores
        rect(s, x0 + rr(s, 1, pw - 1), Y(s), 1, rr(s, 2, 9), dark(c, 0.4), rr(s, 0.05, 0.2));
      }
      for (let j = 0, joints = (rr(s, 1, 2.4) | 0) + 1; j < joints; j++) { // staggered butt joints
        const jy = ((j + rr(s, 0.15, 0.75)) / joints) * s.h;
        polyLine(s, [[x0 + 1, jy], [x0 + pw - 1, jy + rs(s, 1.5)]], [42, 32, 24], 0.5, 1.6);
        polyLine(s, [[x0 + 1, jy + 2], [x0 + pw - 1, jy + 2 + rs(s, 1)]], light(c, 0.45), 0.22, 1.2);
      }
      if (rnd(s) > 0.72) { // knot with concentric rings
        const kx = x0 + pw * rr(s, 0.3, 0.7), ky = Y(s, 0.15, 0.85), kr = rr(s, 5, 12);
        for (let r = kr; r > 1; r -= 1.6) ellS(s, kx, ky, r * 1.35, r, 0.2, 0, TAU, dark(c, 0.55), 0.22, 1.3);
        blob(s, kx, ky, kr * 1.6, dark(c, 0.6), 0.5);
      }
      const seamPts = [[sx, -2], [sx + rs(s, 1), s.h + 2]]; // seam
      polyLine(s, seamPts, [36, 26, 20], 0.62, 2.4);
      if (!i) polyLine(s, seamPts.map(([p, q]) => [p - s.w, q]), [36, 26, 20], 0.62, 2.4); // its wrapped half
      polyLine(s, [[x0 + 2, -2], [x0 + 2 + rs(s, 1), s.h + 2]], light(c, 0.5), 0.2, 1.4); // worn shoulder
      for (let y = 0; y < s.h; y += 12) blob(s, sx, y + rs(s, 6), 7, [46, 34, 24], 0.16, 3); // grit in the groove
    }

    tintPass(s, fbm(s, 2, 3), dark(base, 0.7), light(base, 0.3), 0.16);
    vGrad(s, [[0, '#f6e2bc', 0.04], [0.5, '#000000', 0], [1, '#4a3a2a', 0.05]]);
    spots(s, 26, [14, 60], [light(base, 0.45), dark(base, 0.5)], [0.05, 0.16], [0.2, 0.9]);
    scuffs(s, 300, [4, 40], light(base, 0.6), dark(base, 0.5), [0.05, 0.22], [0.5, 1.4], 2);
    spots(s, 7, [20, 55], [74, 54, 34], [0.12, 0.2], [0.4, 0.6]);
    grainPass(s, 14, 5);
    return finish(s, { repeat });
  });
}

export function woodGrain({ tone = '#7a5a38', wear = 0.5, seed = 3, repeat = 1 } = {}) {
  const o = { tone, wear, seed, repeat };
  return memo(key('woodGrain', o), () => {
    const s = begin(512, seed);
    const w = clamp(wear, 0, 1), base = warm(hex2rgb(tone), 0.2);
    fill(s, css(base));
    tintPass(s, fbm(s, 2, 3), dark(base, 0.5), light(base, 0.34), 0.38);

    for (let i = 0; i < 58; i++) { // cathedral grain along u, integer waves => seamless horizontally
      const y0 = (i / 58) * s.h + rs(s, 3), per = (rr(s, 1, 3) | 0) || 1, amp = rr(s, 2, s.h * 0.026), ph = rr(s, 0, TAU);
      const isDark = i % 4 === 0, gc = isDark ? dark(base, 0.72) : i % 2 ? dark(base, 0.3) : light(base, 0.22);
      const pts = [];
      for (let x = 0; x <= s.w; x += 4) pts.push([x, y0 + Math.sin((x / s.w) * TAU * per + ph) * amp]);
      polyLine(s, pts, gc, isDark ? rr(s, 0.3, 0.46) : rr(s, 0.08, 0.26), isDark ? rr(s, 1, 2.8) : rr(s, 0.6, 1.8));
      if (isDark) polyLine(s, pts.map(([p, q]) => [p, q + 2.2]), light(base, 0.5), 0.16, 1);
    }
    speck(s, 900, dark(base, 0.55), dark(base, 0.3), [1, 3], 1, [0.06, 0.24]);
    spots(s, 26, [6, 22], light(base, 0.4), [0.08, 0.12], [0.18, 0.28]); // ray fleck

    const band = 12 + w * 30;
    for (const side of ['l', 'r', 't', 'b']) edgeBand(s, side, band, light(base, 0.55), 0.16 * (0.4 + w));
    for (const side of ['l', 'r', 't', 'b']) edgeBand(s, side, band * 0.35, light(base, 0.8), 0.1 * (0.4 + w));
    for (let i = 0, k = (6 + w * 10) | 0; i < k; i++) ell(s, rnd(s) > 0.5 ? X(s, 0, 0.12) : X(s, 0.88, 1), Y(s), rr(s, 3, 14), rr(s, 1.5, 6), rs(s, 0.6), light(base, 0.62), rr(s, 0.1, 0.34) * (0.3 + w));
    scuffs(s, 220, [3, 26], light(base, 0.7), dark(base, 0.4), [0.04, 0.16], [0.6, 0.9], 1);
    tintPass(s, fbm(s, 6, 3), dark(base, 0.55), light(base, 0.2), 0.14); // patina
    vGrad(s, [[0, '#f7e6c8', 0.05], [1, '#3a2a1c', 0.06]]);
    grainPass(s, 11, 4);
    return finish(s, { repeat });
  });
}

export function fabricWeave({ color = '#9a4a3a', scale = 8, fuzz = 0.5, seed = 4, repeat = 1 } = {}) {
  const o = { color, scale, fuzz, seed, repeat };
  return memo(key('fabricWeave', o), () => {
    const s = begin(512, seed);
    let t = clamp(Math.round(scale) || 8, 3, 64);
    while (t < 64 && s.w % t !== 0) t++; // snap the pitch to a divisor so the weave closes on the tile edge
    const n = (s.w / t) | 0, base = hex2rgb(color), r = mulberry32((seed >>> 0) + 7717);
    const colW = new Float32Array(n), colH = new Float32Array(n);
    for (let i = 0; i < n; i++) { colW[i] = r() - 0.5; colH[i] = r() - 0.5; }
    fill(s, css(base));
    pixels(s, (d, w, h) => {
      let i = 0;
      for (let y = 0; y < h; y++) {
        const jy = (y / t) | 0, fy = (y % t) / t;
        for (let x = 0; x < w; x++, i += 4) {
          const jx = (x / t) | 0, fx = (x % t) / t;
          const warpUp = (jx + jy) % 4 < 2; // 2/2 twill: floats step diagonally
          const u = warpUp ? fx : fy, cv = warpUp ? colW[jx % n] : colH[jy % n];
          const k = 0.6 - Math.abs(u - 0.5) * 0.8 + cv * 0.18 + (((jx * 7 + jy * 13) % 19) === 0 ? 0.16 : 0);
          const c = k >= 0 ? light(base, clamp(k, 0, 1) * 0.7) : dark(base, clamp(-k, 0, 1) * 0.75);
          const dive = warpUp ? fy : fx, sh = dive > 0.84 ? (dive - 0.84) * 2.6 : 0, fl = r() < 0.004 ? 1 : 0;
          d[i] = clamp(lerp(c[0], 236, sh * 0.5) + fl * 46, 0, 255);
          d[i + 1] = clamp(lerp(c[1], 226, sh * 0.5) + fl * 42, 0, 255);
          d[i + 2] = clamp(lerp(c[2], 208, sh * 0.5) + fl * 34, 0, 255);
          d[i + 3] = 255;
        }
      }
    });
    tintPass(s, fbm(s, 2, 3), dark(base, 0.6), light(base, 0.35), 0.2); // sun fade
    vGrad(s, [[0, '#3a2c20', 0.05], [0.5, '#fff2d8', 0.035], [1, '#3a2c20', 0.05]]); // crease shading that matches at the tile edge
    for (let i = 0; i < 8; i++) { // soft folds, a highlight riding the crease
      const x = X(s), y = Y(s), a = rr(s, 0, TAU), L = rr(s, 0.3, 0.8) * s.w;
      polyLine(s, [[x, y], [x + Math.cos(a) * L, y + Math.sin(a) * L]], dark(base, 0.5), 0.1, rr(s, 3, 9));
      polyLine(s, [[x, y - 3], [x + Math.cos(a) * L, y + Math.sin(a) * L - 3]], light(base, 0.55), 0.1, rr(s, 2, 6));
    }
    scuffs(s, (2200 * clamp(fuzz, 0, 1)) | 0, [1.5, t * 1.6], light(base, 0.7), dark(base, 0.45), [0.05, 0.22], [1, 1]);
    spots(s, 5, [10, 34], [96, 74, 52], [0.06, 0.12]);
    grainPass(s, 9, 2);
    return finish(s, { repeat });
  });
}

export function paperA4({ tone = '#efe6d2', lines = 0, seed = 6, age = 0.6 } = {}) {
  const o = { tone, lines, seed, age };
  return memo(key('paperA4', o), () => {
    const s = begin(512, seed, 724); // A4 proportions
    const a = clamp(age, 0, 1), base = warm(hex2rgb(tone), 0.12 + a * 0.2);
    fill(s, css(base));
    tintPass(s, fbm(s, 24, 3), dark(base, 0.86), light(base, 0.24), 0.18);
    speck(s, 2600, light(base, 0.6), dark(base, 0.5), [1, 6], 1, [0.03, 0.1]);
    for (let i = 0, k = (40 + a * 120) | 0; i < k; i++) { // foxing, with the darker rim it dries to
      const x = X(s), y = Y(s), r = rr(s, 1.5, 9 + a * 8);
      blob(s, x, y, r, [168, 124, 74], rr(s, 0.06, 0.24) * (0.4 + a));
      arcS(s, x, y, r * 0.8, 0, TAU, [150, 108, 62], 0.1 * a, 1);
    }
    for (const horiz of [true, false]) { // handled edges yellow first
      const g = s.ctx.createLinearGradient(0, 0, horiz ? s.w : 0, horiz ? 0 : s.h);
      g.addColorStop(0, css([138, 104, 60], 0.28 * a));
      g.addColorStop(0.06, css([138, 104, 60], 0));
      g.addColorStop(0.94, css([132, 100, 58], 0));
      g.addColorStop(1, css([132, 100, 58], 0.3 * a));
      s.ctx.fillStyle = g;
      s.ctx.fillRect(0, 0, s.w, s.h);
    }
    vGrad(s, [[0, '#c69a5c', 0.06 * a], [1, '#a8825a', 0.12 * a]]);
    for (let i = 0, k = rnd(s) > 0.4 ? 2 : 1; i < k; i++) { // fold creases
      const y = Y(s, 0.3, 0.7);
      polyLine(s, [[-4, y], [s.w + 4, y + rs(s, 4)]], light(base, 0.7), 0.4, 1.4);
      polyLine(s, [[-4, y + 2], [s.w + 4, y + 2 + rs(s, 4)]], dark(base, 0.55), 0.22, 1.2);
      for (let x = 0; x < s.w; x += 8) blob(s, x, y + 1, 5, dark(base, 0.5), 0.05);
    }
    const count = clamp(Math.round(lines) || 0, 0, 24);
    if (count) { // handwriting as stroke paths: dense, uneven, never legible
      const ink = [42, 52, 88];
      for (let i = 0; i < count; i++) {
        const y = lerp(s.h * 0.1, s.h * 0.9, i / count) + rs(s, 1.5), drift = rs(s, 2), endX = X(s, 0.72, 0.92);
        let x = s.w * 0.12;
        while (x < endX) {
          const gw = rr(s, 9, 17), loops = rr(s, 0.5, 1.6);
          s.ctx.strokeStyle = css(ink, rr(s, 0.35, 0.85));
          s.ctx.lineWidth = rr(s, 0.9, 1.9);
          s.ctx.beginPath();
          for (let k = 0; k <= 8; k++) {
            const px = x + (gw * k) / 8, py = y + Math.sin(x * 0.02) * drift + Math.sin(k * loops + x) * gw * 0.24 + rs(s, 0.9);
            k ? s.ctx.lineTo(px, py) : s.ctx.moveTo(px, py);
          }
          s.ctx.stroke();
          x += gw + rr(s, 2, 5);
        }
      }
    }
    grainPass(s, 8, 2);
    return finish(s, { repeat: 1 });
  });
}

export function notePaper({ text = '', tone = '#f2ead6', tilt = 0, seed = 7, hand = 1 } = {}) {
  const o = { text, tone, tilt, seed, hand };
  return memo(key('notePaper', o), () => {
    const s = begin(512, seed);
    const body = String(text || '').trim() || pick(s, ['记得吃降压药', '煤气关了吗', '女儿周三回来', '电表号抄一下', '药在床头柜里']);
    const base = warm(hex2rgb(tone), 0.14);
    fill(s, css(base));
    tintPass(s, fbm(s, 12, 3), dark(base, 0.88), light(base, 0.22), 0.22);
    speck(s, 900, light(base, 0.6), dark(base, 0.5), [1, 4], 1, [0.03, 0.09]);
    spots(s, 26, [2, 14], [166, 122, 76], [0.05, 0.11]);

    s.ctx.globalCompositeOperation = 'destination-out'; // torn top edge, ripped off a scrap pad
    let ty = s.h * 0.035;
    s.ctx.beginPath();
    s.ctx.moveTo(0, -2);
    for (let x = 0; x <= s.w; x += 6) { ty = clamp(ty + rs(s, 2.6), 2, s.h * 0.08); s.ctx.lineTo(x, ty); }
    s.ctx.lineTo(s.w, -2);
    s.ctx.closePath();
    s.ctx.fill();
    s.ctx.globalCompositeOperation = 'source-over';
    polyLine(s, [[0, s.h * 0.05], [s.w, s.h * 0.05]], dark(base, 0.5), 0.12, 3);
    for (let i = 1; i <= 6; i++) polyLine(s, [[s.w * 0.06, i * s.h * 0.14], [s.w * 0.94, i * s.h * 0.14 + rs(s, 2)]], [120, 140, 168], 0.11, 1);

    const rot = toRad(tilt), px = 46, ink = [44, 48, 78];
    const rows = wrapCn(body, px, s.w * 0.78, 6);
    let y = s.h * (rows.length > 2 ? 0.24 : 0.34);
    for (const row of rows) { writeCn(s, row, s.w * 0.1, y, px, ink, { hand, tilt: rot, alpha: 0.86, passes: 2, lineGap: 1.15 }); y += px * 1.4; }
    if (rnd(s) > 0.55) { // the double underline she used to stress a line
      s.ctx.save();
      s.ctx.translate(s.w * 0.1, y - px * 0.5);
      s.ctx.rotate(rot);
      polyLine(s, [[0, 0], [s.w * 0.45, rs(s, 4)]], ink, 0.4, 2);
      polyLine(s, [[2, 4], [s.w * 0.42, rs(s, 4) + 4]], ink, 0.25, 1.6);
      s.ctx.restore();
    }
    blob(s, s.w * 0.5, s.h * 0.1, 9, dark(base, 0.4), 0.4); // magnet dimple
    disc(s, s.w * 0.5, s.h * 0.1, 3.2, [70, 60, 52], 0.5);
    const g = s.ctx.createLinearGradient(s.w, s.h, s.w * 0.78, s.h * 0.78); // folded corner
    g.addColorStop(0, css(dark(base, 0.5), 0.3));
    g.addColorStop(1, css(base, 0));
    s.ctx.fillStyle = g;
    s.ctx.beginPath();
    s.ctx.moveTo(s.w, s.h);
    s.ctx.lineTo(s.w, s.h * 0.8);
    s.ctx.lineTo(s.w * 0.82, s.h);
    s.ctx.closePath();
    s.ctx.fill();
    vGrad(s, [[0, '#d9b078', 0.08], [1, '#8a6a44', 0.14]]);
    grainPass(s, 8, 2);
    return finish(s, { repeat: 1 });
  });
}

export function photoFade({ seed = 8, tone = '#c9b89a', subjects = 3 } = {}) {
  const o = { seed, tone, subjects };
  return memo(key('photoFade', o), () => {
    const s = begin(512, seed);
    const n = clamp(Math.round(subjects) || 3, 1, 6), paper = [238, 232, 216], img = hex2rgb(tone);
    fill(s, css(paper));
    const m = Math.round(s.w * 0.075), box = { x: m, y: m, w: s.w - m * 2, h: s.h - m * 2 - s.h * 0.1 };
    rect(s, box.x, box.y, box.w, box.h, dark(img, 0.3));

    const paintFigures = (t) => { // masses only: head disc plus shoulder sweep, never features
      const g = t.ctx.createLinearGradient(0, 0, 0, t.h);
      g.addColorStop(0, css(light(img, 0.4)));
      g.addColorStop(1, css(shade(img, 0.6)));
      t.ctx.fillStyle = g;
      t.ctx.fillRect(0, 0, t.w, t.h);
      for (let i = 0; i < n; i++) {
        const cx = t.w * ((i + 0.5) / n) + rs(t, t.w * 0.04), tall = i % 2 === 0 ? 1 : 0.82;
        const headR = t.h * 0.09 * tall, hy = t.h * (0.34 + (1 - tall) * 0.14);
        disc(t, cx, hy, headR, mix([54, 42, 38], img, 0.28), 0.85);
        const c = t.ctx;
        c.fillStyle = css(mix([54, 42, 38], img, 0.28), 0.85);
        c.beginPath();
        c.moveTo(cx - headR * 2, t.h);
        c.quadraticCurveTo(cx - headR * 1.5, hy + headR * 1.1, cx, hy + headR * 0.95);
        c.quadraticCurveTo(cx + headR * 1.5, hy + headR * 1.1, cx + headR * 2, t.h);
        c.closePath();
        c.fill();
        ell(t, cx - headR * 0.35, hy - headR * 0.3, headR * 0.5, headR * 0.38, 0, light([126, 100, 80], 0.55), 0.3);
      }
    };
    s.ctx.save();
    s.ctx.beginPath();
    s.ctx.rect(box.x, box.y, box.w, box.h);
    s.ctx.clip();
    softScale(s, { paint: paintFigures, dst: box, factor: 7 });
    softScale(s, { src: box, dst: box, factor: 5, alpha: 0.55 }); // two passes = deeper soft focus
    rect(s, box.x, box.y, box.w, box.h, mix(img, [236, 220, 190], 0.55), 0.26); // the print has gone milky
    const lg = s.ctx.createRadialGradient(box.x + box.w * 0.22, box.y + box.h * 0.2, 0, box.x + box.w * 0.22, box.y + box.h * 0.2, s.w * 0.75);
    lg.addColorStop(0, css([255, 240, 208], 0.26)); // light leak from a badly closed drawer
    lg.addColorStop(1, css([70, 52, 34], 0.22));
    s.ctx.fillStyle = lg;
    s.ctx.fillRect(box.x, box.y, box.w, box.h);
    s.ctx.restore();

    s.ctx.strokeStyle = css([255, 252, 240], 0.5);
    s.ctx.lineWidth = 2;
    s.ctx.strokeRect(box.x - 1, box.y - 1, box.w + 2, box.h + 2); // bevel of the print
    s.ctx.strokeStyle = css([84, 66, 48], 0.35);
    s.ctx.lineWidth = 1.4;
    s.ctx.strokeRect(box.x, box.y, box.w, box.h);
    for (let i = 0; i < 4; i++) { // rubbed corners
      const cx = i % 2 ? s.w - 4 : 4, cy = i < 2 ? 4 : s.h - 4;
      blob(s, cx, cy, 26, [150, 122, 92], 0.3);
      s.ctx.fillStyle = css([120, 96, 70], 0.22);
      s.ctx.beginPath();
      s.ctx.moveTo(cx, cy);
      s.ctx.lineTo(cx + (i % 2 ? -24 : 24), cy);
      s.ctx.lineTo(cx, cy + (i < 2 ? 24 : -24));
      s.ctx.closePath();
      s.ctx.fill();
    }
    scuffs(s, 40, [6, 60], [255, 250, 235], [90, 72, 56], [0.03, 0.12], [0.6, 0.8]);
    spots(s, 34, [1.5, 7], [162, 122, 78], [0.06, 0.2]);
    writeCn(s, pick(s, ['一九八三年 摄', '一九八五 全家福', '一九七九 厂里', '一九八八 春节']), s.w * 0.16, s.h * 0.955, 26, [72, 62, 58], { hand: 1.3, alpha: 0.4, passes: 2 });
    tintPass(s, fbm(s, 3, 3), [126, 96, 62], [255, 246, 224], 0.1);
    grainPass(s, 10, 3);
    return finish(s, { repeat: 1 });
  });
}

export function cardboardBox({ label = '', seed = 9, tape = true, worn = 0.6 } = {}) {
  const o = { label, seed, tape, worn };
  return memo(key('cardboardBox', o), () => {
    const s = begin(1024, seed);
    const w = clamp(worn, 0, 1);
    const text = String(label || '').trim() || pick(s, ['厨房 · 碗碟', '旧衣物 被褥', '书报 杂志', '药品 杂物', '工具 电线', '周秀兰 卧室']);
    const base = shade(warm([186, 146, 96], 0.2), rr(s, 0.94, 1.05));
    fill(s, css(base));
    for (let x = 0; x < s.w; x += 12) { // corrugation flutes
      const g = s.ctx.createLinearGradient(x, 0, x + 12, 0);
      g.addColorStop(0, css(light(base, 0.28), 0.22));
      g.addColorStop(0.45, css(dark(base, 0.72), 0.2));
      g.addColorStop(1, css(light(base, 0.2), 0.1));
      s.ctx.fillStyle = g;
      s.ctx.fillRect(x, 0, 12, s.h);
    }
    tintPass(s, fbm(s, 8, 3), dark(base, 0.72), light(base, 0.32), 0.3);
    speck(s, 6000, light(base, 0.6), dark(base, 0.5), [1, 4], 1, [0.02, 0.1]);
    for (let i = 0; i < 24; i++) ell(s, X(s), Y(s), rr(s, 3, 18), rr(s, 2, 8), rs(s, 0.8), light(base, 0.7), rr(s, 0.08, 0.3)); // torn liner
    s.ctx.strokeStyle = css(dark(base, 0.5), 0.18);
    s.ctx.lineWidth = 3;
    s.ctx.strokeRect(s.w * 0.05, s.h * 0.05, s.w * 0.9, s.h * 0.9);

    if (tape) {
      const ty = s.h * 0.34 + rs(s, s.h * 0.02), th = s.h * 0.09;
      s.ctx.save();
      s.ctx.translate(s.w / 2, ty + th / 2);
      s.ctx.rotate(rs(s, 0.02));
      const tg = s.ctx.createLinearGradient(0, -th / 2, 0, th / 2);
      tg.addColorStop(0, css([196, 170, 116], 0.5));
      tg.addColorStop(0.3, css([226, 208, 158], 0.55));
      tg.addColorStop(0.7, css([188, 164, 112], 0.5));
      tg.addColorStop(1, css([150, 128, 84], 0.5));
      s.ctx.fillStyle = tg;
      s.ctx.fillRect(-s.w * 0.62, -th / 2, s.w * 1.24, th);
      rect(s, -s.w * 0.62, th / 2 - 2, s.w * 1.24, 4, [70, 54, 34], 0.28);
      rect(s, -s.w * 0.62, -th / 2, s.w * 1.24, 2, [255, 250, 230], 0.18);
      for (let i = 0; i < 26; i++) polyLine(s, [[rr(s, -s.w * 0.6, s.w * 0.6), -th / 2], [rs(s, 10), th / 2]], rnd(s) > 0.5 ? [255, 250, 232] : [96, 76, 44], 0.14, rr(s, 1, 3));
      for (let i = 0; i < 9; i++) blob(s, rr(s, -s.w * 0.55, s.w * 0.55), rs(s, th * 0.3), rr(s, 4, 14), [255, 248, 226], 0.2, 0.6);
      s.ctx.globalCompositeOperation = 'destination-out'; // ragged torn end
      let ex = s.w * 0.6;
      s.ctx.beginPath();
      s.ctx.moveTo(ex, -th);
      for (let y = -th; y <= th; y += 4) { ex += rs(s, 4); s.ctx.lineTo(ex, y); }
      s.ctx.lineTo(ex + 60, th);
      s.ctx.closePath();
      s.ctx.fill();
      s.ctx.restore();
      for (let x = 0; x < s.w; x += 22) blob(s, x, ty + th + 2, 8, [64, 48, 30], 0.1); // shadow under the tape lip
    }

    const lx = s.w * 0.2, ly = s.h * 0.55, lw = s.w * 0.6, lh = s.h * 0.26;
    s.ctx.save();
    s.ctx.translate(lx + lw / 2, ly + lh / 2);
    s.ctx.rotate(rs(s, 0.03));
    rect(s, -lw / 2, -lh / 2, lw, lh, [236, 228, 206], 0.92);
    for (let i = 0; i < 400; i++) rect(s, rs(s, lw / 2), rs(s, lh / 2), rr(s, 1, 4), 1, [188, 172, 140], rr(s, 0.03, 0.12));
    s.ctx.strokeStyle = css([88, 74, 58], 0.5);
    s.ctx.lineWidth = 2;
    s.ctx.strokeRect(-lw / 2, -lh / 2, lw, lh);
    s.ctx.restore();
    const rows = wrapCn(text, 70, lw * 0.86, 2);
    let ty2 = ly + (rows.length > 1 ? lh * 0.34 : lh * 0.62);
    for (const row of rows) { writeCn(s, row, lx + lw * 0.07, ty2, rows.length > 1 ? 62 : 76, [40, 42, 56], { hand: 1.2, alpha: 0.86, passes: 2 }); ty2 += lh * 0.42; }
    writeCn(s, '易碎 勿压', s.w * 0.62, s.h * 0.9, 40, [96, 44, 38], { hand: 1.1, alpha: 0.4 });

    vGrad(s, [[0, '#f2e0bc', 0.07], [0.55, '#000000', 0], [1, '#4a3418', 0.14 + w * 0.14]]);
    for (const [cx, cy] of [[0, 0], [s.w, 0], [0, s.h], [s.w, s.h], [s.w * 0.5, s.h]]) { // crushed corners
      blob(s, cx, cy, 60 + w * 90, [86, 62, 38], 0.14 + w * 0.2);
      for (let i = 0; i < 12; i++) blob(s, cx + rs(s, 60), cy + rs(s, 60), rr(s, 4, 20), [120, 96, 62], 0.16 * (0.4 + w));
    }
    spots(s, (w * 14) | 0, [12, 46], [104, 78, 46], [0.06, 0.2]);
    spots(s, 6, [30, 90], [122, 92, 52], [0.05, 0.16], [0.5, 0.7]); // old water damage
    grainPass(s, 13, 4);
    return finish(s, { repeat: 1 });
  });
}

export function enamel({ base = '#e8e4dc', chip = true, mark = '', seed = 10 } = {}) {
  const o = { base, chip, mark, seed };
  return memo(key('enamel', o), () => {
    const s = begin(512, seed);
    const text = String(mark || '').trim() || pick(s, ['奖', '先进工作者', '纺织', '福']);
    const b = cool(hex2rgb(base), 0.12);
    fill(s, css(b));
    tintPass(s, fbm(s, 4, 4), shade(b, 0.9), light(b, 0.3), 0.22);
    spots(s, 30, [20, 90], [196, 212, 224], [0.04, 0.12]); // the swirl the firing left in the glaze
    spots(s, 5, [30, 110], [255, 255, 252], [0.14, 0.2], [0.15, 0.4]);
    vGrad(s, [[0, '#7d8794', 0.5], [0.5, '#cfd6da', 0.25], [1, '#8d949c', 0]]); // rolled rim
    const rim = Math.round(s.h * 0.06);
    rect(s, 0, rim, s.w, 5, [58, 74, 104], 0.5);
    rect(s, 0, rim + 12, s.w, 3, [70, 88, 120], 0.32);

    const px = String(text).length > 2 ? 78 : 132;
    const tw = measure(px, text) + px * 0.1 * (String(text).length - 1);
    writeCn(s, text, (s.w - tw) / 2, s.h * 0.54, px, [168, 40, 34], { hand: 0.7, alpha: 0.82, passes: 2, tracking: 0.1 });
    s.ctx.globalCompositeOperation = 'destination-out'; // the award stamp has rubbed away in patches
    for (let i = 0; i < 260; i++) disc(s, X(s), rr(s, s.h * 0.36, s.h * 0.62), rr(s, 0.6, 3.4), [0, 0, 0], rr(s, 0.05, 0.5));
    s.ctx.globalCompositeOperation = 'source-over';

    if (chip) for (let i = 0; i < 12; i++) { // chips through to the black body, rust bleeding round them
      const edge = i < 6;
      const cx = edge ? (rnd(s) > 0.5 ? X(s, 0, 0.1) : X(s, 0.9, 1)) : X(s), cy = edge ? Y(s) : Y(s, 0.15, 0.9), r = rr(s, 3, edge ? 9 : 14);
      blob(s, cx, cy, r * 3.2, [150, 108, 62], 0.22);
      blobPoly(s, cx, cy, r, r, 0.6, 1.15, 8, [34, 30, 30], 0.94, [238, 236, 228], 0.5);
      arcS(s, cx, cy, r * 1.5, 0.3, 2.4, [120, 84, 48], 0.4, 1);
    }
    for (let i = 0; i < 14; i++) crackLine(s, X(s), Y(s), rr(s, 20, 70), rr(s, 0, TAU), b, 0.12, 0.7, 0); // crazing
    spots(s, 10, [10, 40], [124, 106, 78], [0.08, 0.14]); // kitchen grime low on the body
    grainPass(s, 6, 1);
    return finish(s, { repeat: 1 });
  });
}

export function metalBrushed({ tone = '#b8b0a4', tarnish = 0.5, seed = 11 } = {}) {
  const o = { tone, tarnish, seed };
  return memo(key('metalBrushed', o), () => {
    const s = begin(512, seed);
    const t = clamp(tarnish, 0, 1), base = hex2rgb(tone);
    fill(s, css(base));
    tintPass(s, fbm(s, 2, 3), dark(base, 0.7), light(base, 0.3), 0.2); // big tonal smudges
    for (let i = 0; i < 2600; i++) { // brushed streaks, wrapped so the tile closes
      const y = Y(s), x = X(s), L = rr(s, 10, s.w * 0.7);
      s.ctx.strokeStyle = css(rnd(s) > 0.5 ? light(base, 0.55) : dark(base, 0.5), rr(s, 0.03, 0.22));
      s.ctx.lineWidth = rr(s, 0.5, 1.8);
      s.ctx.beginPath();
      s.ctx.moveTo(x, y);
      s.ctx.lineTo(Math.min(s.w, x + L), y);
      if (x + L > s.w) { s.ctx.moveTo(0, y); s.ctx.lineTo((x + L) % s.w, y); }
      s.ctx.stroke();
    }
    for (let i = 0; i < 14; i++) { // polishing swirls
      const x = X(s), y = Y(s), r = rr(s, 8, 40), a0 = rr(s, 0, TAU);
      ellS(s, x, y, r, r * rr(s, 0.3, 0.7), rr(s, 0, TAU), a0, a0 + rr(s, 2, 5.5), rnd(s) > 0.5 ? light(base, 0.6) : dark(base, 0.45), rr(s, 0.05, 0.16), rr(s, 0.7, 1.6));
    }
    tintPass(s, fbm(s, 6, 3), dark(base, 0.62), light(base, 0.42), 0.3);
    spots(s, 4, [60, 160], [255, 253, 246], [0.08, 0.12], [0.1, 0.3]); // sheen
    spots(s, (t * 30) | 0, [14, 90], [[126, 138, 112], [150, 128, 96], [96, 92, 104], [112, 88, 62]], [0.04, 0.22]); // tarnish blooms
    speck(s, (t * 500) | 0, [74, 68, 60], [74, 68, 60], [1, 1], 1, [0.05, 0.3]);
    for (let i = 0; i < 16; i++) { // dried water spots
      const x = X(s), y = Y(s), r = rr(s, 6, 22);
      arcS(s, x, y, r, rr(s, 0, TAU), rr(s, 3, 6), [104, 98, 88], 0.22, 1.6);
      blob(s, x, y, r, [138, 130, 116], 0.14);
    }
    for (let i = 0; i < 26; i++) { // scratches that catch the light
      const a = rr(s, 0, TAU), L = rr(s, 12, 90), x = X(s), y = Y(s);
      const p = [[x, y], [x + Math.cos(a) * L, y + Math.sin(a) * L]];
      polyLine(s, p, [255, 252, 244], rr(s, 0.1, 0.3), 1);
      polyLine(s, p.map(([q, q2]) => [q, q2 + 1]), [62, 56, 50], 0.16, 1);
    }
    spots(s, 8, [20, 60], [88, 76, 60], [0.04, 0.12]);
    grainPass(s, 7, 1);
    return finish(s, { repeat: 1 });
  });
}

export function rust({ base = '#7a4a2a', seed = 12 } = {}) {
  const o = { base, seed };
  return memo(key('rust', o), () => {
    const s = begin(512, seed);
    fill(s, css(hex2rgb(base)));
    tintPass(s, fbm(s, 3, 4), [72, 46, 32], [196, 130, 74], 0.7);
    for (let i = 0; i < 7; i++) { // deep oxidation blooms, each built from many overlapping soft spots
      const bx = X(s), by = Y(s), br = rr(s, s.w * 0.08, s.w * 0.22);
      for (let k = 0; k < 26; k++) blob(s, bx + rs(s, br * 0.5), by + rs(s, br * 0.5), rr(s, br * 0.15, br * 0.5), pick(s, [[150, 78, 34], [112, 58, 30], [188, 120, 60]]), rr(s, 0.06, 0.18), rr(s, 0.6, 1.4), rr(s, 0, TAU));
      spots(s, 16, [br * 0.1, br * 0.4], [[86, 58, 44], [64, 46, 38]], [0.1, 0.26]);
    }
    spots(s, 70, [8, 80], [[148, 78, 38], [112, 62, 34], [184, 116, 62], [86, 58, 44], [160, 96, 56], [64, 46, 38]], [0.08, 0.3]);
    for (let i = 0; i < 620; i++) { // flaky crust: broken dark rims, raised bright centres
      const x = X(s), y = Y(s), r = rr(s, 2, 11);
      arcS(s, x, y, r, rr(s, 0, 2), rr(s, 3, 6.2), [56, 36, 24], rr(s, 0.06, 0.3), rr(s, 0.6, 1.6));
      blob(s, x, y - r * 0.3, r * 0.8, [204, 146, 86], rr(s, 0.04, 0.16));
    }
    for (let i = 0; i < 26; i++) { // pits down to dark metal
      const x = X(s), y = Y(s), r = rr(s, 2, 12);
      ell(s, x, y, r, r * rr(s, 0.6, 1), rs(s, 0.6), [44, 38, 34], rr(s, 0.4, 0.8));
      arcS(s, x, y, r * 1.1, Math.PI * 0.9, Math.PI * 1.9, [214, 158, 96], 0.3, 1.2);
    }
    speck(s, 400, [226, 150, 78], [226, 150, 78], [1, 3], 2, [0.03, 0.14]); // orange dust
    drips(s, 18, [128, 74, 38], 0.3, [0.06, 0.5]);
    for (let i = 0; i < 5; i++) { // where the scale flaked off, bare metal under
      const x = X(s), y = Y(s), r = rr(s, 8, 26);
      ell(s, x, y, r, r * 0.7, rs(s, 0.6), [126, 122, 116], 0.5);
      ellS(s, x, y, r, r * 0.7, 0, 0, TAU, [70, 52, 40], 0.35, 2);
    }
    tintPass(s, fbm(s, 26, 2), [58, 40, 28], [214, 160, 104], 0.32);
    grainPass(s, 26, 6);
    return finish(s, { repeat: 1 });
  });
}

export function rugOrMat({ color = '#6a5a48', seed = 13 } = {}) {
  const o = { color, seed };
  return memo(key('rugOrMat', o), () => {
    const s = begin(512, seed);
    const base = hex2rgb(color), t = 10, n = (s.w / t) | 0, r = mulberry32((seed >>> 0) + 3301);
    const cw = new Float32Array(n), ch = new Float32Array(n);
    for (let i = 0; i < n; i++) { cw[i] = r() - 0.5; ch[i] = r() - 0.5; }
    fill(s, css(base));
    pixels(s, (d, w, h) => { // plain weave of coarse jute
      let i = 0;
      for (let y = 0; y < h; y++) {
        const jy = (y / t) | 0, fy = (y % t) / t;
        for (let x = 0; x < w; x++, i += 4) {
          const jx = (x / t) | 0, fx = (x % t) / t;
          const up = (jx + jy) % 2 === 0, u = up ? fx : fy, cv = up ? cw[jx % n] : ch[jy % n];
          let c = mix(mix(base, [198, 178, 142], (cv + 0.5) * 0.35), [56, 46, 36], 0.22);
          const k = 0.5 - Math.abs(u - 0.5) * 0.9;
          c = k >= 0 ? light(c, k * 0.55) : dark(c, -k * 0.5);
          const seam = u > 0.9 ? (u - 0.9) * 7 : 0;
          d[i] = clamp(c[0] * (1 - seam * 0.5), 0, 255);
          d[i + 1] = clamp(c[1] * (1 - seam * 0.55), 0, 255);
          d[i + 2] = clamp(c[2] * (1 - seam * 0.6), 0, 255);
          d[i + 3] = 255;
        }
      }
    });
    scuffs(s, 5200, [2, 9], light(base, 0.55), dark(base, 0.5), [0.04, 0.16], [1, 1]); // pile fibres
    tintPass(s, fbm(s, 2, 3), dark(base, 0.6), light(base, 0.3), 0.24);
    blob(s, s.w * 0.5, s.h * 0.55, s.w * 0.4, light(base, 0.42), 0.14, 0.7); // worn traffic path
    spots(s, 10, [14, 60], [56, 44, 32], [0.05, 0.16]);
    for (const top of [true, false]) { // fringe
      for (let x = 2; x < s.w; x += 5) {
        const L = rr(s, 8, 20);
        polyLine(s, [[x, top ? 0 : s.h], [x + rs(s, 3), top ? L : s.h - L]], light(base, 0.5), rr(s, 0.3, 0.7), 1.6);
      }
    }
    grainPass(s, 12, 3);
    return finish(s, { repeat: 1 });
  });
}

export function wallDecalHeightChart({ seed = 14, years = ['1958', '1964', '1971', '1979', '1986', '1994'], names = ['静', '德'] } = {}) {
  const o = { seed, years, names };
  return memo(key('wallDecalHeightChart', o), () => {
    const s = begin(1024, seed);
    paintPlaster(s, [216, 208, 194], { band: true });
    const jamb = s.w * 0.06; // the door frame she measured against
    rect(s, 0, 0, jamb, s.h, mix([216, 208, 194], [186, 174, 156], 0.5), 0.9);
    polyLine(s, [[jamb, 0], [jamb, s.h]], [72, 62, 52], 0.4, 2.5);
    for (let y = 0; y < s.h; y += 10) blob(s, jamb + 5, y, 10, [70, 58, 46], 0.1);
    const graphite = [66, 62, 72];
    const list = Array.isArray(years) && years.length ? years : ['1958'];
    const nm = Array.isArray(names) ? names : [];
    const x0 = jamb + s.w * 0.03, top = s.h * 0.14, bottom = s.h * 0.88;
    for (let i = 0; i < list.length; i++) {
      const y = bottom - ((bottom - top) / Math.max(1, list.length - 1)) * i + rs(s, 4);
      const x1 = X(s, 0.62, 0.9), tilt = rs(s, 0.012), faint = rr(s, 0.55, 1);
      polyLine(s, [[x0, y], [x1, y + tilt * (x1 - x0)]], graphite, 0.4 * faint, 1.8);
      polyLine(s, [[x0, y + 1.2], [x1, y + tilt * (x1 - x0) + 1.2]], graphite, 0.2 * faint, 1);
      for (let x = x0; x < x1; x += 26) blob(s, x, y + 3, 9, graphite, 0.03 * faint); // pencil smudge
      const tx = x1 - rr(s, 10, 40);
      polyLine(s, [[tx, y - s.h * 0.02], [tx, y]], graphite, 0.35 * faint, 1.4); // the book's edge
      writeCn(s, String(list[i]), x0 + 4, y - 8, 30, graphite, { hand: 1.1, alpha: 0.5 * faint, passes: 2, tilt });
      if (i % 2 === 0 && nm.length) writeCn(s, nm[((i / 2) | 0) % nm.length], x1 - 62, y - 10, 34, graphite, { hand: 1.4, alpha: 0.45 * faint, passes: 2, tilt });
    }
    for (let i = 0; i < 3; i++) { const y = rr(s, top, bottom); polyLine(s, [[x0, y], [rr(s, s.w * 0.3, s.w * 0.6), y + rs(s, 5)]], graphite, 0.12, 1.4); }
    const dx = X(s, 0.6, 0.78), dy = Y(s, 0.2, 0.36); // the child's pencil flower
    s.ctx.strokeStyle = css(graphite, 0.22);
    s.ctx.lineWidth = 1.4;
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * TAU;
      s.ctx.beginPath();
      s.ctx.ellipse(dx + Math.cos(a) * 12, dy + Math.sin(a) * 12, 8, 5, a, 0, TAU);
      s.ctx.stroke();
    }
    writeCn(s, '的身高', dx - 36, dy + 46, 26, graphite, { hand: 1.5, alpha: 0.35, passes: 2 });
    blob(s, s.w * 0.4, s.h * 0.93, s.w * 0.3, [86, 70, 52], 0.12, 0.3);
    grainPass(s, 8, 2);
    return finish(s, { repeat: 1 });
  });
}

export function dustAndWearOverlay({ seed = 15, amount = 0.4 } = {}) {
  const o = { seed, amount };
  return memo(key('dustAndWearOverlay', o), () => {
    const s = begin(512, seed);
    const a = clamp(amount, 0, 1), dust = [214, 202, 180], grime = [96, 78, 58];
    s.ctx.clearRect(0, 0, s.w, s.h);
    spots(s, 26, [20, 120], [dust, grime], [0.01, 0.12], [0.3, 1]);
    speck(s, (3000 * a) | 0, dust, grime, [1, 3], 2, [0.05, 0.4]);
    for (let i = 0; i < 12; i++) { // dust combed along the underside of a ledge
      const x = X(s), y = Y(s), L = rr(s, 40, 220);
      for (let k = 0; k < 30; k++) rect(s, x + (L * k) / 30, y + Math.sin(k * 0.4) * 3 + rr(s, 0, 4), rr(s, 1.5, 5), rr(s, 1, 3), dust, rr(s, 0.05, 0.22) * (0.3 + a));
      polyLine(s, [[x, y + 8], [x + L, y + 10 + rs(s, 4)]], grime, 0.05 * a, rr(s, 4, 14));
    }
    drips(s, 8, grime, 0.16 * (0.3 + a), [0.04, 0.27]);
    pixels(s, (d) => { for (let i = 0; i < d.length; i += 4) d[i + 3] = clamp(d[i + 3] * (0.35 + a), 0, 255); });
    return finish(s, { srgb: false, repeat: 1 });
  });
}

/* ------------------------------------------------------------------ *
 * derived maps
 * ------------------------------------------------------------------ */

function readSource(tex) {
  const img = tex && tex.image;
  if (!img || !img.width) throw new Error('textures: derived maps need a texture whose canvas is already rendered');
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(img, 0, 0);
  return { data: x.getImageData(0, 0, c.width, c.height).data, w: c.width, h: c.height };
}

// Luminance, box-blurred 3x3 so single-pixel grain does not shatter the derived maps.
function lumField(src) {
  const { data, w, h } = src;
  const L = new Float32Array(w * h);
  for (let p = 0, i = 0; p < L.length; p++, i += 4) L[p] = (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255;
  const O = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sum = 0, k = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = (((y + dy) % h) + h) % h;
        for (let dx = -1; dx <= 1; dx++) { sum += L[yy * w + ((((x + dx) % w) + w) % w)]; k++; }
      }
      O[y * w + x] = sum / k;
    }
  }
  return { L: O, w, h };
}

export function roughnessFromLuminance(sourceTexture, { invert = false, contrast = 1, bias = 0 } = {}) {
  const o = { src: idOf(sourceTexture), invert, contrast, bias };
  return memo(key('roughnessFromLuminance', o), () => {
    const { L, w, h } = lumField(readSource(sourceTexture));
    const s = begin(w, 1, h);
    pixels(s, (d) => {
      for (let p = 0, i = 0; p < L.length; p++, i += 4) {
        let v = invert ? 1 - L[p] : L[p];
        v = clamp((v - 0.5) * contrast + 0.5 + bias, 0, 1);
        const c = (v * 255) | 0;
        d[i] = c; d[i + 1] = c; d[i + 2] = c; d[i + 3] = 255;
      }
    });
    const rep = sourceTexture && sourceTexture.repeat ? sourceTexture.repeat.x : 1;
    return finish(s, { srgb: false, repeat: rep });
  });
}

export function normalFromLuminance(sourceTexture, { strength = 1 } = {}) {
  const o = { src: idOf(sourceTexture), strength };
  return memo(key('normalFromLuminance', o), () => {
    const { L, w, h } = lumField(readSource(sourceTexture));
    const s = begin(w, 1, h);
    const at = (x, y) => L[(((y % h) + h) % h) * w + (((x % w) + w) % w)];
    const k = strength * 4;
    pixels(s, (d) => {
      for (let y = 0, p = 0; y < h; y++) {
        for (let x = 0; x < w; x++, p++) { // Sobel, sampled wrap-around so tiles stay tileable
          const tl = at(x - 1, y - 1), tc = at(x, y - 1), tr = at(x + 1, y - 1);
          const ml = at(x - 1, y), mr = at(x + 1, y);
          const bl = at(x - 1, y + 1), bc = at(x, y + 1), br = at(x + 1, y + 1);
          const gx = tr + 2 * mr + br - (tl + 2 * ml + bl);
          const gy = bl + 2 * bc + br - (tl + 2 * tc + tr);
          const nx = -gx * k, ny = gy * k, inv = 1 / Math.hypot(nx, ny, 1), i = p * 4;
          d[i] = nx * inv * 127.5 + 128;
          d[i + 1] = ny * inv * 127.5 + 128; // green up, three's convention; pass negative strength to flip
          d[i + 2] = inv * 127.5 + 128;
          d[i + 3] = 255;
        }
      }
    });
    const rep = sourceTexture && sourceTexture.repeat ? sourceTexture.repeat.x : 1;
    return finish(s, { srgb: false, repeat: rep });
  });
}

export function clearTextureCache() {
  for (const t of cache.values()) if (t && typeof t.dispose === 'function') t.dispose();
  cache.clear();
}

export function stats() { return { cached: cache.size }; }
