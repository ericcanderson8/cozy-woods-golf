// Dev playtest for feature 02 (not QA's test): real mouse drags on ?island=terrain, screenshots prefixed dev-.
// Usage: node playtest/dev-terrain.mjs [port]
import { chromium } from 'playwright';
const port = process.argv[2] || 8501;
const out = new URL('./shots/', import.meta.url).pathname;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const logs = [];
page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
await page.goto(`http://localhost:${port}/?island=terrain`);
await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 30000 });
await page.waitForTimeout(1000);
const snap = (n) => page.screenshot({ path: `${out}dev-${n}.png` });
const G = (fn, arg) => page.evaluate(fn, arg);
const ball = () => G(() => JSON.parse(JSON.stringify(window.game.terrain.ball)));
const bs = () => G(() => window.game.terrain.ballScreen());
const waitRest = () => page.waitForFunction(() => window.game.terrain.ball.atRest, null, { timeout: 60000 });
const f = (p) => `(${p.x.toFixed(1)}, ${p.y.toFixed(2)}, ${p.z.toFixed(1)})`;
// drag back from the ball by (dx, dy) screen pixels with the real mouse
async function drag(dx, dy, steps = 12, shotName) {
  const b = await bs();
  await page.mouse.move(b.x, b.y); await page.mouse.down();
  for (let i = 1; i <= steps; i++) await page.mouse.move(b.x + dx * i / steps, b.y + dy * i / steps);
  await page.waitForTimeout(80);
  if (shotName) await snap(shotName);
  await page.mouse.up();
}
async function setView(yaw, pitch, dist) { await G(([y, p, d]) => { const r = window.game.terrain.rig; r.yaw = y; r.pitch = p; r.dist = d; }, [yaw, pitch, dist]); await page.waitForTimeout(400); }
console.log('fps', await G(() => window.game.app.fps));
await snap('t01-start');
await setView(-Math.PI / 2, 1.0, 100); await page.waitForTimeout(1200); await snap('t02-overview');
await setView(-Math.PI / 2 + 0.6, 0.55, 75); await page.waitForTimeout(800); await snap('t03-overview-angle');
console.log('fps overview', await G(() => window.game.app.fps));
await setView(-Math.PI / 2, 0.32, 7);

// 1) full shot from the tee down the valley
await drag(0, 300, 14, 't04-aim');
await page.waitForTimeout(1500); await snap('t05-rolling');
await waitRest(); console.log('tee shot ->', f((await ball()).position), await G(() => window.game.terrain.surface()));
await page.waitForTimeout(600); await snap('t06-rest');

// 2) sand: put the ball in the greenside bunker and hit out (power capped at 60%)
await G(() => { const t = window.game.terrain; t.place([45, t.heightAt(45, -16) + 0.05, -16]); t.rig.yaw = Math.PI / 2 + 0.2; t.rig.dist = 5; });
await page.waitForTimeout(800);
await drag(0, 300, 12, 't07-aim-sand');
console.log('sand shot', JSON.stringify(await G(() => window.game.terrain.sim.lastShot)));
await waitRest(); console.log('  ->', f((await ball()).position), await G(() => window.game.terrain.surface()));
await page.waitForTimeout(400); await snap('t08-after-sand');

// 3) water: aim at the pond
await G(() => { const t = window.game.terrain; t.place([-28, t.heightAt(-28, 6.5) + 0.05, 6.5]); t.rig.yaw = Math.PI; t.rig.pitch = 0.5; t.rig.dist = 9; });
await page.waitForTimeout(800);
await drag(0, 150, 10);
await page.waitForFunction(() => window.game.terrain.oobLog.length > 0 || window.game.terrain.ball.atRest, null, { timeout: 30000 });
await page.waitForTimeout(150); await snap('t09-water');
console.log('oob', JSON.stringify(await G(() => window.game.terrain.oobLog.at(-1))), 'ball', f((await ball()).position));

// 4) chasm
await G(() => { const t = window.game.terrain; t.place([18.5, t.heightAt(18.5, 0) + 0.05, 0]); t.rig.yaw = -Math.PI / 2; t.rig.pitch = 0.45; t.rig.dist = 8; });
await page.waitForTimeout(800);
await drag(0, 300, 10);
for (let i = 0; i < 40; i++) { const y = (await ball()).position.y; if (y < 0) { await snap('t10-chasm-falling'); break; } await page.waitForTimeout(30); }
await page.waitForFunction(() => window.game.terrain.oobLog.length > 1 || window.game.terrain.ball.atRest, null, { timeout: 30000 });
console.log('oob', JSON.stringify(await G(() => window.game.terrain.oobLog.at(-1))), 'ball', f((await ball()).position));

// 5) green and plateau, rock
await G(() => { const t = window.game.terrain; t.place([42, t.heightAt(42, -4) + 0.05, -4]); t.rig.yaw = -Math.PI / 2 - 0.3; t.rig.pitch = 0.35; t.rig.dist = 8; });
await page.waitForTimeout(900); await snap('t11-green');
// 6) bounce test with B on the fairway
await G(() => { const t = window.game.terrain; t.place([-30, t.heightAt(-30, -2) + 0.05, -2]); t.rig.dist = 6; t.rig.pitch = 0.2; });
await page.waitForTimeout(500);
await page.keyboard.press('b');
let maxBounce = 0, landed = false, lastVy = 0;
for (let i = 0; i < 60; i++) { const b = await ball(); if (b.velocity.y > maxBounce) maxBounce = b.velocity.y; await page.waitForTimeout(25); }
console.log('drop on fairway: max upward vy after landing', maxBounce.toFixed(2));
await snap('t12-drop');
// pot bunker close-up
await G(() => { const t = window.game.terrain; t.place([-12, t.heightAt(-12, 1.5) + 0.05, 1.5]); t.rig.yaw = -Math.PI / 2; t.rig.pitch = 0.5; t.rig.dist = 6; });
await page.waitForTimeout(800); await snap('t13-pot');
// chasm + green from the fairway
await G(() => { const t = window.game.terrain; t.place([14, t.heightAt(14, 2) + 0.05, 2]); t.rig.yaw = -Math.PI / 2 - 0.25; t.rig.pitch = 0.3; t.rig.dist = 12; });
await page.waitForTimeout(900); await snap('t14-chasm-view');
console.log('fps', await G(() => window.game.app.fps));
console.log(logs.filter((l) => !l.includes('GPU stall')).join('\n'));
await browser.close();
