// Dev playtest for feature 05 (not QA's test): real mouse and keys on ?island=clubs, screenshots prefixed dev-.
// Usage: node features/05-clubs/tools/dev-clubs.mjs [port]
import { chromium } from '../../../playtest/node_modules/playwright/index.mjs';
const port = process.argv[2] || 8701;
const out = new URL('../../../playtest/shots/', import.meta.url).pathname;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const logs = [];
page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
await page.goto(`http://localhost:${port}/?island=clubs`);
await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 30000 });
await page.waitForTimeout(1000);
const snap = (n) => page.screenshot({ path: `${out}dev-c${n}.png` });
const G = (fn, arg) => page.evaluate(fn, arg);
const S = () => G(() => { const c = window.game.clubs; const p = c.ball.position; return { p: [p.x, p.y, p.z].map((v) => +v.toFixed(2)), rest: c.ball.atRest, club: c.current(), sug: c.suggested(), d: +c.distanceToCup().toFixed(1), surf: c.surface(), strokes: c.flow.strokes, land: c.landing() && [+c.landing().x.toFixed(1), +c.landing().z.toFixed(1), c.landing().surface] }; });
const waitRest = () => page.waitForFunction(() => window.game.clubs.ball.atRest, null, { timeout: 60000 });
async function hit(power, name, holdSnap) {
  await page.keyboard.press('f'); await page.waitForTimeout(500);
  const b = await G(() => window.game.clubs.ballScreen());
  const max = await G(() => window.game.clubs.maxDragPx());
  const len = 16 + power * (max - 16);
  await page.mouse.move(b.x, b.y); await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(b.x, b.y + len * i / 12);
  await page.waitForTimeout(150);
  const pv = await G(() => window.game.clubs.preview());
  if (holdSnap) await snap(holdSnap);
  await page.mouse.up();
  if (name) { await page.waitForTimeout(1200); await snap(name); }
  await waitRest(); await page.waitForTimeout(300);
  const s = await S();
  console.log(`hit ${power} -> ${JSON.stringify(s)} preview ${pv ? JSON.stringify({ l: pv.landing && [pv.landing.x.toFixed(1), pv.landing.z.toFixed(1)], r: pv.radius.toFixed(1) }) : '-'}`);
  return s;
}
let s = await S(); console.log('start', JSON.stringify(s));
await snap('01-tee');
// switch with keys and scroll
for (const k of ['1', '2', '3']) { await page.keyboard.press(k); console.log('key', k, (await S()).club); }
await page.mouse.move(900, 300);
await page.mouse.wheel(0, 100); await page.waitForTimeout(200); console.log('scroll down ->', (await S()).club);
await page.mouse.wheel(0, -100); await page.waitForTimeout(200); console.log('scroll up ->', (await S()).club);
await page.keyboard.press('3');
s = await hit(1, '03-drive-flight', '02-drive-aim');
await snap('04-after-drive');
s = await hit(0.5, null, '05-chip-aim');
await snap('06-after-chip');
for (let k = 0; k < 6 && s.d > 0.2; k++) { s = await hit(Math.min(1, 0.08 + s.d / 30), k === 0 ? null : null, k === 0 ? '07-putt-aim' : null); }
await snap('08-end');
// water: from the 125 m spot, chip right into the pond (real drag, camera turned toward it)
await page.keyboard.press('r'); await page.waitForTimeout(300);
await G(() => window.game.clubs.spot(2)); await page.waitForTimeout(400);
console.log('spot 2', JSON.stringify(await S()));
await page.keyboard.press('2');
async function hitToward(tx, tz, power, aimSnap) {
  await G(([x, z]) => { const c = window.game.clubs; const p = c.ball.position; c.rig.yaw = Math.atan2(-(x - p.x), -(z - p.z)); c.rig.pitch = 0.35; }, [tx, tz]);
  await page.waitForTimeout(500);
  const b = await G(() => window.game.clubs.ballScreen());
  const max = await G(() => window.game.clubs.maxDragPx());
  await page.mouse.move(b.x, b.y); await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(b.x, b.y + (16 + power * (max - 16)) * i / 12);
  await page.waitForTimeout(200);
  const pv = await G(() => window.game.clubs.preview());
  if (aimSnap) await snap(aimSnap);
  await page.mouse.up();
  await page.waitForTimeout(300);
  await waitRest(); await page.waitForTimeout(400);
  const log = await G(() => window.game.clubs.log.map((e) => e.type + (e.cause ? ':' + e.cause : '')).join(','));
  console.log('toward', tx, tz, power, JSON.stringify(await S()), 'preview', pv && pv.landing && [pv.landing.x.toFixed(1), pv.landing.z.toFixed(1), pv.landing.surface], 'log', log);
}
await hitToward(132, 13, 0.24, '09-pond-aim');
await snap('10-after-pond');
// wall: from the tee, drive low into the wall in the left rough
await page.keyboard.press('r'); await page.waitForTimeout(300);
await page.keyboard.press('3');
await hitToward(45, -17, 0.3, '11-wall-aim');
await snap('12-after-wall');
// plateau bank: from 160 m chip a touch short into the bank (slope landing)
await G(() => window.game.clubs.spot(3)); await page.waitForTimeout(400);
console.log('spot 3', JSON.stringify(await S()));
await hitToward(183, 0, 0.2, '13-bank-aim');
await snap('14-after-bank');

console.log('logs', logs.slice(0, 20).join('\n'));
await browser.close();
