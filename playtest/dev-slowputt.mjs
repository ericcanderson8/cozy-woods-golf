// Dev check (feature 11): the 07 bump putt's exact mouse sequence on a slowed-down page (CPU throttled): the swing
// must keep its full backswing. Usage: node playtest/dev-slowputt.mjs [port] [throttle]
import { chromium } from 'playwright';
const port = process.argv[2] || 8901, rate = Number(process.argv[3] || 8);
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errs = []; page.on('pageerror', (e) => errs.push(e.message));
await page.goto(`http://localhost:${port}/?island=golfer`);
await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 60000 });
const cdp = await page.context().newCDPSession(page);
await page.mouse.click(640, 360); await page.waitForTimeout(400);
for (let k = 0; k < 3; k++) {
  await page.evaluate(() => window.game.golfer.restart()); await page.waitForTimeout(400);
  await page.keyboard.press('e'); await page.waitForTimeout(500); await page.keyboard.press('1'); await page.waitForTimeout(200);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate });
  const m = { x: 640, y: 200 }; await page.mouse.move(m.x, m.y); await page.waitForTimeout(100);
  await page.mouse.down();
  for (let i = 1; i <= 2; i++) { await page.mouse.move(m.x, m.y + 13 * i); await page.waitForTimeout(20); } m.y += 26;
  await page.waitForTimeout(150);
  for (let i = 0; i < 8; i++) { m.y -= 130 / 8; await page.mouse.move(m.x, m.y); if (i < 7) await page.waitForTimeout(24); }
  await page.waitForTimeout(40); await page.mouse.up();
  await page.waitForTimeout(1500);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  const fps = await page.evaluate(() => document.getElementById('gf-fps')?.textContent);
  console.log('run', k, 'fps', fps, JSON.stringify(await page.evaluate(() => window.game.golfer.log.filter((e) => e.type === 'swing' || e.type === 'impact').slice(-2))));
  await page.waitForFunction(() => window.game.golfer.ball.atRest, null, { timeout: 15000 }).catch(() => {});
}
await page.screenshot({ path: new URL('./shots/dev-slowputt.png', import.meta.url).pathname });
console.log(errs.join('\n') || 'no errors');
await browser.close();
