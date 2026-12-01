// Dev playtest for A1 (not QA's test): scenery off the walking route to the long hole's raised green, camera
// never inside a crown; real keys + mouse. Usage: node playtest/dev-route.mjs [port] [hole] [art]
import { chromium } from 'playwright';
const port = process.argv[2] || 9101, holeN = process.argv[3] || '2', artQ = process.argv[4] === '0' ? '&art=0' : '';
const out = new URL('./shots/', import.meta.url).pathname;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.log('[err]', m.text()); });
await page.goto(`http://localhost:${port}/?island=golfer&hole=${holeN}${artQ}`);
await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 60000 });
if (!artQ) await page.waitForFunction(() => window.game.art.state.holes.some((h) => h.scenery && h.grass && h.group.parent), null, { timeout: 90000 });
await page.waitForTimeout(1000);
const ROUTE = holeN === '2' ? [[80, 19], [106, 19], [137, 17.8], [155, 8.4]] : [];
if (!artQ) {
  const info = await page.evaluate((ROUTE) => {
    const e = window.game.art.state.holes.find((h) => h.group.parent);
    const sd = (px, pz, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], l = dx * dx + dz * dz; const t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (pz - a[1]) * dz) / l)); return Math.hypot(px - a[0] - dx * t, pz - a[1] - dz * t); };
    let near = null;
    for (const it of e.scenery.items) for (let i = 0; i + 1 < ROUTE.length; i++) { const d = sd(it.x, it.z, ROUTE[i], ROUTE[i + 1]); if (!near || d < near.d) near = { d, kind: it.kind, x: it.x, z: it.z }; }
    return { counts: e.scenery.counts, stats: e.scenery.stats, near };
  }, ROUTE);
  console.log('scenery', JSON.stringify(info));
}
const S = () => page.evaluate(() => {
  const g = window.game.golfer, c = window.game.app.camera.position, p = g.pos;
  const e = window.game.art && window.game.art.state.holes.find((h) => h.group.parent);
  let inCrown = null, trunk = 99;
  if (e && e.scenery) for (const it of e.scenery.items) {
    if (it.kind.startsWith('rock')) continue;
    if (!it.hidden) {
      const d = Math.hypot(c.x - it.x, c.z - it.z), top = it.kind.startsWith('tree') ? 6 * it.r / 2.4 : 1.2;
      if (d < it.r && c.y > it.y + (it.kind.startsWith('tree') ? 1.5 : -1) && c.y < it.y + top + 1) inCrown = it.kind;
    }
    if (it.kind.startsWith('tree')) trunk = Math.min(trunk, Math.hypot(p.x - it.x, p.z - it.z));
  }
  return { hid: e && e.scenery.stats.hidden, p, cam: g.camera(), inCrown, trunk, fps: window.game.app.fps };
});
const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const yawTo = (dx, dz) => Math.atan2(-dx, -dz);
let mx = 640, my = 300;
const capture = async () => { await page.mouse.click(mx, my); await page.waitForTimeout(300); };
const recentre = async () => { await page.keyboard.press('Escape'); mx = 640; my = 300; await page.mouse.move(mx, my); await page.waitForTimeout(60); await capture(); };
const moveRel = async (dx) => { if (mx + dx < 5 || mx + dx > 1275) await recentre(); for (let i = 1; i <= 6; i++) await page.mouse.move(Math.round(mx + dx * i / 6), my); mx = Math.round(mx + dx); };
const turnTo = async (yaw) => { for (let k = 0; k < 6; k++) { const s = await S(); const d = wrap(yaw - s.cam.yaw); if (Math.abs(d) < 0.03) return; await moveRel(Math.max(-500, Math.min(500, -d / 0.0032))); } };
let hidFrames = 0, frames = 0, crownFrames = 0, minTrunk = 99, shot = 0;
const runTo = async (x, z) => {
  const t0 = Date.now();
  await page.keyboard.down('Shift');
  while (Date.now() - t0 < 40000) {
    const s = await S(); frames++;
    if (s.hid) hidFrames++;
    if (s.inCrown) { crownFrames++; if (shot < 3) await page.screenshot({ path: `${out}dev-route-crown-${shot++}.png` }); }
    minTrunk = Math.min(minTrunk, s.trunk);
    const d = Math.hypot(x - s.p.x, z - s.p.z);
    if (d < 1.2) break;
    await turnTo(yawTo(x - s.p.x, z - s.p.z));
    await page.keyboard.down('w'); await page.waitForTimeout(d < 4 ? 120 : 300); await page.keyboard.up('w');
  }
  await page.keyboard.up('Shift');
  return S();
};
await capture();
let pts = ROUTE.length ? ROUTE : [[20, 6], [30, -6], [41, 0.8]];
if (process.argv[5] === 'tree') { // run straight through the nearest tree to the tee and out the far side
  const t = await page.evaluate(() => { const e = window.game.art.state.holes.find((h) => h.group.parent), p = window.game.golfer.pos;
    return e.scenery.items.filter((i) => i.kind.startsWith('tree')).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0]; });
  const p = await page.evaluate(() => window.game.golfer.pos), dx = t.x - p.x, dz = t.z - p.z, l = Math.hypot(dx, dz);
  pts = [[t.x - dx / l * 0.4, t.z - dz / l * 0.4], [t.x + dx / l * 6, t.z + dz / l * 6]]; console.log('tree', t.kind, t.x.toFixed(1), t.z.toFixed(1));
}
const t0 = Date.now();
for (const [x, z] of pts) { const s = await runTo(x, z); console.log('at', x, z, '->', s.p.x.toFixed(1), s.p.z.toFixed(1), 'fps', Math.round(s.fps)); await page.screenshot({ path: `${out}dev-route-${holeN}-${Math.round(x)}.png` }); }
console.log(`route ${((Date.now() - t0) / 1000).toFixed(1)} s, frames sampled ${frames}, camera in a crown ${crownFrames}, frames with a tree/bush hidden ${hidFrames}, nearest trunk ${minTrunk.toFixed(2)} m`);
await browser.close();
