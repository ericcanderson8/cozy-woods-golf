// Dev playtest for feature 03 (not QA's test): real mouse drags on ?island=hole, screenshots prefixed dev-.
// Usage: node playtest/dev-hole.mjs [port]
import { chromium } from 'playwright';
const port = process.argv[2] || 8501;
const out = new URL('./shots/', import.meta.url).pathname;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const logs = [];
page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
await page.goto(`http://localhost:${port}/?island=hole`);
await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 30000 });
await page.waitForTimeout(1200);
const snap = (n) => page.screenshot({ path: `${out}dev-h${n}.png` });
const G = (fn, arg) => page.evaluate(fn, arg);
const H = () => G(() => { const h = window.game.hole; return { p: { ...h.ball.position }, rest: h.ball.atRest, strokes: h.strokes, status: h.status, d: h.distanceToCup(), surf: h.surface(), card: h.cardMode, idx: h.index }; });
const waitRest = () => page.waitForFunction(() => window.game.hole.ball.atRest, null, { timeout: 60000 });
// aim at the cup with a real drag: face the flag (F), then drag straight down from the ball
async function putt(power, name) {
  await page.keyboard.press('f'); await page.waitForTimeout(700);
  const b = await G(() => window.game.hole.ballScreen());
  const max = await G(() => window.game.hole.maxDragPx());
  const len = 16 + power * (max - 16);
  await page.mouse.move(b.x, b.y); await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(b.x, b.y + len * i / 12);
  await page.waitForTimeout(80);
  if (name) await snap(name);
  await page.mouse.up();
  await page.waitForTimeout(100);
  await page.waitForFunction(() => window.game.hole.ball.atRest, null, { timeout: 60000 });
  await page.waitForTimeout(300);
  const s = await H();
  console.log(`putt ${power.toFixed(2)} -> strokes ${s.strokes} d ${s.d.toFixed(2)} ${s.surf} ${s.status}`);
  return s;
}
await snap('01-tee');
let s = await H(); console.log('start', JSON.stringify(s));
// play hole 1 by real putts
for (let k = 0; k < 10 && s.status === 'playing'; k++) {
  const pw = Math.min(1, 0.1 + s.d / 21);
  s = await putt(pw, k === 0 ? '02-aim' : null);
  if (k === 0) await snap('03-after-1');
}
await page.waitForTimeout(1800);
await snap('04-hole1-end');
console.log('card', (await H()).card, await G(() => document.getElementById('hf-card-box').innerText));
// next hole via button click
const btn = await page.$('#hf-next'); const bb = await btn.boundingBox();
await page.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2);
await page.waitForTimeout(1200);
await snap('05-hole2-tee');
s = await H(); console.log('hole2', JSON.stringify(s));
// water: put the ball by the pond and putt north into it
await G(() => { const h = window.game.hole; h.place([27, h.heightAt(27, 1.5) + 0.05, 1.5]); h.rig.yaw = Math.PI; h.rig.pitch = 0.5; h.rig.dist = 8; });
await page.waitForTimeout(800);
{ const b = await G(() => window.game.hole.ballScreen());
  await page.mouse.move(b.x, b.y); await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(b.x, b.y + 160 * i / 10);
  await page.mouse.up(); }
await page.waitForFunction(() => window.game.hole.log.some((e) => e.type === 'outOfBounds'), null, { timeout: 20000 });
await page.waitForTimeout(200); await snap('06-water');
console.log('after water', JSON.stringify(await H()), JSON.stringify(await G(() => window.game.hole.log.filter((e) => e.type === 'outOfBounds'))));
// overview of hole 2
await G(() => { const r = window.game.hole.rig; r.yaw = -Math.PI / 2 + 0.5; r.pitch = 0.7; r.dist = 70; });
await page.waitForTimeout(1500); await snap('07-hole2-overview');
// bridge closeup
await G(() => { const h = window.game.hole; h.place([48, h.heightAt(48, 0) + 0.05, 0]); h.rig.yaw = -Math.PI / 2; h.rig.pitch = 0.4; h.rig.dist = 9; });
await page.waitForTimeout(1500); await snap('08-bridge');
s = await putt(0.62, null); await snap('09-over-bridge');
// tab peek
await page.keyboard.down('Tab'); await page.waitForTimeout(300); await snap('10-tab'); await page.keyboard.up('Tab');
// fast ball over the cup lips out
await G(() => { const h = window.game.hole; const c = h.cup(); h.place([c.x - 3, h.heightAt(c.x - 3, c.z) + 0.05, c.z]); });
await page.waitForTimeout(600);
s = await putt(0.6, null);
console.log('lip log', JSON.stringify(await G(() => window.game.hole.log.filter((e) => e.type === 'lipOut'))));
await snap('11-lipout');
await G(() => { const h = window.game.hole; const c = h.cup(); h.place([c.x - 2, h.heightAt(c.x - 2, c.z) + 0.05, c.z]); });
await page.waitForTimeout(600);
s = await putt(0.22, '12-aim-short');
await page.waitForTimeout(1800); await snap('13-hole2-end');
console.log('card2', await G(() => document.getElementById('hf-card-box').innerText));
console.log('fps', await G(() => window.game.app.fps));
console.log(logs.filter((l) => !l.includes('GPU stall')).join('\n'));
await browser.close();
