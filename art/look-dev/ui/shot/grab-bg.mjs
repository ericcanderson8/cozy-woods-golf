// Grabs clean (no HUD) in-game backgrounds for the shot mock-ups from a running server:
//   node server.js --port 9460   then   node art/look-dev/ui/shot/grab-bg.mjs 9460
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(HERE, '../../../../playtest/package.json'));
const { chromium } = require('playwright');
const port = process.argv[2] || 9460;
const browser = await chromium.launch({ args: ['--use-angle=metal', '--ignore-gpu-blocklist', '--enable-gpu'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
page.on('pageerror', (e) => console.log('pageerror', e.message));
await page.goto(`http://localhost:${port}/?island=golfer`);
await page.waitForFunction(() => window.game && window.game.ready && window.game.golfer, null, { timeout: 60000 });
await page.waitForTimeout(1500);
const hideHud = () => page.addStyleTag({ content: 'body > *:not(canvas){visibility:hidden !important}' });
await page.mouse.move(800, 380); await page.mouse.click(800, 380); await page.waitForTimeout(400);
const S = () => page.evaluate(() => { const g = window.game.golfer; return { st: g.state, p: g.pos, ball: g.ball, cup: g.flow.cup, cam: g.camera() }; });
console.log(JSON.stringify(await S()));
await page.keyboard.press('e'); await page.waitForTimeout(1200);
console.log(JSON.stringify(await S()));
await hideHud(); await page.waitForTimeout(300);
await page.screenshot({ path: path.join(HERE, 'bg-address.jpg'), type: 'jpeg', quality: 88 });
// putting: ball about 7 m from the cup on the green, golfer beside it, then address
await page.keyboard.press('Escape'); await page.waitForTimeout(300);
await page.evaluate(() => {
  const g = window.game.golfer, c = g.flow.cup, b = g.ball;
  const dx = b.x - c.x, dz = b.z - c.z, L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L;
  const bx = c.x + ux * 7, bz = c.z + uz * 7;
  g.flow.place([bx, g.heightAt(bx, bz) + 0.0214, bz]);
  const gp = g.golfer.position; gp.x = bx + ux * 1.3; gp.z = bz + uz * 1.3; gp.y = g.heightAt(gp.x, gp.z);
});
await page.waitForTimeout(1500);
await page.mouse.click(800, 380); await page.waitForTimeout(300);
await page.keyboard.press('e'); await page.waitForTimeout(1500);
console.log(JSON.stringify(await S()));
await page.screenshot({ path: path.join(HERE, 'bg-putt.jpg'), type: 'jpeg', quality: 88 });
await browser.close();
