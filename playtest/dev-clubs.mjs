import { chromium } from 'playwright';
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto('http://localhost:8701/?island=clubs'); await p.waitForTimeout(2500);
const info = () => p.evaluate(() => { const g = window.game.clubs; return { club: g.current().id ?? g.current(), sug: g.suggested(), d: g.distanceToCup(), s: g.surface() }; });
console.log('tee', await info());
await p.screenshot({ path: 'shots/dev-c1-tee.png' });
for (let shot = 0; shot < 3; shot++) {
  const bs = await p.evaluate(() => window.game.clubs.ballScreen()); const mx = await p.evaluate(() => window.game.clubs.maxDragPx());
  const pw = shot === 0 ? 1 : 0.6;
  await p.mouse.move(bs.x, bs.y); await p.mouse.down();
  for (let i = 1; i <= 10; i++) await p.mouse.move(bs.x, bs.y + mx * pw * i / 10);
  await p.screenshot({ path: `shots/dev-c${shot + 2}-aim.png` });
  await p.mouse.up();
  for (let i = 0; i < 60; i++) { await p.waitForTimeout(500); if (await p.evaluate(() => window.game.clubs.sim.ball.atRest)) break; }
  await p.waitForTimeout(800);
  console.log('after shot', shot + 1, await info());
  await p.screenshot({ path: `shots/dev-c${shot + 2}-rest.png` });
}
console.log('errors', errs);
await b.close();
