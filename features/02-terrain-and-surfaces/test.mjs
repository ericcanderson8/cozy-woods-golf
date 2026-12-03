// QA test for feature 02 (terrain and surfaces). Owned by QA.
// Usage: node features/02-terrain-and-surfaces/test.mjs <port>   (server must be running: node server.js --port <port>)
//   Part A runs the shared terrain physics directly in Node (no browser), on the real island data and on
//   small landscapes this test writes itself as plain data.
//   Part B drives ?island=terrain in headless Chromium with REAL mouse and keyboard input only
//   (no place(), no shoot(), no camera writes: the page is only READ). Shots are chosen by replaying the
//   same physics in Node, then made with real drags. Part B also swaps in a different landscape FILE
//   (network-level, the page code is untouched) to prove a new landscape is just new data.
//   Part C runs feature 01's QA test.
//   Screenshots: playtest/shots/qa-t*.png. Results: playtest/shots/qa-terrain-results.json. Exit 1 on any failure.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createTerrainSim, SURFACES, FIXED_DT, BALL_RADIUS, TERRAIN_TUNING } from './terrain-physics.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const SHOTS = path.join(ROOT, 'playtest/shots');
const port = process.argv[2] || 8502;
const SKIP_F01 = process.argv.includes('--skip-f01');
const r = BALL_RADIUS;
const ISLAND = JSON.parse(fs.readFileSync(path.join(HERE, 'terrain-island.json'), 'utf8'));
const G_SLOPE = TERRAIN_TUNING.gravity * TERRAIN_TUNING.slopeFactor;
const MAXV = TERRAIN_TUNING.maxSpeed;

// ---------------------------------------------------------------- reporting
const results = {};
const ITEMS = {
  hills: 'ball rolls down hills, slows going up, and settles at the bottom of a valley',
  slopes: 'ball stops on gentle slopes but keeps rolling on steep ones (no sticking)',
  surfaces: 'each surface visibly changes rolling and bounce as in the table; the surface under the ball is shown on screen',
  power: 'hitting from rough and sand loses power as in the table',
  tunnel: 'ball never falls through the terrain, even landing at max speed on a slope',
  oob: 'water and chasm trigger out of bounds and return the ball to its last spot',
  data: 'terrain and surfaces are pure data (a new landscape = a new data file)',
  determ: 'stays deterministic (same shot = same result) and runs in Node',
  fps: '60 fps with the full test landscape',
  f01: 'feature 01 tests still pass',
};
function check(key, ok, note) {
  const e = (results[key] ||= { pass: true, notes: [] });
  if (!ok) e.pass = false;
  e.notes.push(`${ok ? 'ok  ' : 'FAIL'} ${note}`);
  console.log(`  [${ok ? 'ok' : 'FAIL'}] (${key}) ${note}`);
}
const f1 = (v) => v.toFixed(1), f2 = (v) => v.toFixed(2), f3 = (v) => v.toFixed(3);
const hyp = (x, y, z = 0) => Math.sqrt(x * x + y * y + z * z);
const deg = (rad) => (rad * 180) / Math.PI;
const P = (p) => `(${f1(p.x)}, ${f2(p.y)}, ${f1(p.z)})`;
let seed = 12345;
const rand = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };

// slope acceleration along the terrain under (x,z): from the triangle the point is on
function triNormal(hf, x, z) {
  const c = hf.cellOf(x, z); if (!c) return null;
  const [i, j, fx, fz] = c, s = hf.s;
  const h00 = hf.hv(i, j), h10 = hf.hv(i + 1, j), h01 = hf.hv(i, j + 1), h11 = hf.hv(i + 1, j + 1);
  let dhx, dhz;
  if (fx >= fz) { dhx = (h10 - h00) / s; dhz = (h11 - h10) / s; } else { dhx = (h11 - h01) / s; dhz = (h01 - h00) / s; }
  const l = hyp(dhx, 1, dhz);
  return { x: -dhx / l, y: 1 / l, z: -dhz / l };
}
const slopeAccOf = (n) => G_SLOPE * Math.sqrt(Math.max(0, 1 - n.y * n.y));

// ---------------------------------------------------------------- small landscapes written as data
// flat lanes, one surface each (x along the lane), plus a rising lane, a bowl valley, a pond and a chasm
function makeLandscape({ nx, nz, sp = 0.5, x0, z0, height, surface, zones = [], pieces = [], start, name }) {
  const heights = [];
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) heights.push(Math.round(height(x0 + i * sp, z0 + j * sp) * 1000) / 1000);
  let surfaces = '';
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) surfaces += surface(x0 + (i + 0.5) * sp, z0 + (j + 0.5) * sp);
  const sy = height(start[0], start[1]) + r;
  return { name, size: [nx, nz], spacing: sp, origin: [x0, z0], legend: { G: 'green', F: 'fairway', R: 'rough', S: 'sand', W: 'water', C: 'chasm', K: 'rock' },
    heights, surfaces, zones, pieces, start: [start[0], +sy.toFixed(4), start[1]], killY: -20, markers: { every: 10, zeroX: start[0], rows: [z0 + 2, z0 + nz * sp - 2] } };
}
// lanes along x (x -40..40); z bands: green -20..-10, fairway -10..0, rough 0..10, sand 10..20
const LANES = makeLandscape({
  name: 'qa-lanes', nx: 160, nz: 80, x0: -40, z0: -20,
  height: () => 0,
  surface: (x, z) => (z < -10 ? 'G' : z < 0 ? 'F' : z < 10 ? 'R' : 'S'),
  start: [-35, -15],
});
const laneZ = { green: -15, fairway: -5, rough: 5, sand: 15 };
// narrow bands for a mid-roll crossing: green, fairway, rough (3 m), sand
const CROSS = makeLandscape({ name: 'qa-cross', nx: 80, nz: 60, x0: -20, z0: -15, height: () => 0,
  surface: (x, z) => (z < -9 ? 'G' : z < -6 ? 'F' : z < -4.5 ? 'R' : 'S'), start: [-15, -12] });
// a 6 degree incline rising along +x on fairway (x -40..40), z -10..10
const INCLINE = makeLandscape({ name: 'qa-incline', nx: 160, nz: 40, x0: -40, z0: -10, height: (x) => x * Math.tan((6 * Math.PI) / 180), surface: () => 'F', start: [0, 0] });
// a valley running along x: h = 3 * (z/10)^2, fairway
const VALLEY = makeLandscape({ name: 'qa-valley', nx: 80, nz: 80, x0: -20, z0: -20, height: (x, z) => 3 * (z / 10) ** 2, surface: () => 'F', start: [0, 0] });
// a mixed test landscape for the browser: green lane with a pond, a chasm, a sand trap and a rock box
const MIXED = makeLandscape({
  name: 'qa-mixed', nx: 120, nz: 60, x0: -30, z0: -15,
  height: (x, z) => (x > 12 && x < 16 ? -6 : 0) + (Math.hypot(x + 12, z - 8) < 3 ? -0.6 : 0) + (z < -6 ? 0.4 * Math.sin(x * 0.4) : 0),
  surface: (x, z) => (x > 11.5 && x < 16.5 ? 'C' : Math.hypot(x + 12, z - 8) < 3 ? 'W' : Math.abs(z) < 4 ? 'G' : z > 9 ? 'S' : 'R'),
  zones: [
    { id: 'qa-pond', type: 'water', y: -0.2, poly: [[-15, 5], [-9, 5], [-9, 11], [-15, 11]] },
    { id: 'qa-chasm', type: 'chasm', y: -1, poly: [[11.5, -15], [16.5, -15], [16.5, 15], [11.5, 15]] },
  ],
  pieces: [{ id: 'qa-rock', kind: 'rock', surface: 'rock', pos: [25, 1, -8], size: [2, 2, 2], yaw: 30 }],
  start: [0, 0],
});

// run a sim step by step; returns a trace with invariants
function runTrace(sim, maxSteps = 120 * 60) {
  const tr = { frames: [], events: [], minGap: Infinity, steps: 0 };
  const hf = sim.heightfield;
  while (!sim.ball.atRest && tr.steps < maxSteps) {
    sim.step(); tr.steps++;
    const p = sim.ball.position, v = sim.ball.velocity;
    for (const e of sim.events) tr.events.push(e);
    const h = hf.heightAt(p.x, p.z);
    if (h !== null) tr.minGap = Math.min(tr.minGap, p.y - h);
    tr.frames.push({ x: p.x, y: p.y, z: p.z, s: hyp(v.x, v.y, v.z), vy: v.y, g: sim.grounded, surf: sim.surface });
  }
  tr.rest = sim.ball.atRest;
  return tr;
}

// ================================================================= PART A: physics in Node
console.log('\nPART A: shared terrain physics in Node');

// --- node: no browser code
{
  const strip = (f) => fs.readFileSync(f, 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  const banned = ['window', 'document', 'navigator', 'requestAnimationFrame', 'performance', 'process', 'require', 'globalThis', 'Date', 'Math.random', 'three', 'fetch'];
  // terrain-physics.js plus the pure tree colliders it uses (poc/oak): both are scanned, and those are its only imports
  const src = strip(path.join(HERE, 'terrain-physics.js')) + '\n' + strip(path.join(HERE, 'tree-colliders.js')).replace(/^\s*export\s/mg, '');
  const found = banned.filter((w) => new RegExp(`\\b${w.replace('.', '\\.')}\\b`).test(src));
  const imports = [...strip(path.join(HERE, 'terrain-physics.js')).matchAll(/^\s*import\s[\s\S]*?from\s+['"]([^'"]+)['"]/mg)].map((m) => m[1]);
  const treeImports = [...strip(path.join(HERE, 'tree-colliders.js')).matchAll(/^\s*import\s[\s\S]*?from\s+['"]([^'"]+)['"]/mg)].map((m) => m[1]);
  check('determ', found.length === 0 && imports.join() === '../01-ball-and-putt/physics.js,./tree-colliders.js' && treeImports.length === 0,
    `terrain-physics.js + tree-colliders.js have no browser/Node/clock/random APIs (found: ${found.join(',') || 'none'}); imports are ${imports.join(', ')} (feature 01's pure physics + the pure tree colliders, which import nothing)`);
  check('determ', typeof window === 'undefined', 'this test imports and runs terrain-physics.js in plain Node (no window/document)');
}

// --- hills: down, up, valley
{
  console.log(' hills and valleys');
  // 1) placed at rest on the steep north hill side: rolls downhill on its own
  const sim = createTerrainSim(ISLAND);
  const hf = sim.heightfield;
  const spots = [[-35, -14], [-25, -13], [-40, -16], [-15, 17], [-20, 17], [-45, 18]];
  const rows = [];
  for (const [x, z] of spots) {
    const s = createTerrainSim(ISLAND);
    s.place([x, s.heightAt(x, z) + r, z]);
    const y0 = s.ball.position.y, moving = !s.ball.atRest;
    const tr = runTrace(s);
    const ys = tr.frames.map((f) => f.y);
    const end = s.ball.position;
    // bottom of the valley: the lowest ground across z (between the hills) at the x where it stopped
    let minH = Infinity; for (let zz = -14; zz <= 14; zz += 0.25) minH = Math.min(minH, s.heightAt(end.x, zz));
    rows.push({ x, z, y0, moving, drop: y0 - end.y, end: { ...end }, aboveFloor: end.y - r - minH, rest: tr.rest, steps: tr.steps, maxUp: Math.max(...ys) - y0 });
  }
  const ok1 = rows.every((q) => q.moving && q.drop > 1 && q.rest && q.aboveFloor < 0.45 && q.maxUp < 0.05);
  check('hills', ok1, `ball let go on 6 hill sides (3 on the steep north hill, 3 on the gentler south hill) rolls down on its own and stops near the valley floor: ${rows.map((q) => `(${q.x},${q.z}) drops ${f1(q.drop)} m to ${P(q.end)}, ${f2(q.aboveFloor)} m above the lowest ground at that x, ${f1(q.steps / 120)} s`).join('; ')}`);

  // 2) uphill vs flat vs downhill on a clean 6 degree incline (same shot)
  const go = (dirx) => { const s = createTerrainSim(INCLINE); s.shoot([dirx, 0], 0.6); const tr = runTrace(s); return { s, tr }; };
  const up = go(1), down = go(-1);
  const flat = (() => { const s = createTerrainSim(LANES); s.place([-35, r, laneZ.fairway]); s.shoot([1, 0], 0.6); const tr = runTrace(s); return { s, tr }; })();
  // speed while climbing, first 1 s
  const dec = (tr) => (tr.frames[0].s - tr.frames[60].s) / 0.5; // m/s^2 over the first half second
  const upFrames = up.tr.frames;
  let climbMono = true; let peakI = 0;
  for (let i = 1; i < upFrames.length; i++) { if (upFrames[i].y > upFrames[i - 1].y) { if (upFrames[i].s > upFrames[i - 1].s + 1e-9) climbMono = false; peakI = i; } }
  const backDown = up.s.ball.position.x < upFrames[peakI].x - 0.5; // 6 degrees is steeper than fairway friction can hold: rolls back
  check('hills', dec(up.tr) > dec(flat.tr) + 0.5 && dec(down.tr) < dec(flat.tr) - 0.5 && climbMono && backDown,
    `same 60% shot on fairway: slows at ${f2(dec(up.tr))} m/s^2 going up a 6deg slope vs ${f2(dec(flat.tr))} on flat vs ${f2(dec(down.tr))} going down; speed falls every step while climbing (peak ${f2(upFrames[peakI].x)} m up the slope)${backDown ? `, then rolls back down to x=${f1(up.s.ball.position.x)}` : ''}`);
  // on the real island: shoot up the ramp to the plateau
  const s3 = createTerrainSim(ISLAND); s3.place([38, s3.heightAt(38, 23) + r, 23]); runTrace(s3);
  s3.shoot([0.5, -1], 1);
  const tr3 = runTrace(s3);
  let iPeak = 0; tr3.frames.forEach((f, i) => { if (f.y > tr3.frames[iPeak].y) iPeak = i; });
  const sp0 = tr3.frames[0].s, spPeak = tr3.frames[iPeak].s;
  let mono3 = true; for (let i = 1; i <= iPeak; i++) if (tr3.frames[i].s > tr3.frames[i - 1].s + 0.02) mono3 = false;
  check('hills', spPeak < 0.6 * sp0 && mono3 && tr3.frames[iPeak].y - tr3.frames[0].y > 0.4,
    `real island, full shot up the ramp to the plateau: ${f2(sp0)} m/s -> ${f2(spPeak)} m/s at its highest point (climbed ${f2(tr3.frames[iPeak].y - tr3.frames[0].y)} m, never sped up on the way), stops at ${P(s3.ball.position)}`);

  // 3) settles at the bottom of a clean valley (data file VALLEY), from both sides and with a sideways push
  const vrows = [];
  for (const [z, push] of [[-8, 0], [8, 0], [-5, 0.4], [6.5, 0.8]]) {
    const s = createTerrainSim(VALLEY);
    s.place([0, s.heightAt(0, z) + r, z]);
    if (push) { while (!s.ball.atRest) s.step(); s.shoot([0.3, -Math.sign(z)], push); }
    const tr = runTrace(s);
    let crossings = 0; for (let i = 1; i < tr.frames.length; i++) if (Math.sign(tr.frames[i].z) !== Math.sign(tr.frames[i - 1].z)) crossings++;
    vrows.push({ z, push, endZ: s.ball.position.z, crossings, rest: tr.rest, t: tr.steps / 120 });
  }
  // fairway friction can hold the ball where the slope is gentle: |z| <= friction * 100 / (6 * g * 5/7)
  const holdZ = SURFACES.fairway.rollFriction * 100 / (6 * G_SLOPE);
  check('hills', vrows.every((q) => q.rest && Math.abs(q.endZ) <= holdZ + 0.05 && (q.push || q.crossings >= 1)),
    `valley data file (3 m deep): balls from both sides swing across the bottom (${vrows.map((q) => q.crossings).join('/')} crossings) and settle at |z| = ${vrows.map((q) => f2(Math.abs(q.endZ))).join(', ')} m from the bottom line (fairway friction can hold up to ${f2(holdZ)} m), within ${f1(Math.max(...vrows.map((q) => q.t)))} s`);
  // the pot bunker is a bowl: balls dropped on its rim settle in its bottom
  const POT = { x: -12, z: 1.5 };
  const prow = [];
  for (let a = 0; a < 6; a++) {
    const s = createTerrainSim(ISLAND);
    const x = POT.x + Math.cos(a) * 1.6, z = POT.z + Math.sin(a) * 1.6;
    s.place([x, s.heightAt(x, z) + r, z]);
    runTrace(s);
    prow.push(hyp(s.ball.position.x - POT.x, s.ball.position.z - POT.z));
  }
  console.log(`  [info] ball let go 1.6 m from the pot bunker centre (sand) ends ${prow.map(f2).join(', ')} m from the centre (its slope there is close to what sand can hold)`);
}

// --- slopes: gentle stops, steep rolls, no sticking (survey of the whole island)
{
  console.log(' slopes survey (whole island, 0.75 m grid)');
  const hf = createTerrainSim(ISLAND).heightfield;
  // A ball at rest is "held" if its surface can hold that slope, or if it is wedged in a crease
  // (two faces hold it): checked by letting it run on, ignoring the rest rule, for 2 s.
  // "Sticking" = resting on ground 25%+ steeper than its grip while it would in fact roll away.
  function restKind(s) {
    // slope of the terrain face under the ball's centre (the sim's own averaged contact normal is NOT used:
    // at a grid vertex it averages in edge/vertex contacts and reads flatter than the ground really is)
    const n2 = triNormal(hf, s.ball.position.x, s.ball.position.z) || s.groundNormal;
    const fr2 = s.surfaceSettings ? s.surfaceSettings.rollFriction : 0;
    const ratio = slopeAccOf(n2) / fr2;
    if (ratio <= 1.02) return { kind: 'held', ratio };
    const p0 = { ...s.ball.position };
    for (let i = 0; i < 240; i++) { s.ball.atRest = false; s.step(); if (s.events.length) break; }
    const d = hyp(s.ball.position.x - p0.x, s.ball.position.z - p0.z);
    if (d < 0.05) return { kind: 'crease', ratio, d };
    return { kind: ratio >= 1.25 ? 'stuck' : 'marginal', ratio, d, at: p0, surf: s.surface };
  }
  let n = 0, gentleStay = 0, gentleN = 0, steepGo = 0, steepN = 0, neverRest = 0, creep = [], gentleMoved = [], steepStay = [];
  const kinds = { held: 0, crease: 0, marginal: [], stuck: [] };
  const t0 = Date.now();
  for (let x = -57; x <= 57; x += 0.75) {
    for (let z = -27; z <= 27; z += 0.75) {
      const surf = hf.surfaceAt(x, z);
      if (!surf || surf === 'water' || surf === 'chasm') continue;
      const nrm = triNormal(hf, x, z); if (!nrm) continue;
      const acc = slopeAccOf(nrm), fr = (ISLAND.surfaceSettings?.[surf] || SURFACES[surf]).rollFriction;
      const s = createTerrainSim(ISLAND);
      s.place([x, s.heightAt(x, z) + r, z]);
      const p0 = { ...s.ball.position };
      const tr = runTrace(s, 120 * 90);
      n++;
      const moved = hyp(s.ball.position.x - p0.x, s.ball.position.y - p0.y, s.ball.position.z - p0.z);
      if (acc < 0.8 * fr) { gentleN++; if (moved < 0.01) gentleStay++; else gentleMoved.push(`(${x},${z}) ${surf} ${f1(deg(Math.acos(nrm.y)))}deg moved ${f2(moved)} m`); }
      const k = tr.rest && tr.events.length === 0 ? restKind(s) : null; // (runs the ball on: measure everything else first)
      if (acc > 1.25 * fr) { steepN++; if (moved > 0.01) steepGo++; else steepStay.push(k); }
      if (!tr.rest) neverRest++;
      if (tr.steps > 120 * 30) creep.push(`(${x},${z}) ${f1(tr.steps / 120)} s`);
      if (k) {
        if (k.kind === 'held' || k.kind === 'crease') kinds[k.kind]++;
        else kinds[k.kind].push(`(${f2(k.at.x)},${f2(k.at.z)}) ${k.surf} slope pull ${Math.round(k.ratio * 100)}% of grip, would roll ${f2(k.d)} m in 2 s`);
      }
    }
  }
  // a ball touches the faces around its spot, so a placement next to a crest/cliff lip can legitimately roll off,
  // and one in a crease can legitimately be held: only "stuck" (would roll on) counts against
  check('slopes', gentleStay >= gentleN * 0.995 && gentleN > 1000, `${gentleStay}/${gentleN} placements on gentle ground (slope pull < 80% of that surface's grip) stay put (moved < 1 cm)${gentleMoved.length ? '; moved: ' + gentleMoved.slice(0, 4).join('; ') : ''}`);
  const steepNot = [];
  let steepMarg = 0;
  const steepHeld = steepStay.filter((k) => { if (!k) return false; if (k.kind === 'held' || k.kind === 'crease') return true; if (k.kind === 'marginal') { steepMarg++; return false; } steepNot.push(`(${f2(k.at.x)},${f2(k.at.z)}) ${k.surf} rests at ${Math.round(k.ratio * 100)}% of grip, would roll ${f2(k.d)} m in 2 s`); return false; }).length;
  check('slopes', steepGo + steepHeld + steepMarg === steepN && steepN > 300, `${steepGo}/${steepN} placements on steep ground (slope pull > 125% of the grip at the spot) start rolling by themselves right after being placed; of the other ${steepN - steepGo}, ${steepHeld} touch a gentler face and are held, ${steepMarg} rest where the contact slope is only 2-25% over the grip (marginal), ${steepNot.length} are stuck${steepNot.length ? ': ' + steepNot.slice(0, 7).join('; ') : ''})`);
  check('slopes', kinds.stuck.length === 0, `no sticking: of ${n} placements, ${kinds.held} stopped where the surface holds the slope, ${kinds.crease} wedged in a crease (does not move when run on), ${kinds.stuck.length} STUCK on ground 25%+ steeper than its grip although it would roll on${kinds.stuck.length ? ': ' + kinds.stuck.slice(0, 6).join('; ') : ''}`);
  console.log(`  [info] ${kinds.marginal.length} placements stopped on slopes 2-25% steeper than their grip (the stuck rest rule: not speeding up after 60 steps, or the 240-step cap; would creep on slowly): ${kinds.marginal.slice(0, 4).join('; ')}`);
  (results.slopes ||= { pass: true, notes: [] }).notes.push(`info ${kinds.marginal.length}/${n} placements stopped on slopes 2-25% steeper than their grip (stuck rest rule), e.g. ${kinds.marginal.slice(0, 3).join('; ')}`);
  check('slopes', neverRest === 0, `every one of ${n} placements comes to a full stop (no endless creeping); slowest ${creep.length ? creep.slice(0, 3).join(', ') : 'under 30 s'} (survey took ${f1((Date.now() - t0) / 1000)} s)`);
  // and after real shots: 300 random shots from random spots, rest spots checked the same way
  let stuck2 = [], shots = 0, noRest = 0, marg2 = 0;
  for (let k = 0; k < 300; k++) {
    const x = -55 + rand() * 110, z = -25 + rand() * 50;
    const surf = hf.surfaceAt(x, z); if (!['fairway', 'rough', 'green', 'sand'].includes(surf)) continue;
    const s = createTerrainSim(ISLAND);
    s.place([x, s.heightAt(x, z) + r, z]); runTrace(s);
    const a = rand() * Math.PI * 2; s.shoot([Math.cos(a), Math.sin(a)], 0.2 + 0.8 * rand()); shots++;
    const tr = runTrace(s, 120 * 90);
    if (!tr.rest) noRest++;
    if (tr.rest && tr.events.length === 0) {
      const kd = restKind(s);
      if (kd.kind === 'stuck') stuck2.push(`(${f1(kd.at.x)},${f1(kd.at.z)}) ${kd.surf} ${Math.round(kd.ratio * 100)}%`);
      if (kd.kind === 'marginal') marg2++;
    }
  }
  check('slopes', stuck2.length === 0 && noRest === 0, `${shots} random shots across the island: all stop; ${stuck2.length} stuck on a too-steep slope${stuck2.length ? ': ' + stuck2.slice(0, 5).join('; ') : ''} (${marg2} marginal)`);
  // regression (loop 2): uniform inclines just over each surface's grip. A ball let go there must keep
  // rolling down the whole incline (not be rested by the stuck rule while slowly gathering speed);
  // a ball on an incline at 80% of its grip must stay put.
  {
    const rows = [], bad = [];
    for (const surf of ['green', 'fairway', 'rough', 'sand']) {
      const fr = SURFACES[surf].rollFriction, code = { green: 'G', fairway: 'F', rough: 'R', sand: 'S' }[surf];
      for (const ratio of [0.8, 1.1, 1.25, 1.5, 2]) {
        const sinA = Math.min(0.95, (ratio * fr) / G_SLOPE), tanA = sinA / Math.sqrt(1 - sinA * sinA);
        const L = makeLandscape({ name: 'qa-grip', nx: 120, nz: 20, x0: -30, z0: -5, height: (x) => -x * tanA, surface: () => code, start: [-25, 0] });
        const cell = [];
        // let go inside a cell, on a cell edge, and exactly on a grid vertex
        for (const [x, z] of [[-24.8, 0.13], [-25, 0.2], [-25, 0]]) {
          const s = createTerrainSim(L); s.place([x, s.heightAt(x, z) + r, z]);
          let far = 0, n = 0;
          while (!s.ball.atRest && n < 120 * 60) { s.step(); n++; far = Math.max(far, s.ball.position.x - x); if (s.events.length) break; }
          const ok = ratio < 1 ? far < 0.01 && s.ball.atRest : far > 20 || !s.ball.atRest;
          const tag = x === -25 && z === 0 ? 'vertex' : x === -25 ? 'edge' : 'cell';
          cell.push(`${tag} ${ratio < 1 ? (ok ? 'stays' : `moved ${f2(far)} m`) : `${f1(far)} m`}`);
          if (!ok) bad.push(`${surf} ${Math.round(ratio * 100)}% (${f1(deg(Math.asin(sinA)))}deg) let go ${tag === 'vertex' ? 'exactly on a grid vertex' : 'on a cell ' + tag} at (${x}, ${z}): ${ratio < 1 ? 'moved' : 'rolled only'} ${f2(far)} m${s.ball.atRest ? ', at rest' : ''}`);
        }
        rows.push(`${surf} ${Math.round(ratio * 100)}%: ${cell.join('/')}`);
      }
    }
    check('slopes', bad.length === 0, `inclines written as data at 80/110/125/150/200% of each surface's grip, ball let go inside a cell / on a cell edge / on a grid vertex: held at 80%, and from 110% up it must roll on down the incline (>20 m) instead of staying put${bad.length ? '; STUCK: ' + bad.slice(0, 8).join('; ') + (bad.length > 8 ? ` (+${bad.length - 8} more)` : '') : ''} [${rows.join('; ')}]`);
    const sR = createTerrainSim(ISLAND); sR.place([33, sR.heightAt(33, 14.25) + r, 14.25]);
    const p0 = { ...sR.ball.position }; runTrace(sR, 120 * 60);
    const dR = hyp(sR.ball.position.x - p0.x, sR.ball.position.z - p0.z);
    const kR = sR.ball.atRest ? restKind(sR) : { kind: 'moving' };
    check('slopes', kR.kind !== 'stuck' && dR > 0.05, `loop-1 stuck spot (33, 14.25) on the fairway ramp: ball now rolls ${f2(dR)} m before resting (${kR.kind})`);
    // regression (loop 3): the grid vertices where loop 2 found the ball stuck on steep ground
    for (const [vx, vz] of [[-27, 15], [-15, -19.5], [28.5, -21]]) {
      const sV = createTerrainSim(ISLAND); sV.place([vx, sV.heightAt(vx, vz) + r, vz]);
      const ratioV = slopeAccOf(triNormal(hf, vx, vz)) / (sV.surfaceSettings ? sV.surfaceSettings.rollFriction : 1);
      const pV = { ...sV.ball.position }; const trV = runTrace(sV, 120 * 90);
      const dV = hyp(sV.ball.position.x - pV.x, sV.ball.position.z - pV.z);
      const kV = sV.ball.atRest && trV.events.length === 0 ? restKind(sV) : { kind: trV.events.length ? 'out of bounds' : 'moving' };
      check('slopes', kV.kind !== 'stuck' && dV > 0.5, `loop-2 stuck vertex (${vx}, ${vz}) (${hf.surfaceAt(vx, vz)}, slope pull ${Math.round(ratioV * 100)}% of grip): ball placed exactly on it now rolls ${f2(dV)} m (${kV.kind}${trV.rest ? '' : ', still moving after 90 s'})`);
    }
  }
  // named spots: the north hill never holds a ball; how much of the ramp to the plateau holds one (info)
  const sN = createTerrainSim(ISLAND); sN.place([-30, sN.heightAt(-30, -14) + r, -14]);
  const northAng = deg(Math.acos(triNormal(hf, -30, -14).y));
  check('slopes', !sN.ball.atRest, `north hill (${f1(northAng)}deg, ${sN.surface}): ball placed there starts rolling at once`);
  let rampHold = 0, rampN = 0, rampMax = 0;
  for (let z = 10; z <= 24; z += 0.5) for (let x = 33; x <= 52; x += 1) {
    if (hf.surfaceAt(x, z) !== 'fairway') continue;
    const a = deg(Math.acos(triNormal(hf, x, z).y)); rampMax = Math.max(rampMax, a); rampN++;
    const s = createTerrainSim(ISLAND); s.place([x, s.heightAt(x, z) + r, z]); if (s.ball.atRest) rampHold++;
  }
  console.log(`  [info] fairway on the ramp to the plateau: a placed ball stays put on ${rampHold}/${rampN} spots (steepest spot ${f1(rampMax)}deg; fairway holds up to ${f1(deg(Math.asin(SURFACES.fairway.rollFriction / G_SLOPE)))}deg)`);
  (results.slopes ||= { pass: true, notes: [] }).notes.push(`info ramp fairway holds a ball on ${rampHold}/${rampN} spots (steepest ${f1(rampMax)}deg, fairway holds up to ${f1(deg(Math.asin(SURFACES.fairway.rollFriction / G_SLOPE)))}deg)`);
}

// --- surfaces: rolling and bounce differ as in the table
{
  console.log(' surfaces');
  const roll = {}, bounce = {}, stopT = {};
  for (const name of ['green', 'fairway', 'rough', 'sand']) {
    const s = createTerrainSim(LANES);
    s.place([-35, r, laneZ[name]]);
    s.shoot([1, 0], 0.7);
    const tr = runTrace(s);
    roll[name] = s.ball.position.x + 35; stopT[name] = tr.steps / 120;
    const b = createTerrainSim(LANES);
    b.place([0, r + 6, laneZ[name]]); // like the B key: dropped from 6 m
    const tb = runTrace(b);
    let hitI = tb.frames.findIndex((f, i) => i > 0 && f.vy > -1e-9 && tb.frames[i - 1].vy < -1);
    const after = tb.frames.slice(Math.max(0, hitI));
    bounce[name] = hitI < 0 ? 0 : Math.max(...after.map((f) => f.y)) - r;
  }
  const kept = (n) => (ISLAND.surfaceSettings?.[n] || SURFACES[n]);
  check('surfaces', roll.green > roll.fairway && roll.fairway > roll.rough && roll.rough > roll.sand && roll.green > 1.3 * roll.fairway && roll.sand < 0.5 * roll.fairway,
    `same 70% shot on flat lanes (data file): rolls green ${f2(roll.green)} m (${f1(stopT.green)} s), fairway ${f2(roll.fairway)} m, rough ${f2(roll.rough)} m, sand ${f2(roll.sand)} m`);
  check('surfaces', bounce.fairway > bounce.green && bounce.green > 0.1 && bounce.rough > 0.05 && bounce.rough < bounce.fairway * 0.5 && bounce.green < bounce.fairway * 0.5 && bounce.sand < 0.03,
    `dropped from 6 m: bounces back up green ${f2(bounce.green)} m (low), fairway ${f2(bounce.fairway)} m (medium), rough ${f2(bounce.rough)} m (low), sand ${f3(bounce.sand)} m (almost none); settings bounce ${['green', 'fairway', 'rough', 'sand'].map((n) => kept(n).bounce).join('/')}`);
  // crossing surfaces mid-roll: from green lane into the sand lane at a slant; surface reported changes and the ball slows harder in sand
  const s = createTerrainSim(CROSS);
  s.shoot([0.6, 1], 1);
  const tr = runTrace(s);
  const seq = []; for (const f of tr.frames) if (seq[seq.length - 1] !== f.surf) seq.push(f.surf);
  // in each band, the measured slow-down must match THAT surface's settings (friction + drag x speed)
  const decIn = (name) => {
    const fs2 = tr.frames.filter((f) => f.surf === name && f.s > 0.5 && f.g); if (fs2.length < 12) return null;
    const a = fs2[2], b = fs2[Math.min(fs2.length - 1, 25)], dt = (Math.min(fs2.length - 1, 25) - 2) / 120;
    const set = SURFACES[name], vm = (a.s + b.s) / 2;
    return { meas: (a.s - b.s) / dt, expect: set.rollFriction + set.rollDrag * vm, vm };
  };
  const decs = ['green', 'fairway', 'rough', 'sand'].map((n) => [n, decIn(n)]);
  const okDec = decs.every(([, d]) => d && Math.abs(d.meas - d.expect) / d.expect < 0.1);
  check('surfaces', seq.join('>') === 'green>fairway>rough>sand' && okDec && tr.rest,
    `one slanted full shot crosses green > fairway > rough > sand mid-roll (sim.surface reported ${seq.join(' > ')}); slow-down measured in each band matches that surface's settings: ${decs.map(([n, d]) => `${n} ${d ? `${f2(d.meas)} m/s^2 at ${f1(d.vm)} m/s (settings give ${f2(d.expect)})` : '-'}`).join(', ')}`);
  // sim.surface always matches the surface map cell under the ball (real island)
  const si = createTerrainSim(ISLAND); let mism = 0, samples = 0;
  for (const [a, pw] of [[0, 1], [0.3, 1], [-0.4, 0.8], [0.15, 1]]) {
    si.shoot([Math.cos(a), Math.sin(a)], pw);
    while (!si.ball.atRest) { si.step(); if (!si.grounded) continue; samples++; const p = si.ball.position; const m = si.surfaceAt(p.x, p.z); const bx = si.boxes.some((b) => hyp(p.x - b.c[0], p.z - b.c[2]) < b.br + r);
      const fx = (p.x - ISLAND.origin[0]) / ISLAND.spacing, fz = (p.z - ISLAND.origin[1]) / ISLAND.spacing;
      const nearEdge = Math.min(fx - Math.floor(fx), Math.ceil(fx) - fx, fz - Math.floor(fz), Math.ceil(fz) - fz) * ISLAND.spacing < r + 0.002; // touching two cells
      if (!bx && !nearEdge && m !== si.surface) mism++;
    }
  }
  check('surfaces', mism === 0 && samples > 1000, `while rolling on the real island, sim.surface matched the surface map cell under the ball in every step where the ball sat inside one cell (${mism} mismatches in ${samples} grounded steps; a ball touching two cells may report either)`);
}

// --- power kept by surface
{
  console.log(' power kept');
  const rows = [];
  for (const name of ['green', 'fairway', 'rough', 'sand']) {
    const s = createTerrainSim(LANES); s.place([-35, r, laneZ[name]]);
    s.shoot([1, 0], 1); s.step();
    rows.push({ name, ls: s.lastShot });
  }
  const expect = { green: 1, fairway: 1, rough: 0.75, sand: 0.6 };
  check('power', rows.every((q) => Math.abs(q.ls.speed - MAXV * expect[q.name]) < 1e-9 && q.ls.surface === q.name),
    `full-power shot launch speed: ${rows.map((q) => `${q.name} ${f2(q.ls.speed)} m/s (${Math.round((q.ls.speed / MAXV) * 100)}%)`).join(', ')} (table: 100/100/~75/~60%)`);
  // on the real island: rough and sand spots
  const s = createTerrainSim(ISLAND); s.place([-30.4, s.heightAt(-30.4, 7.5) + r, 7.5]); runTrace(s);
  const sr = s.surface; s.shoot([1, 0], 1); const lr = s.lastShot;
  const t = createTerrainSim(ISLAND); t.place([-12, t.heightAt(-12, 1.5) + r, 1.5]); runTrace(t);
  const ss = t.surface; t.shoot([1, 0], 1); const ls = t.lastShot;
  check('power', sr === 'rough' && ss === 'sand' && Math.abs(lr.speed - 0.75 * MAXV) < 1e-9 && Math.abs(ls.speed - 0.6 * MAXV) < 1e-9,
    `real island: full shot from the rough by the pond launches at ${f2(lr.speed)} m/s, from the pot bunker sand at ${f2(ls.speed)} m/s (full power ${MAXV} m/s)`);
}

// --- tunnel: high-speed landings on slopes, cliffs, chasm walls and the rock
{
  console.log(' falling through (Node, high-speed launches)');
  const t0 = Date.now();
  const hf = createTerrainSim(ISLAND).heightfield;
  let launches = 0, leftMap = 0, below = [], fellOut = [], worstGap = Infinity, steepHits = 0;
  const SPEEDS = [MAXV, 20, 40, 60];
  for (let k = 0; k < 1400; k++) {
    // bias half the launches to steep places (hills, cliffs, chasm walls)
    let x, z, nrm;
    for (let tries = 0; tries < 30; tries++) {
      x = -58 + rand() * 116; z = -28 + rand() * 56; nrm = triNormal(hf, x, z);
      if (k % 2 === 0 || nrm.y < 0.85) break;
    }
    if (nrm.y < 0.85) steepHits++;
    const speed = SPEEDS[k % SPEEDS.length];
    const s = createTerrainSim(ISLAND);
    const h = s.heightAt(x, z);
    // launch from 0.3..2 m above, aimed into the slope (against its normal) with a random sideways part
    const a = rand() * Math.PI * 2, side = rand() * 0.6;
    let dx = -nrm.x + Math.cos(a) * side, dy = -nrm.y - 0.2, dz = -nrm.z + Math.sin(a) * side;
    const l = hyp(dx, dy, dz); dx /= l; dy /= l; dz /= l;
    const up = 0.3 + rand() * 1.7;
    s.place([x - dx * up, h + r + up, z - dz * up]);
    s.ball.atRest = false; // in the air: give it the launch velocity (test-only state write in Node)
    s.ball.velocity.x = dx * speed; s.ball.velocity.y = dy * speed; s.ball.velocity.z = dz * speed;
    let steps = 0;
    while (!s.ball.atRest && steps < 120 * 6) {
      s.step(); steps++;
      const p = s.ball.position, th = hf.heightAt(p.x, p.z);
      for (const e of s.events) {
        if (e.cause !== 'offIsland') continue;
        const inside = e.at[0] >= hf.minX && e.at[0] < hf.maxX && e.at[2] >= hf.minZ && e.at[2] < hf.maxZ;
        if (inside) fellOut.push(`${speed} m/s at (${f1(x)},${f1(z)}) -> fell out of the world at (${f1(e.at[0])}, ${f1(e.at[1])}, ${f1(e.at[2])})`); else leftMap++;
      }
      if (th !== null) { const gap = p.y - th; worstGap = Math.min(worstGap, gap); if (gap < 0) { below.push(`${speed} m/s at (${f1(x)},${f1(z)}) slope ${f1(deg(Math.acos(nrm.y)))}deg: centre ${f3(-gap)} m under the ground`); break; } }
    }
    launches++;
  }
  // the rock box: fire at it from all sides
  let rockIn = 0;
  const rock = createTerrainSim(ISLAND).boxes[0];
  for (let k = 0; k < 120; k++) {
    const s = createTerrainSim(ISLAND); const a = (k / 120) * Math.PI * 2;
    const sx = rock.c[0] + Math.cos(a) * 4, sz = rock.c[2] + Math.sin(a) * 4;
    s.place([sx, rock.c[1] + 0.3 + (k % 3) * 0.3, sz]); s.ball.atRest = false;
    const sp = SPEEDS[k % 4]; s.ball.velocity.x = -Math.cos(a) * sp; s.ball.velocity.y = -2; s.ball.velocity.z = -Math.sin(a) * sp;
    for (let i = 0; i < 240 && !s.ball.atRest; i++) {
      s.step(); const p = s.ball.position;
      const dx = p.x - rock.c[0], dy = p.y - rock.c[1], dz = p.z - rock.c[2];
      const lx = dx * rock.ux[0] + dy * rock.ux[1] + dz * rock.ux[2], ly = dx * rock.uy[0] + dy * rock.uy[1] + dz * rock.uy[2], lz = dx * rock.uz[0] + dy * rock.uz[1] + dz * rock.uz[2];
      if (Math.abs(lx) < rock.hx && Math.abs(ly) < rock.hy && Math.abs(lz) < rock.hz) { rockIn++; break; }
    }
  }
  check('tunnel', below.length === 0 && fellOut.length === 0,
    `${launches} launches at ${SPEEDS.join('/')} m/s straight into the ground (${steepHits} on slopes steeper than ~32deg: hills, cliffs, chasm walls), checked every step: centre never under the terrain (closest ${f3(worstGap)} m above), never fell out of the world (${leftMap} bounced off over the island's edge, which is allowed)${below.length ? '; ' + below.slice(0, 5).join('; ') : ''}${fellOut.length ? '; ' + fellOut.slice(0, 3).join('; ') : ''} (${f1((Date.now() - t0) / 1000)} s)`);
  check('tunnel', rockIn === 0, `120 shots at the grey rock box at up to 60 m/s from all sides: ball centre inside the rock ${rockIn} times`);
  // max-speed shots (the fastest a player can hit) across the whole island: never under the ground
  let minGap = Infinity, nShots = 0;
  for (let k = 0; k < 120; k++) {
    const x = -55 + rand() * 110, z = -25 + rand() * 50;
    const surf = hf.surfaceAt(x, z); if (surf === 'water' || surf === 'chasm') continue;
    const s = createTerrainSim(ISLAND); s.place([x, s.heightAt(x, z) + r, z]); runTrace(s);
    const a = rand() * Math.PI * 2; s.shoot([Math.cos(a), Math.sin(a)], 1);
    const tr = runTrace(s, 120 * 60); minGap = Math.min(minGap, tr.minGap); nShots++;
  }
  check('tunnel', minGap > 0, `${nShots} full-power shots from random spots: ball centre always above the ground (closest ${f3(minGap)} m)`);
}

// --- out of bounds in Node: pond and chasm from several spots
{
  console.log(' out of bounds (Node)');
  const cases = [
    ['water', [-30.4, 7.5], [-28, 11]], ['water', [-36, 6], [-28, 11]], ['water', [-20, 14], [-28, 11]],
    ['chasm', [17.5, 5.8], [25, 5.8]], ['chasm', [18, -10], [25, -10]], ['chasm', [16, 0], [25, -2]],
  ];
  const rows = [];
  for (const [want, from, to] of cases) {
    const s = createTerrainSim(ISLAND);
    s.place([from[0], s.heightAt(from[0], from[1]) + r, from[1]]); runTrace(s);
    const o = { ...s.ball.position };
    const evs = []; s.on('outOfBounds', (e) => evs.push(e));
    s.shoot([to[0] - o.x, to[1] - o.z], 1);
    runTrace(s);
    const e = evs[0];
    rows.push({ want, e, o, back: e && hyp(s.ball.position.x - o.x, s.ball.position.y - o.y, s.ball.position.z - o.z), rest: s.ball.atRest, n: evs.length });
  }
  check('oob', rows.every((q) => q.e && q.e.cause === q.want && q.back === 0 && q.rest && q.n === 1 && hyp(q.e.lastSpot[0] - q.o.x, q.e.lastSpot[1] - q.o.y, q.e.lastSpot[2] - q.o.z) === 0),
    `full shots into the pond (3) and the chasm (3): ${rows.map((q) => `${q.want}: event ${q.e ? q.e.cause : 'NONE'} at ${q.e ? `(${f1(q.e.at[0])},${f2(q.e.at[1])},${f1(q.e.at[2])})` : '-'}, ball back exactly on its last spot ${q.back === 0 ? 'yes' : 'NO'}`).join('; ')}`);
}

// --- data: the physics only reads the data file; a hand-written file works
{
  console.log(' pure data');
  const keys = Object.keys(ISLAND);
  const needed = ['size', 'spacing', 'origin', 'legend', 'heights', 'surfaces', 'zones', 'pieces', 'start'];
  const [nx, nz] = ISLAND.size;
  check('data', needed.every((k) => keys.includes(k)) && ISLAND.heights.length === (nx + 1) * (nz + 1) && ISLAND.surfaces.length === nx * nz && nx * ISLAND.spacing === 120 && nz * ISLAND.spacing === 60,
    `terrain-island.json holds the whole landscape as plain data: ${keys.join(', ')}; ${nx}x${nz} cells of ${ISLAND.spacing} m = ${nx * ISLAND.spacing} x ${nz * ISLAND.spacing} m, ${ISLAND.heights.length} heights, ${ISLAND.surfaces.length} surface cells, ${ISLAND.zones.length} zones (${ISLAND.zones.map((z) => z.type).join(', ')}), ${ISLAND.pieces.length} box piece(s)`);
  // physics and view hold no island coordinates: the only numbers in them are tuning / drawing constants
  const phys = fs.readFileSync(path.join(HERE, 'terrain-physics.js'), 'utf8');
  const view = fs.readFileSync(path.join(HERE, 'terrain-view.js'), 'utf8');
  const isl = fs.readFileSync(path.join(HERE, 'island.js'), 'utf8');
  const landmarks = ['-28', '-12', '45', '22', '28', '-50', '54.5', '-16'];
  const leaks = landmarks.filter((n) => [phys, view, isl].some((src) => new RegExp(`[^\\d.]${n.replace('.', '\\.')}(?![\\d.]|px|%|deg)`).test(src.replace(/\/\/.*$/gm, ''))));
  check('data', leaks.length === 0 && /fetch\(TERRAIN_URL\)/.test(isl), `physics, view and island code contain none of the landscape's coordinates (pond -28, pot -12, green 45, chasm 22..28, tee -50; found: ${leaks.join(',') || 'none'}); the island loads the landscape with fetch() from the JSON file`);
  // three hand-written landscapes from this test run in the same physics
  const ok = [LANES, INCLINE, VALLEY, MIXED].every((t) => { const s = createTerrainSim(t); return s.surface && s.ball.atRest; });
  check('data', ok, `4 landscapes written by this test as plain data (flat lanes, 6deg incline, valley, mixed with pond/chasm/rock) all load and play in the same physics with no code change`);
}

// --- determinism
let CHAIN;
{
  console.log(' determinism');
  CHAIN = [[[1, 0.05], 1], [[1, 0.3], 1], [[1, -0.2], 1], [[0.6, 0.8], 0.9], [[1, 0], 1], [[0.2, 1], 0.7], [[1, -0.5], 1], [[-1, 0.2], 0.5]];
  const chainHash = () => {
    const sim = createTerrainSim(ISLAND); const h = crypto.createHash('sha256');
    sim.on('outOfBounds', (e) => h.update(`oob ${e.cause} ${e.step};`));
    for (const [d, p] of CHAIN) { sim.shoot(d, p); let i = 0; while (!sim.ball.atRest && i < 7200) { sim.step(); i++; const b = sim.ball; h.update(`${b.position.x},${b.position.y},${b.position.z},${b.velocity.x},${b.velocity.y},${b.velocity.z};`); } }
    return { hash: h.digest('hex').slice(0, 16), end: { ...sim.ball.position } };
  };
  const a = chainHash(), b = chainHash();
  let child = '';
  try {
    child = execFileSync(process.execPath, ['--input-type=module', '-e', `
      import fs from 'node:fs'; import crypto from 'node:crypto';
      import { createTerrainSim } from ${JSON.stringify(path.join(HERE, 'terrain-physics.js'))};
      const T = JSON.parse(fs.readFileSync(${JSON.stringify(path.join(HERE, 'terrain-island.json'))}, 'utf8'));
      const CHAIN = ${JSON.stringify(CHAIN)};
      const sim = createTerrainSim(T); const h = crypto.createHash('sha256');
      sim.on('outOfBounds', (e) => h.update('oob ' + e.cause + ' ' + e.step + ';'));
      for (const [d, p] of CHAIN) { sim.shoot(d, p); let i = 0; while (!sim.ball.atRest && i < 7200) { sim.step(); i++; const b = sim.ball; h.update(\`\${b.position.x},\${b.position.y},\${b.position.z},\${b.velocity.x},\${b.velocity.y},\${b.velocity.z};\`); } }
      console.log(h.digest('hex').slice(0, 16));`], { encoding: 'utf8' }).trim();
  } catch (e) { child = 'error: ' + e.message; }
  check('determ', a.hash === b.hash && a.hash === child, `${CHAIN.length}-shot chain over the island, every step's position+velocity hashed: run1 ${a.hash}, run2 ${b.hash}, fresh Node process ${child}; ends at ${P(a.end)}`);
  const s1 = createTerrainSim(ISLAND); for (let i = 0; i < 50; i++) s1.step(); s1.shoot([1, 0.1], 1); s1.runUntilRest();
  const s2 = createTerrainSim(ISLAND); s2.shoot([1, 0.1], 1); s2.runUntilRest();
  const s3 = createTerrainSim(ISLAND); createTerrainSim(ISLAND).shoot([1, 0], 1); s3.shoot([1, 0.1], 1); s3.runUntilRest();
  check('determ', s1.ball.position.x === s2.ball.position.x && s2.ball.position.x === s3.ball.position.x && s1.ball.position.z === s3.ball.position.z,
    `no hidden global state: idle steps before the shot, or another sim running alongside, change nothing (x ${s1.ball.position.x} / ${s2.ball.position.x} / ${s3.ball.position.x})`);
}

// ================================================================= PART B: the island in headless Chromium
console.log('\nPART B: ?island=terrain in headless Chromium (real mouse/keyboard)');
const { chromium } = await import(path.join(ROOT, 'playtest/node_modules/playwright/index.mjs'));
let browser, gpuName = '';
for (const args of [['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'], (process.env.GOLF_SWIFT ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--use-angle=metal', '--ignore-gpu-blocklist', '--enable-gpu'])]) {
  try { browser = await chromium.launch({ args }); break; } catch { /* try next */ }
}
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const snap = (n) => page.screenshot({ path: path.join(SHOTS, `qa-t${n}.png`) });
const G = (fn, arg) => page.evaluate(fn, arg);
let swapData = null; // when set, the landscape file is served with this content instead
await page.route('**/terrain-island.json', (route) => (swapData ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(swapData) }) : route.continue()));
const dataRequests = [];
page.on('request', (q) => { if (q.url().includes('terrain-island.json')) dataRequests.push(q.url()); });
async function load() {
  await page.goto(`http://localhost:${port}/?island=terrain`);
  await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 30000 });
  // read-only spy: log the exact (direction, power) the page's own controls pass to sim.shoot, so Node can replay it
  await G(() => {
    const sim = window.game.terrain.sim, orig = sim.shoot;
    window.__shots = [];
    sim.shoot = (d, p) => { const ok = orig(d, p); window.__shots.push({ dir: { x: d.x, z: d.z }, power: p, ok }); return ok; };
  });
  await page.waitForTimeout(800);
}
// wait until the follow camera has caught up with the resting ball (so the aim is computed from a still camera)
const camSettled = () => page.waitForFunction(() => { const T = window.game.terrain, p = T.renderPos(), t = T.rig.target; return Math.hypot(p.x - t.x, p.y - t.y, p.z - t.z) < 1e-6; }, null, { timeout: 20000 });
const lastFired = () => G(() => window.__shots.at(-1) || null);
const firedCount = () => G(() => window.__shots.length);
const ball = () => G(() => JSON.parse(JSON.stringify(window.game.terrain.ball)));
const ballScreen = () => G(() => window.game.terrain.ballScreen());
const hud = () => G(() => {
  const T = window.game.terrain, s = T.input.state, $ = (id) => document.getElementById(id);
  return { mode: s.mode, power: s.power, dir: { ...s.dir }, cancel: s.cancel, shots: s.shots,
    surfName: $('tr-surf').querySelector('.name')?.textContent.trim() || '', surfText: $('tr-surf').textContent.replace(/\s+/g, ' ').trim(),
    simSurf: T.sim.surface, simLabel: T.sim.surfaceSettings ? T.sim.surfaceSettings.label : null,
    label: $('tr-label').textContent, cap: { display: $('tr-cap').style.display, left: $('tr-cap').style.left }, fill: $('tr-fill').style.width,
    toast: $('tr-toast').textContent, toastOp: getComputedStyle($('tr-toast')).opacity, status: $('tr-status').textContent, oob: T.oobLog.length };
});
const toScreen = (p) => G((p) => {
  const app = window.game.app; const v = new app.THREE.Vector3(p.x, p.y, p.z).project(app.camera);
  const rc = app.canvas.getBoundingClientRect();
  return { x: rc.left + (v.x + 1) / 2 * rc.width, y: rc.top + (1 - v.y) / 2 * rc.height };
}, p);
const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

// Node mirror of the browser's sim: every real input is replayed here with the exact values the page used
let mirror, mirrorHist;
function newMirror(data) { mirror = createTerrainSim(data); mirrorHist = []; }
function replay(data, hist) {
  const s = createTerrainSim(data); const evs = []; s.on('outOfBounds', (e) => evs.push(e));
  for (const h of hist) { evs.length = 0; if (h.place) s.place(h.place); else s.shoot(h.dir, h.power); s.runUntilRest(); }
  return { s, evs }; // evs: events of the LAST input only
}
// planner: pick the shot (direction, power) from the current spot that reaches a goal
function plan(data, hist, goal, target, { powers } = {}) {
  const { s } = replay(data, hist); const p = s.ball.position;
  const bear = Math.atan2(target[1] - p.z, target[0] - p.x);
  let best = null;
  for (let da = -90; da <= 90; da += 4) for (const pw of powers || [0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 0.95, 1]) {
    const a = bear + (da * Math.PI) / 180; const dir = { x: Math.cos(a), z: Math.sin(a) };
    const { s: t, evs } = replay(data, [...hist, { dir, power: pw }]);
    const b = t.ball.position;
    const hitGoal = ['water', 'chasm'].includes(goal) ? evs.length > 0 && evs[evs.length - 1].cause === goal : t.surface === goal && evs.length === 0;
    const score = hitGoal ? -100 + Math.abs(da) / 100 : evs.length ? 1e9 : hyp(b.x - target[0], b.z - target[1]);
    if (!best || score < best.score) best = { score, dir, power: pw, end: { ...b }, surf: t.surface, hitGoal };
  }
  if (best.hitGoal) {
    best.check = (dir, power) => {
      const { s: t, evs } = replay(data, [...hist, { dir, power }]);
      return ['water', 'chasm'].includes(goal) ? evs.length > 0 && evs[evs.length - 1].cause === goal : t.surface === goal && evs.length === 0;
    };
  }
  best.goal = goal;
  return best;
}
// real mouse: press on the ball, drag back so the page's own aim reads the wanted world direction and power
async function aimDrag(want) {
  await camSettled();
  const b = await ballScreen();
  const maxPx = await G(() => window.game.terrain.maxDragPx());
  const L = 16 + want.power * (maxPx - 16) + 0.5;
  const bp = (await ball()).position;
  const s1 = await toScreen({ x: bp.x - want.dir.x, y: bp.y, z: bp.z - want.dir.z });
  let phi = Math.atan2(s1.y - b.y, s1.x - b.x);
  const wantA = Math.atan2(want.dir.z, want.dir.x);
  await page.mouse.move(b.x, b.y); await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(b.x + Math.cos(phi) * L * i / 10, b.y + Math.sin(phi) * L * i / 10);
  let st = await hud();
  for (let it = 0; it < 8; it++) {
    const err = angDiff(Math.atan2(st.dir.z, st.dir.x), wantA);
    if (Math.abs(err) < 0.002) break;
    // nudge the screen angle: measure the local gain
    const phi2 = phi + 0.01; await page.mouse.move(b.x + Math.cos(phi2) * L, b.y + Math.sin(phi2) * L);
    const st2 = await hud();
    const gain = angDiff(Math.atan2(st2.dir.z, st2.dir.x), Math.atan2(st.dir.z, st.dir.x)) / 0.01;
    phi = Math.abs(gain) > 1e-3 ? phi - err / gain : phi + 0.02;
    await page.mouse.move(b.x + Math.cos(phi) * L, b.y + Math.sin(phi) * L);
    st = await hud();
  }
  // the page's aim snaps to pixels: if the planned outcome needs it, nudge the pointer a little until Node agrees
  if (want.check && !want.check(st.dir, st.power)) {
    const ax = b.x + Math.cos(phi) * L, ay = b.y + Math.sin(phi) * L;
    let found = false;
    for (const rad of [0.5, 1, 1.5, 2, 3, 4, 6, 8]) {
      for (let k = 0; k < 12 && !found; k++) {
        await page.mouse.move(ax + Math.cos(k * Math.PI / 6) * rad, ay + Math.sin(k * Math.PI / 6) * rad);
        st = await hud();
        if (want.check(st.dir, st.power)) found = true;
      }
      if (found) break;
    }
    if (!found) console.log('  [warn] could not find a pointer spot that gives the planned outcome');
  }
  return { st, at: { x: b.x + Math.cos(phi) * L, y: b.y + Math.sin(phi) * L }, b };
}
// record the ball every frame (read-only)
const startRec = () => G(() => {
  window.__qa = { frames: [] };
  const T = window.game.terrain;
  (function tick(t) {
    if (!window.__qa) return;
    const b = T.ball, d = document.getElementById('tr-surf').querySelector('.name');
    window.__qa.frames.push({ t, x: b.position.x, y: b.position.y, z: b.position.z, s: Math.hypot(b.velocity.x, b.velocity.y, b.velocity.z), vy: b.velocity.y, rest: b.atRest, surf: T.sim.surface, hudName: d ? d.textContent.trim() : '', label: T.sim.surfaceSettings ? T.sim.surfaceSettings.label : null });
    requestAnimationFrame(tick);
  })(performance.now());
});
const stopRec = () => G(() => { const f = window.__qa.frames; window.__qa = null; return f; });
const waitRest = () => page.waitForFunction(() => window.game.terrain.ball.atRest, null, { timeout: 90000 });
// one planned real shot; mirror replays it; compare
async function realShot(data, want, tag) {
  const { st } = await aimDrag(want);
  if (tag) await snap(`${tag}-aim`);
  const n0 = await firedCount();
  await startRec();
  const oob0 = st.oob;
  await page.mouse.up();
  await page.waitForTimeout(100);
  const lastShot = await G(() => window.game.terrain.sim.lastShot);
  await waitRest();
  await page.waitForTimeout(150);
  const frames = await stopRec();
  const fired = (await firedCount()) - n0;
  const shot = await lastFired(); // exactly what the page fired
  if (st.mode !== 'aim' || fired !== 1 || !shot.ok) console.log(`  [warn] shot did not fire as planned: mode ${st.mode}, fired ${fired}`);
  const evs = []; const off = mirror.on('outOfBounds', (e) => evs.push(e));
  if (fired === 1) { mirror.shoot(shot.dir, shot.power); mirror.runUntilRest(); mirrorHist.push({ dir: shot.dir, power: shot.power }); }
  off();
  const bb = await ball();
  const diff = hyp(bb.position.x - mirror.ball.position.x, bb.position.y - mirror.ball.position.y, bb.position.z - mirror.ball.position.z);
  const h = await hud();
  console.log(`    shot ${mirrorHist.length}: plan ${want.goal || '-'}${want.hitGoal ? ' (hit predicted)' : ''} power ${f2(want.power)} -> fired ${f2(shot ? shot.power : 0)}, ends ${P(bb.position)} on ${h.simSurf}${h.oob - oob0 ? ', OUT OF BOUNDS' : ''}`);
  return { shot, fired, lastShot, frames, evs, diff, end: bb.position, hud: h, newOob: h.oob - oob0 };
}
async function pressKeyMirror(key) {
  const before = await ball();
  await page.keyboard.press(key);
  if (key === 'b' && before.atRest) { const p = before.position; mirror.place([p.x, p.y + 6, p.z]); mirrorHist.push({ place: [p.x, p.y + 6, p.z] }); }
  if (key === 'r') { mirror.place(ISLAND.start); mirrorHist.push({ place: ISLAND.start.slice() }); }
}
async function dropTest(name) {
  await camSettled();
  await startRec();
  await pressKeyMirror('b');
  await page.waitForTimeout(150);
  const air = await ball();
  await waitRest(); await page.waitForTimeout(100);
  const frames = await stopRec();
  // mirror trace for exact rebound
  const tr = []; while (!mirror.ball.atRest) { mirror.step(); tr.push({ y: mirror.ball.position.y, vy: mirror.ball.velocity.y }); }
  const hitI = tr.findIndex((f, i) => i > 0 && f.vy > -1e-9 && tr[i - 1].vy < -1);
  const yHit = hitI >= 0 ? tr[hitI].y : 0;
  const rebound = hitI < 0 ? 0 : Math.max(...tr.slice(hitI).map((f) => f.y)) - yHit;
  const bb = await ball();
  const diff = hyp(bb.position.x - mirror.ball.position.x, bb.position.y - mirror.ball.position.y, bb.position.z - mirror.ball.position.z);
  const bFrames = frames.filter((f) => !f.rest);
  let bHit = bFrames.findIndex((f, i) => i > 0 && f.vy > -1e-9 && bFrames[i - 1].vy < -1);
  const bReb = bHit < 0 ? 0 : Math.max(...bFrames.slice(bHit).map((f) => f.y)) - bFrames[bHit].y;
  return { name, airY: air.position.y, rebound, bReb, diff };
}

newMirror(ISLAND);
await load();
gpuName = await G(() => { const gl = window.game.app.renderer.getContext(); const e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : '?'; });
console.log(' renderer:', gpuName);
await snap('01-start');
const browserShots = [];
const drops = [];
{
  const h0 = await hud();
  check('surfaces', h0.surfName === 'Fairway' && /Shot power kept 100%/.test(h0.surfText), `on load the HUD shows the surface under the ball: "${h0.surfText}"`);
  // 1) into the rough by the pond
  let p = plan(ISLAND, mirrorHist, 'rough', [-30, 8]);
  let res = await realShot(ISLAND, p, '03-to-rough');
  browserShots.push(res);
  const onRough = res.hud.simSurf === 'rough' && res.hud.surfName === 'Rough';
  check('surfaces', onRough && /Shot power kept 75%/.test(res.hud.surfText), `real shot from the tee rolled into the rough at ${P(res.end)}; HUD now reads "${res.hud.surfText}"`);
  await snap('04-rough-rest');
  // HUD follows the surface while rolling (every recorded frame)
  const mism = res.frames.filter((f) => f.label && f.hudName !== f.label);
  const seen = [...new Set(res.frames.map((f) => f.hudName))];
  check('surfaces', mism.length === 0 && seen.length >= 2, `during that roll the HUD surface name matched the sim's surface in ${res.frames.length - mism.length}/${res.frames.length} frames, showing ${seen.join(' > ')}`);
  drops.push(await dropTest('rough'));

  // full-power aim from the rough: the power bar shows the rough cap; then cancel by dragging back to the ball
  {
    const { st, b } = await aimDrag({ dir: { x: 1, z: 0 }, power: 1 });
    await page.waitForTimeout(150);
    const h = await hud();
    await snap('05-aim-rough-cap');
    await page.mouse.move(b.x + 2, b.y + 2, { steps: 8 }); await page.waitForTimeout(80);
    await page.mouse.up(); await page.waitForTimeout(200);
    const after = await hud();
    check('power', st.power === 1 && h.cap.display === 'block' && h.cap.left === '75%' && h.fill === '75%' && /75%/.test(h.label) && /rough/.test(h.label) && after.shots === 1,
      `full drag in the rough: power bar fill ${h.fill}, red cap marker at ${h.cap.left}, label "${h.label}" (cancelled by dragging back; no shot)`);
  }

  // 2) into the pond: out of bounds, back to the last spot (in the rough)
  let from, hitPredicted, wt = 0;
  do {
    from = { ...(await ball()).position };
    p = plan(ISLAND, mirrorHist, 'water', [-28, 11]);
    hitPredicted = p.hitGoal;
    res = await realShot(ISLAND, p, hitPredicted ? '06-to-water' : null);
    browserShots.push(res); wt++;
  } while (!res.newOob && wt < 4);
  {
    const ev = await G(() => window.game.terrain.oobLog.at(-1));
    const backD = hyp(res.end.x - from.x, res.end.y - from.y, res.end.z - from.z);
    const toastSeen = res.hud.toast;
    check('oob', hitPredicted && ev && ev.cause === 'water' && backD === 0 && res.newOob === 1 && /water/i.test(toastSeen) && res.evs.length === 1,
      `real-mouse shot into the pond (shot ${wt}): outOfBounds event cause "${ev && ev.cause}" at (${ev ? `${f1(ev.at[0])}, ${f2(ev.at[1])}, ${f1(ev.at[2])}` : '-'}), ball back on its last spot ${P(res.end)} (off by ${backD} m), message "${toastSeen}"`);
    // in-flight frame where it went into the water (for the screenshot record)
  }
  await snap('07-water-return');

  // 3) full power out of the rough toward the pot bunker: launch speed measured
  for (let k = 0; k < 3 && (await hud()).simSurf !== 'rough'; k++) { browserShots.push(await realShot(ISLAND, plan(ISLAND, mirrorHist, 'rough', [-30, 8]))); }
  p = plan(ISLAND, mirrorHist, 'fairway', [-12, 1.5], { powers: [1] });
  res = await realShot(ISLAND, p);
  browserShots.push(res);
  const roughLaunch = res.frames.find((f) => !f.rest);
  check('power', Math.abs(res.lastShot.speed - 0.75 * MAXV) < 1e-9 && res.lastShot.surface === 'rough' && roughLaunch && Math.abs(roughLaunch.s - 0.75 * MAXV) < 0.5,
    `real full-power drag from the rough: shot fired at ${Math.round(res.lastShot.power * 100)}% drag x ${Math.round(res.lastShot.powerKept * 100)}% kept = ${f2(res.lastShot.speed)} m/s (full power ${MAXV}); first moving frame ${roughLaunch ? f2(roughLaunch.s) : '-'} m/s`);

  // 4) into the pot bunker (sand)
  let tries = 0;
  while ((await hud()).simSurf !== 'sand' && tries < 4) {
    p = plan(ISLAND, mirrorHist, 'sand', [-12, 1.5]);
    res = await realShot(ISLAND, p, tries === 0 ? '08-to-pot' : null); browserShots.push(res); tries++;
  }
  const hs = await hud();
  check('surfaces', hs.simSurf === 'sand' && hs.surfName === 'Sand', `reached the pot bunker with real shots (${tries}); HUD reads "${hs.surfText}"`);
  await G(() => { /* read-only */ });
  await snap('09-pot-rest');
  drops.push(await dropTest('sand'));
  await snap('10-after-drop-sand');
  // full-power shot out of the sand
  {
    const { st } = await aimDrag(plan(ISLAND, mirrorHist, 'fairway', [10, 5], { powers: [1] }));
    await page.waitForTimeout(120);
    const h = await hud();
    await snap('11-aim-sand-cap');
    check('power', st.power === 1 && h.cap.left === '60%' && h.fill === '60%' && /sand keeps 60%/.test(h.label), `full drag in the sand: power bar fill ${h.fill}, cap at ${h.cap.left}, label "${h.label}"`);
    const n0 = await firedCount();
    await startRec(); await page.mouse.up(); await page.waitForTimeout(100);
    const ls = await G(() => window.game.terrain.sim.lastShot);
    await waitRest(); const frames = await stopRec();
    const shot = await lastFired();
    if ((await firedCount()) === n0 + 1) { mirror.shoot(shot.dir, shot.power); mirror.runUntilRest(); mirrorHist.push({ dir: shot.dir, power: shot.power }); }
    const bb = await ball();
    const d = hyp(bb.position.x - mirror.ball.position.x, bb.position.y - mirror.ball.position.y, bb.position.z - mirror.ball.position.z);
    browserShots.push({ diff: d, end: bb.position });
    const first = frames.find((f) => !f.rest);
    check('power', ls.surface === 'sand' && Math.abs(ls.speed - 0.6 * MAXV) < 1e-9 && first && Math.abs(first.s - 0.6 * MAXV) < 0.6,
      `real full-power drag from the sand: fired at ${f2(ls.speed)} m/s = ${Math.round((ls.speed / MAXV) * 100)}% of full power; first moving frame ${first ? f2(first.s) : '-'} m/s; ball got out to ${P(bb.position)} (${bb.position && (await hud()).simSurf})`);
  }

  // 5) on to the chasm with real shots
  let chasmEv = null; tries = 0;
  while (!chasmEv && tries < 8) {
    p = plan(ISLAND, mirrorHist, 'chasm', [25, 5]);
    const fromC = { ...(await ball()).position };
    const fallFrames = [];
    res = await realShot(ISLAND, p, p.hitGoal ? '12-to-chasm' : null); browserShots.push(res); tries++;
    if (res.newOob) {
      const ev = await G(() => window.game.terrain.oobLog.at(-1));
      chasmEv = { ev, fromC, end: res.end, res };
    }
  }
  if (chasmEv) {
    const { ev, fromC, end, res: rc } = chasmEv;
    const backD = hyp(end.x - fromC.x, end.y - fromC.y, end.z - fromC.z);
    const minY = Math.min(...rc.frames.map((f) => f.y));
    check('oob', ev.cause === 'chasm' && backD === 0 && /chasm/i.test(rc.hud.toast) && minY < -0.5,
      `after ${tries} real shots, one went into the chasm: fell to y=${f2(minY)} (drawn falling in), event cause "${ev.cause}", ball back on its last spot ${P(end)} (off by ${backD} m), message "${rc.hud.toast}"`);
  } else check('oob', false, `could not get into the chasm with ${tries} real shots`);
  await snap('13-chasm-return');

  // R: back to the tee (real key), then B on the fairway
  await camSettled();
  await pressKeyMirror('r');
  await page.waitForTimeout(300);
  const atTee = await ball(); const hT = await hud();
  check('surfaces', hyp(atTee.position.x - ISLAND.start[0], atTee.position.z - ISLAND.start[2]) === 0 && hT.surfName === 'Fairway', `R puts the ball back on the tee; HUD shows "${hT.surfName}" again`);
  drops.push(await dropTest('fairway'));
  await snap('02-after-drop-fairway');

  // browser vs Node: every real shot and drop landed bit-identically to the Node replay
  const worst = Math.max(...browserShots.map((s) => s.diff), ...drops.map((d) => d.diff));
  check('determ', worst === 0, `${browserShots.length} real-mouse shots and ${drops.length} B-key drops in the browser, replayed in Node with the same inputs, end at bit-identical spots (largest difference ${worst} m)`);
  // bounce by surface (the real island, via B)
  const dB = Object.fromEntries(drops.map((d) => [d.name, d]));
  check('surfaces', dB.fairway.rebound > dB.rough.rebound * 1.5 && dB.sand.rebound < 0.03 && dB.fairway.airY > 4,
    `B drops from 6 m on the real island bounce back up: fairway ${f2(dB.fairway.rebound)} m, rough ${f2(dB.rough.rebound)} m, sand ${f3(dB.sand.rebound)} m (seen in the browser frames: ${drops.map((d) => `${d.name} ${f2(d.bReb)}`).join(', ')})`);
}

// --- fps on the full landscape: default, close-up, whole-island overview (real wheel + drag), while rolling
{
  const measure = async (label) => {
    await page.waitForTimeout(800);
    const s = await G(async () => {
      const t0 = performance.now(); let n = 0, worst = 0, last = t0;
      await new Promise((res) => { (function f(t) { n++; worst = Math.max(worst, t - last); last = t; if (t - t0 < 3000) requestAnimationFrame(f); else res(); })(t0); });
      return { fps: n / ((performance.now() - t0) / 1000), worst };
    });
    return { label, ...s };
  };
  await load(); newMirror(ISLAND);
  const rows = [];
  rows.push(await measure('default'));
  for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, -300); await page.waitForTimeout(30); }
  rows.push(await measure('close-up'));
  for (let i = 0; i < 20; i++) { await page.mouse.wheel(0, 300); await page.waitForTimeout(30); }
  await page.mouse.move(640, 120); await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(640, 120 + 20 * i);
  await page.mouse.up();
  const dist = await G(() => window.game.terrain.rig.dist);
  rows.push(await measure(`overview (camera ${Math.round(dist)} m out)`));
  await snap('14-overview');
  for (let i = 0; i < 14; i++) { await page.mouse.wheel(0, -300); await page.waitForTimeout(20); }
  await page.mouse.move(640, 650); await page.mouse.down(); for (let i = 1; i <= 12; i++) await page.mouse.move(640, 650 - 20 * i); await page.mouse.up();
  await page.waitForTimeout(400);
  const b = await ballScreen();
  await page.mouse.move(b.x, b.y); await page.mouse.down(); for (let i = 1; i <= 10; i++) await page.mouse.move(b.x, b.y + 25 * i); await page.mouse.up();
  rows.push(await measure('rolling shot'));
  await snap('15-rolling');
  const ok = rows.every((x) => x.fps >= 57);
  check('fps', ok, `renderer ${gpuName}; ${rows.map((x) => `${x.label} ${f2(x.fps)} fps (worst frame ${f1(x.worst)} ms)`).join('; ')}`);
  if (!/metal|apple/i.test(gpuName)) check('fps', false, `not measured on the real GPU (renderer "${gpuName}")`);
}

// --- a different landscape is just a different data file (served in place of terrain-island.json; page code untouched)
{
  swapData = MIXED; newMirror(MIXED);
  dataRequests.length = 0;
  await load();
  const info = await G(() => {
    const T = window.game.terrain, sc = window.game.app.scene;
    let mesh = null; sc.traverse((o) => { if (o.name === 'terrain') mesh = o; });
    return { name: T.terrain.name, verts: mesh ? mesh.geometry.attributes.position.count : 0, pond: !!sc.getObjectByName('qa-pond'), rock: !!sc.getObjectByName('qa-rock'), start: T.ball.position };
  });
  await snap('16-swapped-landscape');
  const h = await hud();
  // shoot it across the green lane at the chasm with real input; compare with Node on the same file
  const p = plan(MIXED, mirrorHist, 'chasm', [14, 0]);
  const res = await realShot(MIXED, p, '17-swapped-shot');
  check('data', info.name === 'qa-mixed' && info.verts === 121 * 61 && info.pond && info.rock && h.surfName === 'Green' && res.diff === 0 && res.newOob === 1 && /chasm/i.test(res.hud.toast),
    `served a different landscape file (${MIXED.size.join('x')} cells, its own pond, chasm and rock) with no code change: the page drew it (${info.verts} terrain vertices, pond and rock present), the HUD read "${h.surfName}", and a real shot into its chasm raised out of bounds ("${res.hud.toast}") and matched Node on the same file exactly (diff ${res.diff} m)`);
  swapData = null;
}

if (errors.length) check('surfaces', false, `page errors: ${errors.join(' | ')}`);
else console.log('  no page errors');
await browser.close();

// ================================================================= PART C: feature 01's QA test
if (!SKIP_F01) {
  console.log('\nPART C: feature 01 QA test');
  const t0 = Date.now();
  const run = spawnSync(process.execPath, [path.join(ROOT, 'features/01-ball-and-putt/test.mjs'), String(port)], { encoding: 'utf8', timeout: 600000 });
  const out = (run.stdout || '') + (run.stderr || '');
  const summary = out.slice(out.lastIndexOf('SUMMARY')).split('\n').filter((l) => /^(PASS|FAIL)/.test(l));
  const passN = summary.filter((l) => l.startsWith('PASS')).length;
  check('f01', run.status === 0 && passN === summary.length && passN >= 10, `feature 01 test.mjs exit ${run.status}: ${passN}/${summary.length} items PASS (${f1((Date.now() - t0) / 1000)} s)`);
}

// ---------------------------------------------------------------- summary
console.log('\nSUMMARY (feature 02 "Done when")');
let allPass = true;
for (const [k, text] of Object.entries(ITEMS)) {
  const e = results[k];
  const pass = !!(e && e.pass) && !(k === 'f01' && SKIP_F01);
  if (!pass) allPass = false;
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${text}`);
}
console.log('SKIP  owner played it and approved the feel (owner only)');
fs.writeFileSync(path.join(SHOTS, 'qa-terrain-results.json'), JSON.stringify({ allPass, renderer: gpuName, results }, null, 2));
process.exit(allPass ? 0 : 1);
