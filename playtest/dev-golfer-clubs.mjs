// Dev playtest for feature 05b (not QA's test): play the 160 m hole on foot with clubs, real mouse + keyboard
// on ?island=golfer. Screenshots prefixed dev-gc-. Usage: node playtest/dev-golfer-clubs.mjs [port]
import { chromium } from 'playwright';
const port = process.argv[2] || 8901;
const out = new URL('./shots/', import.meta.url).pathname;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const logs = [];
page.on('console', (m) => { if (!/GPU stall|ReadPixels/.test(m.text())) logs.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
await page.goto(`http://localhost:${port}/?island=golfer`);
await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 60000 });
await page.waitForTimeout(1200);
const snap = (n) => page.screenshot({ path: `${out}dev-gc-${n}.png` });
const S = () => page.evaluate(() => {
  const g = window.game.golfer;
  return { st: g.state, p: g.pos, ball: g.ball, strokes: g.strokes, status: g.status, cam: g.camera(), club: g.club, sug: g.suggested, hole: g.hole.name, d: g.distanceToCup(), power: g.golfer.power, aim: g.golfer.aimYaw, pulling: g.pulling, pv: g.preview(), card: g.cardShown, surf: g.flow.sim.surface };
});
const f1 = (v) => v.toFixed(1);
const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const yawTo = (dx, dz) => Math.atan2(-dx, -dz);
const SENS = 0.0032;
let mx = 640, my = 300;
async function capture() { await page.mouse.click(mx, my); await page.waitForTimeout(400); }
async function recentre() { await page.keyboard.press('Escape'); mx = 640; my = 300; await page.mouse.move(mx, my); await page.waitForTimeout(60); await capture(); }
async function moveRel(dx, dy, steps = 8) {
  if (mx + dx < 5 || mx + dx > 1275 || my + dy < 5 || my + dy > 715) await recentre();
  for (let i = 1; i <= steps; i++) await page.mouse.move(mx + dx * i / steps, my + dy * i / steps);
  mx += dx; my += dy;
}
async function turnTo(yaw) {
  for (let k = 0; k < 5; k++) {
    const s = await S();
    const d = wrap(yaw - s.cam.yaw);
    if (Math.abs(d) < 0.03) return;
    await moveRel(Math.max(-500, Math.min(500, -d / SENS)), 0, 6);
  }
}
// run to a point holding Shift+W, re-aiming the camera every 300 ms
async function runTo(x, z, near = 1.2, maxMs = 40000) {
  const t0 = Date.now();
  await page.keyboard.down('Shift');
  while (Date.now() - t0 < maxMs) {
    const s = await S();
    const d = Math.hypot(x - s.p.x, z - s.p.z);
    if (d < near) break;
    await turnTo(yawTo(x - s.p.x, z - s.p.z));
    await page.keyboard.down('w'); await page.waitForTimeout(d < 4 ? 120 : 300); await page.keyboard.up('w');
  }
  await page.keyboard.up('Shift');
  return S();
}
// route to the ball: over the land bridge if the chasm is in the way, up the ramp if the ball is on the plateau
async function walkToBall() {
  let s = await S();
  const b = s.ball;
  if (s.hole === 'Long hole') {
    if (s.p.x < 86 && b.x > 100) { await runTo(80, 19); await runTo(106, 19); }
    s = await S();
    if (b.y > 3 && s.p.y < 3) { await runTo(137, 17.8); await runTo(155, 8.4); }
  }
  s = await S();
  const ang = Math.atan2(s.p.z - b.z, s.p.x - b.x);
  await runTo(b.x + Math.cos(ang) * 1.4, b.z + Math.sin(ang) * 1.4, 0.6);
  return S();
}
async function shoot(power, label) {
  const s0 = await S();
  const want = yawTo(-s0.ball.x + (await page.evaluate(() => window.game.golfer.flow.cup.x)), -s0.ball.z + (await page.evaluate(() => window.game.golfer.flow.cup.z)));
  await turnTo(want);
  if (my > 330) await recentre();
  await page.keyboard.press('e'); await page.waitForTimeout(600);
  let s = await S();
  if (s.st !== 'addressing') { console.log('could not address', JSON.stringify(s.p), JSON.stringify(s.ball)); return false; }
  console.log(`address: ${s.d.toFixed(1)} m to the cup on ${s.surf}: suggested ${s.sug}, selected ${s.club}`);
  await moveRel(-wrap(want - s.aim) / (SENS * 0.6), 0, 4);
  await page.mouse.down(); await moveRel(0, power * 260, 10); await page.waitForTimeout(250);
  s = await S();
  console.log(`  pulling: power ${s.power.toFixed(2)}, preview ${JSON.stringify(s.pv && { carry: s.pv.carry && +s.pv.carry.toFixed(1), surf: s.pv.landing && s.pv.landing.surface, visible: s.pv.visible })}`);
  if (label) await snap(label);
  await page.mouse.up();
  await page.waitForTimeout(700);
  if (label) await snap(label + '-flight');
  await moveRel(0, -power * 260, 4);
  await page.waitForFunction(() => window.game.golfer.ball.atRest || window.game.golfer.status !== 'playing', null, { timeout: 60000 });
  s = await S();
  const L = await page.evaluate(() => window.game.golfer.landing());
  console.log(`  -> ball (${f1(s.ball.x)}, ${f1(s.ball.y)}, ${f1(s.ball.z)}) on ${s.surf}, landed ${L ? `${f1(L.x)} on ${L.surface}` : '-'}, strokes ${s.strokes}, ${s.status}`);
  return true;
}

await snap('01-95m-hole');
await page.mouse.move(mx, my); await capture();
await page.keyboard.press('n'); await page.waitForTimeout(1200);
let s = await S();
console.log('hole', s.hole, 'golfer', JSON.stringify(s.p), 'ball', JSON.stringify(s.ball));
await snap('02-long-tee');
// fly-over
await page.keyboard.press('v'); await page.waitForTimeout(2200); await snap('03-flyover'); await page.keyboard.press('v'); await page.waitForTimeout(1200);

// switching while addressing: 1/2/3 and scroll, and mid-pull cancels
await walkToBall();
await turnTo(yawTo(160, 0));
await page.keyboard.press('e'); await page.waitForTimeout(500);
s = await S(); console.log('stepped up: suggested', s.sug, 'club', s.club);
await page.keyboard.press('2'); await page.waitForTimeout(100); const c2 = (await S()).club;
await page.mouse.wheel(0, 100); await page.waitForTimeout(200); const cw = (await S()).club;
await page.mouse.wheel(0, -100); await page.waitForTimeout(200); const cw2 = (await S()).club;
console.log(`keys/scroll: 2 -> ${c2}, scroll down -> ${cw}, scroll up -> ${cw2}`);
await page.mouse.down(); await moveRel(0, 80, 6); s = await S(); const p1 = s.power;
await page.keyboard.press('3'); await page.waitForTimeout(150); s = await S();
console.log(`switch mid-pull: power ${p1.toFixed(2)} -> ${s.power.toFixed(2)}, pulling ${s.pulling}, club ${s.club}`);
await page.mouse.up(); await moveRel(0, -80, 4);
await page.keyboard.press('e'); await page.waitForTimeout(300);

const plan = [0.82, null, null, null, null, null, null, null];
for (let n = 0; n < 8; n++) {
  s = await S();
  if (s.status !== 'playing') break;
  await walkToBall();
  s = await S();
  const club = await page.evaluate(() => window.game.golfer.clubs.clubs.suggest(window.game.golfer.distanceToCup(), window.game.golfer.flow.sim.surface, window.game.golfer.flow.cup.y - window.game.golfer.ball.y));
  // rough power from the distance: air clubs ~ (d / max)^1; putter linear with a little extra
  const d = s.d;
  const power = plan[n] ?? (club === 'putter' ? Math.min(1, d / 26 + 0.06) : club === 'chipper' ? Math.min(1, d / 78 + 0.02) : Math.min(1, d / 175));
  await shoot(power, n < 3 ? `1${n}-shot` : null);
}
await page.waitForTimeout(2200);
s = await S();
console.log('end:', s.status, 'strokes', s.strokes, 'card', s.card);
await snap('20-end');
console.log(logs.filter((l) => /error/i.test(l)).slice(0, 10).join('\n') || 'no console errors');
await browser.close();
