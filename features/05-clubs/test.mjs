// QA test for feature 05 (clubs). Owned by QA.
// Usage: node features/05-clubs/test.mjs <port> [--skip-old]   (server must be running: node server.js --port <port>)
//   Part A runs the shared club code (clubs.js on top of feature 02's terrain physics / feature 03's hole flow)
//     directly in Node: distances per club on flat ground, air, bounce and roll per surface and landing angle,
//     determinism, preview == real shot, and the wall / slope / water cases on the real range data.
//   Part B plays ?island=clubs in headless Chromium with REAL mouse and keyboard input only: keys 1/2/3/F/R,
//     the scroll wheel, and real pull-back drags from the ball. No place(), shoot(), select() or camera
//     writes: the page is only READ. A browser drive is replayed in Node with the same dir and power and must
//     land and stop in exactly the same spot.
//   Part C runs feature 03's QA test, which runs feature 02's, which runs feature 01's (--skip-old skips it).
//   Screenshots: playtest/shots/qa-c*.png. Results: playtest/shots/qa-clubs-results.json. Exit 1 on any failure.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createTerrainSim } from '../02-terrain-and-surfaces/terrain-physics.js';
import { createHoleFlow } from '../03-hole-flow/hole-flow.js';
import { CLUBS, createClubs, predictShot, suggestClub } from './clubs.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const SHOTS = path.join(ROOT, 'playtest/shots');
const port = process.argv[2] || 8702;
const SKIP_OLD = process.argv.includes('--skip-old');
const RANGE = JSON.parse(fs.readFileSync(path.join(HERE, 'range.json'), 'utf8'));
fs.mkdirSync(SHOTS, { recursive: true });

// ---------------------------------------------------------------- reporting
const results = {};
const ITEMS = {
  switch: '1/2/3 and scroll switch clubs; the current club is clearly shown',
  clubs: 'three clubs (decision 5): putter rolls up to ~30 m; chipper lobs high ~30-80 m; driver flies long and low ~150-180 m; full power = max; non-putters get air automatically',
  suggest: 'on stepping up, the game pre-selects the club that fits the distance to the hole; current club shown',
  preview: 'aim preview shows the expected landing area for air shots',
  bounce: 'ball bounces and rolls after landing, depending on surface and angle',
  determinism: 'air shots stay deterministic (same shot = same result)',
  old: 'features 01-03 tests still pass',
  edge: 'must also work if: an air shot hits a wall mid-flight, lands on a slope, or lands in water',
  grid: '(backlog, not a checklist item) air shots fired exactly along a terrain grid line land and roll like any other',
  reachStrict: '(backlog, not a checklist item) the suggested club reaches EVERY distance at full power, with no slack, from every lie',
};
const NOT_CHECKLIST = new Set(['grid', 'reachStrict']);
function check(key, ok, note) {
  const e = (results[key] ||= { pass: true, notes: [] });
  if (!ok) e.pass = false;
  e.notes.push(`${ok ? 'ok  ' : 'FAIL'} ${note}`);
  console.log(`  [${ok ? 'ok' : 'FAIL'}] (${key}) ${NOT_CHECKLIST.has(key) ? '(backlog #17/#18/#20) ' : ''}${note}`);
}
const f1 = (v) => (+v).toFixed(1), f2 = (v) => (+v).toFixed(2);

// ---------------------------------------------------------------- Node helpers
// flat strip along +x of one surface (optionally a different lie at the start, and a slope after x0)
function flatTerrain(surface, { lie = null, slope = 0, slopeFrom = 0, onGrid = false } = {}) {
  const nx = 600, nz = 20, sp = 1, ox = -10, oz = -10;
  const heights = [];
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) { const x = ox + i * sp; heights.push(x > slopeFrom ? (x - slopeFrom) * slope : 0); }
  let surfaces = '';
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const x = ox + (i + 0.5) * sp; surfaces += lie && Math.abs(x) < 3 ? 'b' : 'a'; }
  const legend = { a: surface }; if (lie) legend.b = lie;
  // the ball starts OFF the grid lines (z = 0.37): a shot exactly along a grid line is checked separately (see 'grid')
  return { size: [nx, nz], spacing: sp, origin: [ox, oz], legend, heights, surfaces, zones: [], pieces: [], start: [0, 0.05, onGrid ? 0 : 0.37], killY: -50 };
}
// one shot to rest on a sim/flow with the clubs layer; records carry, apex, bounces, landing
function runShot(shooter, club, dir, power, maxSteps = 120 * 90) {
  const sim = shooter.sim || shooter;
  const clubs = createClubs(shooter);
  const from = { ...sim.ball.position };
  let oob = null, oobAt = null; const off = sim.on('outOfBounds', (e) => { oob = e.cause; oobAt = e.at; });
  if (!clubs.shoot(dir, power, club)) { off(); return null; }
  const launch = { ...sim.ball.velocity };
  let apex = from.y, bounces = 0, landed = false, prevVy = sim.ball.velocity.y, steps = 0, hits = new Set(), nan = false;
  const trace = [];
  while (!sim.ball.atRest && steps < maxSteps && (!shooter.status || shooter.status === 'playing')) {
    clubs.step(); steps++;
    const p = sim.ball.position, v = sim.ball.velocity;
    if (!Number.isFinite(p.x + p.y + p.z)) nan = true;
    apex = Math.max(apex, p.y);
    if (clubs.landing) landed = true;
    if (landed && prevVy < -0.3 && v.y > 0.3) bounces++;
    prevVy = v.y;
    for (const h of sim.lastHits || []) hits.add(h);
    trace.push([p.x, p.y, p.z, v.x, v.y, v.z]);
    if (oob) break;
  }
  off();
  const p = sim.ball.position;
  const L = clubs.landing;
  return {
    from, rest: { ...p }, oobAt, atRest: sim.ball.atRest, oob, landing: L, apex: apex - from.y, bounces, steps, nan, hits: [...hits], launch,
    carry: L ? Math.hypot(L.x - from.x, L.z - from.z) : 0, total: Math.hypot(p.x - from.x, p.z - from.z),
    launchDeg: Math.atan2(launch.y, Math.hypot(launch.x, launch.z)) * 180 / Math.PI, trace, lastShot: clubs.lastShot,
  };
}
const flatShot = (surface, club, power, opts) => runShot(createTerrainSim(flatTerrain(surface, opts)), club, { x: 1, z: 0 }, power);

// =========================================================================================== PART A
console.log('\nPART A: shared club code in Node');
{
  // ---- clubs, distances
  check('clubs', CLUBS.length === 3 && CLUBS.map((c) => c.id).join() === 'putter,chipper,driver', `three clubs in key order: ${CLUBS.map((c) => `${c.key}=${c.id}`).join(', ')}`);
  const put = flatShot('green', 'putter', 1);
  check('clubs', put.total > 25 && put.total <= 33, `putter full power on green rolls ${f1(put.total)} m (want up to ~30)`);
  check('clubs', put.apex < 0.05 && !put.landing, `putter stays on the ground (apex ${put.apex.toFixed(3)} m, no landing)`);
  const putF = flatShot('fairway', 'putter', 1);
  check('clubs', putF.total < put.total, `putter on fairway rolls less (${f1(putF.total)} m)`);
  const chip = flatShot('fairway', 'chipper', 1);
  check('clubs', chip.total >= 72 && chip.total <= 86, `chipper full power: total ${f1(chip.total)} m, carry ${f1(chip.carry)} m (want ~80)`);
  check('clubs', chip.launchDeg > 40 && chip.apex > 15, `chipper lobs high: launch ${f1(chip.launchDeg)} deg, apex ${f1(chip.apex)} m`);
  const chipLow = [0.15, 0.25, 0.35].map((p) => flatShot('fairway', 'chipper', p));
  check('clubs', chipLow.some((r) => r.total >= 25 && r.total <= 35), `chipper covers ~30 m at low power: ${chipLow.map((r, i) => `${[15, 25, 35][i]}% ${f1(r.total)} m`).join(', ')}`);
  const drv = flatShot('fairway', 'driver', 1);
  check('clubs', drv.total >= 150 && drv.total <= 185, `driver full power: total ${f1(drv.total)} m, carry ${f1(drv.carry)} m (want ~150-180)`);
  check('clubs', drv.launchDeg < 25 && drv.apex < chip.apex && drv.carry > 120, `driver long and low: launch ${f1(drv.launchDeg)} deg, apex ${f1(drv.apex)} m (< chipper ${f1(chip.apex)}), carry ${f1(drv.carry)} m`);
  // full power = max distance: totals increase with power, peak at 100%
  for (const [club, surf] of [['putter', 'green'], ['chipper', 'fairway'], ['driver', 'fairway']]) {
    const pws = []; for (let p = 0.1; p <= 1.00001; p += 0.01) pws.push(+p.toFixed(2));
    const d = pws.map((p) => flatShot(surf, club, p).total);
    const mono = d.every((v, i) => i === 0 || v > d[i - 1]);
    check('clubs', mono && Math.max(...d) === d.at(-1), `${club}: distance rises with power in 1% steps (10-100%), full power is the max (${[0, 20, 40, 60, 80, 90].map((i) => `${pws[i] * 100}% ${d[i].toFixed(0)}`).join(', ')} m)`);
  }
  // non-putters get air automatically even at low power
  for (const club of ['chipper', 'driver']) {
    const r = flatShot('fairway', club, 0.1);
    check('clubs', r.apex > 0.5 && r.landing, `${club} at 10% power still leaves the ground (apex ${f2(r.apex)} m, lands at ${f1(r.carry)} m)`);
  }
  const halfD = flatShot('fairway', 'driver', 0.5), halfC = flatShot('fairway', 'chipper', 0.5);
  check('clubs', Math.abs(halfD.total / drv.total - 0.5) < 0.1 && Math.abs(halfC.total / chip.total - 0.5) < 0.1, `half power is about half distance: driver ${f1(halfD.total)} m, chipper ${f1(halfC.total)} m`);

  // ---- grid line: exactly along a heightfield grid line (the range's tee and cup are both on z = 0, and F aims there)
  {
    let outl = 0, side = 0, N = 0; const ex = [];
    for (const club of ['chipper', 'driver']) for (let p = 0.3; p <= 1.00001; p += 0.01) {
      N++;
      const r = flatShot('fairway', club, p, { onGrid: true });
      const roll = r.landing ? Math.hypot(r.rest.x - r.landing.x, r.rest.z - r.landing.z) : 0;
      const tooLong = r.oob || roll / r.carry > (club === 'chipper' ? 0.15 : 0.35);
      if (tooLong) { outl++; if (ex.length < 4) ex.push(`${club} ${Math.round(p * 100)}%: carry ${f1(r.carry)}, ${r.oob ? 'rolled off the side (' + r.oob + ')' : 'rolled ' + f1(roll) + ' m'}`); }
      if (r.oob || Math.abs(r.rest.z) > 0.5) side++;
    }
    check('grid', outl === 0 && side === 0, `straight shots along a grid line (z = 0, aim exactly +x): ${outl}/${N} roll far too long, ${side}/${N} veer sideways > 0.5 m (off the grid line: 0 and 0). e.g. ${ex.join('; ')}`);
  }

  // ---- bounce and roll by surface and angle
  const bySurf = {};
  for (const s of ['green', 'fairway', 'rough', 'sand']) bySurf[s] = flatShot(s, 'driver', 1, { lie: 'fairway' });
  const rolls = Object.fromEntries(Object.entries(bySurf).map(([s, r]) => [s, r.total - r.carry]));
  check('bounce', Object.values(bySurf).every((r) => Math.abs(r.carry - bySurf.fairway.carry) < 0.5), `same driver carry on every surface (${Object.values(bySurf).map((r) => f1(r.carry)).join(', ')} m): only the landing differs`);
  check('bounce', rolls.green > rolls.fairway && rolls.fairway > rolls.rough && rolls.rough > rolls.sand && rolls.sand >= 0,
    `roll after landing depends on surface: green ${f1(rolls.green)}, fairway ${f1(rolls.fairway)}, rough ${f1(rolls.rough)}, sand ${f1(rolls.sand)} m`);
  check('bounce', bySurf.fairway.bounces >= 1 && bySurf.green.bounces >= 1, `ball bounces after landing (fairway ${bySurf.fairway.bounces}, green ${bySurf.green.bounces}, rough ${bySurf.rough.bounces}, sand ${bySurf.sand.bounces} bounces)`);
  check('bounce', rolls.fairway > 5, `ball rolls on after landing on fairway (${f1(rolls.fairway)} m)`);
  // angle: steep chipper vs shallow driver, per metre of carry
  check('bounce', (chip.total - chip.carry) / chip.carry < (drv.total - drv.carry) / drv.carry,
    `steep landing rolls less: chipper roll ${f1(chip.total - chip.carry)} m on ${f1(chip.carry)} carry vs driver ${f1(drv.total - drv.carry)} on ${f1(drv.carry)}`);
  // slope: the same chip landing on an upslope vs a downslope vs flat (slope starts at 50 m)
  const up = flatShot('fairway', 'chipper', 1, { slope: 0.12, slopeFrom: 50 });
  const down = flatShot('fairway', 'chipper', 1, { slope: -0.12, slopeFrom: 50 });
  // ground speed kept on the first landing (the rest of the roll on an endless slope is just gravity)
  const kept = (r) => r.landing.keep;
  const speedAfter = (r) => { const i = r.trace.findIndex((t) => Math.abs(t[0] - r.landing.x) < 1e-9 && Math.abs(t[2] - r.landing.z) < 1e-9); const t = r.trace[i]; return t ? Math.hypot(t[3], t[5]) : NaN; };
  check('bounce', kept(down) > kept(chip) && kept(chip) > kept(up) && speedAfter(down) > speedAfter(chip) && speedAfter(chip) > speedAfter(up),
    `landing angle matters: the same chip keeps ${(kept(down) * 100).toFixed(1)}% of its ground speed on a 7 deg downslope (${f1(speedAfter(down))} m/s), ${(kept(chip) * 100).toFixed(1)}% flat (${f1(speedAfter(chip))}), ${(kept(up) * 100).toFixed(1)}% on an upslope (${f1(speedAfter(up))})`);

  // ---- determinism
  const shots = [['driver', 1, { x: 1, z: 0.02 }], ['chipper', 0.63, { x: 0.97, z: -0.2 }], ['driver', 0.71, { x: 1, z: 0.15 }], ['chipper', 0.3, { x: 1, z: 0.4 }], ['putter', 0.4, { x: 1, z: 0 }]];
  let same = 0, n = 0;
  const shared = createHoleFlow(RANGE);
  for (const [club, pw, dir] of shots) {
    const a = runShot(createHoleFlow(RANGE), club, dir, pw);
    const b = runShot(createHoleFlow(RANGE), club, dir, pw);
    shared.reset(); for (let k = 0; k < 7; k++) shared.step(); // a used flow, stepped, reset: state must not leak
    const c = runShot(shared, club, dir, pw);
    const eq = (r, q) => r.steps === q.steps && r.rest.x === q.rest.x && r.rest.y === q.rest.y && r.rest.z === q.rest.z && JSON.stringify(r.landing) === JSON.stringify(q.landing) && JSON.stringify(r.trace) === JSON.stringify(q.trace);
    n++; if (eq(a, b) && eq(a, c)) same++;
    else console.log('    mismatch', club, pw, a.rest, b.rest, c.rest);
  }
  check('determinism', same === n, `${same}/${n} range shots from the tee are bit-identical across 3 runs (fresh flows and a reused flow), every step of the path`);

  // ---- preview == real shot (landing), many shots on the range
  const pvSim = createTerrainSim({ ...RANGE.terrain, start: createHoleFlow(RANGE).start });
  let pvOk = 0, pvN = 0, worst = 0;
  const froms = [[0, 0], [90, 2], [125, -3], [160, 3]];
  for (const [fx, fz] of froms) for (const club of ['chipper', 'driver']) for (const pw of [0.2, 0.5, 0.85, 1]) for (const ang of [-0.25, 0, 0.2]) {
    const fl = createHoleFlow(RANGE);
    const pos = [fx, fl.sim.heightAt(fx, fz) + 0.05, fz];
    fl.place(pos);
    const start = [fl.sim.ball.position.x, fl.sim.ball.position.y, fl.sim.ball.position.z];
    const dir = { x: Math.cos(ang), z: Math.sin(ang) };
    const pr = predictShot(pvSim, start, dir, pw, CLUBS.find((c) => c.id === club), { stopAtLanding: true });
    const real = runShot(fl, club, dir, pw);
    pvN++;
    const L = real.landing || (real.oobAt ? { x: real.oobAt[0], z: real.oobAt[2] } : null);
    if (!real.landing && pr && pr.outOfBounds !== real.oob) { console.log('    oob cause differs', pr.outOfBounds, real.oob); continue; }
    if (pr && pr.landing && L) {
      const d = Math.hypot(pr.landing.x - L.x, pr.landing.z - L.z);
      worst = Math.max(worst, d);
      if (d < 0.5) pvOk++; else console.log('    preview miss', fx, fz, club, pw, ang, f2(d));
    }
  }
  check('preview', pvOk === pvN, `${pvOk}/${pvN} preview landings (4 spots x 2 air clubs x 4 powers x 3 aims) match the real shot (worst ${worst.toFixed(3)} m)`);

  // ---- suggest (pure)
  const cases = [[183, 'fairway', 0, 'driver'], [120, 'fairway', 0, 'driver'], [80, 'fairway', 0, 'chipper'], [40, 'rough', 0, 'chipper'], [18, 'fairway', 0, 'putter'], [3, 'rough', 0, 'putter'], [20, 'sand', 0, 'chipper'], [50, 'rough', 0, 'chipper'], [70, 'rough', 0, 'driver'], [45, 'sand', 0, 'chipper'], [55, 'sand', 0, 'driver'], [20, 'fairway', 4, 'chipper'], [8, 'green', 0, 'putter']];
  const bad = cases.filter(([d, s, r, want]) => suggestClub(d, s, r) !== want);
  check('suggest', bad.length === 0, `suggestClub fits the distance: ${cases.map(([d, s, r, w]) => `${d} m ${s}${r ? ` +${r} m` : ''} -> ${suggestClub(d, s, r)}`).join('; ')}`);
  // and each suggestion actually reaches: the suggested club at full power covers the distance on flat fairway
  // the suggested club must reach the distance at full power on flat ground of that surface
  const sug28 = suggestClub(28, 'fairway', 0), reach28 = flatShot('fairway', sug28, 1).total;
  check('suggest', reach28 >= 28, `28 m on flat fairway suggests the ${sug28}, which reaches ${f1(reach28)} m at full power (needs 28)`);
  const sug28g = suggestClub(28, 'green', 0), reach28g = flatShot('green', sug28g, 1).total;
  check('suggest', reach28g >= 28, `28 m on the green suggests the ${sug28g}, which reaches ${f1(reach28g)} m at full power`);
  const sug95 = suggestClub(95, 'fairway', 0), reach95 = flatShot('fairway', sug95, 1).total;
  const sug100 = suggestClub(100, 'fairway', 0), reach100 = flatShot('fairway', sug100, 1).total;
  check('suggest', reach95 >= 95 && reach100 >= 100, `95 m suggests the ${sug95} (reaches ${f1(reach95)} m), 100 m the ${sug100} (reaches ${f1(reach100)} m)`);
  // sweep: every distance 1-200 m in 0.5 m steps from each lie, on flat ground. A distance counts only if SOME club
  // reaches it at full power from there. "Fits" = the suggested club reaches it at full power, with 1.5 m slack
  // (checklist, for shots that land on fairway/rock/green); the no-slack version, and shots that land back in
  // rough or sand (shorter roll: suggestClub only knows the lie), are a backlog item.
  {
    const lies = [['fairway', null], ['rock', null], ['green', null], ['fairway', 'rough'], ['fairway', 'sand'], ['rough', null], ['sand', null]];
    const bad = [];
    for (const [ground, lie] of lies) {
      const from = lie || ground, reach = {};
      for (const c of ['putter', 'chipper', 'driver']) reach[c] = c === 'putter' && from === 'sand' ? 0 : flatShot(ground, c, 1, lie ? { lie } : {}).total;
      const best = Math.max(...Object.values(reach));
      const gaps = [], hard = [];
      for (let d = 1; d <= 200; d += 0.5) {
        if (d > best || (from === 'green' && d > 31.5)) continue; // a cup more than ~30 m away across one green is not a real hole
        const s = suggestClub(d, from, 0);
        if (reach[s] < d) gaps.push(`${d}(${s} ${f1(reach[s])})`);
        if (reach[s] + 1.5 < d) hard.push(`${d} m -> ${s} reaches ${f1(reach[s])}`);
      }
      const label = `${from}${lie ? ` onto ${ground}` : ''}`;
      // checklist: shots that land on fairway (the ground round a green). Landing back in rough or sand is the backlog item.
      if (hard.length && ground !== 'rough' && ground !== 'sand') bad.push(`${label}: ${hard.length} distances, e.g. ${hard.slice(0, 2).join(', ')}`);
      check('reachStrict', gaps.length === 0, `${label} (putter ${f1(reach.putter)}, chipper ${f1(reach.chipper)}, driver ${f1(reach.driver)} m): ${gaps.length ? `${gaps.length} distances the suggested club falls short of: ${gaps[0]} .. ${gaps.at(-1)}` : 'every distance reached'}`);
    }
    check('suggest', bad.length === 0, `sweep 1-200 m from 5 lies (fairway, rock, green, rough and sand onto fairway) on flat ground: the suggested club reaches every reachable distance at full power within 1.5 m${bad.length ? ': ' + bad.join('; ') : ''}`);
  }

  // ---- edge: wall mid-flight (the tall wall in the left rough, x=45 z=-17)
  {
    const fl = createHoleFlow(RANGE);
    const p = fl.sim.ball.position;
    const r = runShot(fl, 'driver', { x: 45 - p.x, z: -17 - p.z }, 0.5);
    const hitWall = r.hits.includes('wall');
    const maxX = Math.max(...r.trace.map((t) => t[0]));
    check('edge', hitWall && maxX < 45 && r.atRest && !r.nan, `air shot into the wall: hit=${hitWall}, never past x=${f1(maxX)} (< 44.25 face), came to rest at (${f1(r.rest.x)}, ${f1(r.rest.z)}), no NaN`);
    const hitInAir = r.trace.findIndex((t, i) => i > 0 && Math.sign(t[3]) !== Math.sign(r.trace[i - 1][3]) && t[1] > fl.sim.heightAt(t[0], t[2]) + 0.5);
    check('edge', hitInAir >= 0, `the wall was hit mid-flight (x velocity reversed ${hitInAir >= 0 ? f1(r.trace[hitInAir][1] - fl.sim.heightAt(r.trace[hitInAir][0], r.trace[hitInAir][2])) : '?'} m above the ground)`);
  }
  // ---- edge: landing on a slope (the plateau bank, from 160 m)
  {
    for (const pw of [0.1, 0.18]) {
    const fl = createHoleFlow(RANGE);
    fl.place([160, fl.sim.heightAt(160, 3) + 0.05, 3]);
    const p = fl.sim.ball.position;
    const r = runShot(fl, 'chipper', { x: 183 - p.x, z: 0 - p.z }, pw);
    const L = r.landing;
    const n = L && fl.sim.heightfield.normalAt(L.x, L.z);
    check('edge', L && n && n.y < 0.97 && r.atRest && !r.nan && L.keep < 0.6, `chip lands on the bank slope (normal y ${n ? f2(n.y) : '?'}, slope ${n ? f1(Math.acos(n.y) * 180 / Math.PI) : '?'} deg) on ${L && L.surface}, keeps ${L && (L.keep * 100).toFixed(0)}% ground speed, rests at (${f1(r.rest.x)}, ${f1(r.rest.y)}, ${f1(r.rest.z)})`);
    }
  }
  // ---- edge: landing in water (the pond near 132, 13)
  {
    const fl = createHoleFlow(RANGE);
    fl.place([125, fl.sim.heightAt(125, -3) + 0.05, -3]);
    const before = { ...fl.sim.ball.position };
    const s0 = fl.strokes;
    const r = runShot(fl, 'chipper', { x: 132 - before.x, z: 13 - before.z }, 0.24);
    for (let k = 0; k < 240; k++) fl.step();
    const back = Math.hypot(fl.sim.ball.position.x - before.x, fl.sim.ball.position.z - before.z);
    check('edge', r.oob === 'water' && back < 0.2 && fl.strokes === s0 + 2, `chip into the pond: out of bounds "${r.oob}", back to last spot (${f2(back)} m), strokes ${s0} -> ${fl.strokes} (shot +1, penalty +1)`);
  }
}

// =========================================================================================== PART B
console.log('\nPART B: ?island=clubs in headless Chromium, real mouse and keyboard');
const { chromium } = await import(path.join(ROOT, 'playtest/node_modules/playwright/index.mjs'));
const browser = await chromium.launch({ args: (process.env.GOLF_SWIFT ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--use-angle=metal', '--ignore-gpu-blocklist', '--enable-gpu']) });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`http://localhost:${port}/?island=clubs`);
  await page.waitForFunction(() => window.game && window.game.ready && window.game.clubs, null, { timeout: 60000 });
  await page.waitForTimeout(1200);
  const snap = (n) => page.screenshot({ path: path.join(SHOTS, `qa-c${n}.png`) });
  const R = () => page.evaluate(() => {
    const g = window.game.clubs, p = g.ball.position;
    const on = [...document.querySelectorAll('.cl-club.on')].map((e) => e.dataset.club);
    const sug = [...document.querySelectorAll('.cl-club.sugg')].map((e) => e.dataset.club);
    const onEl = document.querySelector('.cl-club.on');
    const cs = onEl && getComputedStyle(onEl);
    return { p: { x: p.x, y: p.y, z: p.z }, rest: g.ball.atRest, club: g.current(), sug: g.suggested(), hudOn: on, hudSug: sug, d: g.distanceToCup(), surf: g.surface(), strokes: g.flow.strokes, status: g.flow.status, cupY: g.flow.cup.y, border: cs && cs.borderColor, statusText: document.getElementById('cl-status').textContent };
  });
  const waitRest = () => page.waitForFunction(() => window.game.clubs.ball.atRest, null, { timeout: 90000 });
  const shownOk = (s, id) => s.club === id && s.hudOn.length === 1 && s.hudOn[0] === id;

  // ---- at the tee: suggested and pre-selected, and shown
  let s = await R();
  await snap('01-tee');
  check('suggest', s.sug === suggestClub(s.d, s.surf, s.cupY - s.p.y) && s.club === s.sug && s.hudSug.includes(s.sug), `at the tee (${f1(s.d)} m on ${s.surf}) the game pre-selects ${s.club}; HUD tags "${s.hudSug}" as suggested and highlights "${s.hudOn}"`);

  // ---- keys and scroll
  await page.mouse.move(900, 250);
  for (const [k, id] of [['1', 'putter'], ['2', 'chipper'], ['3', 'driver'], ['1', 'putter']]) {
    await page.keyboard.press(k); await page.waitForTimeout(400);
    s = await R();
    check('switch', shownOk(s, id) && s.statusText.startsWith(s.club === 'putter' ? 'Putter' : s.club === 'chipper' ? 'Chipper' : 'Driver'), `key ${k} -> ${s.club}; HUD highlights [${s.hudOn}] (border ${s.border}); status "${s.statusText}"`);
    if (k === '2') await snap('02-key2-chipper');
  }
  const wheelSeq = [];
  for (const dy of [100, 100, 100, -100, -100]) { await page.mouse.wheel(0, dy); await page.waitForTimeout(250); s = await R(); wheelSeq.push(`${dy > 0 ? 'down' : 'up'}->${s.club}${shownOk(s, s.club) ? '' : '(HUD!)'}`); }
  check('switch', wheelSeq.join() === 'down->chipper,down->driver,down->putter,up->driver,up->chipper', `scroll wheel cycles clubs with the HUD in step: ${wheelSeq.join(', ')}`);
  await snap('03-scroll');
  // a single small trackpad tick should not skip clubs
  await page.mouse.wheel(0, 10); await page.waitForTimeout(250);
  const afterTiny = (await R()).club;
  check('switch', afterTiny === 'chipper', `a tiny 10 px scroll does not jump clubs (still ${afterTiny})`);

  // ---- a real drive with the driver: preview while held, then compare
  async function drag(power, holdShot) {
    const b = await page.evaluate(() => window.game.clubs.ballScreen());
    const max = await page.evaluate(() => window.game.clubs.maxDragPx());
    const len = 16 + power * (max - 16) + (power >= 1 ? 20 : 0);
    await page.mouse.move(b.x, b.y); await page.mouse.down();
    for (let i = 1; i <= 14; i++) await page.mouse.move(b.x, b.y + len * i / 14);
    await page.waitForTimeout(250);
    const held = await page.evaluate(() => {
      const g = window.game.clubs, st = g.input.state, pv = g.preview();
      return { power: st.power, dir: { ...st.dir }, mode: st.mode, pv, side: document.getElementById('cl-side').style.opacity, label: document.getElementById('cl-label').textContent };
    });
    if (holdShot) await snap(holdShot);
    // record the flight from the page (read only)
    await page.evaluate(() => {
      const g = window.game.clubs; const rec = (window.__qa = { maxY: -1e9, start: null });
      const tick = () => { const p = g.ball.position; if (!rec.start) rec.start = p.y; rec.maxY = Math.max(rec.maxY, p.y); if (!rec.stop) requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
    });
    await page.mouse.up();
    return held;
  }
  await page.keyboard.press('3'); await page.keyboard.press('f'); await page.waitForTimeout(600);
  const before1 = await R();
  const h1 = await drag(1, '04-drive-aim');
  check('preview', h1.mode === 'aim' && h1.pv && h1.pv.landing && h1.pv.visible && h1.side === '1' && h1.pv.radius > 1,
    `while aiming the driver: landing ring visible=${h1.pv && h1.pv.visible} at (${h1.pv && f1(h1.pv.landing.x)}, ${h1.pv && f1(h1.pv.landing.z)}) radius ${h1.pv && f1(h1.pv.radius)} m, side view shown=${h1.side === '1'}, power label "${h1.label}"`);
  await page.waitForTimeout(1500); await snap('05-drive-flight');
  await waitRest(); await page.waitForTimeout(400);
  const land1 = await page.evaluate(() => { window.__qa.stop = true; return { landing: window.game.clubs.landing(), maxY: window.__qa.maxY, start: window.__qa.start, lastShot: window.game.clubs.clubs.lastShot }; });
  const after1 = await R();
  await snap('06-after-drive');
  const pvErr = land1.landing ? Math.hypot(land1.landing.x - h1.pv.landing.x, land1.landing.z - h1.pv.landing.z) : 99;
  check('preview', pvErr < 0.5, `the drive landed at (${land1.landing && f1(land1.landing.x)}, ${land1.landing && f1(land1.landing.z)}) on ${land1.landing && land1.landing.surface}, ${f2(pvErr)} m from the preview`);
  check('clubs', land1.maxY - land1.start > 5 && after1.p.x > 140, `real drive at ${Math.round(h1.power * 100)}% got air automatically (apex ${f1(land1.maxY - land1.start)} m) and went ${f1(after1.p.x - before1.p.x)} m, over the chasm at 99-112 m`);
  // Node replay of the same browser shot (same dir/power): same landing and rest, bit for bit
  {
    const fl = createHoleFlow(RANGE);
    const r = runShot(fl, 'driver', h1.dir, h1.power);
    const dRest = Math.hypot(r.rest.x - after1.p.x, r.rest.y - after1.p.y, r.rest.z - after1.p.z);
    check('determinism', dRest < 1e-9 && Math.hypot(r.landing.x - land1.landing.x, r.landing.z - land1.landing.z) < 1e-9,
      `the browser drive replayed in Node with the same aim and power stops in exactly the same spot (diff ${dRest.toExponential(1)} m): (${f2(r.rest.x)}, ${f2(r.rest.z)})`);
  }
  // after the ball stops: auto pick the club that fits
  const want1 = suggestClub(after1.d, after1.surf, after1.cupY - after1.p.y);
  check('suggest', after1.club === want1 && after1.sug === want1 && after1.hudSug.includes(want1) && shownOk(after1, want1),
    `ball stopped ${f1(after1.d)} m from the cup on ${after1.surf}: club switched from driver to suggested ${after1.club} (HUD highlights ${after1.hudOn}, tag ${after1.hudSug})`);

  // ---- second shot with the suggested club; preview again
  await page.keyboard.press('f'); await page.waitForTimeout(500);
  let h2 = null, after2 = after1;
  if (after1.club !== 'putter') {
    // choose power so the preview lands near the cup: try a few drag lengths, read the preview each time
    const pw = Math.min(1, Math.max(0.15, (after1.d / (after1.club === 'chipper' ? 80 : 180)) ** 2));
    h2 = await drag(pw, '07-second-aim');
    await waitRest(); await page.waitForTimeout(400);
    const l2 = await page.evaluate(() => window.game.clubs.landing());
    after2 = await R();
    await snap('08-after-second');
    const e2 = l2 && h2.pv && h2.pv.landing ? Math.hypot(l2.x - h2.pv.landing.x, l2.z - h2.pv.landing.z) : 99;
    check('preview', e2 < 0.5, `second shot (${after1.club} ${Math.round(h2.power * 100)}%): preview (${h2.pv && h2.pv.landing && f1(h2.pv.landing.x)}, ${h2.pv && h2.pv.landing && f1(h2.pv.landing.z)}) vs real landing (${l2 && f1(l2.x)}, ${l2 && f1(l2.z)}) on ${l2 && l2.surface}: ${f2(e2)} m apart`);
    const want2 = suggestClub(after2.d, after2.surf, after2.cupY - after2.p.y);
    check('suggest', after2.club === want2 && shownOk(after2, want2), `stopped ${f1(after2.d)} m from the cup on ${after2.surf} -> pre-selected ${after2.club}`);
  }
  // ---- putter: no air preview
  await page.keyboard.press('1'); await page.keyboard.press('f'); await page.waitForTimeout(400);
  {
    const b = await page.evaluate(() => window.game.clubs.ballScreen());
    await page.mouse.move(b.x, b.y); await page.mouse.down();
    for (let i = 1; i <= 8; i++) await page.mouse.move(b.x, b.y + 60 * i / 8);
    await page.waitForTimeout(200);
    const pv = await page.evaluate(() => ({ pv: window.game.clubs.preview(), side: document.getElementById('cl-side').style.opacity }));
    await snap('09-putt-aim');
    await page.keyboard.press('Escape'); await page.mouse.up();
    check('preview', !pv.pv && pv.side === '0', `the putter (rolls) shows no air landing marker or side view`);
  }

  // ---- determinism in the browser: R, same drive twice from the tee with identical real input
  const rests = [];
  for (let k = 0; k < 2; k++) {
    await page.keyboard.press('r'); await page.waitForTimeout(500);
    await page.keyboard.press('3'); await page.keyboard.press('f'); await page.waitForTimeout(800);
    const h = await drag(0.8);
    await waitRest(); await page.waitForTimeout(300);
    const st = await R();
    rests.push({ dir: h.dir, power: h.power, p: st.p, landing: await page.evaluate(() => window.game.clubs.landing()) });
  }
  const sameIn = rests[0].power === rests[1].power && rests[0].dir.x === rests[1].dir.x && rests[0].dir.z === rests[1].dir.z;
  const sameOut = rests[0].p.x === rests[1].p.x && rests[0].p.y === rests[1].p.y && rests[0].p.z === rests[1].p.z;
  check('determinism', !sameIn || sameOut, `two identical 80% drives from the tee in the browser (same input: ${sameIn}) stop at (${f2(rests[0].p.x)}, ${f2(rests[0].p.z)}) and (${f2(rests[1].p.x)}, ${f2(rests[1].p.z)}): identical=${sameOut}`);
  check('determinism', sameIn, `the same real drag gives the same aim and power (${rests.map((r) => `${r.power.toFixed(4)}@${r.dir.x.toFixed(4)},${r.dir.z.toFixed(4)}`).join(' vs ')})`);

  // ---- the water case with real input: from the 90 m practice spot (T), aim with the camera into the chasm? use the pond
  // T cycles practice spots (real key). Spot 2 = 125 m past the chasm. Orbit the camera with a real drag to aim right.
  await page.keyboard.press('r'); await page.waitForTimeout(300);
  await page.keyboard.press('t'); await page.waitForTimeout(300); await page.keyboard.press('t'); await page.waitForTimeout(600);
  s = await R();
  const s0 = s.strokes, spotPos = s.p;
  await page.keyboard.press('2');
  // orbit with a real drag on empty sky/ground until the aim points at the pond centre (132, 13)
  const wantYaw = Math.atan2(-(132 - spotPos.x), -(13 - spotPos.z));
  for (let k = 0; k < 6; k++) {
    const yaw = await page.evaluate(() => window.game.clubs.rig.yaw);
    let dy = wantYaw - yaw; while (dy > Math.PI) dy -= 2 * Math.PI; while (dy < -Math.PI) dy += 2 * Math.PI;
    if (Math.abs(dy) < 0.01) break;
    const px = -dy / 0.006;
    await page.mouse.move(640, 150); await page.mouse.down();
    for (let i = 1; i <= 10; i++) await page.mouse.move(640 + px * i / 10, 150);
    await page.mouse.up(); await page.waitForTimeout(400);
  }
  const hw = await drag(0.24, '10-pond-aim');
  await page.waitForTimeout(300);
  let saw = null;
  for (let k = 0; k < 40 && !saw; k++) { await page.waitForTimeout(150); saw = await page.evaluate(() => { const t = document.getElementById('cl-toast'); return t.style.opacity === '1' ? t.textContent : null; }); }
  await snap('11-pond-toast');
  await waitRest(); await page.waitForTimeout(400);
  s = await R();
  const back = Math.hypot(s.p.x - spotPos.x, s.p.z - spotPos.z);
  check('edge', hw.pv && hw.pv.landing && hw.pv.landing.surface === 'water' && /water/i.test(saw || '') && back < 0.2 && s.strokes === s0 + 2,
    `real chip into the pond: preview said "${hw.pv && hw.pv.landing && hw.pv.landing.surface}", toast "${saw}", back at the spot (${f2(back)} m), strokes ${s0} -> ${s.strokes}`);

  check('switch', errors.length === 0, `no page errors (${errors.length}${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''})`);
} finally {
  await browser.close();
}

// =========================================================================================== PART C
if (!SKIP_OLD) {
  console.log('\nPART C: features 01-03 QA tests (feature 03 runs 02, which runs 01)');
  const run = spawnSync(process.execPath, [path.join(ROOT, 'features/03-hole-flow/test.mjs'), String(port)], { encoding: 'utf8', timeout: 2400000 });
  const out = (run.stdout || '') + (run.stderr || '');
  fs.writeFileSync(path.join(SHOTS, 'qa-clubs-old-tests.log'), out);
  const summary = out.slice(out.lastIndexOf('SUMMARY')).split('\n').filter((l) => /^(PASS|FAIL)\b/.test(l));
  const nested = (out.match(/^(PASS|FAIL)\b.*$/gm) || []);
  check('old', run.status === 0 && summary.length > 0 && !summary.some((l) => l.startsWith('FAIL')), `feature 03 test exit ${run.status}; its summary: ${summary.length} items, ${summary.filter((l) => l.startsWith('FAIL')).length} fail`);
  check('old', !nested.some((l) => l.startsWith('FAIL')), `all nested 01/02/03 summary lines pass (${nested.length} lines; log playtest/shots/qa-clubs-old-tests.log)`);
}

// ---------------------------------------------------------------- summary
console.log('\nSUMMARY');
let fail = 0;
for (const [k, label] of Object.entries(ITEMS)) {
  const r = results[k];
  if (!r) { console.log(`SKIP  ${label}`); continue; }
  if (!r.pass && !NOT_CHECKLIST.has(k)) fail++;
  console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${label}`);
}
fs.writeFileSync(path.join(SHOTS, 'qa-clubs-results.json'), JSON.stringify({ items: ITEMS, results }, null, 2));
process.exit(fail ? 1 : 0);
