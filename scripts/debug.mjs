import { chromium } from 'playwright';
import { startDev } from './serve.mjs';

const dev = startDev({ quiet: true });
await dev.ready;
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=default', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('console', (m) => console.log(`[${m.type()}]`, m.text().slice(0, 600)));
page.on('pageerror', (e) => console.log('[pageerror]', String(e.stack || e).slice(0, 1600)));
page.on('requestfailed', (r) => console.log('[404]', r.url(), r.failure() && r.failure().errorText));
await page.goto(dev.url, { waitUntil: 'load' });
await page.waitForTimeout(Number(process.argv[2] || 6000));
const err = await page.evaluate(() => { const el = document.getElementById('error'); return el && el.textContent; });
console.log('[#error]', err);
console.log('[ready]', await page.evaluate(() => !!(window.__qingkong && window.__qingkong.ready)));
await browser.close();
dev.stop();
