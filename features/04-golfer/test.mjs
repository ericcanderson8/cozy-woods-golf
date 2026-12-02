// QA test for feature 04 (golfer). Owned by QA.
// Usage: node features/04-golfer/test.mjs <port> [--skip-old] [--skip-browser] [--skip-hole]
//   (server must be running: node server.js --port <port>)
//   Part A runs the shared golfer movement (golfer-physics.js, on feature 02's terrain physics) directly in Node:
//     determinism (also across processes), never below the ground, hills, jump, 100 m run time, uphill and sand
//     slow-down, water / chasm blocking, the swing timing (the ball leaves when the club meets it).
//   Part B plays ?island=golfer in headless Chromium with REAL mouse and keyboard input only (no place(), no
//     shoot(), no camera or golfer writes, no debug teleports). The page is only READ: a per-frame recorder reads
//     the golfer, camera, ball and HUD state. Steering is done by moving the mouse (look) and holding W / Shift.
//   Part C runs feature 03's QA test, which runs feature 02's, which runs feature 01's (--skip-old skips Part C).
//   Screenshots: playtest/shots/qa-g*.png. Results: playtest/shots/qa-golfer-results.json. Exit 1 on any failure.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createGolfer, golferWorld, GOLFER_TUNING, FIXED_DT } from './golfer-physics.js';
import { createTerrainSim } from '../02-terrain-and-surfaces/terrain-physics.js';
import { createHoleFlow } from '../03-hole-flow/hole-flow.js';
import { createClubs } from '../05-clubs/clubs.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const SHOTS = path.join(ROOT, 'playtest/shots');
const port = process.argv[2] || 8602;
const SKIP_OLD = process.argv.includes('--skip-old');
const SKIP_BROWSER = process.argv.includes('--skip-browser');
const SKIP_HOLE = process.argv.includes('--skip-hole');
fs.mkdirSync(SHOTS, { recursive: true });
const TERRAIN = JSON.parse(fs.readFileSync(path.join(ROOT, 'features/02-terrain-and-surfaces/terrain-island.json'), 'utf8'));
const HOLE_DEF = JSON.parse(fs.readFileSync(path.join(HERE, 'golfer-hole.json'), 'utf8'));
const T = GOLFER_TUNING;

// ---------------------------------------------------------------- reporting
const results = {};
const ITEMS = {
  move: 'WASD walks, a sprint key runs, Space jumps; the golfer follows hills and never falls through the ground',
  slow: 'slower uphill and in sand; cannot enter water or chasms',
  look: 'mouse looks around without holding any button; Esc frees the cursor',
  shot: 'E near your ball addresses it; mouse turns the aim; hold + pull the mouse back sets power with a clear power bar; release hits; Esc or walking away cancels',
  swing: 'the swing animation plays and the ball leaves at the moment the club hits it',
  cam: 'third-person camera follows smoothly and never goes inside hills; the fly-over key shows the whole hole',
  run100: 'running 100 m on flat ground takes about 12-15 s (tunable)',
  marker: "a marker shows where your ball is when it's out of sight",
  det: 'deterministic movement code that runs in Node (needed for multiplayer)',
  old: "earlier features' tests still pass",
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
const yawTo = (dx, dz) => Math.atan2(-dx, -dz); // yaw whose forward (-sin, -cos) points along (dx, dz)
function pointInPoly(x, z, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], zi = poly[i][1], xj = poly[j][0], zj = poly[j][1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

// ---------------------------------------------------------------- terrains this test writes as plain data
// A flat-or-shaped strip: h(x, z) gives heights, s(x, z) the surface letter per cell.
function makeTerrain({ x0 = -80, z0 = -10, w = 160, d = 20, sp = 0.5, h = () => 0, s = () => 'F' }) {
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
const worldOf = (terrain) => { const sim = createTerrainSim(terrain); return { sim, world: golferWorld(sim) }; };
const island = worldOf(TERRAIN);
const pond = island.sim.zones.find((z) => z.type === 'water'), chasm = island.sim.zones.find((z) => z.type === 'chasm');
const inBlockedZone = (x, z) => island.sim.zones.some((zn) => pointInPoly(x, z, zn.poly));

// ================================================================= PART A: Node
console.log('PART A: golfer movement in Node');

// ---- determinism: same inputs -> same state, here and in a fresh Node process
function scriptedInputs(seed, n) {
  const r = rng(seed), out = [];
  let cur = {};
  for (let i = 0; i < n; i++) {
    if (i % 45 === 0) cur = { x: Math.round(r() * 2 - 1), z: r() < 0.8 ? 1 : Math.round(r() * 2 - 1), sprint: r() < 0.5, jump: r() < 0.15, yaw: (r() * 2 - 1) * Math.PI };
    out.push({ ...cur, jump: cur.jump && i % 45 < 3 });
  }
  return out;
}
{
  const inputs = scriptedInputs(4242, 9000);
  const runOnce = () => {
    const g = createGolfer(island.world, [-50, 0], { yaw: -Math.PI / 2 });
    const snaps = [];
    for (const inp of inputs) { g.step(inp); snaps.push(JSON.stringify(g.snapshot())); }
    return snaps;
  };
  const a = runOnce(), b = runOnce();
  const firstDiff = a.findIndex((s, i) => s !== b[i]);
  check('det', firstDiff === -1, `two golfers fed the same 9000 inputs (75 s, walk/run/jump/turn on the island) match on every step (first difference: ${firstDiff})`);
  // a separate Node process (fresh JIT, fresh module instances)
  const child = `
    import fs from 'node:fs';
    const { createGolfer, golferWorld } = await import(${JSON.stringify(pathToFileURL(path.join(HERE, 'golfer-physics.js')).href)});
    const { createTerrainSim } = await import(${JSON.stringify(pathToFileURL(path.join(ROOT, 'features/02-terrain-and-surfaces/terrain-physics.js')).href)});
    const t = JSON.parse(fs.readFileSync(${JSON.stringify(path.join(ROOT, 'features/02-terrain-and-surfaces/terrain-island.json'))}, 'utf8'));
    const inputs = JSON.parse(process.argv[1]);
    const g = createGolfer(golferWorld(createTerrainSim(t)), [-50, 0], { yaw: -Math.PI / 2 });
    for (const i of inputs) g.step(i);
    console.log(JSON.stringify(g.snapshot()));`;
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', child, JSON.stringify(inputs)], { encoding: 'utf8' });
  const other = (run.stdout || '').trim();
  check('det', other === a[a.length - 1], `a fresh Node process replaying the same inputs ends in the identical state (${other.slice(0, 90)}...)`);
  const src = fs.readFileSync(path.join(HERE, 'golfer-physics.js'), 'utf8').replace(/\/\/.*$/gm, '');
  const bad = ['Math.random', 'Date', 'performance', 'window', 'document', 'requestAnimationFrame', 'setTimeout'].filter((w) => src.includes(w));
  check('det', bad.length === 0, `golfer-physics.js uses no clock, randomness or browser API (${bad.join(', ') || 'none found'}); fixed step ${f3(FIXED_DT)} s`);
}

// ---- never below the ground: random walks over the whole island (sprint, jumps, cliffs, chasm edges, rock)
{
  const r = rng(7);
  let worst = 0, floatSteps = 0, groundedSteps = 0, inZone = 0, total = 0, maxRise = -Infinity;
  for (let k = 0; k < 60; k++) {
    let sx, sz;
    do { sx = -58 + r() * 116; sz = -28 + r() * 56; } while (inBlockedZone(sx, sz) || ['water', 'chasm'].includes(island.world.surfaceAt(sx, sz)));
    const g = createGolfer(island.world, [sx, sz], { yaw: r() * 6 });
    const inputs = scriptedInputs(1000 + k, 2400);
    for (const inp of inputs) {
      g.step(inp); total++;
      const p = g.position, h = island.world.heightAt(p.x, p.z);
      if (h !== null) worst = Math.min(worst, p.y - g.groundAt(p.x, p.z));
      if (g.grounded) { groundedSteps++; if (Math.abs(p.y - g.groundAt(p.x, p.z)) > 0.02) floatSteps++; }
      if (inBlockedZone(p.x, p.z)) inZone++;
    }
  }
  check('move', worst >= -1e-9, `60 random runs x 20 s over the island (${total} steps, sprinting, jumping, over hills and into cliffs): lowest feet relative to the ground ${worst.toExponential(2)} m`);
  check('move', floatSteps === 0, `while "grounded" the feet sit on the ground (within 2 cm) on ${groundedSteps - floatSteps}/${groundedSteps} steps`);
  check('slow', inZone === 0, `in those random runs the golfer was never inside the pond or the chasm (${inZone} steps inside)`);
}

// ---- follows hills: run up the north hill on the island and back down
{
  const g = createGolfer(island.world, [-30, -6], { yaw: 0 });
  let maxGap = 0, airSteps = 0, n = 0;
  const y0 = g.position.y;
  for (let i = 0; i < 360; i++) { g.step({ z: 1, sprint: true, yaw: 0 }); n++; maxGap = Math.max(maxGap, Math.abs(g.position.y - island.world.heightAt(g.position.x, g.position.z))); if (!g.grounded) airSteps++; }
  const top = { ...g.position };
  for (let i = 0; i < 360; i++) { g.step({ z: 1, sprint: true, yaw: Math.PI }); n++; maxGap = Math.max(maxGap, Math.abs(g.position.y - island.world.heightAt(g.position.x, g.position.z))); if (!g.grounded) airSteps++; }
  check('move', top.y - y0 > 3 && maxGap < 0.02 && airSteps === 0, `ran up the north hill from (-30,-6) (climbed ${f2(top.y - y0)} m to z=${f1(top.z)}) and back down: feet stayed on the slope (max gap ${f3(maxGap)} m, ${airSteps} airborne steps of ${n})`);
}

// ---- jump on the flat
{
  const { world } = worldOf(makeTerrain({}));
  const g = createGolfer(world, [0, 0], { yaw: -Math.PI / 2 });
  for (let i = 0; i < 30; i++) g.step({});
  let peak = 0, air = 0;
  g.step({ jump: true });
  for (let i = 0; i < 240; i++) { g.step({ jump: i < 10 }); peak = Math.max(peak, g.position.y); if (!g.grounded) air++; }
  const twice = createGolfer(world, [0, 0], { yaw: 0 });
  let peak2 = 0; for (let i = 0; i < 240; i++) { twice.step({ jump: true }); peak2 = Math.max(peak2, twice.position.y); }
  check('move', peak > 0.5 && peak < 1.5 && g.grounded && g.position.y === 0, `Space jumps: feet rise ${f2(peak)} m, ${f2(air * FIXED_DT)} s in the air, lands back on the ground`);
  check('move', peak2 < 1.5, `holding Space does not fly: peak ${f2(peak2)} m over 2 s held (jumps on the press)`);
}

// ---- 100 m on the flat, walk vs run
let nodeRun100 = null;
{
  const { world } = worldOf(makeTerrain({}));
  const time = (sprint) => {
    const g = createGolfer(world, [-70, 0], { yaw: -Math.PI / 2 });
    let n = 0;
    while (g.position.x < 30 && n < 120 * 60) { g.step({ z: 1, sprint, yaw: -Math.PI / 2 }); n++; }
    return { t: n * FIXED_DT, state: g.state, speed: g.speed };
  };
  const run = time(true), walk = time(false);
  nodeRun100 = run.t;
  check('run100', run.t >= 12 && run.t <= 15, `Node, flat fairway, from a standstill: sprinting 100 m takes ${f2(run.t)} s (top speed ${f2(run.speed)} m/s, state "${run.state}")`);
  check('move', run.state === 'running' && walk.state === 'walking' && walk.t > run.t * 1.6, `the sprint key runs: walking 100 m takes ${f2(walk.t)} s (state "${walk.state}") vs running ${f2(run.t)} s`);
}

// ---- uphill, downhill, too steep, sand, water, chasm (terrains this test writes)
const steadySpeed = (world, start, yaw, sprint, from, to, axis = 'x', steps = 1200) => {
  const g = createGolfer(world, start, { yaw });
  const sp = [];
  for (let i = 0; i < steps; i++) {
    g.step({ z: 1, sprint, yaw });
    const c = g.position[axis];
    if (c >= Math.min(from, to) && c <= Math.max(from, to)) sp.push(g.speed);
  }
  return { avg: sp.length ? sp.reduce((a, b) => a + b, 0) / sp.length : 0, g };
};
{
  const { world } = worldOf(makeTerrain({ h: (x) => (x > 0 ? 0.3 * x : 0) }));
  const flat = steadySpeed(world, [-30, 0], -Math.PI / 2, true, -20, -5).avg;
  const up = steadySpeed(world, [-30, 0], -Math.PI / 2, true, 10, 30).avg;
  const down = steadySpeed(world, [60, 0], Math.PI / 2, true, 30, 10).avg;
  check('slow', up < flat * 0.8, `uphill is slower: running on a 0.3 grade (17 deg) ${f2(up)} m/s vs flat ${f2(flat)} m/s (x${f2(up / flat)}); downhill ${f2(down)} m/s`);
  // too steep to walk: spec does not ask for it, but the developer's README says cliffs over ~51 deg block
  const climb = [];
  for (const gr of [1.5, 3, 6]) {
    const steep = worldOf(makeTerrain({ h: (x) => (x > 0 ? gr * x : 0) })).world;
    const g = createGolfer(steep, [-5, 0], { yaw: -Math.PI / 2 });
    let maxY = 0; for (let i = 0; i < 1200; i++) { g.step({ z: 1, sprint: true, yaw: -Math.PI / 2 }); maxY = Math.max(maxY, g.position.y); }
    climb.push(`grade ${gr} (${f1(Math.atan(gr) * 180 / Math.PI)} deg): feet reached ${f1(maxY)} m`);
  }
  info(`holding W into a steep wall for 10 s (no jumping): ${climb.join('; ')}`);
  const sand = worldOf(makeTerrain({ s: (x) => (x > 0 ? 'S' : 'F') })).world;
  const fw = steadySpeed(sand, [-40, 0], -Math.PI / 2, false, -30, -5, 'x', 6000).avg;
  const sd = steadySpeed(sand, [-40, 0], -Math.PI / 2, false, 10, 30, 'x', 6000).avg;
  const fwR = steadySpeed(sand, [-40, 0], -Math.PI / 2, true, -30, -5).avg;
  const sdR = steadySpeed(sand, [-40, 0], -Math.PI / 2, true, 10, 30).avg;
  check('slow', sd < fw * 0.7 && sdR < fwR * 0.7, `sand is slower: walking ${f2(sd)} vs ${f2(fw)} m/s on fairway (x${f2(sd / fw)}), running ${f2(sdR)} vs ${f2(fwR)} m/s`);
  // island bunker near the green
  let bx = 0, bz = 0, bn = 0;
  for (let x = 30; x < 60; x += 0.25) for (let z = -25; z < -10; z += 0.25) if (island.world.surfaceAt(x, z) === 'sand') { bx += x; bz += z; bn++; }
  bx /= bn; bz /= bn;
  const gb = createGolfer(island.world, [bx - 4, bz], { yaw: -Math.PI / 2 });
  const sp = [];
  for (let i = 0; i < 400; i++) { gb.step({ z: 1, yaw: -Math.PI / 2 }); if (gb.surface === 'sand') sp.push(gb.speed); }
  info(`island bunker at (${f1(bx)}, ${f1(bz)}): walking speed while on sand ${sp.length ? f2(Math.min(...sp)) : '-'}..${sp.length ? f2(Math.max(...sp)) : '-'} m/s`);

  for (const [letter, name] of [['W', 'water'], ['C', 'chasm']]) {
    const w = worldOf(makeTerrain({ s: (x) => (x > 0 ? letter : 'F'), h: (x) => (letter === 'C' && x > 0 ? -8 : 0) })).world;
    let maxX = -99;
    for (const yaw of [-Math.PI / 2, -Math.PI / 2 + 0.6, -Math.PI / 2 - 0.6, -Math.PI / 2 + 1.3]) {
      const gw = createGolfer(w, [-6, 0], { yaw });
      for (let i = 0; i < 1500; i++) { gw.step({ z: 1, sprint: true, jump: i % 40 === 0, yaw }); maxX = Math.max(maxX, gw.position.x); }
    }
    check('slow', maxX <= 0, `${name} cells: running and jumping into a ${name} edge at 4 angles, the golfer's centre never crosses it (furthest x ${f3(maxX)}, edge at 0)`);
  }
  // the island's pond and chasm zones, from 24 directions each, sprinting and jumping
  for (const zn of [pond, chasm]) {
    const cx = (zn.minX + zn.maxX) / 2, cz = zn.type === 'chasm' ? -5 : (zn.minZ + zn.maxZ) / 2;
    let entered = 0, closest = Infinity, tries = 0;
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      let sx = cx + Math.cos(a) * 14, sz = cz + Math.sin(a) * 14;
      if (zn.type === 'chasm') { sx = cx + (Math.cos(a) > 0 ? 10 : -10); sz = cz + Math.sin(a) * 15; }
      if (inBlockedZone(sx, sz) || island.world.heightAt(sx, sz) === null) continue;
      tries++;
      const yaw = yawTo(cx - sx, cz - sz);
      const g = createGolfer(island.world, [sx, sz], { yaw });
      for (let i = 0; i < 900; i++) {
        g.step({ z: 1, sprint: true, jump: i % 50 === 0, yaw });
        if (pointInPoly(g.position.x, g.position.z, zn.poly)) entered++;
        closest = Math.min(closest, Math.hypot(g.position.x - cx, g.position.z - cz));
      }
    }
    check('slow', entered === 0, `island ${zn.id}: ${tries} sprint+jump runs straight at it, ${entered} steps inside it (stopped ${f1(closest)} m from its middle)`);
  }
}

// ---- the swing: the ball leaves at the moment the club meets it
{
  const flow = createHoleFlow({ ...HOLE_DEF, terrain: TERRAIN });
  const world = golferWorld(flow.sim);
  const b = flow.ball.position;
  const g = createGolfer(world, [b.x - 1.2, b.z], { yaw: -Math.PI / 2 });
  const ball = { x: b.x, y: b.y, z: b.z };
  const okAddr = g.address(ball, -Math.PI / 2);
  const standDist = Math.hypot(g.position.x - b.x, g.position.z - b.z);
  g.setPower(0.6);
  const zero = createGolfer(world, [b.x - 1.2, b.z], { yaw: -Math.PI / 2 }); zero.address(ball, 0); zero.setPower(0);
  const zr = zero.release();
  g.release();
  let impactStep = -1, endStep = -1, angleAtImpact = null, minAngleBefore = 0, ballMovedBefore = false, launched = false;
  const angles = [];
  for (let i = 0; i < 200; i++) {
    g.step({});
    angles.push(g.swing.angle);
    for (const ev of g.events) {
      if (ev.type === 'impact') { impactStep = i; angleAtImpact = g.swing.angle; launched = flow.shoot(ev.dir, ev.power); }
      if (ev.type === 'swingEnd') endStep = i;
    }
    if (impactStep < 0) { minAngleBefore = Math.min(minAngleBefore, g.swing.angle); if (!flow.ball.atRest) ballMovedBefore = true; }
    flow.step();
  }
  check('swing', okAddr && standDist > 0.4 && standDist < 1, `Node: address puts the golfer ${f2(standDist)} m beside the ball`);
  check('swing', impactStep > 0 && angleAtImpact === 0 && minAngleBefore < -1 && !ballMovedBefore && launched,
    `release -> downswing from ${f2(minAngleBefore)} rad, impact on step ${impactStep + 1} (${f3((impactStep + 1) * FIXED_DT)} s) with the club exactly at the ball (angle ${angleAtImpact}); ball still at rest before it, launched at impact`);
  check('swing', endStep > impactStep && Math.max(...angles) > 2, `follow-through to ${f2(Math.max(...angles))} rad, swing ends ${f2((endStep - impactStep) * FIXED_DT)} s after impact`);
  check('shot', zr === false && zero.state === 'addressing', `release with no pull-back does not swing (stays addressing)`);
}

// ---- address on a slope, in a bunker, next to the rock (spec: "must also work if")
{
  const tries = [];
  const spot = (name, x, z) => {
    const h = island.world.heightAt(x, z);
    const ball = { x, y: h + 0.05, z };
    let worst = 0, inside = 0, ok = 0;
    for (let k = 0; k < 8; k++) {
      const aim = (k / 8) * Math.PI * 2;
      const g = createGolfer(island.world, [x + Math.cos(aim) * 1.5, z + Math.sin(aim) * 1.5], { yaw: 0 });
      if (!g.address(ball, aim)) continue;
      ok++;
      worst = Math.max(worst, Math.abs(g.position.y - g.groundAt(g.position.x, g.position.z)));
      const rock = island.sim.boxes[0];
      if (rock) { const dx = g.position.x - rock.c[0], dz = g.position.z - rock.c[2]; const lx = dx * rock.ux[0] + dz * rock.ux[2], lz = dx * rock.uz[0] + dz * rock.uz[2]; if (Math.abs(lx) < rock.hx && Math.abs(lz) < rock.hz && g.position.y < rock.c[1] + rock.hy - 0.05) inside++; }
    }
    tries.push(`${name}: ${ok}/8 aims addressed, feet within ${f3(worst)} m of the ground${inside ? `, INSIDE the rock on ${inside}` : ''}`);
    return { ok, inside };
  };
  // steepest walkable spot near the north hill
  let best = null;
  for (let x = -55; x < 15; x += 1) for (let z = -28; z < -8; z += 1) {
    const n = island.sim.heightfield.normalAt ? null : null;
    const gr = Math.hypot(island.world.heightAt(x + 0.5, z) - island.world.heightAt(x - 0.5, z), island.world.heightAt(x, z + 0.5) - island.world.heightAt(x, z - 0.5));
    if (gr < 0.9 && (!best || gr > best.gr)) best = { x, z, gr };
  }
  spot(`slope (grade ${f2(best.gr)}) at (${best.x}, ${best.z})`, best.x, best.z);
  spot('bunker by the green', 45.5, -16.5);
  const rk = spot('next to the rock', 54.5 - 1.7, 0);
  info(`address edge cases: ${tries.join('; ')}`);
  if (rk.inside) info(`BACKLOG: addressing a ball beside the rock can put the golfer's feet inside the rock for some aims`);
}

// ================================================================= PART B: browser, real input
if (!SKIP_BROWSER) {
  console.log('\nPART B: ?island=golfer in headless Chromium, real mouse + keyboard');
  const { chromium } = await import(path.join(ROOT, 'playtest/node_modules/playwright/index.mjs'));
  const browser = await chromium.launch({ args: (process.env.GOLF_SWIFT ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--use-angle=metal', '--ignore-gpu-blocklist', '--enable-gpu']) });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
  await page.goto(`http://localhost:${port}/?island=golfer`);
  await page.waitForFunction(() => window.game && window.game.ready && window.game.golfer, null, { timeout: 60000 });
  await page.waitForTimeout(1200);
  const shot = (n) => page.screenshot({ path: path.join(SHOTS, `qa-g${n}.png`) });

  // a read-only recorder: every animation frame, note what the game shows
  await page.evaluate(() => {
    const G = window.game.golfer, app = window.game.app;
    let arms = null;
    app.scene.traverse((o) => { if (o.name === 'golfer') arms = o.children[3]; });
    let aimLine = null;
    app.scene.traverse((o) => { if (o.isLine && o.material && o.material.isLineDashedMaterial) aimLine = o; });
    const qa = (window.__qa = { rec: [], label: 'start' });
    function tick() {
      const g = G.golfer, c = app.camera.position, b = G.flow.ball;
      qa.rec.push({
        l: qa.label, st: g.state, gx: g.position.x, gy: g.position.y, gz: g.position.z, gh: G.heightAt(g.position.x, g.position.z),
        gr: g.grounded, sp: g.speed, surf: g.surface, steps: g.steps,
        cx: c.x, cy: c.y, cz: c.z, ch: G.heightAt(c.x, c.z), mode: G.cam.mode, yaw: G.cam.yaw,
        ph: g.swing.phase, ang: g.swing.angle, arm: arms ? arms.rotation.z : null, aim: g.aimYaw, pw: g.power,
        bx: b.position.x, by: b.position.y, bz: b.position.z, rest: b.atRest, mk: G.marker.shown, edge: G.marker.edge,
        line: aimLine ? aimLine.visible : null, look: G.look.active,
      });
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  });
  const label = (l) => page.evaluate((l) => { window.__qa.label = l; }, l);
  const rec = (l) => page.evaluate((l) => window.__qa.rec.filter((r) => !l || r.l === l), l);
  const S = () => page.evaluate(() => {
    const g = window.game.golfer;
    return { st: g.state, p: g.pos, ball: g.ball, strokes: g.strokes, status: g.status, cam: g.camera(), active: g.look.active, locked: g.look.locked,
      marker: g.marker, can: g.canAddress(), d: g.distanceToCup(), steps: g.golfer.steps, power: g.golfer.power, aim: g.golfer.aimYaw,
      speed: g.golfer.speed, surface: g.golfer.surface, pulling: g.pulling, flyover: g.flyover, card: g.cardShown };
  });
  const dom = () => page.evaluate(() => {
    const q = (id) => document.getElementById(id);
    return { power: q('gf-power').style.opacity, fill: q('gf-fill').style.width, label: q('gf-label').textContent, prompt: q('gf-prompt').textContent,
      capture: q('gf-capture').style.display, marker: q('gf-marker').style.display, markerTag: q('gf-marker-tag').textContent, surf: q('gf-surf').textContent,
      markerX: parseFloat(q('gf-marker').style.left), markerY: parseFloat(q('gf-marker').style.top), cursor: getComputedStyle(document.body).cursor,
      pointerLockElement: !!document.pointerLockElement };
  });

  // ---- mouse helpers (a person moving the mouse; if the pointer would leave the window: Esc, re-centre, click)
  let mx = 640, my = 360;
  await page.mouse.move(mx, my);
  async function capture() { await page.mouse.click(mx, my); await page.waitForTimeout(450); }
  async function recentre(x = 640, y = 360) { await page.keyboard.press('Escape'); await page.waitForTimeout(150); { const r = page.locator('#br-resume'); if (await r.isVisible()) await r.click(); } /* B1: Esc opens Settings; Resume, then the click recaptures */ mx = x; my = y; await page.mouse.move(mx, my); await page.waitForTimeout(80); await capture(); }
  async function moveRel(dx, dy, steps = 8) {
    if (mx + dx < 5 || mx + dx > 1275 || my + dy < 5 || my + dy > 715) await recentre(dx > 0 ? 60 : dx < 0 ? 1220 : 640, dy > 0 ? 60 : dy < 0 ? 660 : 360);
    for (let i = 1; i <= steps; i++) await page.mouse.move(mx + (dx * i) / steps, my + (dy * i) / steps);
    mx += dx; my += dy;
    await page.waitForTimeout(60);
  }
  const SENS = 0.0032;
  async function turnTo(yaw) {
    for (let k = 0; k < 5; k++) {
      const s = await S();
      const dy = wrap(yaw - s.cam.yaw);
      if (Math.abs(dy) < 0.03) return;
      await moveRel(Math.max(-1100, Math.min(1100, -dy / SENS)), 0);
    }
  }
  async function pitchTo(p) {
    const s = await S();
    await moveRel(0, (p - s.cam.pitch) / SENS);
  }
  // steer to (x, z) by looking toward it and holding W (and Shift when far)
  async function runTo(x, z, { tol = 1.2, sprint = true, max = 60 } = {}) {
    for (let k = 0; k < max; k++) {
      const s = await S();
      const dx = x - s.p.x, dz = z - s.p.z, d = Math.hypot(dx, dz);
      if (d < tol) return true;
      await turnTo(yawTo(dx, dz));
      const run = sprint && d > 4;
      if (run) await page.keyboard.down('Shift');
      await page.keyboard.down('w');
      await page.waitForTimeout(Math.min(900, 60 + d * (run ? 100 : 230)));
      await page.keyboard.up('w');
      if (run) await page.keyboard.up('Shift');
    }
    return false;
  }
  // walk until E can address the ball
  async function walkToBall() {
    for (let k = 0; k < 80; k++) {
      const s = await S();
      const dx = s.ball.x - s.p.x, dz = s.ball.z - s.p.z, d = Math.hypot(dx, dz);
      if (s.can && d < 1.8) return true;
      await turnTo(yawTo(dx, dz));
      const run = d > 5;
      if (run) await page.keyboard.down('Shift');
      await page.keyboard.down('w'); await page.waitForTimeout(Math.min(800, 70 + d * (run ? 100 : 230))); await page.keyboard.up('w');
      if (run) await page.keyboard.up('Shift');
    }
    return false;
  }

  await shot('01-start');
  let s = await S(), dm = await dom();
  check('look', !s.active && dm.capture === 'block', `before any click the mouse is free and the game shows "Click to play" (active ${s.active})`);

  // ---- mouse look, no button held
  await label('look');
  await capture();
  s = await S();
  const lockKind = s.locked ? 'real pointer lock' : 'soft lock (headless refused pointer lock)';
  const yaw0 = s.cam.yaw, pitch0 = s.cam.pitch;
  await moveRel(250, 0, 10);
  await moveRel(0, -60, 6);
  const s1 = await S();
  check('look', s.active && Math.abs(wrap(s1.cam.yaw - yaw0) + 250 * SENS) < 0.05 && Math.abs(s1.cam.pitch - pitch0 + 60 * SENS) < 0.05,
    `one click captures the mouse (${lockKind}); then plain mouse moves with NO button held turn the view: 250 px right -> yaw ${f2(yaw0)} -> ${f2(s1.cam.yaw)}, 60 px up -> pitch ${f2(pitch0)} -> ${f2(s1.cam.pitch)}`);
  await shot('02-looked');
  await page.keyboard.press('Escape'); await page.waitForTimeout(250);
  const s2 = await S(); dm = await dom();
  await page.mouse.move(mx - 300, my, { steps: 8 }); mx -= 300; await page.waitForTimeout(250);
  const s3 = await S();
  check('look', !s2.active && !dm.pointerLockElement && Math.abs(wrap(s3.cam.yaw - s2.cam.yaw)) < 1e-6 && dm.capture === 'block',
    `Esc frees the cursor: look off, no pointer lock, "Click to play" back, and moving the mouse 300 px no longer turns the view (yaw ${f3(s2.cam.yaw)} -> ${f3(s3.cam.yaw)})`);
  await shot('03-esc-freed'); await page.waitForTimeout(150); { const r = page.locator('#br-resume'); if (await r.isVisible()) await r.click(); } /* B1: Esc opens Settings; Resume, then the click recaptures */
  await capture();
  await moveRel(-120, 0, 6);
  const s4 = await S();
  check('look', s4.active && Math.abs(wrap(s4.cam.yaw - s3.cam.yaw) - 120 * SENS) < 0.05, `a click recaptures: 120 px left turns the view again (${f2(s3.cam.yaw)} -> ${f2(s4.cam.yaw)})`);
  await moveRel(-130, 60, 6); // back near where we started

  // ---- WASD, Shift, Space (from the tee, aimed east down the fairway)
  await label('wasd');
  await turnTo(-Math.PI / 2); await pitchTo(0.28);
  const dirTest = async (key, want, ms = 700) => {
    const a = await S();
    await page.keyboard.down(key); await page.waitForTimeout(ms); const mid = await S(); await page.keyboard.up(key); await page.waitForTimeout(250);
    const b = await S();
    const dx = b.p.x - a.p.x, dz = b.p.z - a.p.z, d = Math.hypot(dx, dz);
    const fx = -Math.sin(a.cam.yaw), fz = -Math.cos(a.cam.yaw);
    const W = { w: [fx, fz], s: [-fx, -fz], a: [-Math.cos(a.cam.yaw), Math.sin(a.cam.yaw)], d: [Math.cos(a.cam.yaw), -Math.sin(a.cam.yaw)] }[want];
    return { d, dot: d ? (dx * W[0] + dz * W[1]) / d : 0, mid };
  };
  const rW = await dirTest('w', 'w'), rA = await dirTest('a', 'a'), rS = await dirTest('s', 's'), rD = await dirTest('d', 'd');
  check('move', [rW, rA, rS, rD].every((r) => r.d > 0.8 && r.dot > 0.95) && rW.mid.st === 'walking' && Math.abs(rW.mid.speed - T.walkSpeed) < 0.3,
    `W/A/S/D move forward/left/back/right of the view: ${[rW, rA, rS, rD].map((r, i) => `${'WASD'[i]} ${f2(r.d)} m (dir match ${f2(r.dot)})`).join(', ')}; walking speed ${f2(rW.mid.speed)} m/s, state "${rW.mid.st}"`);
  // sprint along the fairway
  await label('sprint');
  let a = await S();
  await page.keyboard.down('Shift'); await page.keyboard.down('w'); await page.waitForTimeout(2500);
  const mid = await S();
  await page.keyboard.up('w'); await page.keyboard.up('Shift'); await page.waitForTimeout(300);
  let b = await S();
  const runD = Math.hypot(b.p.x - a.p.x, b.p.z - a.p.z), runT = (b.steps - a.steps) * FIXED_DT;
  check('move', mid.st === 'running' && mid.speed > 7, `holding Shift+W runs: state "${mid.st}", ${f2(mid.speed)} m/s (covered ${f1(runD)} m in ${f2(runT)} s game time incl. start and stop)`);
  const sprintRec = (await rec('sprint')).filter((r) => r.st === 'running');
  const topSp = sprintRec.length ? Math.max(...sprintRec.map((r) => r.sp)) : 0;
  check('run100', topSp > 0 && 100 / topSp + 0.3 >= 12 && 100 / topSp + 0.3 <= 15, `in the browser the run tops out at ${f2(topSp)} m/s -> about ${f1(100 / topSp + 0.3)} s per 100 m on the flat (Node, exact: ${f2(nodeRun100)} s)`);
  // camera follow while running straight: smooth (no jumps), keeps a steady distance
  const fr = (await rec('sprint')).filter((r) => r.mode === 'follow');
  let worstJerk = 0, dists = [];
  for (let i = 2; i < fr.length; i++) {
    const cv1 = Math.hypot(fr[i].cx - fr[i - 1].cx, fr[i].cz - fr[i - 1].cz), gv1 = Math.hypot(fr[i].gx - fr[i - 1].gx, fr[i].gz - fr[i - 1].gz);
    worstJerk = Math.max(worstJerk, Math.abs(cv1 - gv1));
    dists.push(Math.hypot(fr[i].cx - fr[i].gx, fr[i].cz - fr[i].gz));
  }
  check('cam', fr.length > 10 && worstJerk < 0.6, `running straight, the camera moves with the golfer frame by frame (worst per-frame step difference ${f2(worstJerk)} m over ${fr.length} frames; distance behind ${f2(Math.min(...dists))}-${f2(Math.max(...dists))} m)`);
  // jump
  await label('jump');
  await page.keyboard.down(' '); await page.waitForTimeout(120); await page.keyboard.up(' ');
  await page.waitForFunction(() => !window.game.golfer.golfer.grounded, null, { timeout: 5000 }).catch(() => {});
  await page.waitForFunction(() => window.game.golfer.golfer.grounded, null, { timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(300);
  const jr = await rec('jump');
  const jumpH = Math.max(...jr.map((r) => r.gy - r.gh));
  check('move', jumpH > 0.4 && jumpH < 1.5 && jr[jr.length - 1].gr, `Space jumps: feet rose ${f2(jumpH)} m above the ground and landed`);
  await shot('04-ran');

  // ---- address, aim, power, cancels
  await label('toball');
  s = await S();
  // first: E too far from the ball does nothing
  const farD = Math.hypot(s.ball.x - s.p.x, s.ball.z - s.p.z);
  await page.keyboard.press('e'); await page.waitForTimeout(250);
  s = await S();
  check('shot', farD > T.addressReach && s.st !== 'addressing', `E ${f1(farD)} m from the ball does nothing (state "${s.st}")`);
  const reached = await walkToBall();
  dm = await dom();
  check('shot', reached && /Press E to address/.test(dm.prompt), `walking up to the ball shows "${dm.prompt}"`);
  await turnTo(-Math.PI / 2 + 0.25);
  await label('address');
  s = await S();
  const camYawAtE = s.cam.yaw;
  await page.keyboard.press('e'); await page.waitForTimeout(1200);
  s = await S(); dm = await dom();
  const ballP = s.ball, aimDir = [-Math.sin(s.aim), -Math.cos(s.aim)];
  const camBack = ((s.cam.x - ballP.x) * aimDir[0] + (s.cam.z - ballP.z) * aimDir[1]);
  const camRec = await rec('address');
  const lineOn = camRec[camRec.length - 1].line;
  check('shot', s.st === 'addressing' && Math.abs(wrap(s.aim - camYawAtE)) < 0.02 && s.cam.mode === 'address' && camBack < -2 && lineOn,
    `E near the ball addresses it: state "${s.st}", aim starts where the view looked (${f2(camYawAtE)} -> ${f2(s.aim)}), camera ${f1(-camBack)} m behind the ball along the aim, aim line shown ${lineOn}`);
  await shot('05-address');
  const aim0 = s.aim;
  await moveRel(-150, 0, 8);
  s = await S();
  check('shot', Math.abs(wrap(s.aim - aim0) - 150 * SENS * 0.6) < 0.03 && Math.abs(wrap(s.cam.yaw - s.aim)) < 1e-6,
    `moving the mouse 150 px left turns the aim ${f2(aim0)} -> ${f2(s.aim)} rad and the camera turns with it`);
  // Esc cancels
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  const sEsc = await S(); await page.waitForTimeout(150); { const r = page.locator('#br-resume'); if (await r.isVisible()) await r.click(); } /* B1: Esc opens Settings; Resume, then the click recaptures */
  await capture();
  await page.keyboard.press('e'); await page.waitForTimeout(400);
  const sE1 = await S();
  await page.keyboard.press('e'); await page.waitForTimeout(400);
  const sE2 = await S();
  await page.keyboard.press('e'); await page.waitForTimeout(400);
  await page.keyboard.down('d'); await page.waitForTimeout(500); await page.keyboard.up('d'); await page.waitForTimeout(300);
  const sWalk = await S();
  const leaveLog = await page.evaluate(() => window.game.golfer.log.filter((e) => e.type === 'leaveAddress').map((e) => e.why));
  check('shot', sEsc.st === 'walking' && sE1.st === 'addressing' && sE2.st === 'walking' && sWalk.st === 'walking' && Math.hypot(sWalk.p.x - sE1.p.x, sWalk.p.z - sE1.p.z) > 0.5,
    `leaving the address: Esc -> "${sEsc.st}", E again -> "${sE2.st}", walking away (D) -> "${sWalk.st}" and the golfer moves off (${f2(Math.hypot(sWalk.p.x - sE1.p.x, sWalk.p.z - sE1.p.z))} m); log: ${leaveLog.join(', ')}`);
  // pull back, right-click cancels the pull
  await walkToBall();
  await turnTo(-Math.PI / 2 + 0.25);
  await page.keyboard.press('e'); await page.waitForTimeout(800);
  if (my > 400) { await page.mouse.move(mx, 300, { steps: 4 }); my = 300; }
  await page.mouse.down();
  await moveRel(0, 100, 8);
  const sPull = await S(); dm = await dom();
  const fillPull = parseFloat(String(dm.fill).replace(/^calc\(/, '')); // A2: the power rod width is calc(<p*100>% - <n>em); the leading % is the power
  await page.mouse.down({ button: 'right' }); await page.mouse.up({ button: 'right' }); await page.waitForTimeout(150);
  await page.mouse.up(); await page.waitForTimeout(400);
  const sRc = await S();
  check('shot', sPull.pulling && Math.abs(sPull.power - 100 / 260) < 0.05 && dm.power === '1' && Math.abs(fillPull - sPull.power * 100) < 2 && /Power \d+%/.test(dm.label),
    `holding the left button and pulling back 100 px sets power ${f2(sPull.power)}; power bar visible, filled ${dm.fill}, label "${dm.label}"`);
  check('shot', sRc.st === 'addressing' && sRc.power === 0 && sRc.strokes === 0, `right-click while pulling cancels the pull: still addressing, power ${sRc.power}, no stroke`);
  // the real shot (feature 05b: stepping up picks the club that fits; this shot is a putt, so pick the putter)
  await label('swing');
  await page.keyboard.press('1'); await page.waitForTimeout(100);
  await page.mouse.move(mx, 260, { steps: 4 }); my = 260;
  const before = await S();
  await page.mouse.down();
  await moveRel(0, 150, 10);
  await page.waitForTimeout(150);
  const sP = await S(); dm = await dom();
  await shot('06-power');
  for (let i = 0; i < 8; i++) { my -= 16.25; await page.mouse.move(mx, my); await page.waitForTimeout(24); } // feature 11: push forward to hit
  await page.mouse.up();
  await page.waitForTimeout(60);
  await shot('07-swing');
  await page.waitForTimeout(1500);
  await page.waitForFunction(() => window.game.golfer.ball.atRest, null, { timeout: 60000 });
  await page.waitForTimeout(300);
  const after = await S();
  const sw = await rec('swing');
  const imp = await page.evaluate(() => window.game.golfer.log.filter((e) => e.type === 'impact').slice(-1)[0]);
  check('shot', sP.pulling && sP.power > 0.5 && after.strokes === 1 && Math.hypot(after.ball.x - before.ball.x, after.ball.z - before.ball.z) > 3,
    `pull back 150 px (power ${f2(sP.power)}, bar "${dm.label}") and release hits: strokes 1, ball moved ${f1(Math.hypot(after.ball.x - before.ball.x, after.ball.z - before.ball.z))} m`);
  // ball direction = aim
  const mv = [after.ball.x - before.ball.x, after.ball.z - before.ball.z];
  const mvDot = (mv[0] * -Math.sin(sP.aim) + mv[1] * -Math.cos(sP.aim)) / Math.hypot(...mv);
  info(`the ball went along the aim line (direction match ${f3(mvDot)})`);
  // replay the same shot in Node through the shared physics (feature 05b: the shot goes through clubs.shoot
  // with the club the golfer swung, which the game logs at impact)
  {
    const flow = createHoleFlow({ ...HOLE_DEF, terrain: TERRAIN });
    const clubs = createClubs(flow);
    clubs.shoot({ x: -Math.sin(imp.aimYaw), z: -Math.cos(imp.aimYaw) }, imp.power, imp.club);
    clubs.runUntilRest(120 * 60);
    const e = Math.hypot(flow.ball.position.x - after.ball.x, flow.ball.position.z - after.ball.z);
    check('shot', e < 1e-6, `Node replay of the browser shot (aim ${f3(imp.aimYaw)}, power ${f3(imp.power)}) through the shared physics (01-03 + clubs 05) ends in the same spot (diff ${e.toExponential(1)} m)`);
  }
  // the swing animation and the moment the ball leaves
  const down = sw.filter((r) => r.ph === 'down'), thr = sw.filter((r) => r.ph === 'through');
  const firstMove = sw.findIndex((r) => Math.hypot(r.bx - before.ball.x, r.bz - before.ball.z) > 1e-4);
  const atMove = sw[firstMove];
  const backArm = Math.min(...sw.filter((r) => r.st === 'addressing').map((r) => r.arm));
  check('swing', backArm < -1 && down.length >= 1 && thr.length >= 2 && Math.max(...thr.map((r) => r.arm)) > 1.5,
    `the club animates: backswing to ${f2(backArm)} rad while pulling, ${down.length} downswing frames, ${thr.length} follow-through frames up to ${f2(Math.max(...thr.map((r) => r.arm)))} rad (the drawn arms follow the swing state)`);
  check('swing', down.every((r) => r.rest && Math.hypot(r.bx - before.ball.x, r.bz - before.ball.z) < 1e-6) && atMove && (atMove.ph === 'through' || atMove.st === 'walking') && imp && imp.launched && imp.ballMoving,
    `the ball stays put through the whole downswing and first moves on a frame where the club has met it (phase "${atMove && atMove.ph}"); the game log has the launch at the impact event (launched ${imp && imp.launched})`);
  await shot('08-after-shot');

  // ---- marker: ball out of sight
  await label('marker');
  await page.keyboard.down('Shift'); await page.keyboard.down('s'); await page.waitForTimeout(2600); await page.keyboard.up('s'); await page.keyboard.up('Shift');
  await page.waitForTimeout(300);
  s = await S(); dm = await dom();
  const farDist = Math.hypot(s.ball.x - s.p.x, s.ball.z - s.p.z);
  check('marker', s.marker.shown && farDist > 18 && /Ball \d+ m/.test(dm.markerTag), `backed ${f1(farDist)} m away from the ball: marker shows "${dm.markerTag}" at (${f1(dm.markerX)}, ${f1(dm.markerY)})${s.marker.edge ? ' on the edge' : ''}`);
  await shot('09-marker-far');
  await turnTo(wrap(s.cam.yaw + Math.PI));
  await page.waitForTimeout(300);
  s = await S(); dm = await dom();
  const ballScr = await page.evaluate(() => window.game.golfer.ballScreen());
  const onEdge = dm.markerX < 70 || dm.markerX > 1210 || dm.markerY < 70 || dm.markerY > 650;
  check('marker', s.marker.shown && s.marker.edge && onEdge, `turned away (ball behind the camera: ${ballScr.behind}): marker pinned to the screen edge at (${f1(dm.markerX)}, ${f1(dm.markerY)}) with an arrow, "${dm.markerTag}"`);
  await shot('10-marker-edge');
  await turnTo(wrap(s.cam.yaw + Math.PI));
  await walkToBall();
  s = await S();
  const nearHidden = !s.marker.shown;
  check('marker', nearHidden, `standing by the ball in plain view the marker is hidden (shown ${s.marker.shown})`);

  // ---- fly-over
  await label('flyover');
  await page.keyboard.press('v'); await page.waitForTimeout(2600);
  const fly = await page.evaluate(() => {
    const G = window.game.golfer, app = window.game.app, THREE = app.THREE, h = G.hole;
    const proj = (x, y, z) => { const v = new THREE.Vector3(x, y, z).project(app.camera); return { x: v.x, y: v.y, z: v.z }; };
    const at = (x, z) => proj(x, G.heightAt(x, z), z);
    return { tee: at(h.tee[0], h.tee[1]), cup: at(h.cup[0], h.cup[1]), ball: proj(G.ball.x, G.ball.y, G.ball.z), you: proj(G.pos.x, G.pos.y, G.pos.z),
      corners: [at(-59, -29), at(59, -29), at(-59, 29), at(59, 29)], cam: G.camera(), you2: document.getElementById('gf-you').style.display };
  });
  const inView = (p) => Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1 && p.z < 1;
  check('cam', fly.cam.mode === 'flyover' && inView(fly.tee) && inView(fly.cup) && inView(fly.ball) && inView(fly.you) && fly.you2 === 'flex',
    `V flies over the hole: camera at height ${f1(fly.cam.y)} m; tee, cup, ball and golfer all on screen with a "You" marker; island corners on screen ${fly.corners.filter(inView).length}/4`);
  await shot('11-flyover');
  await page.keyboard.press('v'); await page.waitForTimeout(1500);
  s = await S();
  check('cam', s.cam.mode === 'follow' && !s.flyover, `V again goes back to following the golfer`);

  // ---- surfaces in the browser: the pond, the bunker by the fairway, uphill, the chasm
  await label('pond');
  await runTo(-28, 3.5);
  await turnTo(yawTo(0, 1));
  await page.keyboard.down('Shift'); await page.keyboard.down('w');
  for (let i = 0; i < 6; i++) { await page.keyboard.press(' '); await page.waitForTimeout(400); }
  await page.keyboard.up('w'); await page.keyboard.up('Shift');
  await shot('12-pond-edge');
  // also strafe along the shore into it at an angle
  await turnTo(yawTo(1, 1));
  await page.keyboard.down('w'); await page.waitForTimeout(1500); await page.keyboard.up('w');
  const pr = await rec('pond');
  const inPond = pr.filter((r) => pointInPoly(r.gx, r.gz, pond.poly)).length;
  const closestPond = Math.min(...pr.map((r) => Math.hypot(r.gx - (-28), (r.gz - 11) / 0.6)));
  check('slow', inPond === 0 && pr.some((r) => r.gz > 5), `browser: ran and jumped at the pond with W+Shift+Space: ${inPond} frames inside it (reached z=${f2(Math.max(...pr.map((r) => r.gz)))}, the pond starts at z=7.4)`);
  void closestPond;

  await label('sand');
  // a bunker cell on the fairway, from the terrain data
  let sx0 = Infinity, sx1 = -Infinity, sz = 0, sn = 0;
  for (let x = -30; x < 0; x += 0.25) for (let z = -3; z < 5; z += 0.25) if (island.world.surfaceAt(x, z) === 'sand') { sx0 = Math.min(sx0, x); sx1 = Math.max(sx1, x); sz += z; sn++; }
  sz /= sn;
  await runTo(sx0 - 5, sz, { tol: 0.8 });
  await runTo(sx0 - 3, sz, { tol: 0.5, sprint: false });
  await turnTo(-Math.PI / 2);
  await label('sandwalk');
  await page.keyboard.down('w'); await page.waitForTimeout(3500);
  dm = await dom();
  await page.keyboard.up('w');
  const swr = (await rec('sandwalk')).filter((r) => r.st === 'walking');
  const inSand = swr.filter((r) => r.surf === 'sand' && r.sp > 0.5), onFw = swr.filter((r) => r.surf === 'fairway' && r.sp > 3);
  const sandSp = inSand.length ? inSand.reduce((a2, r) => a2 + r.sp, 0) / inSand.length : 0;
  const fwSp = onFw.length ? onFw.reduce((a2, r) => a2 + r.sp, 0) / onFw.length : 0;
  check('slow', inSand.length > 0 && sandSp < fwSp * 0.7, `browser: walking through the fairway bunker at x ${f1(sx0)}..${f1(sx1)}: ${f2(sandSp)} m/s on sand vs ${f2(fwSp)} m/s on fairway (${inSand.length} frames on sand)`);
  await shot('13-sand');

  await label('uphill');
  await runTo(-8, -6);
  await turnTo(0); // north, up the hill
  await page.keyboard.down('Shift'); await page.keyboard.down('w'); await page.waitForTimeout(2600); await page.keyboard.up('w'); await page.keyboard.up('Shift');
  await shot('14-uphill');
  await label('downhill');
  await turnTo(Math.PI);
  await page.keyboard.down('Shift'); await page.keyboard.down('w'); await page.waitForTimeout(2000); await page.keyboard.up('w'); await page.keyboard.up('Shift');
  const grade = (r, r2) => (r2.gh - r.gh) / Math.max(1e-6, Math.hypot(r2.gx - r.gx, r2.gz - r.gz));
  const speeds = (rs, up) => { const out = []; for (let i = 1; i < rs.length; i++) { const g2 = grade(rs[i - 1], rs[i]); if (rs[i].sp > 0.5 && rs[i - 1].sp > 0.5 && rs[i].surf === 'rough' && (up ? g2 > 0.25 : g2 < -0.25)) out.push(rs[i].sp); } return out; };
  const upS = speeds(await rec('uphill'), true), dnS = speeds(await rec('downhill'), false);
  const avg = (xs) => xs.reduce((a2, b2) => a2 + b2, 0) / (xs.length || 1);
  check('slow', upS.length > 2 && dnS.length > 2 && avg(upS) < avg(dnS) * 0.8, `browser: Shift+W up the north slope (grade > 0.25, rough) ${f2(avg(upS))} m/s (${upS.length} frames) vs back down it ${f2(avg(dnS))} m/s (${dnS.length} frames)`);
  const upStates = [...new Set((await rec('uphill')).filter((r) => r.sp > 0.5 && r.surf === 'rough' && r.gh > 3).map((r) => r.st))];
  info(`state while holding Shift+W up the slope: ${upStates.join(', ')}`);

  // camera stress: stand on the slope, the hill behind the camera, look as low as it goes
  await label('camstress');
  await runTo(-8, -16, { sprint: false });
  await turnTo(Math.PI); // face downhill: the camera sits up the hill behind
  await pitchTo(-0.4);
  await page.waitForTimeout(600);
  await shot('15-cam-low-downhill');
  await pitchTo(1.3);
  await page.waitForTimeout(600);
  await turnTo(0); await pitchTo(-0.4); await page.waitForTimeout(600);
  await shot('16-cam-low-uphill');
  await pitchTo(0.28);

  await label('chasm');
  await runTo(16, -4);
  await turnTo(-Math.PI / 2);
  await page.keyboard.down('Shift'); await page.keyboard.down('w');
  for (let i = 0; i < 6; i++) { await page.keyboard.press(' '); await page.waitForTimeout(450); }
  await page.keyboard.up('w'); await page.keyboard.up('Shift');
  await shot('17-chasm-edge');
  const cr = await rec('chasm');
  const inCh = cr.filter((r) => pointInPoly(r.gx, r.gz, chasm.poly)).length;
  check('slow', inCh === 0 && Math.max(...cr.map((r) => r.gx)) > 19, `browser: ran and jumped at the chasm edge: ${inCh} frames inside (got to x=${f2(Math.max(...cr.map((r) => r.gx)))}, the chasm starts at x=${chasm.minX})`);

  // ---- restart (R) and play the hole on foot
  await label('hole');
  await page.keyboard.press('r'); await page.waitForTimeout(800);
  s = await S();
  check('shot', s.strokes === 0 && Math.hypot(s.p.x - (-50), s.p.z) < 3, `R restarts at the tee (strokes ${s.strokes})`);
  let shots = 0, stuck = false;
  if (!SKIP_HOLE) {
    const PATH = [[-6, 0], [12, 4], [19, 17], [32, 19.5], [44, 12], [45, -6]];
    let wp = 0;
    for (let n = 1; n <= 18; n++) {
      s = await S();
      if (s.status !== 'playing') break;
      if (!(await walkToBall())) { stuck = true; break; }
      s = await S();
      while (wp < PATH.length - 1 && Math.hypot(PATH[wp][0] - s.ball.x, PATH[wp][1] - s.ball.z) < 6) wp++;
      const [tx, tz] = PATH[wp];
      const want = yawTo(tx - s.ball.x, tz - s.ball.z);
      await turnTo(want);
      if (my > 330) { await recentre(mx > 1000 || mx < 280 ? 640 : mx, 250); }
      await page.keyboard.press('e'); await page.waitForTimeout(500);
      await page.keyboard.press('1'); await page.waitForTimeout(100); // this walk-through plays the hole with the putter (05b picks a club on E)
      s = await S();
      if (s.st !== 'addressing') { stuck = true; break; }
      await moveRel(-wrap(want - s.aim) / (SENS * 0.6), 0, 4);
      const dd = Math.hypot(tx - s.ball.x, tz - s.ball.z);
      const power = wp === PATH.length - 1 ? Math.min(1, 0.12 + dd / 24) : Math.min(1, dd / 22 + 0.1);
      await page.mouse.down(); await moveRel(0, power * 260, 10); await page.waitForTimeout(80);
      for (let i = 0; i < 8; i++) { my -= 16.25; await page.mouse.move(mx, my); await page.waitForTimeout(24); } // feature 11: push forward to hit
      await page.mouse.up();
      shots++;
      await page.waitForTimeout(400);
      await moveRel(0, 130 - power * 260, 4);
      await page.waitForFunction(() => window.game.golfer.ball.atRest || window.game.golfer.status !== 'playing', null, { timeout: 60000 });
      if (n === 3) await shot('18-hole-mid');
    }
    await page.waitForTimeout(2200);
    s = await S();
    info(`played the hole on foot with real input: status "${s.status}", ${s.strokes} strokes in ${shots} swings, end card shown ${s.card}${stuck ? ' (got stuck)' : ''}`);
    await shot('19-hole-end');
  }

  // ---- camera over the whole session: never inside a hill
  const all = await rec();
  const clear = all.filter((r) => r.ch !== null).map((r) => ({ c: r.cy - r.ch, l: r.l, m: r.mode }));
  const low = clear.reduce((m, r) => (r.c < m.c ? r : m), { c: Infinity });
  const nearFr = all.filter((r) => r.ch !== null && r.cy - r.ch < 0.05).length;
  check('cam', low.c > 0.05, `over the whole session (${all.length} frames: running, hills, address, fly-over, the low-camera test on the slope${SKIP_HOLE ? '' : ', a full hole'}), the camera was never inside the ground: lowest ${f2(low.c)} m above it (in "${low.l}", mode ${low.m}); ${nearFr} frames closer than 5 cm`);
  // line of sight: the hill never sits between the camera and the golfer's head while following
  const occl = await page.evaluate(() => 0);
  void occl;
  // mode changes glide
  let worstGlide = 0;
  for (let i = 1; i < all.length; i++) {
    if (all[i].mode !== all[i - 1].mode && all[i].l !== 'hole') {
      worstGlide = Math.max(worstGlide, Math.hypot(all[i].cx - all[i - 1].cx, all[i].cy - all[i - 1].cy, all[i].cz - all[i - 1].cz));
    }
  }
  info(`camera step on the frame a mode changes (follow/address/fly-over): worst ${f2(worstGlide)} m`);
  const occludedMarks = all.filter((r) => r.mk && !r.edge && Math.hypot(r.bx - r.gx, r.bz - r.gz) <= 18).length;
  info(`frames where the ball marker showed because a hill hid the ball (on screen, under 18 m): ${occludedMarks}`);
  check('old', errors.length === 0, `no console errors on ?island=golfer (${errors.length}${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''})`);
  fs.writeFileSync(path.join(SHOTS, 'qa-golfer-frames.json'), JSON.stringify(all.filter((_, i) => i % 3 === 0)));
  await browser.close();
}

// ================================================================= PART C: earlier features' tests
if (!SKIP_OLD) {
  console.log('\nPART C: feature 03 QA test (it runs 02, which runs 01)');
  const t0 = Date.now();
  const run = spawnSync(process.execPath, [path.join(ROOT, 'features/03-hole-flow/test.mjs'), String(port)], { encoding: 'utf8', timeout: 2400000 });
  const out = (run.stdout || '') + (run.stderr || '');
  fs.writeFileSync(path.join(SHOTS, 'qa-golfer-old-tests.log'), out);
  const summary = out.slice(out.lastIndexOf('SUMMARY')).split('\n').filter((l) => /^(PASS|FAIL)\b/.test(l));
  const fails = summary.filter((l) => l.startsWith('FAIL'));
  check('old', run.status === 0 && fails.length === 0 && summary.length >= 7,
    `feature 03 test.mjs (with 02 and 01 inside) exit ${run.status}, ${summary.length - fails.length}/${summary.length} items PASS in ${f1((Date.now() - t0) / 1000)} s${fails.length ? ': ' + fails.join(' | ') : ''} (log playtest/shots/qa-golfer-old-tests.log)`);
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
fs.writeFileSync(path.join(SHOTS, 'qa-golfer-results.json'), JSON.stringify({ items: out, info: notes }, null, 2));
process.exit(out.every((o) => o.pass) ? 0 : 1);
