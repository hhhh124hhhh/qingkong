import { chromium } from 'playwright';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startDev } from './serve.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dir = path.join(root, 'evidence', 'screens');

const noAI = process.argv.includes('--no-ai');
const dev = startDev({ quiet: true });
await dev.ready;
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=default', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 200)));
if (noAI) await page.addInitScript(() => { globalThis.__QK_NO_AI_HANDS = true; });

await page.goto(dev.url, { waitUntil: 'load' });
await page.waitForFunction('window.__qingkong && window.__qingkong.ready === true', null, { timeout: 120000 });
await page.click('#start');
await page.waitForTimeout(2500);
if (!noAI) await page.waitForFunction('window.__qingkong.game.hands.aiReady === true', null, { timeout: 30000 }).catch(() => {});

// 真实交互：走到搪瓷缸前拿起来翻看，翻看过程中连拍
const shots = [];
const taker = setInterval(async () => {
  try {
    const p = path.join(dir, `hands-live-${noAI ? 'base' : 'ai'}-${shots.length}.png`);
    await page.screenshot({ path: p });
    shots.push(p);
  } catch {}
}, 700);

const result = await page.evaluate(async () => {
  const G = window.__qingkong, ap = G.autopilot;
  const took = await ap.take('mug-award', { inspectSec: 4.5 });
  return { took, held: G.state ? null : null, heldNow: G.game.carry.held ? G.game.carry.held.item.id : null };
});
clearInterval(taker);
console.log('take result:', JSON.stringify(result), 'shots:', shots.length);
await browser.close();
dev.stop?.();
process.exit(0);
