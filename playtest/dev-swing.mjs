// Dev playtest for feature 11 (not QA's test): swing tempo on ?island=golfer with real mouse input.
// Screenshots prefixed dev-sw-. Usage: node playtest/dev-swing.mjs [port] [WxH]
import { chromium } from 'playwright';
const port = process.argv[2] || 8901;
const [VW, VH] = (process.argv[3] || '1280x720').split('x').map(Number);
const out = new URL('./shots/', import.meta.url).pathname;
const SWIFT = process.env.GOLF_SWIFT === '1';
const browser = await chromium.launch({ args: SWIFT ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--use-angle=metal', '--ignore-gpu-blocklist', '--enable-gpu'] });
const page = await browser.newPage({ viewport: { width: VW, height: VH } });
const logs = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') logs.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
const only = process.env.ONLY || 'ring,miss,sign,putt';
await page.goto(`http://localhost:${port}/?island=golfer&hole=2`);
await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 60000 });
await page.waitForTimeout(1200);
const snap = (n) => page.screenshot({ path: `${out}dev-sw-${n}-${VW}.png` });
const G = (fn) => page.evaluate(fn);
let mx = VW / 2, my = VH / 3;
async function capture() { await page.mouse.click(mx, my); await page.waitForTimeout(300); }
async function recentre() { await page.keyboard.press('Escape'); mx = VW / 2; my = VH / 3; await page.mouse.move(mx, my); await page.waitForTimeout(60); await capture(); }
async function moveRel(dx, dy, steps = 8, wait = 0) {
  if (mx + dx < 5 || mx + dx > VW - 5 || my + dy < 5 || my + dy > VH - 5) { mx = Math.min(Math.max(mx, 5), VW - 5); }
  for (let i = 1; i <= steps; i++) { await page.mouse.move(mx + dx * i / steps, my + dy * i / steps); if (wait) await page.waitForTimeout(wait); }
  mx += dx; my += dy;
}
async function address() {
  await G(() => window.game.golfer.restart()); await page.waitForTimeout(400);
  await page.keyboard.press('e'); await page.waitForTimeout(500);
  return G(() => window.game.golfer.state);
}
// pull back `pull` px, then push forward 130 px in `ms` with `drift` px sideways
async function swingOnce({ pull = 200, ms = 220, drift = 0, shot } = {}) {
  my = VH * 0.2; mx = VW / 2; await page.mouse.move(mx, my); await page.waitForTimeout(50);
  await page.mouse.down(); await moveRel(0, pull, 10, 12); await page.waitForTimeout(150);
  if (shot) await snap(shot);
  const n = 8; await moveRel(drift, -130, n, Math.max(1, ms / n - 4));
  await page.waitForTimeout(60); await page.mouse.up();
}
async function waitRest(ms = 15000) {
  await page.waitForTimeout(500);
  await page.waitForFunction(() => window.game.golfer.ball.atRest && window.game.golfer.state !== 'swinging', null, { timeout: ms }).catch(() => {});
}
const lastResult = () => G(() => window.game.golfer.log.filter((e) => e.type === 'swingResult' || e.type === 'swing').slice(-2));
await capture();
console.log('state after capture', await G(() => window.game.golfer.state));
if (only.includes('ring')) {
  for (const t of [{ name: 'smooth', ms: 220 }, { name: 'rushed', ms: 40 }, { name: 'slow', ms: 700 }]) {
    console.log('address:', await address(), await G(() => window.game.golfer.club));
    await swingOnce({ pull: 200, ms: t.ms, shot: t.name === 'smooth' ? 'pull' : null });
    await page.waitForTimeout(t.name === 'smooth' ? 900 : 100);
    if (t.name === 'smooth') await snap('flight');
    await waitRest();
    console.log(t.name, JSON.stringify(await lastResult()));
    if (t.name === 'smooth') await snap('result');
  }
}
if (only.includes('miss')) {
  for (const d of [70, -70]) {
    await address();
    await swingOnce({ pull: 200, ms: 220, drift: d });
    await waitRest();
    console.log('drift', d, JSON.stringify(await lastResult()));
  }
}
if (only.includes('sign')) {
  // aim in several directions with a long pull: the landing sign must never overlap the trace card
  for (const [i, turn] of [[0, 0], [1, -400], [2, 400], [3, -600], [4, 250]]) {
    await address();
    mx = VW / 2; my = VH * 0.2; await page.mouse.move(mx, my); if (Math.abs(turn) > 400) { mx = turn < 0 ? VW - 10 : 10; await page.mouse.move(mx, my); }
    await moveRel(turn, 0, 6, 10); await page.waitForTimeout(200);
    for (const pull of [60, 140, 250]) {
      await page.mouse.down(); await moveRel(0, pull, 6, 10); await page.waitForTimeout(200);
      const r = await G(() => ({ trace: window.game.golfer.traceRect(), sign: window.game.golfer.signScreen() }));
      const ov = r.trace && r.sign && !(r.sign.right <= r.trace.left || r.sign.left >= r.trace.right || r.sign.bottom <= r.trace.top || r.sign.top >= r.trace.bottom);
      console.log(`aim ${i} pull ${pull}: overlap=${ov} moved=${r.sign && r.sign.moved} sign=${r.sign && [r.sign.left, r.sign.top, r.sign.right, r.sign.bottom].map(Math.round)} trace=${r.trace && [r.trace.left, r.trace.top, r.trace.right, r.trace.bottom].map(Math.round)}`);
      if (pull === 250 || ov || (r.sign && r.sign.moved)) await snap(`sign-${i}-${pull}`);
      await page.mouse.down({ button: 'right' }); await page.mouse.up({ button: 'right' }); await page.mouse.up(); await page.waitForTimeout(100);
      my = VH * 0.2; await page.mouse.move(mx, my);
    }
    await page.keyboard.press('e');
  }
}
if (only.includes('force')) {
  // force the trace card into the middle of the screen: the sign must be slid out of it, not hidden
  await address();
  await G(() => { const c = document.getElementById('sw-trace'); c.style.left = '42%'; c.style.bottom = '55%'; });
  mx = VW / 2; my = VH * 0.2; await page.mouse.move(mx, my);
  for (const pull of [80, 200]) {
    await page.mouse.down(); await moveRel(0, pull, 6, 10); await page.waitForTimeout(250);
    const r = await G(() => ({ trace: window.game.golfer.traceRect(), sign: window.game.golfer.signScreen() }));
    const ov = r.trace && r.sign && !(r.sign.right <= r.trace.left || r.sign.left >= r.trace.right || r.sign.bottom <= r.trace.top || r.sign.top >= r.trace.bottom);
    console.log(`forced pull ${pull}: overlap=${ov} moved=${r.sign && r.sign.moved} sign=${r.sign && [r.sign.left, r.sign.top, r.sign.right, r.sign.bottom].map(Math.round)} trace=${r.trace && [r.trace.left, r.trace.top, r.trace.right, r.trace.bottom].map(Math.round)}`);
    await snap(`forced-${pull}`);
    await page.mouse.down({ button: 'right' }); await page.mouse.up({ button: 'right' }); await page.mouse.up(); await page.waitForTimeout(100);
    my = VH * 0.2; await page.mouse.move(mx, my);
  }
  await G(() => { const c = document.getElementById('sw-trace'); c.style.left = ''; c.style.bottom = ''; });
}
if (only.includes('putt')) {
  await G(() => window.game.golfer.loadHole(0)); await page.waitForTimeout(500);
  await address(); await page.keyboard.press('1'); await page.waitForTimeout(100);
  await swingOnce({ pull: 120, ms: 220, drift: 70 });
  await waitRest();
  console.log('putt crooked', JSON.stringify(await lastResult()));
  await snap('putt');
}
console.log('tip?', await G(() => window.game.golfer.swingTip), 'fps', await G(() => document.getElementById('gf-fps').textContent));
console.log(logs.slice(0, 10).join('\n') || 'no errors');
await browser.close();
