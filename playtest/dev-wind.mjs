// Dev playtest for feature 12 (not QA's test): wind on ?island=golfer with real mouse input.
// Screenshots prefixed dev-wind-. Usage: node playtest/dev-wind.mjs [port] [WxH] [extra query, e.g. wind=15@0]
import { chromium } from 'playwright';
const port = process.argv[2] || 9001;
const [VW, VH] = (process.argv[3] || '1280x720').split('x').map(Number);
const extra = process.argv[4] || 'wind=15@0&windEvery=6';
const out = new URL('./shots/', import.meta.url).pathname;
const SWIFT = process.env.GOLF_SWIFT === '1';
const browser = await chromium.launch({ args: SWIFT ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--use-angle=metal', '--ignore-gpu-blocklist', '--enable-gpu'] });
const page = await browser.newPage({ viewport: { width: VW, height: VH } });
const logs = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') logs.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
await page.goto(`http://localhost:${port}/?island=golfer&hole=2&${extra}`);
await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 60000 });
await page.waitForTimeout(1200);
const snap = (n) => page.screenshot({ path: `${out}dev-wind-${n}-${VW}.png` });
const G = (fn) => page.evaluate(fn);
let mx = VW / 2, my = VH / 3;
async function capture() { await page.mouse.click(mx, my); await page.waitForTimeout(300); }
async function moveRel(dx, dy, steps = 8, wait = 0) {
  for (let i = 1; i <= steps; i++) { await page.mouse.move(mx + dx * i / steps, my + dy * i / steps); if (wait) await page.waitForTimeout(wait); }
  mx += dx; my += dy;
}
async function address() {
  await G(() => window.game.golfer.restart()); await page.waitForTimeout(400);
  await page.keyboard.press('e'); await page.waitForTimeout(500);
  return G(() => window.game.golfer.state);
}
async function swingOnce({ pull = 200, ms = 220 } = {}) {
  my = VH * 0.2; mx = VW / 2; await page.mouse.move(mx, my); await page.waitForTimeout(50);
  await page.mouse.down(); await moveRel(0, pull, 10, 12); await page.waitForTimeout(150);
  const n = 8; await moveRel(0, -130, n, Math.max(1, ms / n - 4));
  await page.waitForTimeout(60); await page.mouse.up();
}
const wind = () => G(() => ({ w: window.game.golfer.wind(), sign: window.game.golfer.windSign(), yaw: window.game.golfer.cam.yaw }));
await capture();
console.log('wind at start', JSON.stringify(await wind()));
await snap('start');
// shot with real mouse
console.log('address:', await address(), await G(() => window.game.golfer.club));
await swingOnce();
await page.waitForTimeout(1500);
await snap('flight');
await page.waitForFunction(() => window.game.golfer.ball.atRest && window.game.golfer.state !== 'swinging', null, { timeout: 20000 }).catch(() => {});
console.log('result', JSON.stringify(await G(() => window.game.golfer.log.filter((e) => e.type === 'swingResult').slice(-1))));
console.log('plank', await G(() => window.game.golfer.swingResult));
await snap('result');
await page.keyboard.press('Escape'); mx = VW / 2; my = VH / 3; await page.mouse.move(mx, my); await capture();
// sign turns with the camera
for (const dx of [300, 300]) { await moveRel(dx, 0, 6, 10); await page.waitForTimeout(200); console.log('after turn', JSON.stringify(await wind())); }
await snap('turned');
// wait for a shift
const t0 = Date.now(); let saw = false;
while (Date.now() - t0 < 9000) { const w = await wind(); if (w.sign.shifting) { saw = true; console.log('shifting', JSON.stringify(w)); await snap('shifting'); break; } await page.waitForTimeout(150); }
console.log('saw shifting', saw);
await page.waitForTimeout(3200); console.log('after shift', JSON.stringify(await wind()));
// help board
await page.keyboard.press('h'); await page.waitForTimeout(300); await snap('help');
console.log('help has wind', await G(() => document.getElementById('gf-help').textContent.includes('aim off for the wind')));
console.log('fps', await G(() => document.getElementById('gf-fps').textContent));
console.log(logs.join('\n') || 'no errors');
await browser.close();
