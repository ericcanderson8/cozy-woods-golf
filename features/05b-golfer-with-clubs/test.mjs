// QA test for feature 05b (golfer with clubs). Owned by QA.
// Usage: node features/05b-golfer-with-clubs/test.mjs <port> [--skip-old] [--skip-browser]
//   (server must be running: node server.js --port <port>)
//   Part A runs the shared code directly in Node:
//     - the air-shot landing rule lives in feature 02's terrain physics (a bare sim applies it, clubs.step is a
//       thin wrapper), and a differential run against the code BEFORE 05b (git 6f7a95a, extracted to a temp
//       folder) gives bit-identical shots: every step's position, the landing and the rest spot, and predictShot
//     - cliffs: walls of grade 1.3 .. 6 can't be walked, run, slid or hopped up; grades up to 1.2, the long hole's
//       ramp and land bridge can be walked; the long hole's plateau banks and feature 02's rock banks block
//     - determinism: golfer + clubs, same inputs = same result, also in a fresh Node process
//   Part B plays ?island=golfer in headless Chromium with REAL mouse and keyboard input only (no place(), no
//     shoot(), no select(), no golfer or camera writes): the page is only READ. A Node "caddie" picks the power
//     for each shot with the shared physics (as a player would by feel). It checks the club pre-select, 1/2/3,
//     scroll, Shift+scroll, the mid-pull switch, the air-shot preview, then plays the 160 m hole on foot, and
//     replays every browser shot in Node (must end in exactly the same spots).
//   Part C runs feature 04's QA test (which runs 03, 02 and 01) and feature 05's QA test (--skip-old skips it).
//   Screenshots: playtest/shots/qa-gc-*.png. Results: playtest/shots/qa-golfer-clubs-results.json. Exit 1 on failure.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, execSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createTerrainSim, AIR_LANDING } from '../02-terrain-and-surfaces/terrain-physics.js';
import { createHoleFlow } from '../03-hole-flow/hole-flow.js';
import { createGolfer, golferWorld, GOLFER_TUNING } from '../04-golfer/golfer-physics.js';
import { CLUBS, createClubs, predictShot, suggestClub, launchVelocity } from '../05-clubs/clubs.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const SHOTS = path.join(ROOT, 'playtest/shots');
const port = process.argv[2] || 8902;
const SKIP_OLD = process.argv.includes('--skip-old');
const SKIP_BROWSER = process.argv.includes('--skip-browser');
const BASE_COMMIT = '6f7a95a'; // main before feature 05b: clubs.step() held the landing rule
fs.mkdirSync(SHOTS, { recursive: true });
const readJSON = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));
const LONG = readJSON('features/05b-golfer-with-clubs/long-hole.json');
const ISLAND = readJSON('features/02-terrain-and-surfaces/terrain-island.json');
const HOLE95 = { ...readJSON('features/04-golfer/golfer-hole.json'), terrain: ISLAND };
const RANGE = readJSON('features/05-clubs/range.json');
const T = GOLFER_TUNING;

// ---------------------------------------------------------------- reporting
const results = {};
const ITEMS = {
  step: 'stepping up pre-selects the suggested club; 1/2/3 and scroll switch; the club is shown',
  shots: "driver, chipper and putter shots all work from the golfer's controls, with the landing preview for air shots",
  full: 'a full 160 m hole can be played on foot with all three clubs',
  rule: "the landing rule lives in feature 02's physics; 05's distances and test results are unchanged",
  cliff: "the golfer can't climb slopes steeper than maxGrade (cliffs, the rock bank); normal hills still walkable",
  det: 'deterministic and runs in Node',
  old: 'tests for 01, 02, 03, 04 and 05 still pass',
  ring: 'the landing ring is hidden by ground in front of it (a faint ghost still shows it) and lies nearly flat on the rock bank (owner bug 2026-12-01)',
};
const notes = [];
function check(key, ok, note) {
  const e = (results[key] ||= { pass: true, notes: [] });
  if (!ok) e.pass = false;
  e.notes.push(`${ok ? 'ok  ' : 'FAIL'} ${note}`);
  console.log(`  [${ok ? 'ok' : 'FAIL'}] (${key}) ${note}`);
}
const info = (s) => { notes.push(s); console.log(`  [info] ${s}`); };
const f1 = (v) => v.toFixed(1), f2 = (v) => v.toFixed(2), f3 = (v) => v.toFixed(3);
const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const yawTo = (dx, dz) => Math.atan2(-dx, -dz);
const dirOf = (yaw) => ({ x: -Math.sin(yaw), z: -Math.cos(yaw) });
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

function makeTerrain({ x0 = -40, z0 = -20, w = 120, d = 40, sp = 0.5, h = () => 0, s = () => 'F' }) {
  const nx = Math.round(w / sp), nz = Math.round(d / sp), heights = [];
  let surfaces = '';
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) heights.push(+h(x0 + i * sp, z0 + j * sp).toFixed(4));
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) surfaces += s(x0 + (i + 0.5) * sp, z0 + (j + 0.5) * sp);
  return {
    name: 'qa', size: [nx, nz], spacing: sp, origin: [x0, z0],
    legend: { G: 'green', F: 'fairway', R: 'rough', S: 'sand', W: 'water', C: 'chasm', K: 'rock' },
    heights, surfaces, zones: [], pieces: [], start: [x0 + 2, h(x0 + 2, 0) + 0.05, 0], killY: -20,
  };
}

// ================================================================= PART A: Node
console.log('PART A: shared physics in Node');

// ---- A1: the landing rule is in feature 02's sim
{
  const tp = fs.readFileSync(path.join(ROOT, 'features/02-terrain-and-surfaces/terrain-physics.js'), 'utf8');
  const cj = fs.readFileSync(path.join(ROOT, 'features/05-clubs/clubs.js'), 'utf8');
  const stepBody = (cj.match(/function step\(\)\s*\{([^}]*)\}/) || [])[1] || '';
  check('rule', !!AIR_LANDING && /export const AIR_LANDING/.test(tp) && /function launch\(/.test(tp),
    `terrain-physics.js (02) exports AIR_LANDING (keep green ${AIR_LANDING.keep.green}, fairway ${AIR_LANDING.keep.fairway}, rough ${AIR_LANDING.keep.rough}, sand ${AIR_LANDING.keep.sand}) and sim.launch(v, { airLanding })`);
  check('rule', ['shooter.step()', 'curveStep()shooter.step()'].includes(stepBody.replace(/\s|;/g, '')) /* feature 11: + the optional curve */ && !/function (before|after)\(sim/.test(cj),
    `clubs.step() is a thin wrapper: body "${stepBody.trim()}"; clubs.js no longer holds before()/after() landing code`);
  // a bare sim (as the server would run it): shoot + launch, then sim.step() only
  const t = makeTerrain({});
  const bare = createTerrainSim(t);
  bare.place([0, 0.05, 0]);
  bare.shoot({ x: 1, z: 0 }, 1);
  const v = launchVelocity(CLUBS[1], { x: 1, z: 0 }, bare.lastShot.power * bare.lastShot.powerKept, bare.groundNormal);
  bare.launch(v, { airLanding: true, club: 'chipper' });
  let i = 0; while (!bare.ball.atRest && i < 120 * 40) { bare.step(); i++; }
  const viaClubs = createTerrainSim(t);
  viaClubs.place([0, 0.05, 0]);
  const cc = createClubs(viaClubs);
  cc.shoot({ x: 1, z: 0 }, 1, 'chipper'); cc.runUntilRest();
  const L = bare.airShot && bare.airShot.landing;
  const same = bare.ball.position.x === viaClubs.ball.position.x && bare.ball.position.z === viaClubs.ball.position.z;
  check('rule', !!L && L.keep < 0.3 && same,
    `a bare feature 02 sim (no clubs object, only sim.step()) applies the first-landing rule itself: chip lands ${f1(L ? L.x : NaN)} m on ${L && L.surface} keeping ${f2(L ? L.keep : NaN)} of its ground speed, rests at ${f2(bare.ball.position.x)} m = via clubs.step ${f2(viaClubs.ball.position.x)} m (identical: ${same})`);
  // a plain shoot() (feature 01-03 putt) never uses it
  const plain = createTerrainSim(t);
  plain.place([0, 0.05, 0]); plain.shoot({ x: 1, z: 0 }, 0.5);
  check('rule', plain.airShot === null, `a plain sim.shoot() (no launch) has no air rule armed (airShot ${JSON.stringify(plain.airShot)})`);
}

// ---- A2: differential against the code before 05b
let OLD = null;
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-05b-old-'));
  try {
    execSync(`git -C "${ROOT}" archive ${BASE_COMMIT} features/01-ball-and-putt features/02-terrain-and-surfaces features/03-hole-flow features/05-clubs | tar -x -C "${dir}"`);
    const imp = (p) => import(pathToFileURL(path.join(dir, p)).href);
    OLD = {
      flow: await imp('features/03-hole-flow/hole-flow.js'),
      clubs: await imp('features/05-clubs/clubs.js'),
      terrain: await imp('features/02-terrain-and-surfaces/terrain-physics.js'),
    };
    const oldStep = (OLD.clubs.createClubs.toString().match(/function step\(\)\s*\{[^}]*\}/) || [''])[0];
    info(`old code from git ${BASE_COMMIT} in ${dir}: its clubs.step(): ${oldStep.replace(/\s+/g, ' ').slice(0, 140)}`);
  } catch (e) { check('rule', false, `could not load the pre-05b code from git ${BASE_COMMIT}: ${e.message}`); }
}
function runShot(mods, hole, from, yaw, power, club, newRaw = false) {
  const flow = mods.flow.createHoleFlow(hole);
  flow.place(from);
  const clubs = mods.clubs.createClubs(flow);
  const trace = [];
  if (!clubs.shoot(dirOf(yaw), power, club)) return null;
  let i = 0;
  while (!flow.ball.atRest && flow.status === 'playing' && i < 120 * 40) {
    if (newRaw) flow.step(); else clubs.step();
    const p = flow.ball.position;
    trace.push(p.x, p.y, p.z);
    i++;
  }
  const p = flow.ball.position;
  return { rest: [p.x, p.y, p.z], landing: clubs.landing, trace, strokes: flow.strokes, status: flow.status, penalties: flow.penalties, steps: i };
}
if (OLD) {
  const NEW = { flow: { createHoleFlow }, clubs: { createClubs } };
  const holes = [
    // the pre-05b code knows no trees: compare the landing rule on the long hole without its oak (poc/oak; the oak's
    // own collisions are checked server-vs-client in playtest/oak-determinism.mjs)
    { name: 'long hole', hole: { ...LONG, terrain: { ...LONG.terrain, trees: undefined } } },
    { name: '95 m hole', hole: HOLE95 },
    { name: 'range (05)', hole: RANGE },
    { name: 'flat', hole: { name: 'flat', par: 3, tee: [-35, 0], cup: [70, 0], terrain: makeTerrain({}) } },
    { name: 'mixed lies', hole: { name: 'lies', par: 3, tee: [-35, 0], cup: [70, 0], terrain: makeTerrain({ h: (x, z) => 0.6 * Math.sin(x * 0.11) + 0.4 * Math.cos(z * 0.2 + x * 0.05), s: (x, z) => (z > 8 ? 'R' : z < -8 ? 'S' : x > 40 ? 'G' : 'F') }) } },
  ];
  const r = rng(505);
  let n = 0, diff = 0, rawDiff = 0, landed = 0, oob = 0, firstBad = '', skipped = 0;
  const surfCount = {};
  for (const { name, hole } of holes) {
    const flow0 = createHoleFlow(hole);
    const sim = flow0.sim;
    const hf = sim.heightfield;
    const spots = [];
    spots.push([flow0.ball.position.x, flow0.ball.position.y, flow0.ball.position.z]);
    while (spots.length < 14) {
      const x = hf.minX + 4 + r() * (hf.maxX - hf.minX - 8), z = hf.minZ + 4 + r() * (hf.maxZ - hf.minZ - 8);
      const s = sim.surfaceAt(x, z), h = sim.heightAt(x, z);
      if (s === null || s === 'water' || s === 'chasm' || h === null) continue;
      if (sim.zones.some((zn) => x >= zn.minX && x <= zn.maxX && z >= zn.minZ && z <= zn.maxZ)) continue;
      const sf = createHoleFlow(hole); sf.place([x, h + 0.06, z]); sf.runUntilRest(120 * 20);
      if (sf.penalties || !sf.ball.atRest || sf.status !== 'playing') continue;
      const q = sf.ball.position;
      const chk = createHoleFlow(hole); chk.place([q.x, q.y, q.z]);
      if (!chk.ball.atRest) continue; // a spot where a placed ball does not sit still: not a lie
      spots.push([q.x, q.y, q.z]);
    }
    for (const from of spots) for (const club of ['putter', 'chipper', 'driver']) for (const power of [0.2, 0.55, 1]) {
      const yaw = (r() * 2 - 1) * Math.PI;
      const a = runShot(OLD, hole, from, yaw, power, club), b = runShot(NEW, hole, from, yaw, power, club), c = runShot(NEW, hole, from, yaw, power, club, true);
      if (!a && !b) { skipped++; continue; }
      n++;
      const key = (o) => o && JSON.stringify([o.rest, o.landing, o.strokes, o.status, o.penalties, o.steps]);
      const same = a && b && key(a) === key(b) && a.trace.length === b.trace.length && a.trace.every((v, i) => v === b.trace[i]);
      if (!same) { diff++; if (!firstBad) firstBad = `${name} from ${from.map(f2)} ${club} p${power} yaw ${f3(yaw)}: old ${key(a)} new ${key(b)}`; }
      if (!(b && c && key(b) === key(c))) rawDiff++;
      if (b && b.landing) { landed++; surfCount[b.landing.surface] = (surfCount[b.landing.surface] || 0) + 1; }
      if (b && b.penalties) oob++;
    }
  }
  check('rule', diff === 0, `${n} shots (3 clubs x 3 powers x 14 spots x 5 terrains incl. the long hole, the 95 m hole and 05's range) replayed on the pre-05b code (git ${BASE_COMMIT}) and on the new code: ${diff} differ in any step's position, landing, rest, strokes or status${firstBad ? ' e.g. ' + firstBad : ''} (${landed} air landings on ${Object.entries(surfCount).map(([k, v]) => `${k} ${v}`).join(', ')}; ${oob} out of bounds; ${skipped} shots refused by both)`);
  check('rule', rawDiff === 0, `stepping the hole flow directly (flow.step(), as a server would) instead of clubs.step() gives the same ${n} shots (${rawDiff} differ)`);
  // 05's distances on flat ground, old vs new, and predictShot
  const flat = makeTerrain({ x0: -10, w: 230, d: 30, z0: -15 });
  const dist = (mods, club, power) => {
    const sim = (mods === OLD ? OLD.terrain : { createTerrainSim }).createTerrainSim(flat);
    sim.place([0, 0.05, 0.37]);
    const c = mods.clubs.createClubs(sim);
    c.shoot({ x: 1, z: 0 }, power, club); c.runUntilRest();
    return { total: sim.ball.position.x, carry: c.landing ? c.landing.x : null };
  };
  const NEWM = { clubs: { createClubs } };
  const rows = [];
  let dd = 0;
  for (const c of CLUBS) for (const p of [0.25, 0.5, 1]) {
    const a = dist(OLD, c.id, p), b = dist(NEWM, c.id, p);
    if (a.total !== b.total || a.carry !== b.carry) dd++;
    if (p === 1) rows.push(`${c.id} ${f1(b.carry ?? 0)} carry / ${f1(b.total)} total`);
  }
  check('rule', dd === 0, `05's flat-ground distances (3 clubs x 25/50/100% power) are identical old vs new (${dd} differ); full power: ${rows.join(', ')}`);
  let pd = 0, pn = 0;
  const so = OLD.terrain.createTerrainSim({ ...LONG.terrain, start: [0, 1, 0] }), sn = createTerrainSim({ ...LONG.terrain, start: [0, 1, 0] });
  const lf = createHoleFlow(LONG);
  for (let k = 0; k < 40; k++) {
    const club = CLUBS[1 + (k % 2)], yaw = -Math.PI / 2 + (r() - 0.5) * 0.6, p = 0.2 + r() * 0.8;
    const x0 = r() * 20, z0 = (r() - 0.5) * 8;
    lf.place([x0, sn.heightAt(x0, z0) + 0.06, z0]); lf.runUntilRest(120 * 20);
    const from = [lf.ball.position.x, lf.ball.position.y, lf.ball.position.z];
    const a = OLD.clubs.predictShot(so, from, dirOf(yaw), p, club, { stopAtLanding: k % 3 === 0 });
    const b = predictShot(sn, from, dirOf(yaw), p, club, { stopAtLanding: k % 3 === 0 });
    if (!a && !b) continue;
    pn++;
    if (!a || !b || JSON.stringify([a.landing, a.rest, a.outOfBounds, a.path]) !== JSON.stringify([b.landing, b.rest, b.outOfBounds, b.path])) pd++;
  }
  check('rule', pd === 0, `predictShot (the preview) gives identical landing, rest and flight path old vs new for ${pn} air shots on the long hole (${pd} differ)`);
}

// ---- A3: cliffs and hills (backlog #10)
function climb(world, start, yaw, steps, inputFn) {
  const g = createGolfer(world, start, { yaw });
  let maxY = -Infinity, maxX = -Infinity;
  for (let i = 0; i < steps; i++) { g.step(inputFn(i, g)); maxY = Math.max(maxY, g.position.y); maxX = Math.max(maxX, g.position.x); }
  return { maxY, maxX, g };
}
const JUMP_APEX = T.jumpSpeed * T.jumpSpeed / (2 * T.gravity);
{
  const E = -Math.PI / 2; // yaw that faces +x
  const modes = {
    run: () => ({ z: 1, sprint: true, yaw: E }),
    walk: () => ({ z: 1, yaw: E }),
    creep: (i) => ({ z: i % 6 === 0 ? 1 : 0, yaw: E }), // tiny slow steps
    diagonal: () => ({ z: 1, x: 1, sprint: true, yaw: E + 0.5 }), // slides along the face at an angle
    sideways: (i) => ({ z: 0.15, x: i % 600 < 300 ? 1 : -1, yaw: E }), // mostly along the face, pushing in a bit
    hops: (i) => ({ z: 1, sprint: true, yaw: E, jump: i % 50 < 2 }),
  };
  const bad = [], rows = [];
  for (const gr of [1.3, 1.5, 3, 6]) {
    const { world } = (() => { const sim = createTerrainSim(makeTerrain({ h: (x) => (x > 0 ? gr * x : 0) })); return { world: golferWorld(sim) }; })();
    const ys = [];
    for (const [m, fn] of Object.entries(modes)) {
      const r = climb(world, [-4, 0], E, 1500, fn);
      ys.push(`${m} ${f2(r.maxY)}`);
      if (r.maxY > JUMP_APEX + 0.35 || r.g.position.y > 0.5) bad.push(`grade ${gr} ${m}: feet ${f2(r.maxY)} m`);
    }
    rows.push(`grade ${gr} (${f1(Math.atan(gr) * 180 / Math.PI)} deg): ${ys.join(', ')}`);
  }
  check('cliff', bad.length === 0, `walls of grade 1.3-6, 12.5 s each of running, walking, creeping, sliding diagonally, sideways and hopping: feet never above a jump (${f2(JUMP_APEX)} m) from the foot's rounded corner (+0.35 m), and back at the bottom at the end${bad.length ? ': ' + bad.join('; ') : ''}`);
  info(`highest feet per wall: ${rows.join(' | ')}`);
  const ok = [];
  let walkBad = '';
  for (const gr of [0.3, 0.8, 1.0, 1.2]) {
    const world = golferWorld(createTerrainSim(makeTerrain({ h: (x) => (x > 0 ? Math.min(gr * x, 8) : 0) })));
    const r = climb(world, [-4, 0], E, 4000, modes.walk);
    ok.push(`grade ${gr}: ${f1(r.maxY)} m`);
    if (r.maxY < 7.9) walkBad += ` grade ${gr} only ${f1(r.maxY)} m;`;
  }
  check('cliff', !walkBad, `walkable hills: walking (W, no jumps, 33 s) up grades 0.3, 0.8, 1.0 and 1.2 reaches the 8 m top (${ok.join(', ')})${walkBad}`);

  // the long hole: plateau banks block from every side except the ramp; ramp and bridge walk
  const lsim = createTerrainSim({ ...LONG.terrain, start: [0, 1, 0] });
  const lw = golferWorld(lsim);
  const top = lsim.heightAt(158, 0);
  const banks = [];
  let climbed = 0, tried = 0;
  for (let k = 0; k < 36; k++) {
    const a = (k / 36) * Math.PI * 2;
    const sx = 158 + Math.cos(a) * 17, sz = Math.sin(a) * 16;
    // skip approaches that run onto the ramp (left side, z > 0, x 136..156)
    const onRampLine = Math.sin(a) > 0.2 && Math.cos(a) < 0.5;
    if (onRampLine) continue;
    if (lsim.heightAt(sx, sz) === null || ['water', 'chasm'].includes(lsim.surfaceAt(sx, sz))) continue;
    const yaw = yawTo(158 - sx, 0 - sz);
    const g = createGolfer(lw, [sx, sz], { yaw });
    let maxY = -Infinity;
    for (let i = 0; i < 1500; i++) { g.step({ z: 1, sprint: true, yaw, jump: i % 40 < 2 }); maxY = Math.max(maxY, g.position.y); }
    tried++;
    if (maxY > top - 1) { climbed++; banks.push(`from ${Math.round(a * 180 / Math.PI)} deg reached ${f1(maxY)} m`); }
  }
  check('cliff', tried >= 18 && climbed === 0, `long hole: running and hopping straight at the ${f1(top)} m plateau for 12.5 s from ${tried} directions (all but the ramp side): ${climbed} got on top${banks.length ? ': ' + banks.join(', ') : ''}`);
  // ramp: foot (138, 17.5) -> top (154.5, 8.6)
  {
    const yaw = yawTo(154.5 - 136, 8.6 - 18.6);
    const r = climb(lw, [136, 18.6], yaw, 900, () => ({ z: 1, yaw }));
    const end = r.g.position;
    check('cliff', end.y > top - 0.3, `long hole: walking up the ramp (no jumps) reaches the plateau: feet at ${f2(end.y)} m (top ${f1(top)} m) at (${f1(end.x)}, ${f1(end.z)}) on ${r.g.surface}`);
  }
  {
    const yaw = yawTo(1, 0);
    const r = climb(lw, [80, 19], yaw, 700, () => ({ z: 1, sprint: true, yaw }));
    check('cliff', r.g.position.x > 104, `long hole: running across the 3 m land bridge over the chasm (z = 19) gets to x = ${f1(r.g.position.x)} (chasm 86..100)`);
  }
  // feature 02's island: the bank west of the chasm (backlog #10's "west rock bank", grade about 1.3-1.6) and any
  // other steep bank (grade > 1.27 over 1 m, away from the island's edge berm), approached from below
  const isim = createTerrainSim({ start: [0, 1, 0], ...ISLAND });
  const iw = golferWorld(isim);
  const hf = isim.heightfield;
  const steepSpots = [];
  for (let x = hf.minX + 7; x < hf.maxX - 7; x += 1) for (let z = hf.minZ + 7; z < hf.maxZ - 7; z += 1) {
    const e = 0.5, a = [isim.heightAt(x + e, z), isim.heightAt(x - e, z), isim.heightAt(x, z + e), isim.heightAt(x, z - e)];
    if (a.includes(null) || ['water', 'chasm'].includes(isim.surfaceAt(x, z))) continue;
    const hx = (a[0] - a[1]) / (2 * e), hz = (a[2] - a[3]) / (2 * e), gr = Math.hypot(hx, hz);
    if (gr > 1.27) steepSpots.push({ x, z, gx: hx / gr, gz: hz / gr, gr });
  }
  let up = 0, n = 0;
  const ups = [], rowsI = [];
  for (const s of steepSpots) {
    const sx = s.x - s.gx * 3, sz = s.z - s.gz * 3;
    if (['water', 'chasm', null].includes(isim.surfaceAt(sx, sz))) continue;
    const h0 = isim.heightAt(sx, sz), hTop = isim.heightAt(s.x + s.gx * 2.5, s.z + s.gz * 2.5);
    if (hTop === null || hTop - h0 < 3) continue;
    const yaw = yawTo(s.gx, s.gz);
    const g = createGolfer(iw, [sx, sz], { yaw });
    let maxY = -Infinity;
    for (let k = 0; k < 900; k++) { g.step({ z: 1, sprint: true, yaw, jump: k % 40 < 2 }); maxY = Math.max(maxY, g.position.y); }
    n++;
    rowsI.push(`(${s.x}, ${s.z}) ${f1(h0)}->${f1(hTop)} m: feet max ${f1(maxY)}`);
    if (maxY > hTop - 1) { up++; ups.push(`(${s.x}, ${s.z}) grade ${f2(s.gr)} reached ${f1(maxY)} of ${f1(hTop)} m`); }
  }
  check('cliff', n >= 3 && up === 0, `feature 02 island: ${n} steep bank spots (grade > 1.27, at least 3 m high, incl. the bank west of the chasm) run at from below with hops for 7.5 s: ${up} got within 1 m of the top${ups.length ? ': ' + ups.slice(0, 5).join(', ') : ''}`);
  info(`island banks: ${rowsI.join('; ')}`);
}

// ---- A4: determinism of golfer + clubs together
{
  const inputs = [];
  const r = rng(77);
  let cur = {};
  for (let i = 0; i < 6000; i++) {
    if (i % 60 === 0) cur = { x: Math.round(r() * 2 - 1), z: r() < 0.8 ? 1 : 0, sprint: r() < 0.5, jump: r() < 0.2, yaw: -Math.PI / 2 + (r() - 0.5) * 2 };
    inputs.push({ ...cur, jump: cur.jump && i % 60 < 3 });
  }
  const runAll = () => {
    const flow = createHoleFlow(LONG);
    const clubs = createClubs(flow);
    const g = createGolfer(golferWorld(flow.sim), [-1.6, 0], { yaw: -Math.PI / 2 });
    const shots = [['driver', -Math.PI / 2 + 0.03, 0.8], ['chipper', -Math.PI / 2 - 0.1, 0.6], ['putter', -Math.PI / 2, 0.4]];
    const out = [];
    let s = 0;
    for (let i = 0; i < inputs.length; i++) {
      g.step(inputs[i]);
      if (i % 1500 === 10 && s < shots.length && flow.ball.atRest) { const [c, y, p] = shots[s++]; clubs.shoot(dirOf(y), p, c); }
      clubs.step();
      if (i % 100 === 0) out.push([g.position.x, g.position.y, g.position.z, flow.ball.position.x, flow.ball.position.y, flow.ball.position.z].join(','));
    }
    return out.join('|');
  };
  const a = runAll(), b = runAll();
  check('det', a === b, `golfer walking (6000 steps) while three club shots fly on the long hole: two runs identical (${a.length} chars of state)`);
  const child = `
    const { createHoleFlow } = await import(${JSON.stringify(pathToFileURL(path.join(ROOT, 'features/03-hole-flow/hole-flow.js')).href)});
    const { createClubs } = await import(${JSON.stringify(pathToFileURL(path.join(ROOT, 'features/05-clubs/clubs.js')).href)});
    const { createGolfer, golferWorld } = await import(${JSON.stringify(pathToFileURL(path.join(ROOT, 'features/04-golfer/golfer-physics.js')).href)});
    const fs = await import('node:fs');
    const LONG = JSON.parse(fs.readFileSync(${JSON.stringify(path.join(ROOT, 'features/05b-golfer-with-clubs/long-hole.json'))}, 'utf8'));
    const inputs = JSON.parse(fs.readFileSync(0, 'utf8'));
    const dirOf = (yaw) => ({ x: -Math.sin(yaw), z: -Math.cos(yaw) });
    const runAll = ${runAll.toString()};
    process.stdout.write(runAll());`;
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', child], { input: JSON.stringify(inputs), encoding: 'utf8', maxBuffer: 1 << 26 });
  check('det', run.stdout === a, `a fresh Node process gives the identical state string (${run.stdout.length} chars${run.stderr ? '; stderr ' + run.stderr.slice(0, 200) : ''})`);
  const bad = [];
  for (const f of ['features/02-terrain-and-surfaces/terrain-physics.js', 'features/05-clubs/clubs.js', 'features/04-golfer/golfer-physics.js']) {
    const src = fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\/\/.*$/gm, '');
    for (const w of ['Math.random', 'Date.', 'performance', 'window', 'document', 'setTimeout']) if (src.includes(w)) bad.push(`${f}: ${w}`);
  }
  check('det', bad.length === 0, `shared files (02 terrain physics, 05 clubs, 04 golfer physics) use no clock, randomness or browser API (${bad.join(', ') || 'none'})`);
}

// ---------------------------------------------------------------- the caddie: picks a shot with the shared physics
// (what a player does by feel; it only reads the ball spot and the aim the browser has)
function caddie(hole, from, yaw, club, target, mode) {
  let best = null;
  for (let p = 0.04; p <= 1.0001; p += 0.01) {
    const flow = createHoleFlow(hole);
    flow.place(from);
    const c = createClubs(flow);
    c.shoot(dirOf(yaw), p, club);
    c.runUntilRest(120 * 40);
    const q = flow.ball.position;
    let score = Math.hypot(q.x - target[0], q.z - target[1]);
    if (flow.penalties) score += 1000;
    if (flow.status === 'sunk') score = club === 'putter' ? -1 : score + 100; // a planned chip-in would skip the putter
    if (mode === 'green' && flow.sim.surface !== 'green' && flow.status !== 'sunk') score += 30;
    if (!best || score < best.score) best = { power: p, score, rest: [q.x, q.y, q.z], sunk: flow.status === 'sunk' };
  }
  return best;
}

// ================================================================= PART B: browser
const shotLog = [];
if (!SKIP_BROWSER) {
  console.log('\nPART B: ?island=golfer in headless Chromium, real mouse and keyboard');
  const { chromium } = await import(pathToFileURL(path.join(ROOT, 'playtest/node_modules/playwright/index.mjs')).href);
  const browser = await chromium.launch({ args: (process.env.GOLF_SWIFT ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--use-angle=metal', '--ignore-gpu-blocklist', '--enable-gpu']) });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error' && !/GPU stall|ReadPixels/.test(m.text())) errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  const snap = (n) => page.screenshot({ path: path.join(SHOTS, `qa-gc-${n}.png`) });
  try {
    await page.goto(`http://localhost:${port}/?island=golfer&wind=0`);
    await page.waitForFunction(() => window.game && window.game.ready && window.game.golfer, null, { timeout: 60000 });
    await page.waitForTimeout(1200);
    const S = () => page.evaluate(() => {
      const g = window.game.golfer;
      const card = (id) => { const e = document.getElementById(`gc-club-${id}`); return e ? { on: e.classList.contains('on'), sugg: e.classList.contains('sugg'), vis: e.offsetParent !== null } : null; };
      return {
        st: g.state, p: g.pos, ball: g.ball, strokes: g.strokes, status: g.status, cam: g.camera(), club: g.club, sug: g.suggested,
        hole: g.hole.name, d: g.distanceToCup(), power: g.golfer.power, aim: g.golfer.aimYaw, pulling: g.pulling, pv: g.preview(),
        card: g.cardShown, surf: g.flow.sim.surface, cup: g.flow.cup, dist: g.cam.tuning.dist, flyover: g.flyover, marker: g.marker,
        cards: { putter: card('putter'), chipper: card('chipper'), driver: card('driver') },
        label: document.getElementById('gf-label').textContent, side: document.getElementById('gc-side').style.opacity,
        log: g.log.slice(-40), landing: g.landing(),
      };
    });
    const SENS = 0.0032;
    let mx = 640, my = 300;
    const capture = async () => { await page.mouse.click(mx, my); await page.waitForTimeout(400); };
    const recentre = async () => { await page.keyboard.press('Escape'); await page.waitForTimeout(150); { const r = page.locator('#br-resume'); if (await r.isVisible()) await r.click(); } /* B1: Esc opens Settings; Resume, then the click recaptures */ mx = 640; my = 300; await page.mouse.move(mx, my); await page.waitForTimeout(60); await capture(); };
    const moveRel = async (dx, dy, steps = 8) => {
      if (mx + dx < 5 || mx + dx > 1275 || my + dy < 5 || my + dy > 715) await recentre();
      for (let i = 1; i <= steps; i++) await page.mouse.move(Math.round(mx + dx * i / steps), Math.round(my + dy * i / steps));
      mx = Math.round(mx + dx); my = Math.round(my + dy);
    };
    const turnTo = async (yaw) => {
      for (let k = 0; k < 6; k++) {
        const s = await S();
        const d = wrap(yaw - s.cam.yaw);
        if (Math.abs(d) < 0.03) return;
        await moveRel(Math.max(-500, Math.min(500, -d / SENS)), 0, 6);
      }
    };
    const runTo = async (x, z, near = 1.2, maxMs = 40000) => {
      const t0 = Date.now();
      let last = null, stuckN = 0;
      await page.keyboard.down('Shift');
      while (Date.now() - t0 < maxMs) {
        const s = await S();
        const d = Math.hypot(x - s.p.x, z - s.p.z);
        if (d < near) break;
        if (last && Math.hypot(s.p.x - last.x, s.p.z - last.z) < 0.15) { if (++stuckN > 6) break; } else stuckN = 0;
        last = s.p;
        await turnTo(yawTo(x - s.p.x, z - s.p.z));
        await page.keyboard.down('w'); await page.waitForTimeout(d < 4 ? 120 : 300); await page.keyboard.up('w');
      }
      await page.keyboard.up('Shift');
      return S();
    };
    const walkToBall = async () => {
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
    };
    const address = async (wantYaw) => {
      await turnTo(wantYaw);
      if (my > 330 || mx < 300 || mx > 980) await recentre();
      await page.keyboard.press('e'); await page.waitForTimeout(500);
      return S();
    };
    const aimAt = async (yaw) => {
      for (let k = 0; k < 4; k++) {
        const s = await S();
        const d = wrap(yaw - s.aim);
        if (Math.abs(d) < 0.003) break;
        await moveRel(-d / (SENS * 0.6), 0, 4);
        await page.waitForTimeout(80);
      }
      return S();
    };
    // ---------- the 95 m hole: pre-select, keys, scroll, Shift+scroll, mid-pull switch
    await page.mouse.move(mx, my); await capture();
    let s = await S();
    await snap('01-95m-tee');
    s = await address(yawTo(s.cup.x - s.ball.x, s.cup.z - s.ball.z));
    {
      const expect = suggestClub(s.d, s.surf, s.cup.y - s.ball.y);
      const ev = s.log.filter((e) => e.type === 'address').pop();
      check('step', s.st === 'addressing' && s.sug === expect && s.club === expect && s.cards[expect].on && s.cards[expect].sugg && ev && ev.club === expect,
        `95 m hole tee: E addresses (${s.st}); ${f1(s.d)} m on ${s.surf} -> suggested "${s.sug}" (clubs.suggest says "${expect}"), selected "${s.club}"; HUD card ${expect}: highlighted ${s.cards[expect].on}, "suggested" tag ${s.cards[expect].sugg}`);
      const seq = [];
      for (const [k, want] of [['1', 'putter'], ['2', 'chipper'], ['3', 'driver'], ['1', 'putter']]) {
        await page.keyboard.press(k); await page.waitForTimeout(120);
        const t = await S();
        const onCards = Object.entries(t.cards).filter(([, c]) => c.on).map(([id]) => id);
        seq.push(`${k}->${t.club}${t.club === want && onCards.length === 1 && onCards[0] === want ? '' : '(!)'}`);
        if (!(t.club === want && onCards.length === 1 && onCards[0] === want && t.st === 'addressing')) seq.push('MISMATCH');
      }
      check('step', !seq.includes('MISMATCH'), `keys 1/2/3 switch while addressing, the HUD highlights exactly that card: ${seq.join(' ')}`);
      const ws = [];
      await page.keyboard.press('2'); await page.waitForTimeout(150);
      const d0 = (await S()).dist;
      for (const dy of [200, -100]) { await page.mouse.wheel(0, dy); await page.waitForTimeout(220); ws.push((await S()).dist); }
      const t = await S();
      check('step', t.club === 'chipper' && ws[0] > d0 && ws[1] < ws[0], `the wheel zooms (owner 2026-11-30: camera distance ${f2(d0)} -> ${f2(ws[0])} -> ${f2(ws[1])}) and never switches the club (still ${t.club})`);
      // the club in the power bar
      await page.mouse.down(); await moveRel(0, 90, 6); await page.waitForTimeout(200);
      const pl = await S();
      check('step', /Chipper/.test(pl.label) && /lands ~\d+ m/.test(pl.label), `the power bar names the club and the expected landing while pulling: "${pl.label}"`);
      await snap('02-pull-chipper');
      // switching mid-pull: cancels
      const p1 = pl.power;
      await page.keyboard.press('3'); await page.waitForTimeout(150);
      const sw = await S();
      await page.mouse.up(); await page.waitForTimeout(400);
      const after = await S();
      const lg = sw.log.filter((e) => e.type === 'club').pop();
      check('step', p1 > 0.2 && sw.club === 'driver' && sw.power === 0 && !sw.pulling && after.strokes === 0 && after.st === 'addressing' && lg && lg.cancelledPull,
        `switching club mid-pull (key 3 at power ${f2(p1)}) cancels the pull: club ${sw.club}, power ${sw.power}, pulling ${sw.pulling}; releasing after it hits nothing (strokes ${after.strokes}, still ${after.st})`);
      await moveRel(0, -90, 4);
      await page.mouse.down(); await moveRel(0, 60, 6); await page.waitForTimeout(150);
      const p2 = await S();
      await page.mouse.wheel(0, -100); await page.waitForTimeout(250);
      const sw2 = await S();
      // decision 30: the wheel only zooms, so scrolling mid-pull keeps the pull and the club; right-click cancels it
      await page.mouse.down({ button: 'right' }); await page.mouse.up({ button: 'right' }); await page.waitForTimeout(150);
      await page.mouse.up(); await page.waitForTimeout(300);
      check('step', p2.power > 0.1 && sw2.pulling && sw2.power > 0.1 && sw2.club === 'driver' && (await S()).strokes === 0, `scrolling mid-pull zooms only: power ${f2(p2.power)} -> ${f2(sw2.power)}, still pulling ${sw2.pulling}, club ${sw2.club}; right-click then cancels, no stroke`);
      await moveRel(0, -60, 4);
      await page.keyboard.press('e'); await page.waitForTimeout(300);
    }

    // ---------- the 160 m hole on foot
    await page.keyboard.press('n'); await page.waitForTimeout(1500);
    s = await S();
    const tee = s.ball, cupL = s.cup;
    check('full', s.hole === 'Long hole' && Math.abs(s.d - 160) < 5 && s.strokes === 0, `N switches to the long hole: "${s.hole}", ${f1(s.d)} m tee to cup, cup ${f1(cupL.y - tee.y)} m above the tee`);
    await snap('03-long-tee');
    const clubsUsed = [], previews = [];
    let cliffTried = false, markerSeen = null;
    const golferAt = [];
    for (let n = 0; n < 10; n++) {
      s = await S();
      if (s.status !== 'playing') break;
      // try to run straight up the plateau bank once, when the ball is up there and we are below it
      if (!cliffTried && s.ball.y > 3 && s.p.y < 2.5) {
        cliffTried = true;
        if (s.p.x < 100) await runTo(106, 19);
        await runTo(140.5, 1, 0.8);
        const startP = (await S()).p;
        await turnTo(yawTo(cupL.x - startP.x, cupL.z - startP.z));
        await page.keyboard.down('Shift'); await page.keyboard.down('w');
        let maxY = -Infinity;
        for (let k = 0; k < 16; k++) { if (k % 3 === 0) await page.keyboard.press(' '); await page.waitForTimeout(250); maxY = Math.max(maxY, (await S()).p.y); }
        await snap('09-bank-blocks');
        await page.keyboard.up('w'); await page.keyboard.up('Shift');
        const endP = (await S()).p;
        check('cliff', maxY < 3 && startP.x > 135, `browser, long hole: holding Shift+W (and jumping) straight at the plateau bank from (${f1(startP.x)}, ${f1(startP.z)}) for 4 s: feet never above ${f2(maxY)} m (green at ${f1(cupL.y)} m), ended at (${f1(endP.x)}, ${f2(endP.y)}, ${f1(endP.z)})`);
      }
      await walkToBall();
      s = await S();
      golferAt.push(`(${f1(s.p.x)}, ${f1(s.p.y)}, ${f1(s.p.z)})`);
      const want = yawTo(cupL.x - s.ball.x, cupL.z - s.ball.z);
      s = await address(want);
      if (s.st !== 'addressing') { check('full', false, `could not address the ball at (${f1(s.ball.x)}, ${f1(s.ball.z)}): golfer at (${f1(s.p.x)}, ${f1(s.p.z)})`); break; }
      const expect = suggestClub(s.d, s.surf, s.cup.y - s.ball.y);
      check('step', s.sug === expect && s.club === expect && s.cards[expect].on && s.cards[expect].sugg, `long hole shot ${n + 1}: ${f1(s.d)} m on ${s.surf}, cup ${f1(s.cup.y - s.ball.y)} m higher -> pre-selected ${s.club} (expected ${expect}), HUD tag ok`);
      const club = s.club;
      const from = [s.ball.x, s.ball.y, s.ball.z];
      // plan: the driver lays up on the fairway before the plateau, the chipper goes for the green, the putter for the cup
      let aimYaw = want;
      let target = club === 'chipper' ? [cupL.x - 4.5, cupL.z + 1.5] : [cupL.x, cupL.z], mode = club === 'chipper' ? 'green' : null;
      if (club === 'driver') { target = [124, -1]; aimYaw = yawTo(124 - s.ball.x, -1 - s.ball.z); }
      let plan = null;
      if (club === 'chipper') aimYaw = yawTo(target[0] - s.ball.x, target[1] - s.ball.z);
      if (club === 'putter') {
        let best = null;
        for (let dy = -0.04; dy <= 0.0401; dy += 0.01) { const c = caddie(LONG, from, want + dy, 'putter', target, null); if (!best || c.score < best.score) best = { ...c, yaw: want + dy }; if (c.sunk) break; }
        aimYaw = best.yaw;
      }
      s = await aimAt(aimYaw);
      plan = caddie(LONG, from, s.aim, club, target, mode);
      await page.mouse.down();
      await moveRel(0, Math.round(plan.power * 260), 10);
      await page.waitForTimeout(300);
      s = await S();
      const pv = s.pv;
      if (CLUBS.find((c) => c.id === club).air) {
        const exp = predictShot(createTerrainSim({ ...LONG.terrain, start: from }), from, dirOf(s.aim), s.power, CLUBS.find((c) => c.id === club), { stopAtLanding: true });
        const ok = pv && pv.landing && pv.arc && s.side === '1' && exp.landing && Math.hypot(pv.landing.x - exp.landing.x, pv.landing.z - exp.landing.z) < 1e-6 && /lands ~\d+ m/.test(s.label);
        previews.push({ club, ok, pv, label: s.label });
        check('shots', !!ok, `${club} pull at ${Math.round(s.power * 100)}%: preview shows arc ${pv && pv.arc}, 3D ring ${pv && pv.visible}, side view ${s.side === '1'}, landing (${pv && pv.landing ? f1(pv.landing.x) + ', ' + f1(pv.landing.z) : '-'}) on ${pv && pv.landing && pv.landing.surface} = Node predictShot (${exp.landing ? f1(exp.landing.x) : '-'}); label "${s.label}"`);
      } else {
        check('shots', !pv && s.side === '0', `putter pull at ${Math.round(s.power * 100)}%: no air preview (preview ${JSON.stringify(pv)}, side view hidden), label "${s.label}"`);
      }
      if (n < 4) await snap(`1${n}-pull-${club}`);
      const before = await S();
      for (let i = 0; i < 8; i++) { my -= 16.25; await page.mouse.move(mx, my); await page.waitForTimeout(24); } // feature 11: push forward to hit
      await page.mouse.up();
      await page.waitForTimeout(500);
      if (n < 4) await snap(`1${n}-flight-${club}`);
      await moveRel(0, 130 - Math.round(plan.power * 260), 4);
      await page.waitForFunction(() => window.game.golfer.ball.atRest || window.game.golfer.status !== 'playing', null, { timeout: 60000 });
      await page.waitForTimeout(300);
      s = await S();
      const imp = s.log.filter((e) => e.type === 'impact').pop();
      const L = s.landing;
      shotLog.push({ from, aimYaw: imp && imp.aimYaw, power: imp && imp.power, club: imp && imp.club, rest: [s.ball.x, s.ball.y, s.ball.z], strokes: s.strokes, status: s.status, landing: L });
      clubsUsed.push(imp && imp.club);
      const pvL = previews.length && previews[previews.length - 1].club === club ? previews[previews.length - 1].pv : null;
      check('shots', imp && imp.launched && imp.club === club && s.strokes === before.strokes + 1 + (s.log.some((e) => e.type === 'outOfBounds' && e.strokes === s.strokes) ? 1 : 0),
        `${club} shot from the golfer's swing (impact logged: club ${imp && imp.club}, power ${imp && f2(imp.power)}): ball ${f1(Math.hypot(s.ball.x - from[0], s.ball.z - from[2]))} m to (${f1(s.ball.x)}, ${f2(s.ball.y)}, ${f1(s.ball.z)}) on ${s.surf}${L && club !== 'putter' ? `, first landing (${f1(L.x)}, ${f1(L.z)}) ${pvL && pvL.landing ? `= preview within ${f3(Math.hypot(L.x - pvL.landing.x, L.z - pvL.landing.z))} m` : ''}` : ''}; strokes ${s.strokes}, ${s.status}`);
      if (club === 'driver') {
        check('full', s.ball.x > 100 && !s.log.some((e) => e.type === 'outOfBounds'), `the drive carried the chasm (86-100 m): ball at x = ${f1(s.ball.x)}`);
        // marker + fly-over after an air shot, as after putts
        await page.waitForTimeout(400);
        const m = await S();
        markerSeen = m.marker;
        await page.keyboard.press('v'); await page.waitForTimeout(1800);
        const fo = await S();
        await snap('20-flyover-after-drive');
        await page.keyboard.press('v'); await page.waitForTimeout(800);
        check('shots', m.marker.shown && fo.flyover && fo.cam.mode === 'flyover', `after the drive the ball marker shows (shown ${m.marker.shown}, edge ${m.marker.edge}) and V flies over (mode ${fo.cam.mode})`);
      }
    }
    await page.waitForTimeout(2200);
    s = await S();
    await snap('30-long-end');
    const used = new Set(clubsUsed);
    check('full', s.status === 'sunk' && used.has('driver') && used.has('chipper') && used.has('putter'),
      `the 160 m hole played on foot: ${s.status} in ${s.strokes} strokes with ${clubsUsed.join(' -> ')}; the golfer walked to each shot (feet at ${golferAt.join(', ')}); scorecard shown ${s.card}`);
    check('shots', ['driver', 'chipper'].every((c) => previews.some((p) => p.club === c && p.ok)), `air previews seen for driver and chipper (${previews.map((p) => `${p.club} ${p.ok ? 'ok' : 'BAD'}`).join(', ')})`);
    check('full', errors.length === 0, `no console errors (${errors.slice(0, 3).join(' | ') || 'none'})`);
  } catch (e) {
    check('full', false, `browser run threw: ${e.stack || e.message}`);
  }
  // owner bug 2026-12-01: aimed at the rock bank on hole 2, the ring stood upright on the wall and was drawn over the
  // grass in front of it. Setup moves the ball below the bank (place(), only to get there); the aim and pull are real.
  try {
    const rp = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await rp.goto(`http://localhost:${port}/?island=golfer&hole=2`);
    await rp.waitForFunction(() => window.game && window.game.ready, null, { timeout: 60000 }); await rp.waitForTimeout(1000);
    await rp.evaluate(() => { const g = window.game.golfer; const x = 128, h = g.heightAt(x, 0); g.flow.place([x, h + 0.06, 0]); Object.assign(g.golfer.position, { x: x - 1.2, y: h + 0.1, z: 0 }); });
    await rp.waitForTimeout(800); await rp.mouse.click(640, 240); await rp.waitForTimeout(300);
    await rp.keyboard.press('e'); await rp.waitForTimeout(600); await rp.keyboard.press('2'); await rp.waitForTimeout(200);
    let onRock = null;
    for (const pull of [62, 64, 66, 68, 70, 72]) {
      await rp.mouse.move(640, 144); await rp.mouse.down();
      for (let k = 1; k <= 10; k++) { await rp.mouse.move(640, 144 + pull * k / 10); await rp.waitForTimeout(12); }
      await rp.waitForTimeout(300);
      const pv = await rp.evaluate(() => { const p0 = window.game.golfer.preview; const p = typeof p0 === 'function' ? p0() : p0; const L = p && p.landing; return p && L ? { surface: L.surface, normalY: window.game.golfer.flow.sim.heightfield.normalAt(L.x, L.z).y, tilt: p.ringTiltDeg, depth: p.ringDepth } : null; });
      await rp.mouse.down({ button: 'right' }); await rp.mouse.up({ button: 'right' }); await rp.mouse.up(); await rp.waitForTimeout(250);
      if (process.env.RING_DEBUG) console.log('ring aim', pull, JSON.stringify(pv));
      if (pv && pv.surface === 'rock' && pv.normalY < Math.cos(40 * Math.PI / 180)) { onRock = { pull, ...pv }; break; }
    }
    if (!onRock) check('ring', false, 'no chipper aim landed the preview on the steep rock bank');
    else {
      const ground = Math.acos(onRock.normalY) * 180 / Math.PI;
      check('ring', onRock.tilt <= 25.5, `on the rock bank (ground ${ground.toFixed(0)} deg steep) the ring tilts only ${onRock.tilt.toFixed(1)} deg (at most 25), so it lies nearly flat instead of standing on the wall`);
      check('ring', onRock.depth.solid.every(Boolean) && onRock.depth.ghost.every(([dt, op]) => dt === false && op <= 0.35),
        `ring, fill, dot and post are depth-tested (ground in front hides them: ${JSON.stringify(onRock.depth.solid)}); faint ghosts without depth show a hidden ring (${JSON.stringify(onRock.depth.ghost)})`);
    }
    await rp.close();
  } catch (e) { check('ring', false, `ring check threw: ${e.message}`); }
  await browser.close();

  // replay the browser hole in Node: one flow, the same shots in order
  if (shotLog.length) {
    const flow = createHoleFlow(LONG);
    const clubs = createClubs(flow);
    let worst = 0, statusOk = true;
    for (const sh of shotLog) {
      const ok = clubs.shoot(dirOf(sh.aimYaw), sh.power, sh.club);
      clubs.runUntilRest(120 * 60);
      const p = flow.ball.position;
      worst = Math.max(worst, ok ? Math.hypot(p.x - sh.rest[0], p.y - sh.rest[1], p.z - sh.rest[2]) : Infinity);
      if (flow.strokes !== sh.strokes || flow.status !== sh.status) statusOk = false;
    }
    check('det', worst < 1e-9 && statusOk, `the ${shotLog.length} browser shots of the long hole (${shotLog.map((x) => x.club).join(', ')}) replayed in Node through clubs.shoot: every rest spot identical (worst ${worst.toExponential(1)} m), strokes and status match (${flow.strokes}, ${flow.status})`);
  }
}

// ================================================================= PART C: earlier features' tests
if (!SKIP_OLD) {
  console.log('\nPART C: feature 04 test (runs 03, 02, 01) and feature 05 test');
  const t0 = Date.now();
  const r4 = spawnSync(process.execPath, [path.join(ROOT, 'features/04-golfer/test.mjs'), String(port)], { encoding: 'utf8', maxBuffer: 1 << 26 });
  const out4 = (r4.stdout || '') + (r4.stderr || '');
  fs.writeFileSync(path.join(SHOTS, 'qa-gc-test04.log'), out4);
  const sum4 = out4.slice(out4.lastIndexOf('SUMMARY')).split('\n').filter((l) => /^(PASS|FAIL)\b/.test(l));
  const nested4 = out4.match(/^\s*\[(ok|FAIL)\] \(old\).*$/gm) || [];
  check('old', r4.status === 0 && sum4.length >= 10 && !sum4.some((l) => l.startsWith('FAIL')),
    `feature 04 test exit ${r4.status}: ${sum4.filter((l) => l.startsWith('PASS')).length}/${sum4.length} items PASS; its 01-03 run: ${nested4.map((l) => l.trim().slice(0, 140)).join(' | ')} (${f1((Date.now() - t0) / 1000)} s, log playtest/shots/qa-gc-test04.log)`);
  const t1 = Date.now();
  const r5 = spawnSync(process.execPath, [path.join(ROOT, 'features/05-clubs/test.mjs'), String(port), '--skip-old'], { encoding: 'utf8', maxBuffer: 1 << 26 });
  const out5 = (r5.stdout || '') + (r5.stderr || '');
  fs.writeFileSync(path.join(SHOTS, 'qa-gc-test05.log'), out5);
  let res5 = null;
  try { res5 = JSON.parse(fs.readFileSync(path.join(SHOTS, 'qa-clubs-results.json'), 'utf8')); } catch { /* none */ }
  const checklist = res5 ? Object.entries(res5.results).filter(([k]) => !['grid', 'reachStrict', 'old'].includes(k)) : [];
  const failing = checklist.filter(([, v]) => !v.pass).map(([k]) => k);
  const backlog = res5 ? ['grid', 'reachStrict'].filter((k) => res5.results[k] && !res5.results[k].pass) : [];
  check('old', r5.status === 0 && checklist.length >= 7 && failing.length === 0,
    `feature 05 test (--skip-old; 01-03 ran inside 04's) exit ${r5.status}: ${checklist.length - failing.length}/${checklist.length} checklist items pass${failing.length ? ' FAIL: ' + failing.join(', ') : ''}; known backlog items still failing as before: ${backlog.join(', ') || 'none'} (${f1((Date.now() - t1) / 1000)} s, log playtest/shots/qa-gc-test05.log)`);
} else check('old', false, 'skipped (--skip-old)');

// ---------------------------------------------------------------- summary
console.log('\nSUMMARY');
const out = [];
for (const [k, item] of Object.entries(ITEMS)) {
  const e = results[k];
  const pass = !!(e && e.pass);
  out.push({ key: k, item, pass, notes: e ? e.notes : ['not checked'] });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${item}`);
}
fs.writeFileSync(path.join(SHOTS, 'qa-golfer-clubs-results.json'), JSON.stringify({ items: out, info: notes, shots: shotLog }, null, 2));
process.exit(out.every((o) => o.pass) ? 0 : 1);
