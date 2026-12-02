// QA test for feature 11 (swing tempo, option C). Owned by QA.
// Usage: node features/11-swing-tempo/test.mjs <port> [--skip-old] [--skip-node] [--skip-server] [--skip-golfer]
//          [--skip-signs] [--skip-play]
//   (server must be running: node server.js --port <port>)
//   Part N (Node): the swing judge (swing.js) fed real-looking mouse deltas; the curve in the SHARED physics
//          (clubs.shoot(..., curve)): curve 0 / no curve identical to before, same curved shot twice identical,
//          the curve bends the matching way, putts never curve.
//   Part S (bots over the real WebSocket protocol): the server rejects out-of-range / non-number curves and any
//          curve on a putt, and runs a valid curved shot to the same spot as the same shot in Node.
//   Part G (?island=golfer, headless Chromium on the GPU, REAL mouse and keyboard only; the page is only READ):
//          hold / pull / push hits on both holes; pull length sets power; right-click, Esc and letting go cancel;
//          smooth straight drive lands on the ring; rushed / slow land short; crooked drives start off line and curve
//          the matching way; crooked putts miss gently, never curve; result plank after every shot; first-time tip;
//          help board line; aim and camera hold still during the swing; the trace card never sits on other signs;
//          fps; page errors.
//   Part R (owner fix): at 1280x720, 1600x900 and 1920x1080, aiming left / right / straight and pulling near / mid /
//          far (driver and chipper), the landing sign (measured independently from the sprite in the scene) never
//          overlaps the swing trace card, and stays on screen. Screenshots qa-sw-sign-*.png.
//   Part M (?island=play: 2 browser tabs + 1 bot in one party): the swing works on the play page (hit, right-click,
//          Esc), a crooked (curved) drive comes to rest in the same place on the server (bot's snapshot), the
//          shooter's tab and the other tab; the result plank and help line show on the play page.
//   --skip-old: this test never runs older features' tests itself (the hand-off / regress.mjs does that).
//   Screenshots: playtest/shots/qa-sw-*.png. Results: playtest/shots/qa-sw-results.json. Exit 1 on any failure.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const SHOTS = path.join(ROOT, 'playtest/shots');
// feature 12: wind is on by default; this test measures exact landings, so it plays on its own still-air server
const { stillAirServer } = await import(pathToFileURL(path.join(ROOT, 'features/12-wind/still-air.mjs')).href);
const port = await stillAirServer(process.argv[2] || 8902);
const has = (f) => process.argv.includes(f);
const BASE = `http://localhost:${port}/`;
const WS = `ws://localhost:${port}/ws`;
fs.mkdirSync(SHOTS, { recursive: true });
const imp = (p) => import(pathToFileURL(path.join(ROOT, p)).href);

const { SWING, MAX_CURVE, createSwing, shotFromSwing, landingWords } = await imp('features/11-swing-tempo/swing.js');
const { createHoleFlow, FIXED_DT } = await imp('features/03-hole-flow/hole-flow.js');
const { createClubs } = await imp('features/05-clubs/clubs.js');
const { holeForSlot } = await imp('features/07-multiplayer/rules.js');
const { createBot, loadCourse } = await imp('features/07-multiplayer/tools/bot.mjs');
const course = loadCourse(ROOT);

// ---------------------------------------------------------------- reporting
const ITEMS = {
  works: 'Swing C works on ?island=golfer (both holes) and ?island=play: hold, pull back, push forward hits; pull length sets power; right-click/Esc cancels',
  accuracy: 'smooth straight push lands on the ring (~2 m, 160 m hole drive); rushed/slow lands short; crooked push starts off line and curves the matching way; putts miss gently and never curve',
  sign: 'the landing sign never overlaps the stroke trace (owner fix) at 1280x720, 1600x900, 1920x1080, aiming in several directions; screenshots',
  plank: 'result plank after every shot, and the first-time swing tip; the help board explains the swing',
  mp: "multiplayer: curve in shared physics; server rejects out-of-range values; a curved shot lands in the same place on the server and every tab; Node determinism",
  fps: '60 fps on the GPU; no page errors',
  look: "would a player notice? (aim / camera hold still while swinging, the card doesn't sit on other signs, the sign stays near its ring)",
};
const results = {};
function check(key, ok, note) {
  const e = (results[key] ||= { pass: true, notes: [] });
  if (!ok) e.pass = false;
  e.notes.push(`${ok ? 'ok  ' : 'FAIL'} ${note}`);
  console.log(`${ok ? 'ok  ' : 'FAIL'} [${key}] ${note}`);
}
const info = (key, note) => { (results[key] ||= { pass: true, notes: [] }).notes.push(`info ${note}`); console.log(`info [${key}] ${note}`); };
async function step(key, fn) {
  try { await fn(); } catch (err) { check(key, false, `step threw: ${String(err && err.stack || err).split('\n').slice(0, 4).join(' / ')}`); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const f1 = (v) => (typeof v === 'number' ? v.toFixed(1) : String(v));
const f2 = (v) => (typeof v === 'number' ? v.toFixed(2) : String(v));
const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const overlap = (a, b) => !!(a && b && !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom));

// =============================================================== Part N: Node
function runPath(hole, dir, power, club, curve) {
  const f = createHoleFlow(hole), cl = createClubs(f);
  const ok = curve === undefined ? cl.shoot(dir, power, club) : cl.shoot(dir, power, club, curve);
  const pts = [];
  for (let i = 0; i < 120 * 40 && !f.ball.atRest && f.status === 'playing'; i++) { cl.step(); const p = f.ball.position; pts.push(p.x, p.y, p.z); }
  const landing = f.sim.airShot && f.sim.airShot.landing ? { ...f.sim.airShot.landing } : null;
  return { ok, pts, rest: { ...f.ball.position }, landing, status: f.status };
}
if (!has('--skip-node')) {
  await step('mp', async () => {
    const hole = holeForSlot(course[0], 0), tee = hole.tee;
    const cup = { x: hole.cup[0], z: hole.cup[1] };
    const dx = cup.x - tee[0], dz = cup.z - tee[tee.length - 1], l = Math.hypot(dx, dz), dir = { x: dx / l, z: dz / l };
    let allSame = true;
    for (const [club, pw] of [['putter', 0.5], ['chipper', 0.7], ['driver', 0.6]]) {
      const a = runPath(hole, dir, pw, club), b = runPath(hole, dir, pw, club, 0);
      const same = a.pts.length === b.pts.length && a.pts.every((v, i) => v === b.pts[i]);
      if (!same) allSame = false;
      info('mp', `${club} ${pw}: no-curve path ${a.pts.length / 3} steps, curve=0 path ${b.pts.length / 3} steps, identical ${same}`);
    }
    check('mp', allSame, 'old shots unchanged: clubs.shoot(dir, power, club) and shoot(..., 0) give bit-identical paths (putter, chipper, driver)');
    const c1 = runPath(hole, dir, 0.7, 'chipper', 1.5), c2 = runPath(hole, dir, 0.7, 'chipper', 1.5);
    check('mp', c1.pts.length > 10 && c1.pts.length === c2.pts.length && c1.pts.every((v, i) => v === c2.pts[i]), `determinism: the same curved chip (curve 1.5 m/s²) twice gives the identical path (${c1.pts.length / 3} steps at ${Math.round(1 / FIXED_DT)} Hz)`);
    // curve direction: + = right of the shot direction (right = (-dz, dx))
    const s0 = runPath(hole, dir, 0.7, 'chipper', 0), sR = runPath(hole, dir, 0.7, 'chipper', MAX_CURVE), sL = runPath(hole, dir, 0.7, 'chipper', -MAX_CURVE);
    const side = (p) => (p.x - s0.landing.x) * (-dir.z) + (p.z - s0.landing.z) * dir.x;
    check('mp', s0.landing && sR.landing && side(sR.landing) > 0.5 && side(sL.landing) < -0.5 ,
      `the curve bends the matching way in the shared physics: +${f2(MAX_CURVE)} lands ${f2(side(sR.landing))} m right, -${f2(MAX_CURVE)} lands ${f2(side(sL.landing))} m (left) of the straight chip (not exactly mirrored: the ground is not flat)`);
    // the curve only acts in the first flight: after the landing the roll has no extra sideways push
    const pu0 = runPath(hole, dir, 0.4, 'putter', 0), pu1 = runPath(hole, dir, 0.4, 'putter', 2);
    check('accuracy', pu0.pts.every((v, i) => v === pu1.pts[i]), 'shared physics: a curve handed to a putt changes nothing (putts never curve)');

    // the swing judge, fed mouse deltas like a frame loop would
    const feed = ({ pull, ms, drift, steps = 8, fwd = 130 }) => {
      const sw = createSwing(); sw.start(); let t = 1000, res = null;
      for (let i = 0; i < 10; i++) { t += 16; sw.move(0, pull / 10, t); }
      t += 150;
      for (let i = 0; i < steps && !res; i++) { t += ms / (steps - 1); res = sw.move(drift / steps, -fwd / steps, t); }
      return res;
    };
    const sm = feed({ pull: 200, ms: 220, drift: 0 }), ru = feed({ pull: 200, ms: 40, drift: 0 }), sl = feed({ pull: 200, ms: 700, drift: 0 });
    const cr = feed({ pull: 200, ms: 220, drift: 70 }), cl = feed({ pull: 200, ms: 220, drift: -70 }), wild = feed({ pull: 260, ms: 220, drift: 400 });
    check('accuracy', sm && sm.perfect && sm.miss === 0 && Math.abs(sm.power - 200 / SWING.pullPx) < 1e-9, `judge: smooth straight push = "${sm && sm.title}" (power ${f2(sm && sm.power)} = 200/${SWING.pullPx})`);
    check('accuracy', ru && ru.tempo === 'rushed' && ru.slack > 0 && sl && sl.tempo === 'too slow' && sl.slack > 0, `judge: 40 ms push "${ru && ru.title}" (slack ${f2(ru && ru.slack)}), 700 ms push "${sl && sl.title}" (slack ${f2(sl && sl.slack)})`);
    const shR = shotFromSwing(cr, 0, 0.8, false), shL = shotFromSwing(cl, 0, 0.8, false), shW = shotFromSwing(wild, 0, 1, false), shP = shotFromSwing(cr, 0, 0.5, true);
    check('accuracy', cr.miss > 0 && shR.aimYaw < 0 && shR.curve > 0 && cl.miss < 0 && shL.aimYaw > 0 && shL.curve < 0,
      `judge: drift right -> starts right (yaw ${f2(shR.aimYaw * 180 / Math.PI)}°) and slices (curve +${f2(shR.curve)}); drift left mirrors (${f2(shL.aimYaw * 180 / Math.PI)}°, curve ${f2(shL.curve)})`);
    check('mp', Math.abs(shW.curve) <= MAX_CURVE + 1e-9 && shW.power >= 0 && shW.power <= 1, `the wildest swing stays inside what the server accepts: curve ${f2(shW.curve)} (max ${f2(MAX_CURVE)}), power ${f2(shW.power)}`);
    check('accuracy', shP.curve === 0 && Math.abs(shP.aimYaw) <= SWING.missYawDeg * SWING.puttScale * Math.PI / 180 + 1e-9 && Math.abs(shP.aimYaw) < Math.abs(shR.aimYaw),
      `judge: the same crooked push on a putt: curve 0, start line ${f2(Math.abs(shP.aimYaw) * 180 / Math.PI)}° (drive: ${f2(Math.abs(shR.aimYaw) * 180 / Math.PI)}°)`);
    // a released-early swing or a forward push without a backswing never hits
    const nb = createSwing(); nb.start(); let r0 = null; for (let i = 0; i < 10; i++) r0 = r0 || nb.move(0, -20, 1000 + i * 20);
    check('works', !r0, 'judge: pushing forward without pulling back first never hits');
  });
}

// =============================================================== Part S: server validation
if (!has('--skip-server')) {
  await step('mp', async () => {
    const L = [createBot({ url: WS, name: 'SwQ1', root: ROOT, play: false }), createBot({ url: WS, name: 'SwQ2', root: ROOT, play: false })];
    await Promise.all(L.map((b) => b.ready));
    const party = await L[0].createParty();
    await L[1].joinParty(party.party.id); L[1].setReady();
    await sleep(500); L[0].start();
    await Promise.all(L.map((b) => b.waitFor((m) => m.t === 'g_welcome', 10000)));
    const [c] = L;
    await c.waitFor((m) => m.t === 'g_snap');
    const me = c.welcome.you, slot = c.welcome.players.find((p) => p.id === me).slot;
    const ball0 = () => c.snap.balls.find((b) => b.id === me);
    const b0 = ball0();
    const hole = holeForSlot(course[0], slot), cup = hole.cup;
    const dx = cup[0] - b0.p[0], dz = cup[1] - b0.p[2], l = Math.hypot(dx, dz), dir = { x: dx / l, z: dz / l };
    const bad = [
      ['curve 5 (over max)', { club: 'chipper', power: 0.5, curve: 5 }],
      [`curve -${f2(MAX_CURVE + 0.01)}`, { club: 'driver', power: 0.5, curve: -(MAX_CURVE + 0.01) }],
      ['curve "1" (string)', { club: 'chipper', power: 0.5, curve: '1' }],
      ['curve null (NaN)', { club: 'chipper', power: 0.5, curve: null }],
      ['curve 0.5 on a putt', { club: 'putter', power: 0.3, curve: 0.5 }],
      ['curve 1e9', { club: 'driver', power: 0.5, curve: 1e9 }],
    ];
    const before = c.rejects.length;
    for (const [i, [, m]] of bad.entries()) { c.send({ t: 'g_shot', shotId: 50 + i, dir, gx: b0.p[0], gz: b0.p[2], ...m }); await sleep(120); }
    await sleep(500);
    const rj = c.rejects.slice(before);
    check('mp', rj.length === bad.length && rj.every((r) => r.reason === 'bad') && ball0().s === 0,
      `server rejects every bad curve (${bad.map((b) => b[0]).join(', ')}): ${rj.length}/${bad.length} rejected as ${[...new Set(rj.map((r) => r.reason))].join(',')}; strokes still ${ball0().s}`);
    // a valid curved chip is accepted and comes to rest where the same shot rests in Node
    const CV = 1.7;
    c.send({ t: 'g_shot', shotId: 70, dir, power: 0.6, club: 'chipper', gx: b0.p[0], gz: b0.p[2], curve: CV });
    const rest = await c.waitFor((m) => m.t === 'g_snap' && (() => { const b = m.balls.find((q) => q.id === me); return b.sh === 70 && b.r; })(), 25000);
    const srv = rest.balls.find((b) => b.id === me);
    const loc = runPath(hole, dir, 0.6, 'chipper', CV), straight = runPath(hole, dir, 0.6, 'chipper', 0);
    const d = Math.hypot(loc.rest.x - srv.p[0], loc.rest.z - srv.p[2]), dS = Math.hypot(straight.rest.x - srv.p[0], straight.rest.z - srv.p[2]);
    check('mp', d < 0.01 && dS > 0.5 && c.rejects.length === before + bad.length,
      `valid curved chip (curve ${CV}) accepted; the server's ball rests ${(d * 100).toFixed(2)} cm from the same shot in Node (and ${f2(dS)} m from the uncurved shot)`);
    for (const b of L) b.close();
  });
}

// =============================================================== browser
const { chromium } = await import(path.join(ROOT, 'playtest/node_modules/playwright/index.mjs'));
const GPU = process.env.GOLF_SWIFT ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--use-angle=metal', '--ignore-gpu-blocklist', '--enable-gpu'];
const needBrowser = !has('--skip-golfer') || !has('--skip-signs') || !has('--skip-play');
const browser = needBrowser ? await chromium.launch({ args: GPU }) : null;
const errors = [];
function watch(page, label) {
  page.on('console', (m) => { if (m.type() === 'error' && !/GPU stall|ReadPixels/.test(m.text())) errors.push(`[${label}] ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`[${label} pageerror] ${e.message}`));
}
const snap = (p, name) => p.screenshot({ path: path.join(SHOTS, `qa-sw-${name}.png`) });

// A real mouse under pointer lock: every move counts relative to the last one, so we track where we left it.
function mouseOf(page, VW, VH) {
  const m = { x: VW / 2, y: VH / 2 };
  return {
    get x() { return m.x; }, get y() { return m.y; },
    async to(x, y) { m.x = x; m.y = y; await page.mouse.move(x, y); },
    async by(dx, dy, steps = 0, wait = 12) {
      const n = steps || Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 20));
      const x0 = m.x, y0 = m.y;
      for (let i = 1; i <= n; i++) { await page.mouse.move(x0 + dx * i / n, y0 + dy * i / n); if (wait) await page.waitForTimeout(wait); }
      m.x = x0 + dx; m.y = y0 + dy;
    },
  };
}
// hold, pull back `pull` px, pause, push forward 130 px over `ms` with `drift` px sideways, let go
async function swing(page, mo, { pull = 200, ms = 220, drift = 0, shotName = null, startY = null, VH = 720 } = {}) {
  await mo.to(mo.x, startY ?? Math.round(VH * 0.12)); await page.waitForTimeout(60);
  await page.mouse.down();
  await mo.by(0, pull, Math.max(4, Math.ceil(pull / 20)), 14);
  await page.waitForTimeout(160);
  if (shotName) await snap(page, shotName);
  await mo.by(drift, -130, 8, Math.max(0, Math.round(ms / 7) - 11)); // playwright's own move takes ~10 ms
  await page.waitForTimeout(60);
  await page.mouse.up();
}
const until = (page, fn, arg, ms = 10000) => page.waitForFunction(fn, arg, { timeout: ms, polling: 100 }).then(() => true, () => false);

// =============================================================== Part G: ?island=golfer
async function openGolfer(ctx, VW, VH, hole = 1) {
  const page = await ctx.newPage();
  watch(page, `golfer ${VW}`);
  await page.goto(`${BASE}?island=golfer&hole=${hole}&wind=0`);
  await page.waitForFunction(() => window.game && window.game.ready && window.game.golfer, null, { timeout: 60000 });
  await page.waitForTimeout(1200);
  const mo = mouseOf(page, VW, VH);
  await mo.to(VW / 2, VH / 2); await page.mouse.click(VW / 2, VH / 2); await page.waitForTimeout(350);
  return { page, mo };
}
const G = (page, fn, arg) => page.evaluate(fn, arg);
const lastOf = (page, type) => G(page, (t) => { const l = window.game.golfer.log.filter((e) => e.type === t); return l[l.length - 1] || null; }, type);
async function waitRest(page, ms = 20000) {
  await page.waitForTimeout(400);
  return until(page, () => { const g = window.game.golfer; return g.ball.atRest && g.state !== 'swinging'; }, null, ms);
}
async function addressFresh(page) {
  await page.keyboard.press('r'); await page.waitForTimeout(500);
  await page.keyboard.press('e'); await page.waitForTimeout(450);
  return G(page, () => window.game.golfer.state);
}

if (!has('--skip-golfer')) {
  const VW = 1280, VH = 720;
  const ctx = await browser.newContext({ viewport: { width: VW, height: VH } });
  const { page, mo } = await openGolfer(ctx, VW, VH, 1);
  // fps recorder (read only)
  await G(page, () => { const r = { dts: [], last: performance.now() }; window.__qa = r; const f = () => { const n = performance.now(); r.dts.push(n - r.last); r.last = n; if (r.dts.length > 3000) r.dts.shift(); try { const t = window.game.golfer.swingResult; if (t && t !== r.lastPlank) { r.planks.push(t); r.lastPlank = t; } } catch {} requestAnimationFrame(f); }; r.planks = []; requestAnimationFrame(f); });

  await step('plank', async () => {
    const help = await G(page, () => { const h = document.getElementById('gf-help'); return h ? h.innerText : ''; });
    check('plank', /pull the mouse back/i.test(help) && /push it forward/i.test(help) && /right-click cancels/i.test(help) && !/release to hit/i.test(help),
      `help board explains the swing: "${(help.split('\n').find((l) => /forward/.test(l)) || '').trim()}" (old "release to hit" gone: ${!/release to hit/i.test(help)})`);
    const st = await addressFresh(page);
    const tip = await G(page, () => ({ shown: window.game.golfer.swingTip, text: document.getElementById('sw-tip').innerText, r: document.getElementById('sw-tip').getBoundingClientRect().toJSON(), tr: window.game.golfer.traceRect() }));
    await snap(page, 'g-tip');
    check('plank', st === 'addressing' && tip.shown && /How to swing/.test(tip.text) && /push it forward/i.test(tip.text), `first address in a fresh browser shows the "How to swing" tip: ${JSON.stringify(tip.text.replace(/\n/g, ' / '))}`);
    check('look', !overlap(tip.r, tip.tr), `the tip and the trace card don't overlap (tip ${[tip.r.left, tip.r.top, tip.r.right, tip.r.bottom].map(Math.round)}, card ${tip.tr && [tip.tr.left, tip.tr.top, tip.tr.right, tip.tr.bottom].map(Math.round)})`);
  });

  // the trace card's spot vs the other signs on screen while swinging
  await step('look', async () => {
    await mo.to(VW / 2, Math.round(VH * 0.12)); await page.mouse.down(); await mo.by(0, 200, 10, 14); await page.waitForTimeout(250);
    const r = await G(page, () => {
      const hud = window.game.app.hud, c = hud.getBoundingClientRect(), card = document.getElementById('sw-trace').getBoundingClientRect();
      const out = [];
      for (const el of hud.querySelectorAll('[id]')) {
        if (el.id.startsWith('sw-') || el.closest('#sw-trace')) continue;
        const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) continue;
        if (el.parentElement && el.parentElement.closest('[id]') && el.parentElement.closest('[id]') !== hud && !['gf-power', 'gc-clubs', 'gc-side'].includes(el.id)) continue;
        let hidden = false; for (let p = el; p && p !== hud; p = p.parentElement) { const s = getComputedStyle(p); if (s.display === 'none' || +s.opacity === 0 || s.visibility === 'hidden') hidden = true; }
        if (hidden) continue;
        const b = el.getBoundingClientRect(); if (b.width < 2 || b.height < 2) continue;
        const ov = !(b.right <= card.left || b.left >= card.right || b.bottom <= card.top || b.top >= card.bottom);
        out.push({ id: el.id, ov, b: [b.left, b.top, b.right, b.bottom].map(Math.round) });
      }
      return { card: [card.left, card.top, card.right, card.bottom].map(Math.round), els: out };
    });
    await snap(page, 'g-card-1280');
    const bad = r.els.filter((e) => e.ov);
    check('look', !bad.length, `while swinging, the trace card ${r.card} doesn't cover any other visible sign (${r.els.map((e) => e.id).join(', ')})${bad.length ? ': overlaps ' + bad.map((e) => `${e.id} ${e.b}`).join('; ') : ''}`);
    await page.mouse.down({ button: 'right' }); await page.mouse.up({ button: 'right' }); await page.mouse.up(); await page.waitForTimeout(200);
  });

  await step('works', async () => {
    // cancels: right-click, Esc, letting go early
    let st = await addressFresh(page);
    const s0 = await G(page, () => window.game.golfer.strokes);
    await mo.to(VW / 2, Math.round(VH * 0.12)); await page.mouse.down(); await mo.by(0, 150, 8, 14);
    const mid = await G(page, () => window.game.golfer.swing);
    await page.mouse.down({ button: 'right' }); await page.mouse.up({ button: 'right' }); await page.waitForTimeout(80);
    await mo.by(0, -130, 8, 25); await page.waitForTimeout(100); await page.mouse.up(); await page.waitForTimeout(600);
    const rc = await G(page, () => ({ sw: window.game.golfer.swing.phase, state: window.game.golfer.state, strokes: window.game.golfer.strokes, cancel: window.game.golfer.log.filter((e) => e.type === 'swingCancel').map((e) => e.why) }));
    check('works', mid.phase === 'back' && mid.power > 0.5 && rc.sw === 'idle' && rc.state === 'addressing' && rc.strokes === s0 && rc.cancel.includes('right'),
      `right-click mid-swing (power ${f2(mid.power)}) cancels: a forward push after it hits nothing (strokes ${s0} -> ${rc.strokes}), still addressing`);
    await mo.to(VW / 2, Math.round(VH * 0.12)); await page.mouse.down(); await mo.by(0, 150, 8, 14);
    await page.keyboard.press('Escape'); await page.waitForTimeout(150);
    await mo.by(0, -130, 8, 25); await page.mouse.up(); await page.waitForTimeout(600);
    const ec = await G(page, () => ({ sw: window.game.golfer.swing.phase, state: window.game.golfer.state, strokes: window.game.golfer.strokes, cancel: window.game.golfer.log.filter((e) => e.type === 'swingCancel').map((e) => e.why) }));
    check('works', ec.sw === 'idle' && ec.strokes === s0 && ec.cancel.includes('esc'), `Esc mid-swing cancels the swing (state ${ec.state}, strokes ${ec.strokes}, cancels logged: ${ec.cancel.join(',')})`);
    { const r = page.locator('#br-resume'); if (await r.isVisible()) await r.click(); } /* B1: Esc opens Settings; Resume closes it */ 
    await mo.to(VW / 2, VH / 2); await page.mouse.click(VW / 2, VH / 2); await page.waitForTimeout(300);
    st = await addressFresh(page);
    await mo.to(VW / 2, Math.round(VH * 0.12)); await page.mouse.down(); await mo.by(0, 150, 8, 14); await page.mouse.up(); await page.waitForTimeout(500);
    const lg = await G(page, () => ({ strokes: window.game.golfer.strokes, res: window.game.golfer.swingResult, phase: window.game.golfer.swing.phase }));
    check('works', lg.strokes === s0 && /No swing/.test(lg.res) && lg.phase === 'idle', `letting go after the backswing is no swing: plank "${lg.res}", strokes ${lg.strokes}`);

    // hits on hole 1 (95 m) with two pull lengths: power follows the pull
    const pw = [];
    for (const pull of [100, 200]) {
      st = await addressFresh(page);
      const aim0 = await G(page, () => ({ aim: window.game.golfer.golfer.aimYaw, cam: window.game.golfer.camera().yaw }));
      const nImp = await G(page, () => window.game.golfer.log.filter((e) => e.type === 'impact').length);
      await swing(page, mo, { pull, ms: 220, drift: 40, VH });
      await until(page, (n) => window.game.golfer.log.filter((e) => e.type === 'impact').length > n, nImp, 4000);
      const sw = await lastOf(page, 'swing'), imp = await lastOf(page, 'impact');
      pw.push({ pull, power: sw && sw.power, imp, sw });
      if (pull === 200) {
        // the aim (and the camera that follows it) held still through the swing although the push drifted 40 px
        check('look', imp && Math.abs(wrap(imp.aimYaw - aim0.aim)) < 1e-6, `the aim holds still while swinging (aim before ${f2(aim0.aim)}, at impact ${imp && f2(imp.aimYaw)}, the push drifted 40 px)`);
      }
      await waitRest(page);
    }
    const strokes1 = await G(page, () => window.game.golfer.strokes);
    const ratio = pw[1].power / pw[0].power;
    check('works', pw.every((p) => p.imp && p.imp.launched) && Math.abs(pw[0].power - 100 / SWING.pullPx) < 0.06 && Math.abs(ratio - 2) < 0.2,
      `hole 1: pull 100 px -> power ${f2(pw[0].power)}, pull 200 px -> ${f2(pw[1].power)} (ratio ${f2(ratio)}, expected ${f2(100 / SWING.pullPx)} / ${f2(200 / SWING.pullPx)}); both launched (${pw.map((p) => p.sw && p.sw.title).join(' | ')})`);
    const hole0 = await G(page, () => window.game.golfer.holeIndex);
    check('works', hole0 === 0 && strokes1 === 1, `hole 1 (index ${hole0}): hold, pull back, push forward hits (strokes ${strokes1} after restart + shot)`);
  });

  // 160 m hole: accuracy of the ring, tempo misses, crooked drives
  const drives = {};
  await step('accuracy', async () => {
    await page.keyboard.press('n'); await page.waitForTimeout(1200);
    const hi = await G(page, () => ({ i: window.game.golfer.holeIndex, d: window.game.golfer.distanceToCup() }));
    check('works', hi.i === 1, `N loads the 160 m hole (index ${hi.i}, ${f1(hi.d)} m to the cup)`);
    for (const t of [{ name: 'smooth', ms: 220, drift: 0 }, { name: 'rushed', ms: 40, drift: 0 }, { name: 'slow', ms: 700, drift: 0 }, { name: 'right', ms: 220, drift: 70 }, { name: 'left', ms: 220, drift: -70 }]) {
      const st = await addressFresh(page);
      const club = await G(page, () => window.game.golfer.club);
      await G(page, () => { window.__qa.planks = []; window.__qa.lastPlank = null; });
      await swing(page, mo, { pull: 200, ms: t.ms, drift: t.drift, VH, shotName: t.name === 'smooth' ? 'g-pull' : null });
      if (t.name === 'smooth') { await page.waitForTimeout(900); await snap(page, 'g-flight'); }
      await waitRest(page);
      const res = await lastOf(page, 'swingResult'), imp = await lastOf(page, 'impact'), sw = await lastOf(page, 'swing');
      const plank = await G(page, () => window.__qa.planks.filter((t) => /landed|rolled/.test(t)).pop() || '');
      await G(page, () => { window.__qa.planks = []; });
      const aim = imp.aimYaw, fx = -Math.sin(aim), fz = -Math.cos(aim), rx = Math.cos(aim), rz = -Math.sin(aim);
      const ddx = res.at.x - res.ideal.x, ddz = res.at.z - res.ideal.z;
      const flat = await G(page, (p) => { const h = (x, z) => window.game.golfer.heightAt(x, z); const c = h(p.x, p.z); return Math.max(...[[2, 0], [-2, 0], [0, 2], [0, -2]].map(([a, b]) => Math.abs(h(p.x + a, p.z + b) - c))) / 2; }, res.ideal);
      const carry = Math.hypot(res.ideal.x - res.start.x, res.ideal.z - res.start.z);
      drives[t.name] = { st, club, title: sw.title, ms: sw.ms, side: ddx * rx + ddz * rz, lng: ddx * fx + ddz * fz, err: Math.hypot(ddx, ddz), curve: imp.curve, yawOff: wrap(imp.shotYaw - aim), plank, slope: flat, carry, res };
      console.log(`     ${t.name}: club ${club}, "${sw.title}" push ${sw.ms} ms, lands ${f2(drives[t.name].side)} m side / ${f2(drives[t.name].lng)} m long vs the ring (carry ${f1(carry)} m, slope at ring ${f2(flat)}), curve ${f2(imp.curve)}, start line ${f2(drives[t.name].yawOff * 180 / Math.PI)}°, plank "${plank}"`);
      if (t.name === 'smooth') await snap(page, 'g-result');
    }
    const d = drives;
    check('accuracy', d.smooth.club === 'driver' && d.smooth.title === 'Perfect!' && d.smooth.err <= 2 && d.smooth.slope < 0.1,
      `smooth straight drive (${d.smooth.ms} ms, "${d.smooth.title}") lands ${f2(d.smooth.err)} m from the ring's centre on the 160 m hole (ring carry ${f1(d.smooth.carry)} m, ground slope ${f2(d.smooth.slope)})`);
    check('accuracy', d.rushed.title.startsWith('Rushed') && d.rushed.lng < -1.5 && d.slow.title.startsWith('Too slow') && d.slow.lng < -1.5,
      `rushed push (${d.rushed.ms} ms) lands ${f1(-d.rushed.lng)} m short; slow push (${d.slow.ms} ms) lands ${f1(-d.slow.lng)} m short`);
    const sideFromLine = (x) => x.carry * Math.sin(-x.yawOff); // + = right, what the start line alone would give
    check('accuracy', d.right.yawOff < 0 && d.right.curve > 0 && d.right.side > sideFromLine(d.right) + 1 && /right/.test(d.right.title),
      `crooked push right ("${d.right.title}"): starts ${f2(-d.right.yawOff * 180 / Math.PI)}° right, curve +${f2(d.right.curve)} m/s², lands ${f1(d.right.side)} m right of the ring (start line alone: ${f1(sideFromLine(d.right))} m) -> it curves right`);
    check('accuracy', d.left.yawOff > 0 && d.left.curve < 0 && d.left.side < sideFromLine(d.left) - 1 && /left/.test(d.left.title),
      `crooked push left ("${d.left.title}"): starts ${f2(d.left.yawOff * 180 / Math.PI)}° left, curve ${f2(d.left.curve)} m/s², lands ${f1(-d.left.side)} m left (start line alone: ${f1(-sideFromLine(d.left))} m) -> it curves left`);
    info('accuracy', `crooked drive offline: right ${f1(Math.abs(d.right.side))} m, left ${f1(Math.abs(d.left.side))} m (spec aims for a FULL miss at about 12-20 m)`);
    const st2 = await G(page, () => window.game.golfer.holeIndex);
    check('works', st2 === 1 && Object.values(d).every((x) => x.st === 'addressing'), 'the 160 m hole: every swing hit from the address');
    check('plank', Object.values(d).every((x) => /landed .*ring|right on the ring/.test(x.plank)), `result plank after every drive: ${Object.entries(d).map(([k, x]) => `${k}: "${x.plank}"`).join(' · ')}`);
  });

  // crooked putt on the green-ish part of hole 1: gentle, never curves
  await step('accuracy', async () => {
    await page.keyboard.press('n'); await page.waitForTimeout(1200);
    const st = await addressFresh(page);
    await page.keyboard.press('1'); await page.waitForTimeout(150);
    const club = await G(page, () => window.game.golfer.club);
    await swing(page, mo, { pull: 120, ms: 220, drift: 70, VH });
    await waitRest(page);
    const res = await lastOf(page, 'swingResult'), imp = await lastOf(page, 'impact'), sw = await lastOf(page, 'swing');
    const plank = await G(page, () => window.game.golfer.swingResult);
    const off = wrap(imp.shotYaw - imp.aimYaw) * 180 / Math.PI;
    await snap(page, 'g-putt');
    check('accuracy', st === 'addressing' && club === 'putter' && imp.curve === 0 && Math.abs(off) > 0 && Math.abs(off) <= SWING.missYawDeg * SWING.puttScale + 1e-6 && !/hook|slice/.test(plank),
      `crooked putt (drift 70 px, "${sw.title}"): curve ${imp.curve}, start line ${f2(off)}° (max ${f2(SWING.missYawDeg * SWING.puttScale)}°), plank "${plank}"`);
    check('plank', /rolled/.test(plank), `result plank after a putt: "${plank}"`);
  });

  await step('plank', async () => {
    // second visit in the same browser: no tip
    const p2 = await ctx.newPage(); watch(p2, 'golfer reload');
    await p2.goto(`${BASE}?island=golfer&wind=0`);
    await p2.waitForFunction(() => window.game && window.game.ready && window.game.golfer, null, { timeout: 60000 });
    await p2.waitForTimeout(1000); await p2.mouse.click(VW / 2, VH / 2); await p2.waitForTimeout(300);
    await p2.keyboard.press('e'); await p2.waitForTimeout(450);
    const t2 = await G(p2, () => ({ state: window.game.golfer.state, tip: window.game.golfer.swingTip }));
    check('plank', t2.state === 'addressing' && !t2.tip, `the tip is once per browser: after a reload, addressing shows no tip (state ${t2.state}, tip ${t2.tip})`);
    await p2.close();
  });

  await step('fps', async () => {
    const dts = await G(page, () => window.__qa.dts.slice(30));
    const avg = dts.reduce((a, b) => a + b, 0) / dts.length, srt = [...dts].sort((a, b) => a - b), p95 = srt[Math.floor(srt.length * 0.95)];
    const hud = await G(page, () => document.getElementById('gf-fps').textContent);
    check('fps', 1000 / avg >= 55, `golfer island at 1280x720 on the GPU over the whole run: average ${f1(1000 / avg)} fps (${dts.length} frames, 95th percentile frame ${f1(p95)} ms), HUD says "${hud}"`);
  });

  // loop 2: a slow machine (CPU throttled 8x) must not eat the backswing, and a push that ends inside a slow frame
  // (button let go right after the last move) must still hit. Real mouse moves only; runs after the fps sample.
  await step('works', async () => {
    const cdp = await ctx.newCDPSession(page);
    const runs = [];
    for (const [k, quickUp] of [[0, false], [1, false], [2, true]]) {
      const st = await addressFresh(page); await page.keyboard.press('1'); await page.waitForTimeout(200);
      const n0 = await G(page, () => window.game.golfer.log.filter((e) => e.type === 'swing').length);
      const s0 = await G(page, () => window.game.golfer.strokes);
      await G(page, () => { window.__qa.slow = []; window.__qa.slowOn = true; const f = () => { if (!window.__qa.slowOn) return; const n = performance.now(); window.__qa.slow.push(n); requestAnimationFrame(f); }; requestAnimationFrame(f); });
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 20 });
      const x = VW / 2; let y = 200;
      await page.mouse.move(x, y); await page.waitForTimeout(100);
      await page.mouse.down();
      for (let i = 1; i <= 2; i++) { await page.mouse.move(x, y + 39 * i); await page.waitForTimeout(20); } y += 78; // pull 78 px
      await page.waitForTimeout(250);
      for (let i = 0; i < 8; i++) { y -= 130 / 8; await page.mouse.move(x, y); if (i < 7) await page.waitForTimeout(24); }
      if (!quickUp) await page.waitForTimeout(60);
      await page.mouse.up();
      await page.waitForTimeout(1500);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
      const r = await G(page, (n) => { const g = window.game.golfer; const sw = g.log.filter((e) => e.type === 'swing'); window.__qa.slowOn = false; const t = window.__qa.slow; const fps = t.length > 1 ? `${((t.length - 1) * 1000 / (t[t.length - 1] - t[0])).toFixed(0)} fps while throttled` : '?'; return { fps, sw: sw.length > n ? sw[sw.length - 1] : null, strokes: g.strokes, plank: g.swingResult }; }, n0);
      runs.push({ k, quickUp, st, s0, ...r });
      await waitRest(page, 15000);
    }
    const want = 78 / SWING.pullPx;
    const pwOf = (r) => (r.sw && typeof r.sw.power === 'number' ? r.sw.power : NaN);
    const desc = runs.map((r) => `${r.quickUp ? 'up at once' : 'normal'}: ${r.fps}, power ${f2(pwOf(r))}, push ${r.sw && Math.round(r.sw.ms)} ms, strokes ${r.s0}->${r.strokes}, "${r.plank}"`).join(' | ');
    check('works', runs.every((r) => r.st === 'addressing' && r.strokes === r.s0 + 1 && Math.abs(pwOf(r) - want) < 0.03),
      `slow machine (CPU 20x throttled, putter, 78 px pull): every swing hit with its full backswing (power ~${f2(want)}), including letting go in the same frame as the push: ${desc}`);
  });
  await ctx.close();
}

// =============================================================== Part R: the landing sign vs the trace card
async function measureSign(page) {
  return G(page, () => {
    const g = window.game.golfer || window.game.play, app = window.game.app, cam = app.camera;
    const W = app.canvas.clientWidth, H = app.canvas.clientHeight;
    let sp = null;
    app.scene.traverse((o) => { if (o.isSprite && o.visible && typeof o.text === 'string' && /^lands |: (out|water|chasm)/.test(o.text)) sp = o; });
    const tr = g.traceRect();
    if (!sp) return { tr, sign: null, own: g.signScreen() };
    cam.updateMatrixWorld();
    const v = sp.position.clone().project(cam);
    const sh = sp.scale.y * cam.projectionMatrix.elements[5] * H / 2, sw = sh * 4; // sizeAttenuation off: view units at 1 m
    const cx = (v.x + 1) / 2 * W, cy = (1 - v.y) / 2 * H;
    const c = document.createElement('canvas').getContext('2d'); c.font = 'bold 34px system-ui, sans-serif';
    const pw = Math.min(248, c.measureText(sp.text).width + 28) / 256 * sw, ph = 52 / 64 * sh; // the plank drawn inside the sprite
    const pv = g.preview && g.preview();
    let ring = null;
    if (pv && pv.landing) { const r = new sp.position.constructor(pv.landing.x, pv.landing.y, pv.landing.z).project(cam); ring = { x: (r.x + 1) / 2 * W, y: (1 - r.y) / 2 * H }; }
    const rect = { left: cx - pw / 2, right: cx + pw / 2, top: cy - ph / 2 + (6 / 64 - 6 / 64) * sh, bottom: cy + ph / 2 };
    return { tr, sign: rect, text: sp.text, own: g.signScreen(), W, H, ring, z: v.z };
  });
}
if (!has('--skip-signs')) {
  await step('sign', async () => {
    let total = 0, overl = 0, offscreen = 0, moved = 0, ringUnder = 0, far = 0; const worst = [], farList = [], offRing = [];
    for (const [VW, VH] of [[1280, 720], [1600, 900], [1920, 1080]]) {
      const ctx = await browser.newContext({ viewport: { width: VW, height: VH } });
      const { page, mo } = await openGolfer(ctx, VW, VH, 2);
      let n = 0;
      for (const [hole, clubKey] of [[2, null], [2, '2'], [1, null]]) {
        if (hole === 1 && n === 0) continue;
        if (hole === 1) { await page.keyboard.press('n'); await page.waitForTimeout(1200); }
        for (const [dname, turn] of [['straight', 0], ['left', -380], ['right', 380], ['farleft', -650], ['farright', 650]]) {
          const st = await addressFresh(page);
          if (clubKey) { await page.keyboard.press(clubKey); await page.waitForTimeout(120); }
          const club = await G(page, () => window.game.golfer.club);
          // turn the aim with the mouse (start near the far edge for the big turns)
          const sx = Math.abs(turn) > 500 ? (turn < 0 ? VW - 20 : 20) : VW / 2;
          await mo.to(sx, Math.round(VH * 0.12)); await page.waitForTimeout(60);
          await mo.by(turn, 0, 10, 10); await page.waitForTimeout(150);
          for (const pull of [60, 150, 260]) {
            await page.mouse.down(); await mo.by(0, pull, Math.ceil(pull / 20), 12); await page.waitForTimeout(220);
            const r = await measureSign(page);
            total++; n++;
            const ov = overlap(r.sign, r.tr), ovOwn = overlap(r.own, r.tr);
            const on = r.sign && r.sign.left >= -1 && r.sign.top >= -1 && r.sign.right <= r.W + 1 && r.sign.bottom <= r.H + 1;
            if (!r.sign || !r.tr) info('sign', `${VW}x${VH} hole ${hole} ${club} ${dname} pull ${pull}: sign ${r.sign ? 'shown' : 'NOT shown'}, card ${r.tr ? 'shown' : 'NOT shown'}`);
            if (ov || ovOwn) { overl++; worst.push(`${VW}x${VH} h${hole} ${club} ${dname} pull ${pull}: sign ${[r.sign.left, r.sign.top, r.sign.right, r.sign.bottom].map(Math.round)} card ${[r.tr.left, r.tr.top, r.tr.right, r.tr.bottom].map(Math.round)}`); }
            if (r.sign && !on) offscreen++;
            if (r.own && r.own.moved) moved++;
            if (r.ring && r.tr && r.ring.x > r.tr.left && r.ring.x < r.tr.right && r.ring.y > r.tr.top && r.ring.y < r.tr.bottom) ringUnder++;
            const ringOn = r.ring && r.ring.x >= 0 && r.ring.x <= r.W && r.ring.y >= 0 && r.ring.y <= r.H;
            if (r.ring && !ringOn) offRing.push(`${VW}x${VH} h${hole} ${club} ${dname} pull ${pull} (ring at ${Math.round(r.ring.x)},${Math.round(r.ring.y)}, sign kept on screen at ${Math.round((r.sign.left + r.sign.right) / 2)},${Math.round((r.sign.top + r.sign.bottom) / 2)})`);
            if (ringOn && r.sign) { const dy = (r.sign.top + r.sign.bottom) / 2 - r.ring.y, dx = (r.sign.left + r.sign.right) / 2 - r.ring.x; if (Math.hypot(dx, dy) > VH * 0.25) { far++; farList.push(`${VW}x${VH} h${hole} ${club} ${dname} pull ${pull}: sign centre ${Math.round(dx)},${Math.round(dy)} px from the ring, moved ${r.own && r.own.moved}`); await snap(page, `sign-far-${VW}-h${hole}-${club}-${dname}-${pull}`); } }
            const name = `sign-${VW}-h${hole}-${club}-${dname}-${pull}`;
            if (ov || (pull === 260 && (dname === 'farleft' || dname === 'straight')) || (r.own && r.own.moved)) await snap(page, name);
            await page.mouse.down({ button: 'right' }); await page.mouse.up({ button: 'right' }); await page.mouse.up(); await page.waitForTimeout(80);
            await mo.to(mo.x, Math.round(VH * 0.12)); await page.waitForTimeout(40);
          }
          await page.keyboard.press('e'); await page.waitForTimeout(150);
        }
      }
      // the card's own spot at this size: on screen and clear of the screen's middle (where the ring is)
      await addressFresh(page);
      await mo.to(VW / 2, Math.round(VH * 0.12)); await page.mouse.down(); await mo.by(0, 200, 10, 12); await page.waitForTimeout(200);
      const tr = await G(page, () => window.game.golfer.traceRect());
      check('look', tr && tr.left >= 0 && tr.top >= 0 && tr.right <= VW && tr.bottom <= VH && tr.right < VW * 0.4, `${VW}x${VH}: trace card fully on screen in the left part (${tr && [tr.left, tr.top, tr.right, tr.bottom].map(Math.round)})`);
      await snap(page, `sign-${VW}-card`);
      await page.mouse.down({ button: 'right' }); await page.mouse.up({ button: 'right' }); await page.mouse.up();
      // forced: the card dragged into the middle of the screen; the sign must slide out of it, both still showing
      await G(page, () => { const c = document.getElementById('sw-trace'); c.style.left = '40%'; c.style.bottom = '45%'; });
      await mo.to(VW / 2, Math.round(VH * 0.12)); await page.mouse.down(); await mo.by(0, 150, 8, 12); await page.waitForTimeout(250);
      const fr = await measureSign(page);
      await snap(page, `sign-${VW}-forced`);
      check('sign', fr.sign && fr.tr && !overlap(fr.sign, fr.tr), `${VW}x${VH} stress: with the card forced into the middle, the sign is still clear of it (clamp moved it ${fr.own && fr.own.moved}, sign ${fr.sign && [fr.sign.left, fr.sign.top, fr.sign.right, fr.sign.bottom].map(Math.round)}, card ${fr.tr && [fr.tr.left, fr.tr.top, fr.tr.right, fr.tr.bottom].map(Math.round)})`);
      await page.mouse.down({ button: 'right' }); await page.mouse.up({ button: 'right' }); await page.mouse.up();
      await ctx.close();
    }
    check('sign', overl === 0 && total >= 90, `the landing sign (measured from the sprite in the scene) never overlapped the trace card: ${overl} overlaps in ${total} aims (3 sizes x driver + chipper on the 160 m hole and the 95 m hole x 5 directions x 3 pull lengths)${worst.length ? ': ' + worst.slice(0, 4).join('; ') : ''}`);
    check('sign', offscreen === 0, `the landing sign stayed fully on screen in all ${total} aims (${offscreen} off screen); the clamp moved it ${moved} times`);
    check('look', ringUnder === 0, `the landing ring's centre was never under the trace card (${ringUnder} of ${total})`);
    info('look', `the landing ring was off screen in ${offRing.length} aims; the sign was then held on screen by the clamp${offRing.length ? ': ' + offRing.join('; ') : ''}`);
    check('look', far === 0, `when the ring is on screen, the sign stayed near it (within a quarter screen) in all ${total} aims (${far} drifted further)${farList.length ? ': ' + farList.join('; ') : ''}`);
  });
}

// =============================================================== Part M: ?island=play
if (!has('--skip-play')) {
  const VW = 1280, VH = 720;
  const tabs = [];
  let bot = null;
  async function openLobby(label) {
    const ctx = await browser.newContext({ viewport: { width: VW, height: VH } });
    const page = await ctx.newPage(); page.label = label; watch(page, label);
    await page.goto(`${BASE}?island=party`);
    await page.waitForFunction(() => window.game && window.game.party && window.game.party.state.connected && window.game.party.state.colors.length, null, { timeout: 30000 });
    return page;
  }
  async function clickSel(page, sel) {
    const el = await page.waitForSelector(sel, { timeout: 8000, state: 'visible' });
    const b = await el.boundingBox();
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    await page.waitForTimeout(150);
  }
  const P = (page, fn, arg) => page.evaluate(fn, arg);
  await step('works', async () => {
    const A = await openLobby('A'), B = await openLobby('B'); tabs.push(A, B);
    await clickSel(A, '#pl-create');
    await until(A, () => window.game.party.state.party);
    const partyId = await P(A, () => window.game.party.state.partyId);
    await B.waitForTimeout(400);
    await clickSel(B, `.pl-join[data-id="${partyId}"]`);
    await until(B, () => window.game.party.state.party);
    for (let k = 0; k < 3; k++) { await clickSel(B, '#pl-ready'); if (await until(B, () => { const S = window.game.party.state; const me = S.party && S.party.members.find((m) => m.id === S.id); return me && me.ready; }, null, 3000)) break; }
    bot = createBot({ url: WS, name: 'SwObs', root: ROOT, play: false });
    await bot.ready; await bot.joinParty(partyId); bot.setReady();
    await until(A, () => { const b = document.getElementById('pl-start'); return b && !b.disabled; }, null, 8000);
    await A.waitForTimeout(800);
    await clickSel(A, '#pl-start');
    for (const p of tabs) {
      await p.waitForURL(/island=play/, { timeout: 20000 });
      await p.waitForFunction(() => window.game && window.game.play && window.game.play.me && window.game.play.flow && window.game.play.S.players.size >= 3 && window.game.play.golfer, null, { timeout: 60000 });
    }
    await A.waitForTimeout(2500);
    for (const p of tabs) { await p.mouse.click(VW / 2, VH / 2); await p.waitForTimeout(300); }
    const help = await P(A, () => [...document.querySelectorAll('.tr-help, [id*=help]')].map((e) => e.innerText).join(' '));
    check('plank', /push it forward/i.test(help), `the play page's help board has the swing line (${/push it forward/i.test(help)})`);
  });

  await step('mp', async () => {
    const [A, B] = tabs;
    const mo = mouseOf(A, VW, VH);
    await mo.to(VW / 2, VH / 2);
    // aim: the camera looks at the cup from the start spot; address with E
    const me = await P(A, () => window.game.play.me);
    let can = await until(A, () => window.game.play.canAddress(), null, 5000);
    await A.keyboard.press('e'); await A.waitForTimeout(500);
    let s = await P(A, () => ({ state: window.game.play.golfer.state, club: window.game.play.club, strokes: window.game.play.strokes }));
    check('works', can && s.state === 'addressing', `play page: E addresses (club ${s.club})`);
    // right-click cancel, then Esc cancel
    await mo.to(VW / 2, Math.round(VH * 0.12)); await A.mouse.down(); await mo.by(0, 150, 8, 14);
    const mid = await P(A, () => window.game.play.swing);
    await A.mouse.down({ button: 'right' }); await A.mouse.up({ button: 'right' }); await A.waitForTimeout(80);
    await mo.by(0, -130, 8, 25); await A.mouse.up(); await A.waitForTimeout(500);
    let r = await P(A, () => ({ phase: window.game.play.swing.phase, strokes: window.game.play.strokes, res: window.game.play.swingResult, state: window.game.play.golfer.state }));
    check('works', mid.phase === 'back' && r.phase === 'idle' && r.strokes === s.strokes && r.state === 'addressing', `play page: right-click mid-swing cancels ("${r.res}"), the push after it hits nothing (strokes ${r.strokes})`);
    await mo.to(VW / 2, Math.round(VH * 0.12)); await A.mouse.down(); await mo.by(0, 150, 8, 14);
    await A.keyboard.press('Escape'); await A.waitForTimeout(150);
    await mo.by(0, -130, 8, 25); await A.mouse.up(); await A.waitForTimeout(500);
    r = await P(A, () => ({ phase: window.game.play.swing.phase, strokes: window.game.play.strokes, state: window.game.play.golfer.state }));
    check('works', r.phase === 'idle' && r.strokes === s.strokes, `play page: Esc mid-swing cancels (state ${r.state}, strokes ${r.strokes})`);
    { const r = A.locator('#br-resume'); if (await r.isVisible()) await r.click(); } /* B1: Esc opens Settings; Resume closes it */ 
    await mo.to(VW / 2, VH / 2); await A.mouse.click(VW / 2, VH / 2); await A.waitForTimeout(300);
    if ((await P(A, () => window.game.play.golfer.state)) !== 'addressing') { await A.keyboard.press('e'); await A.waitForTimeout(500); }
    // an air club for a curved shot
    let club = await P(A, () => window.game.play.club);
    if (club === 'putter') { await A.keyboard.press('2'); await A.waitForTimeout(150); club = await P(A, () => window.game.play.club); }
    // crooked push right: curve > 0
    await swing(A, mo, { pull: 170, ms: 220, drift: 75, VH, shotName: 'mp-pull' });
    await A.waitForTimeout(300);
    const shot = await P(A, () => { const l = window.game.play.S.log.filter((e) => e.type === 'myShot'); return l[l.length - 1] || null; });
    const sw = await P(A, () => { const l = window.game.play.S.log.filter((e) => e.type === 'swing'); return l[l.length - 1] || null; });
    check('works', !!shot && shot.club === club, `play page: hold, pull back, push forward hits (club ${club}, "${sw && sw.title}", power ${shot && f2(shot.power)})`);
    check('mp', shot && shot.curve > 0 && shot.curve <= MAX_CURVE, `the crooked push sends a curve with g_shot: ${shot && f2(shot.curve)} m/s² (max ${f2(MAX_CURVE)})`);
    await A.waitForTimeout(1200); await snap(A, 'mp-flight-A'); await snap(B, 'mp-flight-B');
    // everyone at rest: compare the server (bot's snapshot), A's screen and B's screen
    await until(A, () => window.game.play.myBall().atRest, null, 30000);
    const srvRest = await bot.waitFor((m) => m.t === 'g_snap' && (() => { const b = m.balls.find((q) => q.id === me); return b && b.r && b.sh >= 1; })(), 30000).catch(() => null);
    await A.waitForTimeout(2500);
    const plank = await P(A, () => window.game.play.swingResult);
    const a = await P(A, (id) => window.game.play.balls()[id], me), b = await P(B, (id) => window.game.play.balls()[id], me);
    const srv = srvRest && srvRest.balls.find((q) => q.id === me);
    const corr = await P(A, () => window.game.play.S.corrections.length);
    const rejects = await P(A, () => window.game.play.S.log.filter((e) => e.type === 'reject').length);
    const dAB = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z), dAS = srv ? Math.hypot(a.x - srv.p[0], a.z - srv.p[2]) : 1e9, dBS = srv ? Math.hypot(b.x - srv.p[0], b.z - srv.p[2]) : 1e9;
    check('mp', srv && dAB < 0.05 && dAS < 0.05 && dBS < 0.05 && rejects === 0,
      `curved shot at rest in the same place everywhere: server (${srv && srv.p.map(f2).join(',')}), A (${f2(a.x)},${f2(a.z)}), B (${f2(b.x)},${f2(b.z)}): A-server ${(dAS * 100).toFixed(1)} cm, B-server ${(dBS * 100).toFixed(1)} cm, A-B ${(dAB * 100).toFixed(1)} cm; shot rejects ${rejects}; A's prediction corrections ${corr}`);
    info('mp', `A's own prediction needed ${corr} correction(s) for the curved shot (0 = the client ran the curve exactly like the server)`);
    check('plank', /landed|rolled/.test(plank), `play page: result plank after the shot: "${plank}"`);
    await snap(A, 'mp-rest-A'); await snap(B, 'mp-rest-B');
    // the sign check once on the play page too
    await A.keyboard.press('Escape'); await A.waitForTimeout(150); { const r = A.locator('#br-resume'); if (await r.isVisible()) await r.click(); } /* B1: Esc opens Settings; Resume closes it */ 
    await mo.to(VW / 2, VH / 2); await A.mouse.click(VW / 2, VH / 2); await A.waitForTimeout(300);
  });
  for (const p of tabs) await p.context().close();
  if (bot) bot.close();
}

// =============================================================== wrap up
if (needBrowser) {
  check('fps', errors.length === 0, `no page errors or console errors across every page (${errors.length}${errors.length ? ': ' + errors.slice(0, 5).join(' | ') : ''})`);
  await browser.close();
}
if (has('--skip-old')) console.log("info earlier features' tests skipped (--skip-old): the hand-off runs them once");

const out = { at: new Date().toISOString(), items: Object.fromEntries(Object.entries(results).map(([k, v]) => [k, { item: ITEMS[k], ...v }])) };
fs.writeFileSync(path.join(SHOTS, 'qa-sw-results.json'), JSON.stringify(out, null, 2));
console.log('\n=== feature 11 QA summary ===');
for (const [k, v] of Object.entries(results)) console.log(`${v.pass ? 'PASS' : 'FAIL'}  ${k}: ${ITEMS[k]}`);
const bad = Object.values(results).filter((v) => !v.pass);
process.exit(bad.length ? 1 : 0);
