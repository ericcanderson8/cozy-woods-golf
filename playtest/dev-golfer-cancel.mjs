// Dev playtest for feature 04: Esc / walking away cancel the address, camera stays above the ground, sand slows.
// Usage: node playtest/dev-golfer-cancel.mjs [port]
import { chromium } from 'playwright';
const port = process.argv[2] || 8601;
const out = new URL('./shots/', import.meta.url).pathname;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const logs = [];
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
await page.goto(`http://localhost:${port}/?island=golfer`);
await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 30000 });
await page.waitForTimeout(1000);
const G = (fn, arg) => page.evaluate(fn, arg);
await G(() => { window.minClear = 1e9; window.game.app.onFrame(() => { const c = window.game.golfer.camera(); if (c.ground !== null) window.minClear = Math.min(window.minClear, c.y - c.ground); }); });
const st = () => G(() => window.game.golfer.state);
await page.mouse.move(640, 360); await page.mouse.click(640, 360); await page.waitForTimeout(300);
await page.keyboard.press('e'); await page.waitForTimeout(300); console.log('E ->', await st());
await page.keyboard.press('Escape'); await page.waitForTimeout(300); console.log('Esc ->', await st(), 'mouse look active', await G(() => window.game.golfer.look.active));
await page.mouse.click(640, 360); await page.waitForTimeout(300);
await page.keyboard.press('e'); await page.waitForTimeout(300); console.log('E ->', await st());
await page.mouse.down(); for (let i = 1; i <= 5; i++) await page.mouse.move(640, 360 + i * 20);
await page.mouse.down({ button: 'right' }); await page.mouse.up({ button: 'right' });
await page.mouse.up(); await page.waitForTimeout(300);
console.log('pull + right-click + release ->', await st(), 'strokes', await G(() => window.game.golfer.strokes));
await page.mouse.move(640, 360);
await page.keyboard.down('s'); await page.waitForTimeout(400); await page.keyboard.up('s'); console.log('walk away ->', await st());
// look straight down and up around the hills: camera must stay above ground
for (let i = 0; i < 6; i++) { await page.mouse.move(640 + (i % 2 ? -300 : 300), 360 + (i % 2 ? -340 : 340), { steps: 10 }); }
await page.keyboard.down('Shift'); await page.keyboard.down('d'); await page.waitForTimeout(3000); await page.keyboard.up('d'); await page.keyboard.up('Shift');
await page.screenshot({ path: `${out}dev-g20-hillside.png` });
console.log('min camera clearance over ground', (await G(() => window.minClear)).toFixed(2));
console.log(logs.join('\n'));
await browser.close();
