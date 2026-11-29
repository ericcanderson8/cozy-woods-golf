// Dev playtest for feature 01 (not QA's test): real mouse drags on ?island=putt, screenshots prefixed dev-.
// Usage: node playtest/dev-putt.mjs [port]
import { chromium } from 'playwright';
const port = process.argv[2] || 8501;
const out = new URL('./shots/', import.meta.url).pathname;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const logs = [];
page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
await page.goto(`http://localhost:${port}/?island=putt`);
await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 15000 });
await page.waitForTimeout(800);
const snap = (n) => page.screenshot({ path: `${out}dev-${n}.png` });
const ball = () => page.evaluate(() => JSON.parse(JSON.stringify(window.game.putt.ball)));
const bs = () => page.evaluate(() => window.game.putt.ballScreen());
const waitRest = () => page.waitForFunction(() => window.game.putt.ball.atRest, null, { timeout: 30000 });
await snap('01-start');

// 0) ramp: max power straight ahead from the start (the ramp is dead ahead), catch it in the air
{
  const b0 = await bs();
  await page.mouse.move(b0.x, b0.y); await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(b0.x, b0.y + 30 * i);
  await page.mouse.up();
  let maxY = 0, shot = false;
  for (let i = 0; i < 80; i++) {
    const y = await page.evaluate(() => window.game.putt.ball.position.y);
    if (y > maxY) maxY = y;
    if (!shot && y > 0.75) { await snap('01b-ramp-air'); shot = true; }
    await page.waitForTimeout(25);
  }
  await waitRest();
  console.log('ramp shot: max height', maxY.toFixed(2), 'rest at', (await ball()).position);
  await page.evaluate(() => window.game.putt.place([3, 0.05, 8]));
  await page.evaluate(() => { window.game.putt.rig.yaw = 0; });
  await page.waitForTimeout(500);
}

// 1) pull back straight down the screen (toward the camera) -> ball goes away from camera (-z)
let b = await bs();
await page.mouse.move(b.x, b.y);
await page.mouse.down();
for (let i = 1; i <= 10; i++) await page.mouse.move(b.x, b.y + 12 * i);
await page.waitForTimeout(100);
await snap('02-aiming');
const aim = await page.evaluate(() => ({ ...window.game.putt.input.state }));
console.log('aim state', aim.mode, aim.power.toFixed(2), aim.dir);
await page.mouse.up();
const p0 = await ball();
await page.waitForTimeout(300);
console.log('moving after shot:', !(await ball()).atRest);
await snap('03-rolling');
await waitRest();
const p1 = await ball();
console.log('shot 1 from', p0.position, 'to', p1.position);
await page.waitForTimeout(600);
await snap('04-rest');

// 2) cancel: drag out then back to the ball
b = await bs();
await page.mouse.move(b.x, b.y); await page.mouse.down();
for (let i = 1; i <= 8; i++) await page.mouse.move(b.x + 10 * i, b.y + 10 * i);
for (let i = 7; i >= 0; i--) await page.mouse.move(b.x + 10 * i, b.y + 10 * i);
await snap('05-cancel');
await page.mouse.up();
await page.waitForTimeout(300);
console.log('after cancel still at rest:', (await ball()).atRest);

// 3) orbit: drag on empty ground
const yaw0 = await page.evaluate(() => window.game.putt.rig.yaw);
await page.mouse.move(200, 600); await page.mouse.down();
for (let i = 1; i <= 10; i++) await page.mouse.move(200 + 25 * i, 600 - 3 * i);
await page.mouse.up();
const yaw1 = await page.evaluate(() => window.game.putt.rig.yaw);
console.log('orbit yaw', yaw0.toFixed(2), '->', yaw1.toFixed(2));
await page.mouse.move(640, 360);
for (let i = 0; i < 5; i++) await page.mouse.wheel(0, 300);
await page.waitForTimeout(400);
await snap('06-orbit-zoomout');
console.log('zoom dist', await page.evaluate(() => window.game.putt.rig.dist.toFixed(2)));

// 4) max-power shot at the world after orbiting; then a shot while moving must be refused
b = await bs();
await page.mouse.move(b.x, b.y); await page.mouse.down();
for (let i = 1; i <= 12; i++) await page.mouse.move(b.x - 5 * i, b.y + 40 * i);
await page.mouse.up();
await page.waitForTimeout(250);
b = await bs();
const before = await ball();
await page.mouse.move(b.x, b.y); await page.mouse.down();
await page.mouse.move(b.x, b.y + 100); await page.mouse.up();
console.log('shot while moving refused, shots =', await page.evaluate(() => window.game.putt.input.state.shots));
await snap('07-max-moving');
await waitRest();
console.log('max shot rested at', (await ball()).position);
await page.waitForTimeout(600);
await snap('08-after-max');

// 5) overview + fps
await page.evaluate(() => { const r = window.game.putt.rig; r.dist = 24; r.pitch = 0.9; });
await page.waitForTimeout(1500);
await snap('09-overview');
console.log('fps', await page.evaluate(() => window.game.app.fps.toFixed(1)));
console.log(logs.join('\n'));
await browser.close();
