// Dev playtest for feature 04 (not QA's test): real mouse + keyboard on ?island=golfer, screenshots prefixed dev-.
// Usage: node playtest/dev-golfer.mjs [port] [maxShots]
import { chromium } from 'playwright';
const port = process.argv[2] || 8601;
const MAX_SHOTS = +(process.argv[3] || 14);
const out = new URL('./shots/', import.meta.url).pathname;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const logs = [];
page.on('console', (m) => { if (!/GPU stall/.test(m.text())) logs.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
await page.goto(`http://localhost:${port}/?island=golfer`);
await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 30000 });
await page.waitForTimeout(1500);
const snap = (n) => page.screenshot({ path: `${out}dev-g${n}.png` });
const G = (fn, arg) => page.evaluate(fn, arg);
const S = () => G(() => { const g = window.game.golfer; return { st: g.state, p: g.pos, ball: g.ball, strokes: g.strokes, status: g.status, cam: g.camera(), lock: g.look.active, locked: g.look.locked, marker: g.marker, can: g.canAddress(), d: g.distanceToCup(), steps: g.golfer.steps, power: g.golfer.power, aim: g.golfer.aimYaw, card: g.cardShown }; });
const f = (v) => v.toFixed(2);
const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
let mx = 640, my = 360;
async function capture() { await page.mouse.click(mx, my); await page.waitForTimeout(400); }
// relative mouse move as a person would: if we run out of screen, Esc, move back, click to recapture
async function moveRel(dx, dy, steps = 8) {
  if (mx + dx < 5 || mx + dx > 1275 || my + dy < 5 || my + dy > 715) {
    await page.keyboard.press('Escape'); mx = 640; my = 360; await page.mouse.move(mx, my); await capture();
  }
  for (let i = 1; i <= steps; i++) await page.mouse.move(mx + dx * i / steps, my + dy * i / steps);
  mx += dx; my += dy;
}
async function turnCameraTo(yaw) {
  for (let k = 0; k < 4; k++) {
    const s = await S();
    const dy = wrap(yaw - s.cam.yaw);
    if (Math.abs(dy) < 0.02) return;
    let px = -dy / 0.0032;
    px = Math.max(-600, Math.min(600, px));
    if (mx + px < 5 || mx + px > 1275) { await page.keyboard.press('Escape'); mx = px > 0 ? 40 : 1240; await page.mouse.move(mx, my); await capture(); }
    await moveRel(px, 0);
  }
}

await snap('01-start');
let s = await S(); console.log('start', JSON.stringify(s.p), 'ball', JSON.stringify(s.ball));
await page.mouse.move(mx, my); await capture();
s = await S(); console.log('after click: active', s.lock, 'real pointer lock', s.locked);
// look around with plain moves, no button
const y0 = s.cam.yaw; await moveRel(200, 0); s = await S(); console.log('look yaw', f(y0), '->', f(s.cam.yaw));
await snap('02-looked');
await moveRel(-200, 0);
// run in a straight line for a measured number of game steps
const p0 = (await S()).p, st0 = (await S()).steps;
await page.keyboard.down('Shift'); await page.keyboard.down('w'); await page.waitForTimeout(2500);
s = await S(); console.log('state while sprinting', s.st);
await page.keyboard.up('w'); await page.keyboard.up('Shift');
s = await S(); const dist = Math.hypot(s.p.x - p0.x, s.p.z - p0.z), secs = (s.steps - st0) / 120;
console.log('ran', f(dist), 'm in', f(secs), 'game s =>', f(dist / secs), 'm/s; 100 m in', f(100 / (dist / secs)), 's');
await snap('03-ran');
// jump
const yj = s.p.y; await page.keyboard.down(' '); await page.waitForTimeout(150); s = await S(); await page.keyboard.up(' ');
console.log('jump: feet rose', f(s.p.y - yj)); await page.waitForTimeout(800);
// turn around (ball now behind us): marker check
s = await S(); console.log('marker', JSON.stringify(s.marker));

// walk to the ball with the camera pointed at it
async function walkToBall() {
  for (let k = 0; k < 80; k++) {
    s = await S();
    const dx = s.ball.x - s.p.x, dz = s.ball.z - s.p.z, d = Math.hypot(dx, dz);
    if (s.can && d < 1.8) return true;
    await turnCameraTo(Math.atan2(-dx, -dz));
    const run = d > 5;
    if (run) await page.keyboard.down('Shift');
    await page.keyboard.down('w'); await page.waitForTimeout(Math.min(700, 80 + d * (run ? 110 : 250))); await page.keyboard.up('w');
    if (run) await page.keyboard.up('Shift');
  }
  return false;
}
const PATH = [[-6, 0], [12, 4], [19, 17], [32, 19.5], [44, 12], [45, -6]];
let wp = 0;
for (let shot = 1; shot <= MAX_SHOTS; shot++) {
  s = await S();
  if (s.status !== 'playing') break;
  const ok = await walkToBall();
  if (!ok) { console.log('could not reach the ball'); await snap(`9-stuck`); break; }
  s = await S();
  while (wp < PATH.length - 1 && Math.hypot(PATH[wp][0] - s.ball.x, PATH[wp][1] - s.ball.z) < 6) wp++;
  const [tx, tz] = PATH[wp];
  const want = Math.atan2(-(tx - s.ball.x), -(tz - s.ball.z));
  await turnCameraTo(want);
  await page.keyboard.press('e'); await page.waitForTimeout(500);
  s = await S();
  if (s.st !== 'addressing') { console.log('E did not address', s.st, s.can); break; }
  // fine-tune the aim with the mouse (aim turns at 0.6 x look speed)
  const da = wrap(want - s.aim); await moveRel(-da / (0.0032 * 0.6), 0, 4);
  if (shot === 1) await snap('04-address');
  const dd = Math.hypot(tx - s.ball.x, tz - s.ball.z);
  const power = wp === PATH.length - 1 ? Math.min(1, 0.12 + dd / 24) : Math.min(1, dd / 22 + 0.1);
  if (my > 360 - 10) { await page.keyboard.press('Escape'); my = 200; await page.mouse.move(mx, my); await capture(); await page.keyboard.press('e'); await page.waitForTimeout(300); }
  s = await S(); if (s.st !== 'addressing') { await page.keyboard.press('e'); await page.waitForTimeout(300); }
  await page.mouse.down();
  await moveRel(0, power * 260, 10);
  await page.waitForTimeout(100);
  s = await S();
  if (shot === 1) await snap('05-pull');
  await page.mouse.up();
  const sw = await S();
  await page.waitForTimeout(60);
  if (shot === 1) await snap('06-swing');
  await page.waitForTimeout(250);
  const imp = await G(() => window.game.golfer.log.filter((e) => e.type === 'impact').slice(-1)[0]);
  console.log(`shot ${shot}: wp ${wp} power ${f(s.power)} state-after-release ${sw.st} impact ${JSON.stringify(imp)}`);
  await moveRel(0, -power * 260, 4); // put the mouse back while the swing runs (ignored during the swing)
  if (shot === 1) await snap('07-after');
  await page.waitForFunction(() => window.game.golfer.ball.atRest || window.game.golfer.status !== 'playing', null, { timeout: 60000 });
  s = await S();
  console.log(`   ball at ${f(s.ball.x)},${f(s.ball.z)} strokes ${s.strokes} ${s.d.toFixed(1)} m to cup, status ${s.status}`);
  if (shot === 2) await snap('08-marker');
}
await page.waitForTimeout(2000);
await snap('10-end');
s = await S(); console.log('end', s.status, 'strokes', s.strokes, 'card', s.card);
// fly-over
await page.keyboard.press('v'); await page.waitForTimeout(2000); await snap('11-flyover');
s = await S(); console.log('flyover cam', JSON.stringify(s.cam));
console.log(logs.join('\n'));
await browser.close();
