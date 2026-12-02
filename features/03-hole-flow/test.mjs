// QA test for feature 03 (hole flow). Owned by QA.
// Usage: node features/03-hole-flow/test.mjs <port> [--skip-old]   (server must be running: node server.js --port <port>)
//   Part A runs the shared hole logic (hole-flow.js, on top of feature 02's terrain physics) directly in Node,
//     on the real hole files and on a small hole this test writes itself as plain data.
//   Part B plays ?island=hole in headless Chromium with REAL mouse and keyboard input only: no place(), no
//     shoot(), no camera writes, no load()/next()/retry() calls. The page is only READ. Each putt is chosen by
//     replaying the same physics in Node, then made with a real drag (aim by moving the held pointer and
//     reading back the aim the game shows). Buttons are clicked with the mouse; R, N, F and Tab are real keys.
//     It also serves a THIRD hole file the test wrote (network-level: course.json + the new file; the page
//     code is untouched) to prove that adding a hole is adding a data file.
//   Part C runs feature 02's QA test, which itself runs feature 01's QA test (--skip-old skips Part C).
//   Screenshots: playtest/shots/qa-h*.png. Results: playtest/shots/qa-hole-results.json. Exit 1 on any failure.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createHoleFlow, createScorecard, scoreName, holeStart, HOLE_TUNING, BALL_RADIUS, FIXED_DT } from './hole-flow.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const SHOTS = path.join(ROOT, 'playtest/shots');
const port = process.argv[2] || 8502;
const SKIP_OLD = process.argv.includes('--skip-old');
const r = BALL_RADIUS;
const HOLES_DIR = path.join(HERE, 'holes');
const COURSE = JSON.parse(fs.readFileSync(path.join(HOLES_DIR, 'course.json'), 'utf8'));
const HOLES = COURSE.holes.map((f) => JSON.parse(fs.readFileSync(path.join(HOLES_DIR, f), 'utf8')));
fs.mkdirSync(SHOTS, { recursive: true });

// ---------------------------------------------------------------- reporting
const results = {};
const ITEMS = {
  tee: 'ball starts on the tee; stroke counter goes up by 1 per shot',
  cup: 'slow ball over the cup drops in; fast ball lips out',
  oob: 'water and out of bounds: ball returns to last spot, +1 stroke, with a clear message',
  end: 'hole end shows strokes vs par (birdie, par, bogey…) and a scorecard',
  next: 'next hole / retry works',
  data: 'holes are pure data (adding a hole = adding a data file)',
  old: 'features 01 and 02 tests still pass',
};
function check(key, ok, note) {
  const e = (results[key] ||= { pass: true, notes: [] });
  if (!ok) e.pass = false;
  e.notes.push(`${ok ? 'ok  ' : 'FAIL'} ${note}`);
  console.log(`  [${ok ? 'ok' : 'FAIL'}] (${key}) ${note}`);
}
const f1 = (v) => v.toFixed(1), f2 = (v) => v.toFixed(2), f3 = (v) => v.toFixed(3);
const P = (p) => `(${f2(p.x ?? p[0])}, ${f2(p.y ?? p[1])}, ${f2(p.z ?? p[2])})`;
const dist2 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const D2R = Math.PI / 180;

// ---------------------------------------------------------------- a hole written by this test as plain data
// A flat 12 x 8 m green with a fairway strip, tee at x=0, cup 6 m away. Nothing in the game knows about it.
function makeQaHole() {
  const sp = 0.5, nx = 28, nz = 16, x0 = -4, z0 = -4;
  const heights = [];
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const x = x0 + i * sp, z = z0 + j * sp;
    const edge = Math.min(x - x0, x0 + nx * sp - x, z - z0, z0 + nz * sp - z);
    heights.push(+(0.6 * Math.max(0, 1.5 - edge)).toFixed(3)); // a small berm round the edge
  }
  let surfaces = '';
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const x = x0 + (i + 0.5) * sp, z = z0 + (j + 0.5) * sp;
    const edge = Math.min(x - x0, x0 + nx * sp - x, z - z0, z0 + nz * sp - z);
    surfaces += edge < 1.5 ? 'R' : x < 2 ? 'F' : 'G';
  }
  return {
    name: 'QA hole 3', subtitle: 'Written by the QA test', par: 2, tee: [0, 0], cup: [6, 0],
    terrain: { name: 'qa-hole-3', size: [nx, nz], spacing: sp, origin: [x0, z0], legend: { G: 'green', F: 'fairway', R: 'rough' }, heights, surfaces, zones: [], pieces: [], killY: -20 },
  };
}
const QA_HOLE = makeQaHole();

// ---------------------------------------------------------------- Node shot replay (the same shared code the page runs)
const flows = new Map();
function nodeFlow(hole) { if (!flows.has(hole)) flows.set(hole, createHoleFlow(hole)); return flows.get(hole); }
// one shot from a resting spot: what happens
function simShot(hole, pos, dir, power) {
  const f = nodeFlow(hole);
  f.reset();
  f.place([pos.x, pos.y, pos.z]);
  const ev = [];
  const offs = ['outOfBounds', 'lipOut', 'sunk', 'holeEnd'].map((t) => f.on(t, (e) => ev.push(e)));
  let arrive = null, minD = Infinity;
  const ok = f.shoot(dir, power);
  let i = 0;
  while (ok && f.status === 'playing' && !f.ball.atRest && i < 120 * 90) {
    const hs = Math.hypot(f.ball.velocity.x, f.ball.velocity.z); // speed as it comes in (sinking zeroes it)
    f.step(); i++;
    if ((f.overCup || f.status === 'sunk') && arrive === null) arrive = hs;
    if (f.overCup) minD = Math.min(minD, f.distanceToCup());
  }
  offs.forEach((o) => o());
  const p = f.ball.position;
  return {
    ok, status: f.status, minD, end: { x: p.x, y: p.y, z: p.z }, d: f.distanceToCup(), steps: i, surface: f.sim.surface,
    oob: ev.find((e) => e.type === 'outOfBounds')?.cause || null, lip: ev.some((e) => e.type === 'lipOut'), arrive,
    strokes: f.strokes, events: ev.map((e) => e.type),
  };
}
// search a grid of directions (around a heading) and powers; score() returns a number (lower is better) or null
function planShot(hole, pos, heading, score, { spread = 40, dA = 1, powers = null } = {}) {
  const pw = powers || Array.from({ length: 79 }, (_, k) => 0.025 + k * 0.0125);
  let best = null;
  for (let a = -spread; a <= spread + 1e-9; a += dA) {
    const th = heading + a * D2R;
    const dir = { x: Math.cos(th), z: Math.sin(th) };
    for (const p of pw) {
      const res = simShot(hole, pos, dir, p);
      const s = score(res, p, a);
      if (s === null || s === undefined) continue;
      if (!best || s < best.s) best = { s, angle: th, power: p, res };
    }
  }
  return best;
}

// ================================================================= PART A: Node
console.log('\nPART A: hole logic in Node');
// ---- tee and strokes
for (const hole of HOLES) {
  const f = createHoleFlow(hole);
  const s = holeStart(hole);
  const onTee = Math.abs(f.ball.position.x - hole.tee[0]) < 1e-9 && Math.abs(f.ball.position.z - hole.tee[1]) < 1e-9 && Math.abs(f.ball.position.y - s[1]) < 1e-9;
  const gh = f.sim.heightAt(hole.tee[0], hole.tee[1]);
  check('tee', onTee && f.strokes === 0 && f.ball.atRest && Math.abs(f.ball.position.y - r - gh) < 1e-6,
    `${hole.name}: the ball starts at rest exactly on the tee ${P(f.ball.position)} sitting on the ground (gap ${f3(f.ball.position.y - r - gh)} m), 0 strokes`);
  let strokesEv = [];
  f.on('stroke', (e) => strokesEv.push(e.strokes));
  const t1 = f.shoot({ x: 1, z: 0 }, 0.3);
  const t2 = f.shoot({ x: 1, z: 0 }, 0.3); // ball still moving: not a shot
  const midStrokes = f.strokes;
  f.runUntilRest();
  const t3 = f.shoot({ x: 1, z: 0 }, 0.2);
  f.runUntilRest();
  const zero = f.shoot({ x: 1, z: 0 }, 0); // zero power: not a shot
  check('tee', t1 && !t2 && t3 && !zero && midStrokes === 1 && f.strokes === 2 && strokesEv.join() === '1,2',
    `${hole.name}: shot -> 1 stroke; a second shot while rolling is refused (strokes stay ${midStrokes}); next shot -> ${f.strokes}; zero-power shot refused; stroke events ${strokesEv.join(',')}`);
  f.reset();
  check('tee', f.strokes === 0 && f.ball.position.x === s[0] && f.ball.position.z === s[2], `${hole.name}: reset puts the ball back on the tee with 0 strokes`);
}

// ---- the cup: drop or lip out, by speed and line
{
  const results2 = [];
  const holesForCup = [...HOLES, QA_HOLE];
  let maxIn = 0, minLip = Infinity, minLipCentre = Infinity, slowMiss = [], slowGraze = [], fastIn = [], noLipEvent = [];
  for (const hole of holesForCup) {
    const f = nodeFlow(hole);
    const c = f.cup;
    for (const appr of [0, 90, 180, 270]) { // roll in from four sides (the real greens tilt)
      const th = appr * D2R;
      const ux = Math.cos(th), uz = Math.sin(th);
      for (const off of [0, 0.03, 0.06, 0.09]) {
        // start 2.5 m back on the line through the cup (offset sideways), roll toward the cup
        const sx = c.x - ux * 2.5 - uz * off, sz = c.z - uz * 2.5 + ux * off;
        const sy = f.sim.heightAt(sx, sz) + r;
        for (let p = 0.1; p <= 1.0001; p += 0.01) {
          const res = simShot(hole, { x: sx, y: sy, z: sz }, { x: ux, z: uz }, p);
          if (res.arrive === null) continue; // never got over the cup (short, or rolled off line)
          results2.push({ hole: hole.name, appr, off, p, ...res });
          if (res.status === 'sunk') maxIn = Math.max(maxIn, res.arrive); else { minLip = Math.min(minLip, res.arrive); if (res.minD < 0.03) minLipCentre = Math.min(minLipCentre, res.arrive); }
          // a slow ball whose centre runs well over the cup (not just grazing the edge) must drop
          if (res.status !== 'sunk' && res.arrive < 1.0 && res.minD < 0.09) slowMiss.push(`${hole.name} from ${appr}deg off ${off} arrive ${f2(res.arrive)} m/s, closest ${f3(res.minD)} m`);
          if (res.status !== 'sunk' && res.arrive < 1.0) slowGraze.push(`${f2(res.arrive)} m/s closest ${f3(res.minD)} m`);
          if (res.status === 'sunk' && res.arrive > 3.3) fastIn.push(`${hole.name} off ${off} arrive ${f2(res.arrive)}`);
          if (res.status !== 'sunk' && !res.lip) noLipEvent.push(`${hole.name} ${appr} off ${off} ${f2(res.arrive)}`);
        }
      }
    }
  }
  const nIn = results2.filter((x) => x.status === 'sunk').length, nOut = results2.length - nIn;
  check('cup', slowMiss.length === 0, `slow balls drop in: every run whose centre passed within 0.09 m of the cup centre at under 1.0 m/s dropped in (4 holes x 4 sides x 4 lines, ${results2.filter((x) => x.arrive < 1.0).length} slow runs); ${slowMiss.length} stayed out${slowMiss.length ? ': ' + slowMiss.slice(0, 4).join('; ') : ''}. Slow balls that only grazed the rim (centre 0.09-0.125 m out) and lipped: ${slowGraze.length}${slowGraze.length ? ' (' + slowGraze.slice(0, 3).join(', ') + ')' : ''}`);
  check('cup', fastIn.length === 0 && minLipCentre > 2.0, `fast balls lip out (owner 2026-12-01: a bit more forgiving): none of ${results2.length} runs dropped in above 3.3 m/s (${fastIn.length}); fastest drop ${f2(maxIn)} m/s; slowest lip-out through the middle (within 0.03 m) ${f2(minLipCentre)} m/s, slowest rim graze ${f2(minLip)} m/s (${nIn} in, ${nOut} out)`);
  check('cup', noLipEvent.length === 0, `every ball that crossed the cup and stayed out raised a lipOut event (${noLipEvent.length} without${noLipEvent.length ? ': ' + noLipEvent.slice(0, 3).join('; ') : ''})`);
  // straight through the middle on the flat QA green: the speed limit
  const f = nodeFlow(QA_HOLE), c = f.cup;
  let lim = 0;
  for (let p = 0.1; p <= 1.0001; p += 0.005) {
    const res = simShot(QA_HOLE, { x: c.x - 2, y: f.sim.heightAt(c.x - 2, 0) + r, z: 0 }, { x: 1, z: 0 }, p);
    if (res.arrive !== null && res.status === 'sunk') lim = Math.max(lim, res.arrive);
  }
  check('cup', lim > 2.8 && lim < 3.5, `flat green, dead centre (owner 2026-12-01: was about 2.5, now about 3.2): the fastest ball that still drops arrives at ${f2(lim)} m/s (a firm putt drops, a hard one does not)`);
  // a lip-out turns the ball and slows it; the ball is still in play afterwards
  const lipRun = results2.find((x) => x.hole === 'QA hole 3' && x.off === 0.06 && x.lip && x.arrive > 3.2);
  if (lipRun) check('cup', lipRun.status === 'playing' && lipRun.d > HOLE_TUNING.cupRadius, `lip-out on the QA green at ${f2(lipRun.arrive)} m/s: ball comes out and stops ${f2(lipRun.d)} m from the cup, still in play`);
  else check('cup', false, 'no lip-out run found on the QA green at 0.06 m off');
  // owner 2026-12-01: "is it possible to make the ball in the hole with a chipper or drive because i haven't been able to".
  // A ball coming down from the air onto the cup must drop in (it used to bounce off the ground over the hole);
  // one landing just short must not.
  {
    const dunk = (vx, vy, h, short = 0) => {
      const f = createHoleFlow(QA_HOLE), [cx, cz] = QA_HOLE.cup, gy = f.sim.heightAt(cx, cz);
      const t = (-vy + Math.sqrt(vy * vy + 2 * 9.81 * h)) / 9.81; // fall time with vy m/s downward (no drag)
      f.place([cx - vx * t - short, gy + BALL_RADIUS + h, cz]);
      Object.assign(f.ball.velocity, { x: vx, y: -vy, z: 0 }); f.ball.atRest = false;
      let touch = null;
      for (let k = 0; k < 120 * 12 && f.status === 'playing' && !f.ball.atRest; k++) { f.step(); if (touch == null && f.ball.position.y < gy + BALL_RADIUS + 0.03) touch = Math.hypot(f.ball.position.x - cx, f.ball.position.z - cz); }
      return { status: f.status, touch };
    };
    const ins = [[1.5, 5, 2], [3, 6, 2], [5, 7, 3], [6.5, 5, 1.5]].map(([vx, vy, h]) => ({ vx, ...dunk(vx, vy, h) }));
    const okIn = ins.every((r) => r.status === 'sunk');
    check('cup', okIn, `chips and drives can go in: balls coming down onto the cup at ${ins.map((r) => `${r.vx} m/s (${r.status}${r.touch != null ? ', touched ' + f2(r.touch) + ' m out' : ''})`).join(', ')} all drop in`);
    const shortR = dunk(3, 6, 2, 0.6);
    check('cup', shortR.status !== 'sunk' || shortR.touch > HOLE_TUNING.cupRadius, `a ball landing 0.6 m short of the cup at 3 m/s does not drop in on landing (${shortR.status}, first touch ${shortR.touch == null ? '-' : f2(shortR.touch)} m out)`);
  }
}
// ---- stops right on the edge
{
  let bad = [], good = 0;
  for (const hole of [...HOLES, QA_HOLE]) {
    const f = nodeFlow(hole), c = f.cup;
    for (let k = 0; k < 16; k++) {
      const a = k * 22.5 * D2R;
      for (const d of [0.13, 0.15, 0.17]) { // centre outside the cup (radius 0.125): stays out
        f.reset();
        const x = c.x + Math.cos(a) * d, z = c.z + Math.sin(a) * d;
        f.place([x, f.sim.heightAt(x, z) + r, z]);
        f.runUntilRest(600);
        if (f.status === 'sunk') bad.push(`${hole.name} edge d=${d} at ${k * 22.5}deg dropped in`);
        else good++;
      }
      f.reset();
      const x = c.x + Math.cos(a) * 0.11, z = c.z + Math.sin(a) * 0.11; // centre inside the cup: drops
      f.place([x, f.sim.heightAt(x, z) + r, z]);
      f.runUntilRest(600);
      if (f.status !== 'sunk') bad.push(`${hole.name} centre 0.11 m in at ${k * 22.5}deg stayed out`);
      else good++;
    }
  }
  check('cup', bad.length === 0, `ball resting on the edge: centre 0.13-0.17 m from the cup stays out, centre 0.11 m drops (${good} cases, 4 holes x 16 sides; ${bad.length} wrong${bad.length ? ': ' + bad.slice(0, 4).join('; ') : ''})`);
  // a putt that dies right at the lip, rolled in for real
  const f = nodeFlow(QA_HOLE), c = f.cup, sx = c.x - 2, sy = f.sim.heightAt(sx, 0) + r;
  let edgeStops = 0, edgeIn = 0, lastOut = null;
  for (let p = 0.05; p <= 0.25; p += 0.0005) {
    const res = simShot(QA_HOLE, { x: sx, y: sy, z: 0 }, { x: 1, z: 0 }, p);
    if (res.status === 'playing' && res.d < 0.2) { edgeStops++; lastOut = res; }
    if (res.status === 'sunk' && res.arrive !== null && res.arrive < 0.3) edgeIn++;
  }
  check('cup', edgeStops > 0 && edgeIn > 0, `putts that die at the lip: ${edgeStops} powers stop within 0.2 m with the centre outside (stay out, closest ${lastOut ? f3(lastOut.d) : '-'} m), ${edgeIn} trickle in at under 0.3 m/s`);
}

// ---- water and out of bounds (Node)
{
  const H2 = HOLES[1];
  const f = createHoleFlow(H2);
  const ev = [];
  f.on('outOfBounds', (e) => ev.push(e));
  // a first putt down the fairway, then from that new spot into the pond
  f.shoot({ x: 1, z: 0 }, 0.6); f.runUntilRest();
  const spot = { ...f.ball.position };
  const plan = planShot(H2, spot, Math.atan2(6.5 - spot.z, 27 - spot.x), (res, p) => (res.oob === 'water' ? p : null), { spread: 30, dA: 2 });
  const plan2 = planShot(H2, spot, 0, () => null, { spread: 0 }); void plan2;
  if (!plan) check('oob', false, 'Node: no putt from the fairway reaches the pond');
  else {
    const before = f.strokes;
    f.shoot({ x: Math.cos(plan.angle), z: Math.sin(plan.angle) }, plan.power); f.runUntilRest();
    const e = ev[0];
    const back = dist2(f.ball.position, spot) < 1e-6 && Math.abs(f.ball.position.y - spot.y) < 0.01;
    check('oob', !!e && e.cause === 'water' && back && f.strokes === before + 2 && f.penalties === 1 && f.ball.atRest && e.penalty === 1,
      `Node hole 2: putt into the pond from ${P(spot)} -> event ${e?.cause}, ball back on that spot ${P(f.ball.position)} at rest, strokes ${before} -> ${f.strokes} (shot + 1 penalty), penalties ${f.penalties}`);
  }
  // chasm: from the ledge, roll off the side of the land bridge
  const g = createHoleFlow(H2);
  const ce = [];
  g.on('outOfBounds', (e) => ce.push(e));
  const ledge = { x: 48, y: g.sim.heightAt(48, 4) + r, z: 4 };
  g.place([ledge.x, ledge.y, ledge.z]);
  const cp = planShot(H2, ledge, 0, (res, p) => (res.oob === 'chasm' ? p : null), { spread: 10, dA: 5 });
  if (!cp) check('oob', false, 'Node: no putt from the ledge reaches the chasm');
  else {
    g.shoot({ x: Math.cos(cp.angle), z: Math.sin(cp.angle) }, cp.power); g.runUntilRest();
    const back = dist2(g.ball.position, ledge) < 0.01;
    check('oob', ce[0]?.cause === 'chasm' && back && g.strokes === 2, `Node hole 2: putt into the chasm from the ledge ${P(ledge)} -> event ${ce[0]?.cause}, back on that spot ${P(g.ball.position)}, strokes ${g.strokes} (shot + penalty)`);
  }
}

// ---- scoring words and the scorecard (Node)
{
  const want = [[1, 3, 'Hole in one'], [2, 3, 'Birdie'], [3, 3, 'Par'], [4, 3, 'Bogey'], [5, 3, 'Double bogey'], [6, 3, 'Triple bogey'], [9, 3, '+6'], [3, 5, 'Eagle'], [2, 5, 'Albatross'], [4, 5, 'Birdie'], [5, 5, 'Par']];
  const wrong = want.filter(([s, p, n]) => scoreName(s, p) !== n);
  check('end', wrong.length === 0, `result names: ${want.map(([s, p]) => `${s} on par ${p} = ${scoreName(s, p)}`).join(', ')}${wrong.length ? ' WRONG: ' + wrong.map((w) => w.join('/')).join(';') : ''}`);
  const card = createScorecard(HOLES);
  card.record('you', 0, 4); card.record('you', 1, 4);
  const t = card.total('you');
  check('end', t.strokes === 8 && t.par === 8 && t.diff === 0 && t.played === 2, `scorecard totals: 4 on par 3 + 4 on par 5 = ${t.strokes} strokes, par ${t.par}, ${t.diff} (played ${t.played})`);
  // holeEnd event from a real sink on the QA hole
  const f = createHoleFlow(QA_HOLE);
  let he = null; f.on('holeEnd', (e) => { he = e; });
  const sink = planShot(QA_HOLE, f.ball.position, 0, (res, p) => (res.status === 'sunk' ? p : null), { spread: 0 });
  f.shoot({ x: 1, z: 0 }, sink.power); f.runUntilRest();
  const after = f.shoot({ x: 1, z: 0 }, 0.5);
  check('end', he && he.strokes === 1 && he.par === 2 && he.diff === -1 && he.result === 'Hole in one' && f.status === 'sunk' && !after,
    `Node: sinking the QA hole in 1 raises holeEnd ${JSON.stringify(he)}; no more shots after the hole ends`);
}

// ---- holes are data (Node side)
{
  const keys = HOLES.map((h) => ['name', 'par', 'tee', 'cup', 'terrain'].every((k) => k in h));
  const onDisk = COURSE.holes.every((f) => fs.existsSync(path.join(HOLES_DIR, f)));
  check('data', keys.every(Boolean) && onDisk, `course.json lists ${COURSE.holes.join(', ')}; each file exists and is plain JSON with name, par, tee, cup and terrain`);
  const src = ['island.js', 'hole-flow.js', 'hole-view.js'].map((f) => fs.readFileSync(path.join(HERE, f), 'utf8')).join('\n');
  const hard = ['hole-1', 'hole-2', "'Hole 1'", "'Hole 2'", '[41', '80.5'].filter((s) => src.includes(s));
  check('data', hard.length === 0, `no hole is named or positioned in the code (island.js / hole-flow.js / hole-view.js do not mention ${['hole-1.json', 'hole-2.json', 'cup coordinates'].join(', ')})${hard.length ? ': found ' + hard.join(', ') : ''}`);
  const f = createHoleFlow(QA_HOLE);
  check('data', f.ball.position.x === 0 && f.cup.x === 6 && f.hole.par === 2, `a hole this test wrote as plain data (flat 14x8 m, par 2) runs in the shared hole logic: tee ${P(f.ball.position)}, cup at x ${f.cup.x}`);
}
// determinism of the hole logic
{
  const a = simShot(HOLES[1], (() => { const f = nodeFlow(HOLES[1]); f.reset(); return { ...f.ball.position }; })(), { x: 0.97, z: 0.24 }, 0.83);
  const b = simShot(HOLES[1], (() => { const f = nodeFlow(HOLES[1]); f.reset(); return { ...f.ball.position }; })(), { x: 0.97, z: 0.24 }, 0.83);
  check('tee', a.end.x === b.end.x && a.end.z === b.end.z && a.steps === b.steps && a.strokes === b.strokes, `same shot twice in Node = same result to the bit (${P(a.end)}, ${a.steps} steps, ${a.strokes} strokes)`);
}

// ================================================================= PART B: the island in the browser, real input only
console.log('\nPART B: ?island=hole in headless Chromium, real mouse and keyboard');
const { chromium } = await import(path.join(ROOT, 'playtest/node_modules/playwright/index.mjs'));
const browser = await chromium.launch({ args: (process.env.GOLF_SWIFT ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--use-angle=metal', '--ignore-gpu-blocklist', '--enable-gpu']) });
const consoleErrors = [];
async function openPage(routeExtraHole) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => consoleErrors.push('pageerror ' + e.message));
  if (routeExtraHole) {
    await page.route('**/features/03-hole-flow/holes/course.json', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ...COURSE, holes: [...COURSE.holes, 'qa-hole-3.json'] }) }));
    await page.route('**/features/03-hole-flow/holes/qa-hole-3.json', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(routeExtraHole) }));
  }
  await page.goto(`http://localhost:${port}/?island=hole`);
  await page.waitForFunction(() => window.game && window.game.ready && window.game.hole, null, { timeout: 30000 });
  await page.waitForTimeout(1500);
  // watch the message banner (read only): every text it shows while visible
  await page.evaluate(() => {
    window.__qaToasts = [];
    const t = document.getElementById('hf-toast');
    new MutationObserver(() => window.__qaToasts.push({ text: t.innerText.replace(/\n/g, ' | '), op: t.style.opacity, bg: t.style.background, at: performance.now() }))
      .observe(t, { childList: true, subtree: true, characterData: true, attributes: true });
  });
  return page;
}
let shotN = 0;
function makeDriver(page, courseHoles) {
  const G = (fn, arg) => page.evaluate(fn, arg);
  const S = () => G(() => {
    const h = window.game.hole;
    return { p: { ...h.ball.position }, rest: h.ball.atRest, strokes: h.strokes, status: h.status, d: h.distanceToCup(), surf: h.surface(), card: h.cardMode, idx: h.index,
      tee: h.tee(), name: h.holes[h.index].name, par: h.holes[h.index].par, logN: h.log.length,
      chip: document.getElementById('hf-strokes').innerText, holeChip: document.getElementById('hf-hole').innerText, penalties: h.flow.penalties };
  });
  const snap = (n) => page.screenshot({ path: path.join(SHOTS, `qa-h${n}.png`) });
  async function waitSettled(timeout = 90000) {
    await page.waitForFunction(() => { const h = window.game.hole; return h.status !== 'playing' || h.ball.atRest; }, null, { timeout });
    await page.waitForTimeout(250);
  }
  async function faceFlag() {
    await page.keyboard.press('f');
    // let the camera finish turning: the ball's screen spot stops moving
    let prev = null;
    for (let k = 0; k < 40; k++) {
      await page.waitForTimeout(150);
      const b = await G(() => window.game.hole.ballScreen());
      if (prev && Math.hypot(b.x - prev.x, b.y - prev.y) < 0.3) break;
      prev = b;
    }
  }
  // Real drag: press on the ball, move the held pointer until the game's own aim reads `angle` and `power`.
  // Returns the aim the game had at release.
  async function putt(angle, power, { shot = null, beforeRelease = null } = {}) {
    await faceFlag();
    const b = await G(() => window.game.hole.ballScreen());
    const max = await G(() => window.game.hole.maxDragPx());
    const len = 16 + Math.min(1, power) * (max - 16);
    await page.mouse.move(b.x, b.y);
    await page.mouse.down();
    const st = () => G(() => { const s = window.game.hole.input.state; return { mode: s.mode, dir: { ...s.dir }, power: s.power, cancel: s.cancel }; });
    const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
    const at = async (phi) => {
      const x = Math.max(1, Math.min(1279, b.x + Math.cos(phi) * len)), y = Math.max(1, Math.min(719, b.y + Math.sin(phi) * len));
      await page.mouse.move(x, y, { steps: 2 });
      const s = await st();
      return { s, err: wrap(Math.atan2(s.dir.z, s.dir.x) - angle) };
    };
    // straight down first (aims at the flag after F), then secant steps on the screen angle
    let p0 = Math.PI / 2, r0 = await at(p0);
    let p1 = p0 + 0.15, r1 = await at(p1);
    for (let k = 0; k < 25 && Math.abs(r1.err) > 0.0015; k++) {
      let slope = (r1.err - r0.err) / (p1 - p0);
      if (!isFinite(slope) || Math.abs(slope) < 0.05) slope = Math.sign(slope || 1) * 0.05;
      let p2 = p1 - r1.err / slope;
      if (Math.abs(p2 - p1) > 0.6) p2 = p1 + Math.sign(p2 - p1) * 0.6;
      p0 = p1; r0 = r1; p1 = p2; r1 = await at(p1);
    }
    const s = r1.s;
    if (shot) await snap(shot);
    if (beforeRelease) await beforeRelease(s);
    await page.mouse.up();
    shotN++;
    return { dir: s.dir, power: s.power, mode: s.mode, aimErrDeg: r1.err / D2R };
  }
  return { G, S, snap, putt, waitSettled, faceFlag };
}

const page = await openPage(null);
const dr = makeDriver(page, HOLES);
const { G, S, snap, putt, waitSettled } = dr;
const holeByName = (n) => [...HOLES, QA_HOLE].find((h) => h.name === n);
let predMiss = [];

// one real putt chosen by Node; checks strokes +1 (or +2 on a penalty) and that the browser matched Node
async function playPutt(label, choose, { shot = null } = {}) {
  const s0 = await S();
  const hole = holeByName(s0.name);
  const plan = choose(hole, s0);
  if (!plan) return { none: true, s0 };
  const aim = await putt(plan.angle, plan.power, { shot });
  const pred = simShot(hole, s0.p, { x: aim.dir.x, z: aim.dir.z }, aim.power);
  await page.waitForTimeout(150);
  await waitSettled();
  const s1 = await S();
  const gotPenalty = pred.oob ? 1 : 0;
  const okStroke = s1.strokes === s0.strokes + 1 + gotPenalty;
  const match = s1.status === 'sunk' ? pred.status === 'sunk' : dist2(s1.p, pred.end) < 0.05 && pred.status === s1.status;
  if (!match) predMiss.push(`${label}: browser ${P(s1.p)} ${s1.status} vs Node ${P(pred.end)} ${pred.status}`);
  console.log(`    ${label}: aim ${f1(Math.atan2(aim.dir.z, aim.dir.x) / D2R)}deg power ${f2(aim.power)} -> ${s1.status} at ${P(s1.p)} d ${f2(s1.d)} on ${s1.surf}, strokes ${s0.strokes} -> ${s1.strokes} (chip "${s1.chip}")${pred.oob ? ' [' + pred.oob + ']' : ''}${pred.lip ? ' [lip]' : ''}`);
  return { s0, s1, pred, aim, okStroke, match };
}
// scoring helpers for the planner
const SURF_COST = { green: 0, fairway: 0.5, rough: 4, sand: 8, rock: 3 };
function waypointsFor(hole) {
  if (hole === HOLES[1]) return [{ x: 46, z: 0 }, { x: 61.5, z: -0.3 }, { x: hole.cup[0], z: hole.cup[1], cup: true }];
  return [{ x: hole.cup[0], z: hole.cup[1], cup: true }];
}
function nextWaypoint(hole, p) {
  const w = waypointsFor(hole);
  return w.find((q) => q.cup || p.x < q.x - 1.5);
}
const approach = ({ allowSink = true, want = 0 } = {}) => (hole, s0) => {
  const t = nextWaypoint(hole, s0.p);
  const head = Math.atan2(t.z - s0.p.z, t.x - s0.p.x);
  const isCup = t.cup;
  const close = dist2(s0.p, t) < 6;
  return planShot(hole, s0.p, head, (res) => {
    if (res.oob) return null;
    if (res.status === 'sunk') return allowSink ? -1000 - (1 - (res.arrive ?? 0)) : null;
    const d = Math.hypot(res.end.x - t.x, res.end.z - t.z);
    return Math.abs(d - (isCup ? want : 0)) + (SURF_COST[res.surface] ?? 2);
  }, { spread: close ? 25 : 35, dA: close ? 0.5 : 1 });
};

const failures = [];
async function step(label, fn) { try { await fn(); } catch (e) { failures.push(`${label}: ${e.message.split('\n')[0]}`); check('next', false, `${label} threw: ${e.message.split('\n')[0]}`); } }

// ---------------------------------------------------------------- hole 1, first time: tee, strokes, lip-out, sink, card
let h1 = { strokes: 0 };
await step('hole 1', async () => {
  const s = await S();
  await snap('01-tee');
  const tee = holeStart(HOLES[0]);
  check('tee', s.idx === 0 && s.strokes === 0 && Math.abs(s.p.x - tee[0]) < 1e-6 && Math.abs(s.p.z - tee[2]) < 1e-6 && Math.abs(s.p.y - tee[1]) < 0.002 && s.rest && /Strokes\s*0/.test(s.chip),
    `browser: ${s.name} loads with the ball at rest on the tee ${P(s.p)} (tee ${P(tee)}), HUD "${s.holeChip}" / "${s.chip}", ${f1(s.d)} m to the cup (qa-h01-tee.png)`);
  // a real putt, then R (real key) mid-hole: back to the tee with 0 strokes
  const a = await playPutt('h1 putt (then R)', approach({ allowSink: false }));
  check('tee', a.okStroke && /Strokes\s*1/.test(a.s1.chip), `browser: first real putt -> strokes ${a.s0.strokes} -> ${a.s1.strokes}, HUD "${a.s1.chip}"`);
  await page.keyboard.press('r');
  await page.waitForTimeout(600);
  const sr = await S();
  check('next', sr.idx === 0 && sr.strokes === 0 && Math.abs(sr.p.x - tee[0]) < 1e-6 && Math.abs(sr.p.z - tee[2]) < 1e-6 && sr.rest,
    `browser: R mid-hole (after 1 putt, ball at ${P(a.s1.p)}) -> ${sr.name} again, ball back on the tee ${P(sr.p)}, strokes ${sr.strokes}`);
  // play to within 1-3 m of the cup without sinking
  let n = 0, last;
  for (; n < 8; n++) {
    const cur = await S();
    if (cur.d < 3.2 && cur.d > 0.5 && cur.surf === 'green') break;
    last = await playPutt(`h1 approach ${n + 1}`, approach({ allowSink: false, want: 2 }), { shot: n === 0 ? '02-aim' : null });
    if (!last.okStroke) check('tee', false, `browser: ${last.s0.strokes} -> ${last.s1.strokes} after one putt`);
  }
  const near = await S();
  check('tee', near.strokes === n, `browser: ${n} approach putts -> stroke counter ${near.strokes} ("${near.chip}"), one per putt`);
  // a firm putt that runs over the cup: must lip out (Node picks a power that crosses the cup fast)
  const toastsBefore = await G(() => window.__qaToasts.length);
  const lip = await playPutt('h1 hard putt over the cup', (hole, s0) => {
    const head = Math.atan2(hole.cup[1] - s0.p.z, hole.cup[0] - s0.p.x);
    return planShot(hole, s0.p, head, (res) => (res.lip && res.status === 'playing' && !res.oob && res.arrive > 3.4 && res.minD < 0.06 ? Math.abs(res.arrive - 3.9) + res.d * 0.1 : null), { spread: 1.5, dA: 0.25 });
  });
  if (lip.none) check('cup', false, 'browser: no lip-out putt available from where the ball stopped');
  else {
    await page.waitForTimeout(100);
    const toasts = await G((k) => window.__qaToasts.slice(k), toastsBefore);
    const lipLog = await G(() => window.game.hole.log.filter((e) => e.type === 'lipOut'));
    const shown = toasts.some((t) => /Lipped out/i.test(t.text) && t.op === '1');
    check('cup', lip.s1.status === 'playing' && lipLog.length >= 1 && shown && lip.pred.lip && lip.okStroke,
      `browser: a hard real putt crossing the cup at ${f2(lip.pred.arrive)} m/s lips out: still playing, ball ${f2(lip.s1.d)} m past, "Lipped out!" shown (${toasts.map((t) => t.text).filter(Boolean).slice(-1)[0] || 'none'}), lipOut events ${lipLog.length}`);
    await snap('03-after-lipout');
  }
  // now hole it, softly
  let sunk = null;
  for (let k = 0; k < 6; k++) {
    const cur = await S();
    if (cur.status === 'sunk') break;
    const res = await playPutt(`h1 putt to hole out ${k + 1}`, (hole, s0) => {
      const head = Math.atan2(hole.cup[1] - s0.p.z, hole.cup[0] - s0.p.x);
      const close = Math.hypot(hole.cup[0] - s0.p.x, hole.cup[1] - s0.p.z) < 8;
      // a gentle putt that drops (about 0.8 m/s at the cup); otherwise get closer
      return planShot(hole, s0.p, head, (r2) => (r2.oob ? null : r2.status === 'sunk' ? -100 + Math.abs((r2.arrive ?? 0) - 0.8) : Math.hypot(r2.end.x - hole.cup[0], r2.end.z - hole.cup[1]) + (SURF_COST[r2.surface] ?? 2)), { spread: close ? 20 : 35, dA: close ? 0.25 : 1 });
    }, { shot: k === 0 ? '04-aim-soft' : null });
    if (res.s1.status === 'sunk') sunk = res;
  }
  if (!sunk) { check('cup', false, 'browser: could not hole out on hole 1 in 6 more putts'); return; }
  const toasts = await G(() => window.__qaToasts.map((t) => t.text));
  check('cup', sunk.pred.status === 'sunk' && sunk.pred.arrive < 1.2 && toasts.some((t) => /In the hole/.test(t)),
    `browser: a soft real putt reaching the cup at ${f2(sunk.pred.arrive)} m/s drops in ("In the hole!" shown), ball drawn in the cup`);
  await page.waitForTimeout(500); await snap('05-in-the-cup');
  await page.waitForFunction(() => window.game.hole.cardMode === 'end', null, { timeout: 8000 });
  await page.waitForTimeout(300);
  await snap('06-hole1-card');
  const s2 = await S();
  h1.strokes = s2.strokes;
  const txt = await G(() => document.getElementById('hf-card-box').innerText);
  const name = scoreName(s2.strokes, 3);
  const diff = s2.strokes - 3, sg = diff === 0 ? 'E' : diff > 0 ? `+${diff}` : `${diff}`;
  const row = new RegExp(`Hole 1\\s+3\\s+${s2.strokes}\\s+${sg.replace('+', '\\+')}`);
  check('end', txt.includes(`${name}!`) && txt.includes(`${s2.strokes} stroke${s2.strokes === 1 ? '' : 's'} on a par 3`) && row.test(txt) && /Hole 2\s+5\s+–/.test(txt) && /Total\s+8\s+/.test(txt),
    `browser hole 1: holed in ${s2.strokes} on a par 3 -> card says "${txt.split('\n')[0]}" / "${txt.split('\n')[1]}", scorecard rows Hole 1 ${s2.strokes} ${sg}, Hole 2 –, Total (qa-h06-hole1-card.png)`);
  // the end card cannot be shot through: no more strokes
  check('end', s2.status === 'sunk' && s2.card === 'end', `browser: hole 1 status "${s2.status}", end card showing`);
});

// ---------------------------------------------------------------- Next hole button (mouse)
await step('next button', async () => {
  const btn = await page.$('#hf-next');
  const label = (await btn.innerText()).trim();
  const bb = await btn.boundingBox();
  await page.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2);
  await page.waitForTimeout(1200);
  const s = await S();
  const tee = holeStart(HOLES[1]);
  check('next', label.startsWith('Next hole') && s.idx === 1 && s.strokes === 0 && s.card === 'hidden' && Math.abs(s.p.x - tee[0]) < 1e-6 && Math.abs(s.p.z - tee[2]) < 1e-6 && s.rest,
    `browser: clicking "${label}" -> ${s.name} (par ${s.par}), ball on its tee ${P(s.p)}, strokes ${s.strokes}, card hidden`);
  check('tee', Math.abs(s.p.y - tee[1]) < 0.002 && /Strokes\s*0/.test(s.chip), `browser: ${s.name} starts on its tee (raised tee, y ${f2(s.p.y)}), HUD "${s.chip}"`);
  await snap('07-hole2-tee');
});

// ---------------------------------------------------------------- hole 2: water, chasm, the bridge, hole out
await step('hole 2', async () => {
  // into the pond from the tee
  const t0 = await G(() => window.__qaToasts.length);
  const w = await playPutt('h2 putt into the pond', (hole, s0) => planShot(hole, s0.p, Math.atan2(6.5 - s0.p.z, 27 - s0.p.x), (res, p) => (res.oob === 'water' ? p : null), { spread: 20, dA: 1 }));
  if (w.none) { check('oob', false, 'browser: no putt from the tee reaches the pond'); }
  else {
    const toasts = await G((k) => window.__qaToasts.slice(k), t0);
    const msg = toasts.find((t) => /water/i.test(t.text) && t.op === '1');
    const oobLog = await G(() => window.game.hole.log.filter((e) => e.type === 'outOfBounds'));
    const back = dist2(w.s1.p, w.s0.p) < 1e-6 && Math.abs(w.s1.p.y - w.s0.p.y) < 0.005;
    check('oob', back && w.s1.rest && w.s1.strokes === 2 && w.s1.penalties === 1 && !!msg && oobLog.at(-1)?.cause === 'water' && /Strokes\s*2/.test(w.s1.chip),
      `browser: a real putt into the pond -> ball back on its last spot (the tee) ${P(w.s1.p)} at rest, strokes 0 -> ${w.s1.strokes} ("${w.s1.chip}"), message "${msg?.text}"`);
    // catch the message on screen
    await snap('08-water-message');
  }
  // play down the fairway, then knock one into the chasm from a spot that is NOT the tee
  let chasmDone = false, tabDone = false;
  for (let n = 0; n < 14; n++) {
    const cur = await S();
    if (cur.status !== 'playing') break;
    if (!chasmDone && cur.p.x > 38 && cur.p.x < 51) {
      const t1 = await G(() => window.__qaToasts.length);
      const c = await playPutt('h2 putt into the chasm', (hole, s0) => planShot(hole, s0.p, Math.atan2(4 - s0.p.z, 55 - s0.p.x), (res, p) => (res.oob === 'chasm' ? p : null), { spread: 25, dA: 1 }));
      if (c.none) { console.log('    (no chasm putt from here, keep going)'); }
      else {
        chasmDone = true;
        const toasts = await G((k) => window.__qaToasts.slice(k), t1);
        const msg = toasts.find((t) => /chasm/i.test(t.text) && t.op === '1');
        const back = dist2(c.s1.p, c.s0.p) < 1e-6;
        check('oob', back && c.s1.rest && c.s1.strokes === c.s0.strokes + 2 && !!msg,
          `browser: a real putt into the chasm from the fairway ${P(c.s0.p)} -> back on that spot ${P(c.s1.p)} (not the tee), strokes ${c.s0.strokes} -> ${c.s1.strokes}, message "${msg?.text}"`);
        await snap('09-chasm-message');
        continue;
      }
    }
    if (cur.p.x > 57 && cur.p.x < 64 && !(await G(() => window.__qaBridgeShot))) { await snap('10-over-bridge'); await G(() => { window.__qaBridgeShot = true; }); }
    if (!tabDone && n >= 1) { tabDone = true; await page.keyboard.down('Tab'); await page.waitForTimeout(400); const pk = await S(); await snap('11-tab-scorecard'); await page.keyboard.up('Tab'); await page.waitForTimeout(300); const pk2 = await S();
      check('end', pk.card === 'peek' && pk2.card === 'hidden', `browser: holding Tab mid-hole shows the scorecard (${pk.card}), releasing hides it (${pk2.card}) (qa-h11-tab-scorecard.png)`); }
    const res = await playPutt(`h2 putt ${n + 1}`, approach({ allowSink: true }));
    if (!res.okStroke) check('tee', false, `browser hole 2: strokes ${res.s0.strokes} -> ${res.s1.strokes} after one putt (penalty ${res.pred.oob})`);
  }
  if (!chasmDone) check('oob', false, 'browser: never got a putt into the chasm on hole 2');
  if (!tabDone) check('end', false, 'browser: hole 2 ended before the Tab scorecard check ran');
  const s = await S();
  if (s.status !== 'sunk') { check('end', false, `browser: did not hole out on hole 2 (ball at ${P(s.p)}, d ${f1(s.d)} m)`); return; }
  await page.waitForFunction(() => window.game.hole.cardMode === 'end', null, { timeout: 8000 });
  await page.waitForTimeout(300);
  await snap('12-hole2-card');
  const txt = await G(() => document.getElementById('hf-card-box').innerText);
  const name = scoreName(s.strokes, 5), pen = s.penalties;
  const tot = h1.strokes + s.strokes, td = tot - 8, tsg = td === 0 ? 'E' : td > 0 ? `+${td}` : `${td}`;
  check('end', txt.includes(`${name}!`) && txt.includes(`${s.strokes} strokes on a par 5`) && (pen === 0 || txt.includes(`incl. ${pen} ${pen === 1 ? 'penalty' : 'penalties'}`)) && new RegExp(`Total\\s+8\\s+${tot}\\s+${tsg.replace('+', '\\+')}`).test(txt),
    `browser hole 2: holed in ${s.strokes} (incl. ${pen} penalties) on a par 5 -> "${txt.split('\n')[0]}" / "${txt.split('\n')[1]}", total ${tot} (${tsg}) over both holes (qa-h12-hole2-card.png)`);
});

// ---------------------------------------------------------------- after the last hole: play again; then Retry button, R and N keys
await step('play again / retry', async () => {
  const btn = await page.$('#hf-next');
  if (!btn) { check('next', false, 'no next button on the hole 2 card'); return; }
  const label = (await btn.innerText()).trim();
  const bb = await btn.boundingBox();
  await page.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2);
  await page.waitForTimeout(1200);
  const s = await S();
  const strokes = await G(() => window.game.hole.card.strokes('you'));
  check('next', /Play again from hole 1/.test(label) && s.idx === 0 && s.strokes === 0 && s.rest && strokes.every((x) => x === null),
    `browser: after hole 2 the button reads "${label}"; clicking it -> ${s.name}, strokes 0, scorecard cleared (${JSON.stringify(strokes)})`);
  // play hole 1 to the end again, then the Retry button
  for (let n = 0; n < 10; n++) {
    const cur = await S();
    if (cur.status !== 'playing') break;
    await playPutt(`h1 (round 2) putt ${n + 1}`, approach({ allowSink: true }));
  }
  await page.waitForFunction(() => window.game.hole.cardMode === 'end', null, { timeout: 10000 });
  const before = await S();
  const rb = await page.$('#hf-retry');
  const rl = (await rb.innerText()).trim();
  const rbb = await rb.boundingBox();
  await page.mouse.click(rbb.x + rbb.width / 2, rbb.y + rbb.height / 2);
  await page.waitForTimeout(1000);
  const s2 = await S();
  const row = await G(() => window.game.hole.card.strokes('you'));
  const tee = holeStart(HOLES[0]);
  check('next', /Retry/.test(rl) && s2.idx === 0 && s2.strokes === 0 && s2.status === 'playing' && s2.card === 'hidden' && Math.abs(s2.p.x - tee[0]) < 1e-6 && row[0] === null,
    `browser: holed hole 1 in ${before.strokes}; clicking "${rl}" -> ${s2.name} again, ball on the tee, strokes 0, its scorecard entry cleared`);
  await snap('13-after-retry');
  // N key mid-hole -> hole 2
  await page.keyboard.press('n');
  await page.waitForTimeout(1000);
  const s3 = await S();
  check('next', s3.idx === 1 && s3.strokes === 0 && s3.rest, `browser: N key -> ${s3.name}, strokes ${s3.strokes}, ball on the tee ${P(s3.p)}`);
});
await page.close();

// ---------------------------------------------------------------- a third hole that exists only as a data file
await step('data hole', async () => {
  const p3 = await openPage(QA_HOLE);
  const d3 = makeDriver(p3, [...HOLES, QA_HOLE]);
  const n = await p3.evaluate(() => window.game.hole.holes.length);
  await p3.keyboard.press('n'); await p3.waitForTimeout(800);
  await p3.keyboard.press('n'); await p3.waitForTimeout(1200);
  const s = await d3.S();
  check('data', n === 3 && s.idx === 2 && s.name === 'QA hole 3' && Math.abs(s.p.x) < 1e-6 && Math.abs(s.p.z) < 1e-6 && /Par 2/.test(s.holeChip),
    `browser: course.json + one new file the test wrote (qa-hole-3.json, served at the network level; no page code changed) -> ${n} holes; N, N -> "${s.holeChip}", ball on its tee ${P(s.p)}`);
  await d3.snap('14-data-hole');
  // hole it with one real putt
  const plan = planShot(QA_HOLE, s.p, 0, (res, p) => (res.status === 'sunk' ? res.arrive : null), { spread: 0, powers: Array.from({ length: 60 }, (_, k) => 0.1 + k * 0.005) });
  await d3.putt(plan.angle, plan.power);
  await p3.waitForFunction(() => window.game.hole.cardMode === 'end', null, { timeout: 20000 });
  await p3.waitForTimeout(300);
  const txt = await p3.evaluate(() => document.getElementById('hf-card-box').innerText);
  await d3.snap('15-data-hole-card');
  check('data', /QA hole 3\s+2\s+1\s+-1/.test(txt) && /Hole in one!/.test(txt), `browser: the new hole plays and scores like the others: card "${txt.split('\n')[0]}", row "QA hole 3 2 1 -1"`);
  await p3.close();
});
await browser.close();

check('tee', predMiss.length === 0, `every real putt in the browser ended where Node's replay of the same aim said (${shotN} putts; ${predMiss.length} differ${predMiss.length ? ': ' + predMiss.slice(0, 3).join('; ') : ''})`);
check('next', consoleErrors.length === 0, `no console errors during play (${consoleErrors.length}${consoleErrors.length ? ': ' + consoleErrors.slice(0, 3).join(' | ') : ''})`);

// ================================================================= PART C: earlier features' tests
if (!SKIP_OLD) {
  console.log('\nPART C: feature 02 QA test (it runs feature 01 QA test too)');
  const t0 = Date.now();
  const run = spawnSync(process.execPath, [path.join(ROOT, 'features/02-terrain-and-surfaces/test.mjs'), String(port)], { encoding: 'utf8', timeout: 1500000 });
  const out = (run.stdout || '') + (run.stderr || '');
  fs.writeFileSync(path.join(SHOTS, 'qa-hole-old-tests.log'), out);
  const summary = out.slice(out.lastIndexOf('SUMMARY')).split('\n').filter((l) => /^(PASS|FAIL)\b/.test(l));
  const fails = summary.filter((l) => l.startsWith('FAIL'));
  check('old', run.status === 0 && fails.length === 0 && summary.length >= 9,
    `feature 02 test.mjs (with feature 01 inside) exit ${run.status}, ${summary.length - fails.length}/${summary.length} items PASS in ${f1((Date.now() - t0) / 1000)} s${fails.length ? ': ' + fails.join(' | ') : ''} (log playtest/shots/qa-hole-old-tests.log)`);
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
fs.writeFileSync(path.join(SHOTS, 'qa-hole-results.json'), JSON.stringify(out, null, 2));
process.exit(out.every((o) => o.pass) ? 0 : 1);
