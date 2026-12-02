// QA test for feature 12 (wind that shifts during a hole). Owned by QA.
// Usage: node features/12-wind/test.mjs <port> [--skip-old] [--skip-node] [--skip-golfer] [--skip-signs] [--skip-play]
//   (server must be running with its default wind: node server.js --port <port>)
//   Part N (Node, the shared physics and the server's game host run directly):
//          windless shots bit-identical to the pre-feature clubs.js (git 3caf998) and to wind 0 / null; crosswind,
//          headwind and tailwind on the 160 m hole's drive; putts never pushed; the wind model's shifts stay gentle and
//          in range over thousands of shifts; a game host with fast shifts: a shot hit before / inside a shift keeps its
//          impact wind for the whole flight (a shift mid-flight changes nothing), the server's ball equals a Node replay,
//          a new wind each hole, and the client's `wt` is clamped (no future / far-past wind, no client-chosen wind).
//   Part G (?island=golfer, headless Chromium on the GPU, REAL mouse and keyboard only; the page is only READ):
//          the sign shows km/h and turns with the camera (checked against the camera matrix and the screen projection),
//          "shifting…" then a new value, every hole / replay has wind; perfect drives on the 160 m hole with still air
//          vs 15 km/h cross / head / tail wind; the ring ignores wind; the result plank's wind note; putts untouched;
//          the help line; fps.
//   Part S: at 1280x720, 1600x900, 1920x1080 (and 2560x1440 as a look check) the wind sign never overlaps the swing
//          trace card, the landing sign (from the sprite in the scene) or any other visible sign, and stays on screen.
//   Part M (?island=play: 2 browser tabs + bots, real lobby clicks): every tab shows the same wind as the server's
//          snapshot; a shift reaches every tab; a real-mouse drive hit within 0.3 s of a shift rests in the same place on
//          the server and both tabs; a bot's shot hit at a shift rests exactly where the Node replay says; late joiners
//          get the wind; the sign sits under the mini scoreboard with 8 players; result note + help line on the page.
//   --skip-old: this test never runs older features' tests itself (the hand-off / regress.mjs does that).
//   Screenshots: playtest/shots/qa-wd-*.png. Results: playtest/shots/qa-wd-results.json. Exit 1 on any failure.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const SHOTS = path.join(ROOT, 'playtest/shots');
const port = process.argv[2] || 9002;
const has = (f) => process.argv.includes(f);
const BASE = `http://localhost:${port}/`;
const WS = `ws://localhost:${port}/ws`;
fs.mkdirSync(SHOTS, { recursive: true });
const imp = (p) => import(pathToFileURL(path.join(ROOT, p)).href);

const W = await imp('features/12-wind/wind.js');
const { WIND, newHoleWind, stepWind, windAt, windAccel, windNote, seededRandom, MAX_WIND_ACC } = W;
const { createHoleFlow, FIXED_DT } = await imp('features/03-hole-flow/hole-flow.js');
const { createClubs } = await imp('features/05-clubs/clubs.js');
const { holeForSlot } = await imp('features/07-multiplayer/rules.js');
const { createGameHost } = await imp('features/07-multiplayer/game-server.js');
const { createBot, loadCourse } = await imp('features/07-multiplayer/tools/bot.mjs');
const course = loadCourse(ROOT);
const loadHole = (url) => { const def = JSON.parse(fs.readFileSync(path.join(ROOT, url), 'utf8')); return { ...def, terrain: def.terrain || JSON.parse(fs.readFileSync(path.join(ROOT, def.terrainUrl), 'utf8')) }; };
const LONG = loadHole('features/05b-golfer-with-clubs/long-hole.json');

// ---------------------------------------------------------------- reporting
const ITEMS = {
  every: 'Every hole has wind, shown on the sign on both islands; it shifts during a hole (gently, within range); the sign shows "shifting…" then the new value',
  push: 'Wind pushes air shots: the perfect 160 m drive lands downwind of the ring by ~3-12 m at 15 km/h crosswind; headwind shortens, tailwind lengthens; putts unchanged',
  lock: "A shot keeps the wind it was hit in: a shift during flight doesn't bend it (Node)",
  mp: 'Multiplayer: all tabs show the same wind at the same time; a wind-pushed shot lands in the same place on the server and every tab, including a shot hit within 0.3 s of a shift; Node determinism',
  sign: 'The sign turns with the camera, never overlaps other signs / the swing trace card / the landing sign at 1280x720, 1600x900, 1920x1080, and stays on screen',
  plank: 'Result plank note and help line present',
  old: 'Shots with no wind are unchanged; 60 fps, no page errors (earlier feature tests: run by the hand-off / regress)',
  look: 'would a player notice? (arrow points the way the wind really goes on screen, ring unaffected, sign placement with many players)',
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
const wrapDeg = (a) => { a = ((a % 360) + 360) % 360; return a > 180 ? a - 360 : a; };
const overlap = (a, b) => !!(a && b && !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom));
const R4 = (r) => r && [r.left, r.top, r.right, r.bottom].map(Math.round).join(',');
// compass degrees the wind blows TOWARD for a direction relative to an aim yaw (forward = (-sin y, -cos y))
const degFor = (aimYaw, rel) => {
  const fx = -Math.sin(aimYaw), fz = -Math.cos(aimYaw), rx = Math.cos(aimYaw), rz = -Math.sin(aimYaw);
  const v = { right: [rx, rz], left: [-rx, -rz], head: [-fx, -fz], tail: [fx, fz] }[rel];
  return ((Math.atan2(v[0], v[1]) * 180) / Math.PI + 360) % 360;
};

// =============================================================== Part N: Node
function runPath(hole, dir, power, club, curve, wind, { maxSteps = 120 * 40 } = {}) {
  const f = createHoleFlow(hole), cl = createClubs(f);
  const args = [dir, power, club]; if (curve !== undefined || wind !== undefined) args.push(curve ?? 0); if (wind !== undefined) args.push(wind);
  const ok = cl.shoot(...args);
  const pts = [];
  for (let i = 0; i < maxSteps && !f.ball.atRest && f.status === 'playing'; i++) { cl.step(); const p = f.ball.position; pts.push(p.x, p.y, p.z); }
  const landing = f.sim.airShot && f.sim.airShot.landing ? { ...f.sim.airShot.landing } : null;
  return { ok, pts, rest: { ...f.ball.position }, landing, status: f.status, drift: cl.windDrift };
}
const same = (a, b) => a.pts.length === b.pts.length && a.pts.every((v, i) => v === b.pts[i]);

if (!has('--skip-node')) {
  // ---- windless shots unchanged, against the clubs.js from before feature 12
  await step('old', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-wd-'));
    const src = execSync('git show 3caf998:features/05-clubs/clubs.js', { cwd: ROOT, encoding: 'utf8' })
      .replace(/from '\.\.\/([^']+)'/g, (m, p) => `from '${pathToFileURL(path.join(ROOT, 'features', p)).href}'`)
      .replace(/from '\.\/([^']+)'/g, (m, p) => `from '${pathToFileURL(path.join(ROOT, 'features/05-clubs', p)).href}'`);
    fs.writeFileSync(path.join(tmp, 'clubs-old.mjs'), src);
    const OLD = await import(pathToFileURL(path.join(tmp, 'clubs-old.mjs')).href);
    const runOld = (hole, dir, power, club, curve) => {
      const f = createHoleFlow(hole), cl = OLD.createClubs(f); cl.shoot(dir, power, club, curve);
      const pts = []; for (let i = 0; i < 120 * 40 && !f.ball.atRest && f.status === 'playing'; i++) { cl.step(); const p = f.ball.position; pts.push(p.x, p.y, p.z); }
      return { pts };
    };
    let all = true; const notes = [];
    for (const [name, hole] of [['course hole 1', holeForSlot(course[0], 0)], ['160 m hole', LONG]]) {
      const tee = hole.tee, cup = hole.cup, dx = cup[0] - tee[0], dz = cup[1] - tee[tee.length - 1], l = Math.hypot(dx, dz), dir = { x: dx / l, z: dz / l };
      for (const [club, pw, cv] of [['putter', 0.5, 0], ['chipper', 0.7, 0], ['driver', 0.85, 0], ['chipper', 0.7, 1.4], ['driver', 0.9, -1.2]]) {
        const o = runOld(hole, dir, pw, club, cv);
        const a = runPath(hole, dir, pw, club, cv), b = runPath(hole, dir, pw, club, cv, null), c = runPath(hole, dir, pw, club, cv, { x: 0, z: 0 });
        const ok = same(o, a) && same(o, b) && same(o, c) && o.pts.length > 30;
        if (!ok) all = false;
        notes.push(`${name} ${club} ${pw}${cv ? ` curve ${cv}` : ''}: ${o.pts.length / 3} steps ${ok ? 'identical' : 'DIFFERENT'}`);
      }
    }
    check('old', all, `shots with no wind (no arg, null, {0,0}) are bit-identical to the pre-feature clubs.js (git 3caf998): ${notes.join('; ')}`);
  });

  // ---- push sizes on the 160 m hole's drive
  await step('push', async () => {
    const hole = LONG, tee = hole.tee, cup = hole.cup;
    const dx = cup[0] - tee[0], dz = cup[1] - tee[tee.length - 1], l = Math.hypot(dx, dz), dir = { x: dx / l, z: dz / l };
    const aimYaw = Math.atan2(-dir.x, -dir.z);
    // the power whose still-air first landing is ~160 m from the tee
    let best = null;
    for (let i = 60; i <= 100; i++) { const r = runPath(hole, dir, i / 100, 'driver'); if (!r.landing) continue; const c = Math.hypot(r.landing.x - tee[0], r.landing.z - tee[tee.length - 1]); if (!best || Math.abs(c - 160) < Math.abs(best.c - 160)) best = { pw: i / 100, c, r }; }
    const still = best.r;
    const acc = (rel) => windAccel(windAt(newHoleWind(Math.random, 0, { kmh: 15, deg: degFor(aimYaw, rel) }), 0));
    const res = {};
    const fx = dir.x, fz = dir.z, rx = -dir.z, rz = dir.x; // right of the shot = (-dz, dx)
    for (const rel of ['right', 'left', 'head', 'tail']) {
      const r = runPath(hole, dir, best.pw, 'driver', 0, acc(rel));
      const ddx = r.landing.x - still.landing.x, ddz = r.landing.z - still.landing.z;
      res[rel] = { side: ddx * rx + ddz * rz, along: ddx * fx + ddz * fz, drift: r.drift, note: windNote(r.drift, aimYaw), restAlong: (r.rest.x - still.rest.x) * fx + (r.rest.z - still.rest.z) * fz };
    }
    info('push', `Node drive: power ${best.pw}, still-air first landing ${f1(best.c)} m from the tee; landings vs still air: ${Object.entries(res).map(([k, v]) => `${k} side ${f2(v.side)} m / along ${f2(v.along)} m (rest along ${f2(v.restAlong)}), note "${v.note}"`).join(' | ')}`);
    check('push', res.right.side >= 3 && res.right.side <= 12 && res.left.side <= -3 && res.left.side >= -12,
      `15 km/h crosswind moves the 160 m drive's landing downwind: right wind ${f2(res.right.side)} m right, left wind ${f2(-res.left.side)} m left (want 3-12 m)`);
    info('push', `at full power the still-air drive first lands on ${still.landing.surface} at ${f1(best.c)} m (the raised green's wall), so a tailwind can't carry it much further there: head ${f2(res.head.along)} m, tail ${f2(res.tail.along)} m`);
    // head / tail on open fairway: a 0.9 power drive (lands ~130 m on fairway in still air)
    const ht = {};
    for (const rel of ['still', 'head', 'tail']) { const r = runPath(hole, dir, 0.9, 'driver', 0, rel === 'still' ? undefined : acc(rel)); ht[rel] = r; }
    const along = (r) => (r.landing.x - tee[0]) * fx + (r.landing.z - tee[tee.length - 1]) * fz;
    const dh = along(ht.head) - along(ht.still), dt = along(ht.tail) - along(ht.still);
    check('push', dh < -1 && dt > 1 && ht.tail.landing.surface === 'fairway', `15 km/h headwind shortens a 0.9 power drive's carry (${f1(along(ht.still))} m on ${ht.still.landing.surface}) by ${f2(-dh)} m, tailwind lengthens it by ${f2(dt)} m (first landing on ${ht.tail.landing.surface})`);
    check('plank', /wind pushed it \d+ m right/.test(res.right.note) && /wind pushed it \d+ m left/.test(res.left.note) && /held it up/.test(res.head.note) && /further/.test(res.tail.note),
      `windNote from the shot's drift: right "${res.right.note}", left "${res.left.note}", head "${res.head.note}", tail "${res.tail.note}"`);
    // putts never pushed (even when a wind is handed to them)
    const pd = { x: dir.x, z: dir.z }, big = { x: 1.5, z: -1.5 };
    const p0 = runPath(hole, pd, 0.5, 'putter'), p1 = runPath(hole, pd, 0.5, 'putter', 0, big);
    check('push', same(p0, p1) && !p1.drift, `a putt handed a strong wind (${JSON.stringify(big)} m/s²) is bit-identical to a still-air putt (${p0.pts.length / 3} steps), windDrift ${JSON.stringify(p1.drift)}`);
    // bounces / roll after the first landing are not pushed: the wind's own drift stops growing after the landing
    const f = createHoleFlow(hole), cl = createClubs(f); cl.shoot(dir, best.pw, 'driver', 0, acc('right'));
    let atLand = null;
    for (let i = 0; i < 120 * 40 && !f.ball.atRest && f.status === 'playing'; i++) { cl.step(); if (!atLand && f.sim.airShot.landed) atLand = { ...cl.windDrift }; }
    const endD = cl.windDrift;
    check('push', atLand && Math.hypot(endD.x - atLand.x, endD.z - atLand.z) < 1e-9 && cl.wind === null, `the push stops at the first landing (wind drift at landing ${f2(Math.hypot(atLand.x, atLand.z))} m, at rest ${f2(Math.hypot(endD.x, endD.z))} m; the shot's wind is cleared: ${cl.wind})`);
  });

  // ---- the wind model itself
  await step('every', async () => {
    const rand = seededRandom(7);
    let bad = [], shifts = 0, maxJump = 0, minK = 99, maxK = 0, every = [], ease = [];
    for (let h = 0; h < 200; h++) {
      const w = newHoleWind(rand, 0);
      minK = Math.min(minK, w.k); maxK = Math.max(maxK, w.k);
      if (w.k < WIND.minKmh || w.k > WIND.maxKmh || !(w.n >= 20000 && w.n <= 40000)) bad.push(`new hole ${JSON.stringify(w)}`);
      let t = 0, prev = windAt(w, 0);
      for (let s = 0; s < 25; s++) {
        t = w.n; const before = windAt(w, t); const n0 = w.n;
        if (!stepWind(w, t, rand)) { bad.push('stepWind did not shift at n'); break; }
        shifts++;
        const dk = Math.abs(w.tk - before.kmh), dd = Math.abs(wrapDeg(w.td - before.deg));
        every.push(w.n - n0); ease.push(w.e1 - w.e0);
        if (dk > WIND.shiftKmh + 0.01 || dd > WIND.shiftDeg + 0.01 || w.tk < WIND.minKmh - 0.01 || w.tk > WIND.maxKmh + 0.01) bad.push(`shift ${f2(before.kmh)}->${f2(w.tk)} km/h, ${f2(dd)}°`);
        // continuous through the ease: sample every 16 ms
        for (let u = w.e0 - 50; u <= w.e1 + 50; u += 16) { const a = windAt(w, u); maxJump = Math.max(maxJump, Math.hypot(a.x - prev.x, a.z - prev.z) * 3.6); prev = a; }
        minK = Math.min(minK, w.tk); maxK = Math.max(maxK, w.tk);
      }
    }
    const inR = (arr, lo, hi) => arr.every((v) => v >= lo && v <= hi);
    check('every', !bad.length && inR(every, 20000, 40000) && inR(ease, 2000, 3000),
      `wind model, 200 holes x 25 shifts (${shifts}): every hole's wind and every shift stays in ${WIND.minKmh}-${WIND.maxKmh} km/h (seen ${f2(minK)}-${f2(maxK)}), each shift <= ±${WIND.shiftKmh} km/h and ±${WIND.shiftDeg}°, shifts every ${f1(Math.min(...every) / 1000)}-${f1(Math.max(...every) / 1000)} s, eased over ${f1(Math.min(...ease) / 1000)}-${f1(Math.max(...ease) / 1000)} s${bad.length ? ': ' + bad.slice(0, 4).join('; ') : ''}`);
    check('every', maxJump < 0.2, `the wind eases smoothly: biggest change between two 16 ms frames ${f2(maxJump)} km/h`);
    const fixed = newHoleWind(rand, 0, { kmh: 15, deg: 90 }), off = newHoleWind(rand, 0, { off: true });
    check('every', fixed.n === 0 && !stepWind(fixed, 1e9, rand) && !off.on && !windAccel(windAt(off, 0)), 'test options: ?wind=15@90 never shifts, ?wind=0 is no wind at all');
  });

  // ---- the server's game host, run directly with fast shifts
  await step('lock', async () => {
    const sent = [];
    const parties = new Map();
    const host = createGameHost({ root: ROOT, send: (c, m) => sent.push({ c, m }), clients: new Map(), parties, wind: { everySec: 4 }, rand: seededRandom(42) });
    const conns = [0, 1].map((i) => ({ id: `q${i}`, token: `qtok${i}`, name: `Q${i}`, color: '#fff', character: 'rambler' }));
    const party = { id: 'qa-party', name: 'qa', players: conns.map((c) => c.id), hostId: 'q0', hostToken: 'qtok0', state: 'playing' };
    parties.set(party.id, party);
    const game = host.start(party, conns);
    try {
      for (const c of conns) host.handle(c, { t: 'g_join' });
      const wel = sent.find((s) => s.c === conns[0] && s.m.t === 'g_welcome').m;
      check('mp', wel.wind && wel.wind.on && wel.wind.k >= WIND.minKmh && wel.wind.k <= WIND.maxKmh, `the server's g_welcome carries the hole's wind (${f1(wel.wind.k)} km/h toward ${f1(wel.wind.d)}°, next shift at +${wel.wind.n - wel.wind.e0} ms)`);
      const shotOf = (p) => { const b = p.flow.ball.position, cup = p.flow.cup; const dx = cup.x - b.x, dz = cup.z - b.z, l = Math.hypot(dx, dz); return { b, dir: { x: dx / l, z: dz / l } }; };
      const evOf = (id, sid) => sent.filter((s) => s.m.t === 'g_event' && s.m.type === 'shot' && s.m.id === id && s.m.shotId === sid).map((s) => s.m)[0];
      const waitRestP = async (p) => { for (let i = 0; i < 400 && !p.flow.ball.atRest; i++) await sleep(50); return p.flow.ball.atRest; };
      // two shots: one hit 120 ms before a shift starts (the shift runs during its flight), one 200 ms into a shift's ease
      const out = [];
      for (const [k, offset] of [[0, -120], [1, 200]]) {
        const p = game.players[k];
        // wait for the right moment on the server's own clock
        let target = game.wind.n + offset;
        if (offset > 0) { const n1 = game.wind.n; while (Date.now() < n1 + 5 || game.wind.e0 < n1) await sleep(2); target = game.wind.e0 + offset; }
        while (Date.now() < target - 2) await sleep(1);
        const stateAtShot = JSON.parse(JSON.stringify(game.wind));
        const { b, dir } = shotOf(p);
        const b0 = { ...b };
        host.handle(conns[k], { t: 'g_shot', shotId: 1, dir, power: 0.6, club: 'driver', gx: b.x, gz: b.z, curve: 0, wt: Date.now() });
        const ev = evOf(conns[k].id, 1);
        const nShiftsBefore = stateAtShot.e0;
        const flying = p.clubs.inFlight;
        await waitRestP(p);
        const shiftedDuring = game.wind.e0 !== nShiftsBefore;
        // Node replay with the wind locked at impact (from the state the server had at the shot)
        const hole = holeForSlot(course[0], p.slot);
        const lockAcc = windAccel(windAt(stateAtShot, ev.wt));
        const rep = runPath(hole, dir, 0.6, 'driver', 0, lockAcc);
        // what a wrong "live" wind would give: the wind re-read every step from the server's state as it shifts
        const f = createHoleFlow(hole), cl = createClubs(f); cl.shoot(dir, 0.6, 'driver', 0, lockAcc);
        const ws = JSON.parse(JSON.stringify(stateAtShot)), wr = seededRandom(99); let tt = ev.wt;
        for (let i = 0; i < 120 * 40 && !f.ball.atRest && f.status === 'playing'; i++) {
          tt += FIXED_DT * 1000; stepWind(ws, tt, wr, { everySec: 4 });
          if (cl.inFlight) cl.relockWind(windAccel(windAt(ws, tt)));
          cl.step();
        }
        const live = { ...f.ball.position };
        const srv = p.flow.ball.position;
        out.push({ k, offset, ev, b0, srv: { ...srv }, rep: rep.rest, live, shiftedDuring, flying, lockAcc, stateAtShot });
        const d = Math.hypot(srv.x - rep.rest.x, srv.z - rep.rest.z), dl = Math.hypot(live.x - rep.rest.x, live.z - rep.rest.z);
        const evSame = ev && ev.wind && Math.abs(ev.wind.x - lockAcc.x) < 1e-12 && Math.abs(ev.wind.z - lockAcc.z) < 1e-12;
        const moved = Math.hypot(srv.x - b0.x, srv.z - b0.z);
        check('lock', flying && evSame && d < 1e-6 && moved > 50 && dl > 0.01 && (offset > 0 || shiftedDuring),
          `game host, drive hit ${offset < 0 ? `${-offset} ms before a shift (the shift started during its flight: ${shiftedDuring})` : `${offset} ms into a shift's ease`}: the shot event's wind = the wind at impact (${evSame}), the server's ball flew ${f1(moved)} m and rests ${(d * 100).toFixed(3)} cm from a Node replay with that one locked wind (a wind re-read every step, i.e. one that bends with the shift, would have put it ${f2(dl)} m away)`);
      }
      check('mp', out.every((o) => Math.hypot(o.srv.x - o.rep.x, o.srv.z - o.rep.z) === 0), `Node determinism: both server shots at a shift rest bit-identical to the Node replay (${out.map((o) => `${o.srv.x},${o.srv.z}`).join(' | ')})`);

      // wt validation: the client can't pick a future / old / odd time, and never the wind itself
      const p = game.players[0];
      await waitRestP(p);
      const checks = [];
      for (const [label, wt, extra] of [['wt far future', Date.now() + 1e7, {}], ['wt hours ago', Date.now() - 3.6e6, {}], ['wt "abc"', 'abc', {}], ['wt missing + wind field', undefined, { wind: { x: 50, z: 50 } }]]) {
        await waitRestP(p);
        const sid = p.shotId + 1, { b, dir } = shotOf(p), t0 = Date.now();
        const msg = { t: 'g_shot', shotId: sid, dir, power: 0.2, club: 'chipper', gx: b.x, gz: b.z, ...extra }; if (wt !== undefined) msg.wt = wt;
        host.handle(conns[0], msg);
        const t1 = Date.now();
        const ev = evOf(conns[0].id, sid);
        const exp = ev && windAccel(windAt(game.wind, ev.wt));
        const ok = ev && ev.wt <= t1 && ev.wt >= t0 - 600 && ev.wind && Math.hypot(ev.wind.x, ev.wind.z) <= MAX_WIND_ACC && Math.abs(ev.wind.x - exp.x) < 0.02 && Math.abs(ev.wind.z - exp.z) < 0.02;
        checks.push(`${label}: ${ev ? `wt ${ev.wt - t0} ms from now, push ${f2(Math.hypot(ev.wind.x, ev.wind.z))} m/s²` : 'NO shot event'} ${ok ? 'ok' : 'BAD'}`);
        if (!ok) checks.bad = true;
      }
      check('mp', !checks.bad, `the server validates the impact time: ${checks.join('; ')}`);
      // a putt is never pushed on the server
      { await waitRestP(p); const sid = p.shotId + 1, { b, dir } = shotOf(p); host.handle(conns[0], { t: 'g_shot', shotId: sid, dir, power: 0.1, club: 'putter', gx: b.x, gz: b.z, wt: Date.now() }); const ev = evOf(conns[0].id, sid);
        check('push', ev && ev.wind === null, `server putt: the shot event's wind is ${ev && JSON.stringify(ev.wind)} (never pushed)`); }
      // new wind each hole: end this hole and run the scores phase out (server's own state, Node only)
      const w1 = JSON.stringify(game.wind);
      game.timerEnd = Date.now() - 1;
      for (let i = 0; i < 100 && game.phase === 'playing'; i++) await sleep(20);
      game.phaseEnd = Date.now() - 1;
      for (let i = 0; i < 100 && game.holeIndex === 0; i++) await sleep(20);
      const lastSnap1 = () => { const l = sent.filter((s) => s.m.t === 'g_snap' && s.m.hole === 1); return l.length ? l[l.length - 1].m : null; };
      for (let i = 0; i < 100 && !lastSnap1(); i++) await sleep(20);
      const w2 = game.wind, snap2 = lastSnap1() || {};
      check('every', game.holeIndex === 1 && JSON.stringify(w2) !== w1 && w2.on && w2.n > w2.e0 && snap2.wind && snap2.hole === 1 && JSON.stringify(snap2.wind) === JSON.stringify(w2),
        `a new wind each hole: hole 2 starts with ${f1(w2.k)} km/h toward ${f1(w2.d)}° (hole 1 had ${f1(JSON.parse(w1).k)} km/h at its start), and the snapshots carry it`);
    } finally { host.stop(party.id); }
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
const snap = (p, name) => p.screenshot({ path: path.join(SHOTS, `qa-wd-${name}.png`) });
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
// feature 11's swing: hold, pull back, pause, push forward 130 px over `ms`, let go. beforePush lets a caller time the push.
async function swing(page, mo, { pull = 200, ms = 220, drift = 0, VH = 720, beforePush = null } = {}) {
  await mo.to(mo.x, Math.round(VH * 0.12)); await page.waitForTimeout(60);
  await page.mouse.down();
  await mo.by(0, pull, Math.max(4, Math.ceil(pull / 20)), 14);
  await page.waitForTimeout(160);
  if (beforePush) await beforePush();
  await mo.by(drift, -130, 8, Math.max(0, Math.round(ms / 7) - 11));
  await page.waitForTimeout(60);
  await page.mouse.up();
}
const until = (page, fn, arg, ms = 10000) => page.waitForFunction(fn, arg, { timeout: ms, polling: 100 }).then(() => true, () => false);
const G = (page, fn, arg) => page.evaluate(fn, arg);

// the wind sign as drawn: DOM rect, text, arrow rotation from the element's own style, shifting cue visible
const SIGN = () => {
  const el = document.getElementById('wd-sign'); if (!el) return null;
  const cs = getComputedStyle(el), r = el.getBoundingClientRect(), sh = el.querySelector('.sh'), svg = el.querySelector('svg');
  const m = /rotate\((-?[\d.]+)deg\)/.exec(svg.style.transform || '');
  return { shown: cs.display !== 'none' && r.width > 0, rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom }, text: el.innerText.replace(/\s+/g, ' ').trim(),
    kmh: Number((document.getElementById('wd-kmh').textContent.match(/\d+/) || [NaN])[0]), rot: m ? Number(m[1]) : 0, shifting: !!sh && getComputedStyle(sh).display !== 'none' };
};
// every other visible HUD sign that could collide with the wind sign
const OTHERS = () => {
  const hud = window.game.app.hud, W = innerWidth, H = innerHeight, out = [];
  for (const el of hud.querySelectorAll('[id]')) {
    if (el.id === 'wd-sign' || el.closest('#wd-sign')) continue;
    if (el.parentElement && el.parentElement.closest('[id]') && el.parentElement.closest('[id]') !== hud) continue; // top-level signs only
    let hidden = false; for (let p = el; p && p !== hud; p = p.parentElement) { const s = getComputedStyle(p); if (s.display === 'none' || +s.opacity === 0 || s.visibility === 'hidden') hidden = true; }
    if (hidden) continue;
    const b = el.getBoundingClientRect(); if (b.width < 2 || b.height < 2) continue;
    if (b.width * b.height > W * H * 0.5) continue; // full-screen layers
    if (!el.innerText.trim() && !el.querySelector('canvas,svg') && getComputedStyle(el).backgroundImage === 'none' && getComputedStyle(el).backgroundColor === 'rgba(0, 0, 0, 0)') continue; // empty holders
    out.push({ id: el.id, rect: { left: b.left, top: b.top, right: b.right, bottom: b.bottom } });
  }
  return out;
};
// the landing sign drawn in the scene (sprite), measured on screen (as feature 11's QA does)
const LANDSIGN = () => {
  const app = window.game.app, cam = app.camera, Wd = app.canvas.clientWidth, Hd = app.canvas.clientHeight;
  let sp = null;
  app.scene.traverse((o) => { if (o.isSprite && o.visible && typeof o.text === 'string' && /^lands |: (out|water|chasm)/.test(o.text)) sp = o; });
  if (!sp) return null;
  cam.updateMatrixWorld();
  const v = sp.position.clone().project(cam);
  const sh = sp.scale.y * cam.projectionMatrix.elements[5] * Hd / 2, sw = sh * 4;
  const cx = (v.x + 1) / 2 * Wd, cy = (1 - v.y) / 2 * Hd;
  const c = document.createElement('canvas').getContext('2d'); c.font = 'bold 34px system-ui, sans-serif';
  const pw = Math.min(248, c.measureText(sp.text).width + 28) / 256 * sw, ph = 52 / 64 * sh;
  return { left: cx - pw / 2, right: cx + pw / 2, top: cy - ph / 2, bottom: cy + ph / 2 };
};
// the arrow's expected rotation from the camera's own matrix, and the screen direction of the wind seen from the ball
const ARROW = (who) => {
  const g = window.game[who], app = window.game.app, cam = app.camera; cam.updateMatrixWorld();
  const w = g.wind(), e = cam.matrixWorld.elements;
  const rx = e[0], rz = e[2], fx = -e[8], fz = -e[10]; // camera right (col 0) and forward (-col 2), on the ground
  const rl = Math.hypot(rx, rz), fl = Math.hypot(fx, fz);
  const right = (w.x * rx + w.z * rz) / rl, fwd = (w.x * fx + w.z * fz) / fl;
  const expDeg = Math.atan2(right, fwd) * 180 / Math.PI;
  const b = g.myBall ? g.myBall() : (g.ball.position || g.ball);
  const P = new cam.position.constructor(b.x, b.y, b.z), L = Math.hypot(w.x, w.z) || 1;
  const Q = new cam.position.constructor(b.x + w.x / L * 6, b.y, b.z + w.z / L * 6);
  const a = P.clone().project(cam), q = Q.clone().project(cam);
  const sdx = q.x - a.x, sdy = q.y - a.y; // NDC: +y up
  const scrDeg = Math.atan2(sdx * innerWidth, sdy * innerHeight) * 180 / Math.PI;
  return { expDeg, scrDeg, inView: a.z < 1 && q.z < 1, w };
};

async function openGolfer(ctx, VW, VH, q) {
  const page = await ctx.newPage();
  watch(page, `golfer ${VW} ${q}`);
  await page.goto(`${BASE}?island=golfer&${q}`);
  await page.waitForFunction(() => window.game && window.game.ready && window.game.golfer, null, { timeout: 60000 });
  await page.waitForTimeout(1200);
  const mo = mouseOf(page, VW, VH);
  await mo.to(VW / 2, VH / 2); await page.mouse.click(VW / 2, VH / 2); await page.waitForTimeout(350);
  return { page, mo };
}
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

// =============================================================== Part G: ?island=golfer
if (!has('--skip-golfer')) {
  const VW = 1280, VH = 720;
  // ---- still air: the perfect drive on the 160 m hole lands on the ring; read the tee's aim
  const drives = {};
  const ctx = await browser.newContext({ viewport: { width: VW, height: VH } });
  async function drive(name, q, mo0) {
    const { page, mo } = mo0 || await openGolfer(ctx, VW, VH, q);
    const st = await addressFresh(page);
    const club = await G(page, () => window.game.golfer.club);
    const n0 = await G(page, () => window.game.golfer.log.filter((e) => e.type === 'swingResult').length);
    await G(page, () => { const r = { planks: [] }; window.__pl = r; const f = () => { try { const t = window.game.golfer.swingResult; if (t && t !== r.last) { r.planks.push(t); r.last = t; } } catch {} requestAnimationFrame(f); }; requestAnimationFrame(f); });
    await swing(page, mo, { pull: 200, ms: 220, VH });
    await page.waitForTimeout(900);
    if (name === 'right') await snap(page, 'g-flight-crosswind');
    await waitRest(page);
    await until(page, (n) => window.game.golfer.log.filter((e) => e.type === 'swingResult').length > n, n0, 8000);
    const res = await lastOf(page, 'swingResult'), im = await lastOf(page, 'impact'), sw = await lastOf(page, 'swing');
    const plank = await G(page, () => window.__pl.planks.filter((t) => /landed|rolled|ring/.test(t)).pop() || '');
    const aim = im.aimYaw, fx = -Math.sin(aim), fz = -Math.cos(aim), rx = Math.cos(aim), rz = -Math.sin(aim);
    const ddx = res.at.x - res.ideal.x, ddz = res.at.z - res.ideal.z;
    const w = await G(page, () => window.game.golfer.wind());
    drives[name] = { st, club, title: sw.title, side: ddx * rx + ddz * rz, along: ddx * fx + ddz * fz, aim, ideal: res.ideal, start: res.start, plank, note: res.windNote, wind: im.wind, drift: res.windDrift, w };
    console.log(`     ${name}: ${club} "${sw.title}" wind ${f1(w.kmh)} km/h, lands ${f2(drives[name].side)} m side / ${f2(drives[name].along)} m along vs the ring; plank "${plank}"`);
    return { page, mo };
  }
  await step('push', async () => {
    const { page } = await drive('still', 'hole=2&wind=0');
    const help = await G(page, () => document.getElementById('gf-help').innerText);
    check('plank', /aim off for the wind/.test(help) && /ring shows still air/.test(help), `golfer island help board has the wind line: "${(help.split('\n').find((l) => /wind/i.test(l)) || '').trim()}"`);
    const s0 = await G(page, SIGN);
    check('every', s0 && !s0.shown, `?wind=0 turns the wind off: no sign (shown ${s0 && s0.shown})`);
    await page.close();
    const aim = drives.still.aim;
    for (const rel of ['right', 'left', 'head', 'tail']) {
      const { page: p } = await drive(rel, `hole=2&wind=15@${degFor(aim, rel).toFixed(1)}`);
      if (rel === 'right') { await snap(p, 'g-result-crosswind'); }
      await p.close();
    }
    const d = drives, base = d.still;
    check('push', base.title === 'Perfect!' && Math.hypot(base.side, base.along) <= 2.5, `still air (?wind=0): the perfect drive ("${base.title}") lands ${f2(Math.hypot(base.side, base.along))} m from the ring's centre`);
    const sameRing = ['right', 'left', 'head', 'tail'].every((k) => Math.hypot(d[k].ideal.x - base.ideal.x, d[k].ideal.z - base.ideal.z) < 0.05);
    check('look', sameRing, `the landing ring ignores the wind: in every wind it sits where it does in still air (${['right', 'left', 'head', 'tail'].map((k) => f2(Math.hypot(d[k].ideal.x - base.ideal.x, d[k].ideal.z - base.ideal.z))).join(', ')} m)`);
    const perfect = Object.values(d).every((x) => x.title === 'Perfect!' && x.club === 'driver' && x.st === 'addressing');
    const sr = d.right.side - base.side, sl = d.left.side - base.side, ah = d.head.along - base.along, at = d.tail.along - base.along;
    check('push', perfect && sr >= 3 && sr <= 12 && sl <= -3 && sl >= -12,
      `real mouse, perfect drives on the 160 m hole at 15 km/h crosswind: wind to the right lands ${f2(sr)} m right of the still-air drive, wind to the left ${f2(-sl)} m left (want 3-12 m; titles ${Object.values(d).map((x) => x.title).join('/')})`);
    check('push', ah < -1 && at > 1, `real mouse: 15 km/h headwind lands ${f2(-ah)} m shorter, tailwind ${f2(at)} m longer than still air (first landing)`);
    check('plank', /wind pushed it \d+ m right/.test(d.right.plank) && /wind pushed it \d+ m left/.test(d.left.plank) && /wind/.test(d.head.plank) && !/wind/.test(base.plank),
      `result plank wind note: right "${d.right.plank}" · left "${d.left.plank}" · head "${d.head.plank}" · tail "${d.tail.plank}" · still air "${base.plank}" (no note)`);
    const nR = Number((/(\d+) m right/.exec(d.right.plank) || [])[1]);
    check('look', Math.abs(nR - sr) <= 2, `the note's metres match where the ball went: says ${nR} m right, the ball landed ${f2(sr)} m right of the still-air drive`);
  });

  // ---- sign, camera, shifts, new wind per hole, putts, fps (one page, fast shifts)
  await step('every', async () => {
    const { page, mo } = await openGolfer(ctx, VW, VH, 'hole=2&windEvery=4');
    await G(page, () => { const r = { dts: [], last: performance.now() }; window.__qa = r; const f = () => { const n = performance.now(); r.dts.push(n - r.last); r.last = n; if (r.dts.length > 4000) r.dts.shift(); requestAnimationFrame(f); }; requestAnimationFrame(f); });
    let s = await G(page, SIGN), w = await G(page, () => window.game.golfer.wind());
    await snap(page, 'g-sign');
    check('every', s.shown && s.kmh === Math.round(w.kmh) && w.kmh >= WIND.minKmh && w.kmh <= WIND.maxKmh && /Wind/i.test(s.text), `golfer island: the sign shows "${s.text}" (model: ${f2(w.kmh)} km/h toward ${f1(w.deg)}°)`);
    // a shift: "shifting…" shows, then the new value
    const t0 = Date.now(); let sh = null; const before = w;
    while (Date.now() - t0 < 9000) { const x = await G(page, SIGN); if (x.shifting) { sh = x; break; } await page.waitForTimeout(60); }
    if (sh) await snap(page, 'g-shifting');
    const ws = await G(page, () => window.game.golfer.windState);
    await page.waitForTimeout(3300);
    const after = await G(page, SIGN), wa = await G(page, () => window.game.golfer.wind());
    check('every', !!sh && /shifting/.test(sh.text) && !after.shifting && after.kmh === Math.round(ws.tk) && Math.abs(wa.kmh - ws.tk) < 0.01,
      `a shift on the sign: "${sh && sh.text}" while easing, then "${after.text}" (target ${f2(ws.tk)} km/h toward ${f1(ws.td)}°, from ${f2(before.kmh)} km/h / ${f1(before.deg)}°; change ${f2(Math.abs(ws.tk - ws.k))} km/h, ${f1(Math.abs(wrapDeg(ws.td - ws.d)))}°)`);
    // the arrow turns with the camera (real mouse), and points the way the wind goes on screen
    await page.keyboard.press('Escape'); await page.waitForTimeout(150); { const r = page.locator('#br-resume'); if (await r.isVisible()) await r.click(); }
    await mo.to(VW / 2, VH / 2); await page.mouse.click(VW / 2, VH / 2); await page.waitForTimeout(300);
    const turns = [];
    for (const dx of [0, 250, 250, 250, -900]) {
      await mo.by(dx, 0, 8, 12); await page.waitForTimeout(350);
      const a = await G(page, ARROW, 'golfer'), x = await G(page, SIGN), yaw = await G(page, () => window.game.golfer.cam.yaw);
      turns.push({ dx, rot: x.rot, exp: a.expDeg, scr: a.scrDeg, inView: a.inView, yaw });
    }
    await snap(page, 'g-sign-turned');
    const errExp = Math.max(...turns.map((t) => Math.abs(wrapDeg(t.rot - t.exp))));
    const errScr = Math.max(...turns.filter((t) => t.inView).map((t) => Math.abs(wrapDeg(t.rot - t.scr))));
    const spread = Math.max(...turns.map((t) => Math.abs(wrapDeg(t.rot - turns[0].rot))));
    check('sign', errExp < 3 && spread > 60, `the arrow turns with the camera (mouse turns, rotation ${turns.map((t) => f1(t.rot)).join(' / ')}°, span ${f1(spread)}°) and matches the wind seen from the camera's own matrix within ${f1(errExp)}°`);
    check('look', errScr < 50, `"does the arrow point where the wind goes on screen?": the arrow is within ${f1(errScr)}° of the wind direction projected on screen from the ball (perspective makes them differ a little)`);
    // N: a new hole has its own wind; R: a replay has a new wind too
    const st1 = await G(page, () => window.game.golfer.windState);
    await page.keyboard.press('n'); await page.waitForTimeout(1300);
    const st2 = await G(page, () => window.game.golfer.windState), s2 = await G(page, SIGN), hi = await G(page, () => window.game.golfer.holeIndex);
    check('every', JSON.stringify(st1) !== JSON.stringify(st2) && st2.on && s2.shown && st2.k >= WIND.minKmh && st2.k <= WIND.maxKmh, `next hole (N, hole index ${hi}): a fresh wind ${f1(st2.k)} km/h toward ${f1(st2.d)}° and the sign shows "${s2.text}"`);
    // putts are untouched: a putt on hole 1 in the wind
    await addressFresh(page); await page.keyboard.press('1'); await page.waitForTimeout(150);
    await swing(page, mo, { pull: 90, ms: 220, VH });
    await waitRest(page);
    const pu = await lastOf(page, 'impact'), pr = await lastOf(page, 'swingResult') || {}, pl = await G(page, () => window.game.golfer.swingResult);
    if (!pu || pu.club !== 'putter') info('push', `putt debug: state ${await G(page, () => window.game.golfer.state)}, club ${await G(page, () => window.game.golfer.club)}, strokes ${await G(page, () => window.game.golfer.strokes)}, last impact ${JSON.stringify(pu)}`);
    check('push', pu && pu.club === 'putter' && pu.wind === null && !pr.windDrift && !/wind/.test(pl), `golfer island putt in ${f1(st2.k)} km/h of wind: impact wind ${JSON.stringify(pu && pu.wind)}, drift ${JSON.stringify(pr && pr.windDrift)}, plank "${pl}" (no wind note)`);
    await page.waitForTimeout(500);
    const dts = await G(page, () => window.__qa.dts.slice(30));
    const avg = dts.reduce((a, b) => a + b, 0) / dts.length;
    check('old', 1000 / avg >= 55, `golfer island at 1280x720 with the wind sign and shifts every 4 s: average ${f1(1000 / avg)} fps over ${dts.length} frames`);
    await page.close();
  });
  // default URL: wind is on by default, hole 1
  await step('every', async () => {
    const { page } = await openGolfer(ctx, VW, VH, 'hole=1');
    const s = await G(page, SIGN), st = await G(page, () => window.game.golfer.windState);
    await page.keyboard.press('r'); await page.waitForTimeout(600);
    const st2 = await G(page, () => window.game.golfer.windState);
    check('every', s.shown && st.on && st.n - st.e0 >= 20000 && st.n - st.e0 <= 40000 && JSON.stringify(st) !== JSON.stringify(st2),
      `plain ?island=golfer&hole=1: wind on by default ("${s.text}", next shift in ${f1((st.n - st.e0) / 1000)} s); a replay (R) draws a new wind`);
    await page.close();
  });
  await ctx.close();
}

// =============================================================== Part S: the sign vs every other sign, several sizes
if (!has('--skip-signs')) {
  await step('sign', async () => {
    let total = 0; const bad = [], off = [];
    for (const [VW, VH] of [[1280, 720], [1600, 900], [1920, 1080], [2560, 1440]]) {
      const ctx = await browser.newContext({ viewport: { width: VW, height: VH } });
      const { page, mo } = await openGolfer(ctx, VW, VH, 'hole=2');
      const look = async (label) => {
        const s = await G(page, SIGN), o = await G(page, OTHERS), ls = await G(page, LANDSIGN), tr = await G(page, () => window.game.golfer.traceRect());
        total++;
        const hits = o.filter((e) => overlap(e.rect, s.rect)).map((e) => `${e.id} ${R4(e.rect)}`);
        if (overlap(ls, s.rect)) hits.push(`landing sign ${R4(ls)}`);
        if (overlap(tr, s.rect)) hits.push(`trace card ${R4(tr)}`);
        const on = s.shown && s.rect.left >= 0 && s.rect.top >= 0 && s.rect.right <= VW && s.rect.bottom <= VH;
        if (hits.length) bad.push(`${VW}x${VH} ${label}: sign ${R4(s.rect)} vs ${hits.join(', ')}`);
        if (!on) off.push(`${VW}x${VH} ${label}: ${s.shown ? R4(s.rect) : 'hidden'}`);
        return { s, ls, tr, o };
      };
      await look('walking');
      for (const [dname, turn] of [['straight', 0], ['left', -380], ['right', 380]]) {
        await addressFresh(page);
        for (const key of ['3', '2']) {
          await page.keyboard.press(key); await page.waitForTimeout(150);
          await mo.to(VW / 2, Math.round(VH * 0.12)); await mo.by(turn, 0, 8, 10); await page.waitForTimeout(150);
          for (const pull of [80, 240]) {
            await page.mouse.down(); await mo.by(0, pull, Math.ceil(pull / 20), 12); await page.waitForTimeout(220);
            const r = await look(`${dname} club ${key} pull ${pull}`);
            if (dname === 'straight' && pull === 240 && key === '3') { await snap(page, `sign-${VW}`); info('sign', `${VW}x${VH}: wind sign ${R4(r.s.rect)}, trace card ${R4(r.tr)}, landing sign ${R4(r.ls)}, other signs ${r.o.map((e) => e.id).join(',')}`); }
            await page.mouse.down({ button: 'right' }); await page.mouse.up({ button: 'right' }); await page.mouse.up(); await page.waitForTimeout(80);
            await mo.to(mo.x, Math.round(VH * 0.12));
          }
        }
        await page.keyboard.press('e'); await page.waitForTimeout(150);
      }
      // help board open while walking
      await page.keyboard.press('h'); await page.waitForTimeout(300); await look('help open'); if (VW === 1280) await snap(page, 'sign-help-1280'); await page.keyboard.press('h');
      await ctx.close();
    }
    check('sign', !bad.length && total >= 40, `golfer island: the wind sign never overlapped the trace card, the landing sign or any other visible sign in ${total} looks (1280x720, 1600x900, 1920x1080, 2560x1440; walking, addressing with driver and chipper, 3 aims, 2 pulls, help open)${bad.length ? ': ' + bad.slice(0, 5).join('; ') : ''}`);
    check('sign', !off.length, `the wind sign stayed fully on screen in all ${total} looks${off.length ? ': ' + off.slice(0, 5).join('; ') : ''}`);
  });
}

// =============================================================== Part M: ?island=play
if (!has('--skip-play')) {
  const VW = 1280, VH = 720;
  const tabs = [], bots = [];
  let obs = null;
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
  const srvT = (page) => P(page, () => window.game.play.net.serverTime());
  await step('mp', async () => {
    const A = await openLobby('A'), B = await openLobby('B'); tabs.push(A, B);
    await clickSel(A, '#pl-create');
    await until(A, () => window.game.party.state.party);
    const partyId = await P(A, () => window.game.party.state.partyId);
    await B.waitForTimeout(400);
    await clickSel(B, `.pl-join[data-id="${partyId}"]`);
    await until(B, () => window.game.party.state.party);
    for (let k = 0; k < 3; k++) { await clickSel(B, '#pl-ready'); if (await until(B, () => { const S = window.game.party.state; const me = S.party && S.party.members.find((m) => m.id === S.id); return me && me.ready; }, null, 3000)) break; }
    // an observer bot (snapshots = the server's truth) and 4 idle bots: 7 players (a late joiner makes 8 below)
    obs = createBot({ url: WS, name: 'WdObs', root: ROOT, play: false }); bots.push(obs);
    for (let i = 0; i < 4; i++) bots.push(createBot({ url: WS, name: `WdBot${i}`, root: ROOT, play: false }));
    await Promise.all(bots.map((b) => b.ready));
    for (const b of bots) { await b.joinParty(partyId); b.setReady(); }
    await until(A, () => { const b = document.getElementById('pl-start'); return b && !b.disabled; }, null, 8000);
    await A.waitForTimeout(800);
    await clickSel(A, '#pl-start');
    for (const p of tabs) {
      await p.waitForURL(/island=play/, { timeout: 20000 });
      await p.waitForFunction(() => window.game && window.game.play && window.game.play.me && window.game.play.flow && window.game.play.S.players.size >= 7 && window.game.play.golfer && window.game.play.windState, null, { timeout: 60000 });
    }
    await A.waitForTimeout(2000);
    for (const p of tabs) { await p.mouse.click(VW / 2, VH / 2); await p.waitForTimeout(300); }
    await G(A, () => { const r = { dts: [], last: performance.now() }; window.__qa = r; const f = () => { const n = performance.now(); r.dts.push(n - r.last); r.last = n; if (r.dts.length > 4000) r.dts.shift(); requestAnimationFrame(f); }; requestAnimationFrame(f); });

    // same wind on every tab and the server, at the same server time
    const [sa, sb] = await Promise.all([P(A, () => window.game.play.windState), P(B, () => window.game.play.windState)]);
    const sw = obs.snap.wind;
    const tNow = Date.now(), wa = windAt(sa, tNow), wb = windAt(sb, tNow), wsv = windAt(sw, tNow);
    const [ga, gb] = await Promise.all([P(A, SIGN), P(B, SIGN)]);
    check('mp', JSON.stringify(sa) === JSON.stringify(sw) && JSON.stringify(sb) === JSON.stringify(sw) && Math.abs(wa.kmh - wsv.kmh) < 1e-9 && Math.abs(wb.deg - wsv.deg) < 1e-9 && ga.kmh === gb.kmh,
      `play page: both tabs hold the server's wind state (${f1(sw.k)} km/h toward ${f1(sw.d)}°, next shift in ${f1((sw.n - tNow) / 1000)} s) and their signs say "${ga.text}" / "${gb.text}"`);
    // late joiner: a new bot joins mid-game and gets the wind in its welcome
    const late = createBot({ url: WS, name: 'WdLate', root: ROOT, play: false }); bots.push(late);
    await late.ready;
    const ok = await late.joinParty(partyId).then(() => late.waitFor((m) => m.t === 'g_welcome', 10000)).catch(() => null);
    const lw = late.welcome && late.welcome.wind;
    check('mp', !!lw && JSON.stringify(lw) === JSON.stringify(obs.snap.wind), `a late joiner (8th player) gets the current wind in g_welcome (${lw ? `${f1(lw.k)} km/h` : 'none'})`);
    await until(A, () => window.game.play.S.players.size >= 8, null, 8000); await A.waitForTimeout(1500);
    const ga8 = await P(A, SIGN);
    const mini = await P(A, () => document.getElementById('mp-mini').getBoundingClientRect().toJSON());
    const o = await P(A, OTHERS);
    const hits = o.filter((e) => overlap(e.rect, ga8.rect));
    await snap(A, 'mp-sign-8players');
    check('sign', ga8.shown && ga8.rect.top >= mini.bottom && ga8.rect.bottom <= VH && ga8.rect.right <= VW && !hits.length,
      `play page with ${await P(A, () => window.game.play.S.players.size)} players at 1280x720: the sign ${R4(ga8.rect)} sits under the mini scoreboard ${R4(mini)}, on screen, overlapping nothing${hits.length ? ': ' + hits.map((e) => e.id).join(',') : ''}`);
    const help = await P(A, () => [...document.querySelectorAll('.tr-help, [id*=help]')].map((e) => e.innerText).join(' '));
    check('plank', /aim off for the wind/.test(help), `the play page's help board has the wind line (${/aim off for the wind/.test(help)})`);
    // the arrow turns with the camera on the play page too
    const mo = mouseOf(A, VW, VH);
    const rots = [];
    for (const dx of [0, 300, 300]) { await mo.by(dx, 0, 8, 12); await A.waitForTimeout(350); const a = await P(A, ARROW, 'play'), s = await P(A, SIGN); rots.push({ rot: s.rot, exp: a.expDeg }); }
    check('sign', rots.every((r) => Math.abs(wrapDeg(r.rot - r.exp)) < 3) && Math.abs(wrapDeg(rots[2].rot - rots[0].rot)) > 40, `play page: the arrow turns with the camera (${rots.map((r) => `${f1(r.rot)}° vs ${f1(r.exp)}°`).join(', ')})`);
  });

  await step('mp', async () => {
    const [A, B] = tabs;
    const me = await P(A, () => window.game.play.me);
    // a shift reaches every tab at the same time: wait for the next shift, then watch both signs
    const n0 = obs.snap.wind.n;
    const waitMs = n0 - Date.now();
    info('mp', `waiting ${f1(waitMs / 1000)} s for the server's next wind shift`);
    // be at the ball, addressing with the driver, about 2 s before the shift
    await until(A, () => window.game.play.canAddress(), null, 5000);
    while (Date.now() < n0 - 2500) await sleep(100);
    const mo = mouseOf(A, VW, VH); await mo.to(VW / 2, VH / 2);
    const b0A = await P(A, () => window.game.play.myBall());
    await A.keyboard.press('e'); await A.waitForTimeout(400);
    await A.keyboard.press('2'); await A.waitForTimeout(200); // chipper: an air club that stays on the 95 m hole (a full driver flies off it)
    const club = await P(A, () => window.game.play.club);
    // swing: hold the backswing until ~0.25 s before the shift, then push (impact lands about at the shift)
    await swing(A, mo, { pull: 200, ms: 220, VH, beforePush: async () => { for (;;) { const t = await srvT(A); if (t >= n0 - 230) break; await A.waitForTimeout(5); } } });
    // both signs during the ease
    await A.waitForTimeout(400);
    const [ga, gb] = await Promise.all([P(A, SIGN), P(B, SIGN)]);
    await snap(B, 'mp-shifting-B');
    const shot = await P(A, () => { const l = window.game.play.S.log.filter((e) => e.type === 'myShot'); return l[l.length - 1] || null; });
    const sev = obs.events.filter((e) => e.type === 'shot' && e.id === me).pop();
    const dtShift = shot ? shot.wt - n0 : NaN;
    check('mp', shot && club === 'chipper' && Math.abs(dtShift) <= 300, `real-mouse chip on tab A hit ${f1(dtShift)} ms from the server's wind shift (impact wt ${shot && shot.wt}, shift at ${n0}); server took wt ${sev && sev.wt}`);
    check('every', ga.shifting && gb.shifting, `during the shift both tabs show the cue: A "${ga.text}", B "${gb.text}"`);
    await A.waitForTimeout(1200); await snap(A, 'mp-flight-A');
    await until(A, () => window.game.play.myBall().atRest, null, 30000);
    const srvRest = await obs.waitFor((m) => m.t === 'g_snap' && (() => { const b = m.balls.find((q) => q.id === me); return b && b.r && b.sh >= 1; })(), 30000).catch(() => null);
    await A.waitForTimeout(3500);
    const a = await P(A, (id) => window.game.play.balls()[id], me), b = await P(B, (id) => window.game.play.balls()[id], me);
    const srv = srvRest && srvRest.balls.find((q) => q.id === me);
    const lg = await P(A, () => ({ corr: window.game.play.S.corrections, relock: window.game.play.S.log.filter((e) => e.type === 'windRelock'), plank: window.game.play.swingResult, res: window.game.play.S.log.filter((e) => e.type === 'swingResult').pop() }));
    const dAB = Math.hypot(a.x - b.x, a.z - b.z), dAS = srv ? Math.hypot(a.x - srv.p[0], a.z - srv.p[2]) : 1e9, dBS = srv ? Math.hypot(b.x - srv.p[0], b.z - srv.p[2]) : 1e9;
    const flew = srv && sev ? Math.hypot(srv.p[0] - b0A.x, srv.p[2] - b0A.z) : 0;
    check('mp', srv && flew > 10 && dAB < 0.05 && dAS < 0.05 && dBS < 0.05,
      `the wind-pushed chip (flew ${f1(flew)} m, server wind ${sev && JSON.stringify(sev.wind)}) hit at the shift rests in the same place everywhere: server (${f2(srv && srv.p[0])},${f2(srv && srv.p[2])}), A-server ${(dAS * 100).toFixed(1)} cm, B-server ${(dBS * 100).toFixed(1)} cm, A-B ${(dAB * 100).toFixed(1)} cm`);
    const maxCorr = Math.max(0, ...lg.corr.map((c) => c.err));
    check('mp', maxCorr < 1.0, `the client's prediction vs the server for that shot: ${lg.corr.length} correction(s), biggest ${f2(maxCorr)} m; wind re-locks ${lg.relock.length}${lg.relock.length ? ` (mine ${JSON.stringify(lg.relock[0].mine)} vs server ${JSON.stringify(lg.relock[0].server)})` : ''}`);
    const pushed = sev && sev.wind && Math.hypot(sev.wind.x, sev.wind.z) > 0.2;
    info('plank', `play page plank after the drive: "${lg.plank}" (wind note "${lg.res && lg.res.windNote}")`);
    check('plank', !!lg.res && (!pushed || (lg.res.windNote && lg.res.sub.includes(lg.res.windNote))), `play page: the result plank carries the wind note when the wind moved the ball (plank text "${lg.res && lg.res.title} / ${lg.res && lg.res.sub}")`);
    // after the shift, the tabs agree again on the new wind
    const [sa2, sb2] = await Promise.all([P(A, () => window.game.play.windState), P(B, () => window.game.play.windState)]);
    check('every', sa2.e0 >= n0 && JSON.stringify(sa2) === JSON.stringify(sb2) && JSON.stringify(sa2) === JSON.stringify(obs.snap.wind), `after the shift both tabs hold the server's new wind (${f1(sa2.k)} -> ${f1(sa2.tk)} km/h, ${f1(sa2.d)}° -> ${f1(sa2.td)}°)`);
  });

  // a bot's shot at the next shift, over the real server: rest = the Node replay with the impact wind
  await step('mp', async () => {
    const c = bots[1];
    const me = c.me;
    const n0 = obs.snap.wind.n;
    info('mp', `bot shot: waiting ${f1((n0 - Date.now()) / 1000)} s for the next shift`);
    while (Date.now() < n0 - 2) await sleep(2);
    const b0 = c.snap.balls.find((b) => b.id === me), slot = c.welcome.players.find((p) => p.id === me).slot;
    const hole = holeForSlot(course[c.snap.hole], slot), cup = hole.cup;
    const dx = cup[0] - b0.p[0], dz = cup[1] - b0.p[2], l = Math.hypot(dx, dz), dir = { x: dx / l, z: dz / l };
    const stBefore = JSON.parse(JSON.stringify(obs.snap.wind));
    c.send({ t: 'g_shot', shotId: 1, dir, power: 0.6, club: 'driver', gx: b0.p[0], gz: b0.p[2], curve: 0, wt: Date.now() + 100 });
    const ev = await obs.waitFor((m) => m.t === 'g_event' && m.type === 'shot' && m.id === me, 5000).catch(() => null);
    const rest = await obs.waitFor((m) => m.t === 'g_snap' && (() => { const b = m.balls.find((q) => q.id === me); return b.sh === 1 && b.r; })(), 30000).catch(() => null);
    const srvW = rest && rest.wind;
    const srv = rest && rest.balls.find((b) => b.id === me);
    // replay: the server's own wind state for that hole (the latest snapshot holds the shift that began at n0) at ev.wt
    // the server's wind at ev.wt from the states it had around then (before / after the shift started)
    const cands = ev ? [stBefore, srvW].filter(Boolean).map((s) => windAccel(windAt(s, ev.wt))) : [];
    const evMatch = ev && ev.wind && cands.some((a) => Math.abs(ev.wind.x - a.x) < 0.01 && Math.abs(ev.wind.z - a.z) < 0.01);
    const rep = ev && runPath(hole, dir, 0.6, 'driver', 0, ev.wind);
    const d = srv && rep ? Math.hypot(srv.p[0] - rep.rest.x, srv.p[2] - rep.rest.z) : 1e9;
    const flewB = srv ? Math.hypot(srv.p[0] - b0.p[0], srv.p[2] - b0.p[2]) : 0;
    check('mp', ev && Math.abs(ev.wt - n0) <= 300 && evMatch && d < 0.01 && flewB > 30,
      `real server: a bot's drive (flew ${f1(flewB)} m) hit ${ev && ev.wt - n0} ms from a shift used the server's wind at impact (${evMatch}) and rests ${(d * 100).toFixed(2)} cm from the Node replay`);
  });

  await step('old', async () => {
    const [A] = tabs;
    const dts = await G(A, () => window.__qa.dts.slice(30));
    const avg = dts.reduce((a, b) => a + b, 0) / dts.length;
    check('old', 1000 / avg >= 55, `play page (8 players, 2 tabs) at 1280x720: average ${f1(1000 / avg)} fps over ${dts.length} frames`);
  });
  for (const p of tabs) await p.context().close();
  for (const b of bots) b.close();
}

// =============================================================== wrap up
if (needBrowser) {
  check('old', errors.length === 0, `no page errors or console errors across every page (${errors.length}${errors.length ? ': ' + errors.slice(0, 5).join(' | ') : ''})`);
  await browser.close();
}
if (has('--skip-old')) console.log("info earlier features' tests skipped (--skip-old): the hand-off runs them once");

const out = { at: new Date().toISOString(), items: Object.fromEntries(Object.entries(results).map(([k, v]) => [k, { item: ITEMS[k], ...v }])) };
fs.writeFileSync(path.join(SHOTS, 'qa-wd-results.json'), JSON.stringify(out, null, 2));
console.log('\n=== feature 12 QA summary ===');
for (const [k, v] of Object.entries(results)) console.log(`${v.pass ? 'PASS' : 'FAIL'}  ${k}: ${ITEMS[k]}`);
const bad = Object.values(results).filter((v) => !v.pass);
process.exit(bad.length ? 1 : 0);
