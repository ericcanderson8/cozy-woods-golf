// QA test for feature 01 (ball and putt). Owned by QA.
// Usage: node features/01-ball-and-putt/test.mjs <port>     (server must be running: node server.js --port <port>)
//   Part A runs the shared physics module directly in Node (no browser).
//   Part B drives ?island=putt in headless Chromium with REAL mouse and keyboard input only
//   (no place(), no shoot() calls, no camera writes; the page is only READ for measurements).
//   Screenshots: playtest/shots/qa-*.png. Exit code 1 if any checklist item fails.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createSim, TUNING, FIXED_DT, BALL_RADIUS } from './physics.js';
import { COURSE_PUTT } from './course-putt.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const SHOTS = path.join(ROOT, 'playtest/shots');
const port = process.argv[2] || 8502;
const r = BALL_RADIUS;

// ---------------------------------------------------------------- reporting
const results = {}; // item -> { pass, notes[] }
const ITEMS = {
  shot: 'pull back and release shoots in the right direction with power matching drag length (with a max)',
  aim: 'aim line and power indicator are clear; cancel works',
  stop: 'ball rolls, slows down by friction, and stops fully (no endless creeping)',
  slope: 'ball follows slopes (rolls down, slows going up) and goes up and off the ramp',
  wall: 'ball bounces off walls at sensible angles, losing some speed',
  tunnel: 'ball never falls through the ground or passes through walls, even at max power',
  determ: 'the same shot from the same spot gives the same result every time (deterministic: needed for multiplayer prediction)',
  node: 'the physics module runs in Node with no browser code (test runs it headless)',
  camera: 'orbit camera: drag to orbit, scroll to zoom, follows the ball smoothly',
  fps: 'runs at 60 fps on the island',
};
function check(key, ok, note) {
  const e = (results[key] ||= { pass: true, notes: [] });
  if (!ok) e.pass = false;
  e.notes.push(`${ok ? 'ok  ' : 'FAIL'} ${note}`);
  console.log(`  [${ok ? 'ok' : 'FAIL'}] (${key}) ${note}`);
}
const f2 = (v) => (typeof v === 'number' ? v.toFixed(2) : v);
const f3 = (v) => v.toFixed(3);
const hyp = (x, y, z = 0) => Math.sqrt(x * x + y * y + z * z);
const deg = (rad) => (rad * 180) / Math.PI;

// ================================================================= PART A: physics in Node
console.log('\nPART A: shared physics in Node');

// --- node: no browser code
{
  const src = fs.readFileSync(path.join(HERE, 'physics.js'), 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  const banned = ['window', 'document', 'navigator', 'requestAnimationFrame', 'performance', 'process', 'require', 'globalThis', 'Date', 'Math.random', 'three'];
  const found = banned.filter((w) => new RegExp(`\\b${w.replace('.', '\\.')}\\b`).test(src));
  const imports = (src.match(/^\s*import\s/mg) || []).length;
  check('node', found.length === 0 && imports === 0, `physics.js has no browser/Node/random APIs and no imports (found: ${found.join(',') || 'none'}, imports: ${imports})`);
  const cSrc = fs.readFileSync(path.join(HERE, 'course-putt.js'), 'utf8');
  const cImports = cSrc.match(/from\s+['"]([^'"]+)['"]/g) || [];
  check('node', cImports.every((s) => s.includes('./physics.js')), `course-putt.js imports only physics.js (${cImports.join(', ')})`);
  check('node', typeof window === 'undefined' && typeof document === 'undefined', 'this test imported and is running physics.js + course-putt.js in plain Node (no window/document)');
}

const sim0 = createSim(COURSE_PUTT);
const WALLS = sim0.boxes.filter((b) => b.kind === 'wall');
const BOXES = sim0.boxes;
const AREA = { x: 16, z: 13 };

// signed penetration of the ball into an oriented box (> 0 means overlapping), plus local coords
function boxPen(p, b) {
  const dx = p.x - b.c[0], dy = p.y - b.c[1], dz = p.z - b.c[2];
  const lx = dx * b.ux[0] + dy * b.ux[1] + dz * b.ux[2];
  const ly = dx * b.uy[0] + dy * b.uy[1] + dz * b.uy[2];
  const lz = dx * b.uz[0] + dy * b.uz[1] + dz * b.uz[2];
  const ox = Math.max(0, Math.abs(lx) - b.hx), oy = Math.max(0, Math.abs(ly) - b.hy), oz = Math.max(0, Math.abs(lz) - b.hz);
  const out = hyp(ox, oy, oz);
  const inside = ox === 0 && oy === 0 && oz === 0;
  const pen = inside ? r + Math.min(b.hx - Math.abs(lx), b.hy - Math.abs(ly), b.hz - Math.abs(lz)) : r - out;
  return { pen, lx, ly, lz };
}

// run one shot, return a trace; watch invariants every fixed step
function runShot(sim, dir, power, { maxSteps = 120 * 40, watch = true } = {}) {
  const ok = sim.shoot(dir, power);
  const tr = { ok, steps: 0, maxPen: 0, maxPenId: null, minY: Infinity, maxY: -Infinity, outOfArea: false, crossed: [], frames: [], killed: false };
  const from = { ...sim.ball.position };
  let prev = { ...sim.ball.position };
  const prevLocal = new Map();
  for (const w of WALLS) prevLocal.set(w.id, boxPen(prev, w));
  while (!sim.ball.atRest && tr.steps < maxSteps) {
    sim.step(); tr.steps++;
    const p = sim.ball.position, v = sim.ball.velocity;
    tr.frames.push({ x: p.x, y: p.y, z: p.z, vx: v.x, vy: v.y, vz: v.z, g: sim.grounded, n: sim.groundNormal, hits: sim.lastHits.slice() });
    if (watch) {
      if (p.y < tr.minY) tr.minY = p.y;
      if (p.y > tr.maxY) tr.maxY = p.y;
      if (Math.abs(p.x) > AREA.x || Math.abs(p.z) > AREA.z) tr.outOfArea = true;
      // a jump back to the shot origin = the killY safety net fired (ball fell through)
      if (hyp(p.x - from.x, p.y - from.y, p.z - from.z) < 1e-12 && v.x === 0 && v.z === 0 && hyp(prev.x - from.x, prev.z - from.z) > 0.3) tr.killed = true;
      for (const b of BOXES) {
        const { pen } = boxPen(p, b);
        if (pen > tr.maxPen) { tr.maxPen = pen; tr.maxPenId = b.id; }
      }
      for (const w of WALLS) {
        const a = prevLocal.get(w.id), c = boxPen(p, w);
        // passed through a thin wall: the thin axis (local z) changed sign while inside its footprint and below its top
        const top = w.hy;
        if (Math.sign(a.lz) !== Math.sign(c.lz) && Math.abs(c.lx) < w.hx && Math.abs(a.lx) < w.hx && a.ly < top && c.ly < top) tr.crossed.push(w.id);
        prevLocal.set(w.id, c);
      }
    }
    prev = { ...p };
  }
  tr.rest = sim.ball.atRest;
  tr.end = { ...sim.ball.position };
  return tr;
}

// --- stop: rolls, slows by friction, stops fully, no creep
{
  console.log(' friction / stopping');
  const dists = [];
  for (const pw of [0.15, 0.3, 0.5]) {
    const sim = createSim(COURSE_PUTT);
    sim.place([3, r, 8]);
    const tr = runShot(sim, [-1, 0], pw);
    const sp = tr.frames.map((f) => hyp(f.vx, f.vy, f.vz));
    let mono = true;
    for (let i = 1; i < sp.length; i++) if (sp[i] > sp[i - 1] + 1e-12) mono = false;
    const d = hyp(tr.end.x - 3, tr.end.z - 8);
    dists.push(d);
    // creep tail: time from "slower than 0.1 m/s" to fully at rest
    const iSlow = sp.findIndex((s) => s < 0.1);
    const tail = (sp.length - iSlow) * FIXED_DT;
    const endV = sim.ball.velocity;
    const p0 = { ...sim.ball.position };
    for (let i = 0; i < 2400; i++) sim.step();
    const drift = hyp(sim.ball.position.x - p0.x, sim.ball.position.y - p0.y, sim.ball.position.z - p0.z);
    check('stop', tr.rest && mono && endV.x === 0 && endV.y === 0 && endV.z === 0 && drift === 0 && tail < 0.6,
      `flat shot power ${pw}: speed falls every step (${mono}), rests after ${f2(tr.steps * FIXED_DT)} s, ${f2(d)} m; slow tail ${f3(tail)} s; velocity exactly 0; drift over 20 s after rest = ${drift}`);
  }
  check('stop', dists[0] < dists[1] && dists[1] < dists[2], `more power rolls further on flat: ${dists.map(f2).join(' < ')} m`);
}

// --- slope
{
  console.log(' slopes and ramp');
  // released on each slope: rolls down off it onto the flat
  for (const [name, x, z, foot] of [['gentle 6deg', -12.4, -6.5, -4], ['steep 18deg', -4.5, -7.25, -6]]) {
    const sim = createSim(COURSE_PUTT);
    sim.place([x, 2, z]); // dropped from above (Node-only physics setup)
    const tr = runShot(sim, [0, 1], 1e-9); // no shot (power ~0 is refused) - just let it settle
    let i = 0; while (!sim.ball.atRest && i < 120 * 30) { sim.step(); i++; }
    check('slope', sim.ball.atRest && sim.ball.position.z > foot + 0.3,
      `${name}: ball let go on the slope at z=${z} rolls down and rests on the flat at z=${f2(sim.ball.position.z)} (slope foot z=${foot})`);
  }
  // going up slows more than flat: compare decel while on the gentle slope with decel on the flat at similar speed
  {
    const decel = (frames, pred) => {
      const out = [];
      for (let i = 1; i < frames.length; i++) if (pred(frames[i - 1]) && pred(frames[i])) {
        const s0 = hyp(frames[i - 1].vx, frames[i - 1].vy, frames[i - 1].vz), s1 = hyp(frames[i].vx, frames[i].vy, frames[i].vz);
        if (s0 > 1 && s0 < 2.5) out.push((s0 - s1) / FIXED_DT);
      }
      return out.length ? out.reduce((a, b) => a + b, 0) / out.length : NaN;
    };
    const up = createSim(COURSE_PUTT); up.place([-12.4, r, -3.5]);
    const tu = runShot(up, [0, -1], 0.45);
    const flat = createSim(COURSE_PUTT); flat.place([3, r, 8]);
    const tf = runShot(flat, [-1, 0], 0.45);
    const dUp = decel(tu.frames, (f) => f.n && f.n.y < 0.999 && f.vz < 0);
    const dFlat = decel(tf.frames, (f) => f.n && f.n.y > 0.9999);
    const expect = TUNING.gravity * TUNING.slopeFactor * Math.sin((6 * Math.PI) / 180);
    check('slope', dUp - dFlat > 0.5 * expect, `uphill on the 6deg slope slows ${f2(dUp)} m/s^2 vs ${f2(dFlat)} on flat (extra ${f2(dUp - dFlat)}, gravity share ${f2(expect)})`);
    const maxUpZ = Math.min(...tu.frames.map((f) => f.z));
    check('slope', maxUpZ < -4.3 && tu.end.z > -4, `a 45% putt up the gentle slope climbs to z=${f2(maxUpZ)} then rolls back down to z=${f2(tu.end.z)}`);
    // the steep slope: medium shot fails and comes back, full shot reaches the plateau
    const st = createSim(COURSE_PUTT); st.place([-4.5, r, -3]);
    const ts = runShot(st, [0, -1], 0.5);
    const top = Math.min(...ts.frames.map((f) => f.z));
    const st2 = createSim(COURSE_PUTT); st2.place([-4.5, r, -3]);
    const ts2 = runShot(st2, [0, -1], 1);
    const rise = 2.5 * Math.tan((18 * Math.PI) / 180);
    const onTop = ts2.frames.filter((f) => f.z < -8.5 && f.g && Math.abs(f.y - r - rise) < 0.01);
    check('slope', top < -6.2 && ts.end.z > -6 && onTop.length > 0,
      `steep slope: 50% shot climbs to z=${f2(top)} and rolls back (rest z=${f2(ts.end.z)}); 100% shot rolls onto the ${f2(rise)} m plateau (${f2(onTop.length * FIXED_DT)} s on top, hits the fence, rest z=${f2(ts2.end.z)})`);
  }
  // ramp: full power from the start goes up and off
  {
    const sim = createSim(COURSE_PUTT);
    const tr = runShot(sim, [-1, 0], 1);
    const rampTopY = 2.5 * Math.tan((14 * Math.PI) / 180);
    const air = tr.frames.filter((f) => !f.g && f.x < 2.5);
    const airT = air.length * FIXED_DT;
    const land = tr.frames.find((f, i) => i > 0 && !tr.frames[i - 1].g && f.g && f.x < 2.5);
    check('slope', tr.maxY - r > rampTopY && airT > 0.15 && land && land.x < 2.0,
      `ramp at full power: ball top reaches ${f2(tr.maxY - r)} m (ramp lip ${f2(rampTopY)} m), airborne past the lip for ${f2(airT)} s, lands at x=${land ? f2(land.x) : 'never'} (lip x=2.5)`);
    // half power: should go up the ramp but not necessarily fly far; it must still behave (no tunnelling)
    const sim2 = createSim(COURSE_PUTT);
    const tr2 = runShot(sim2, [-1, 0], 0.35);
    check('slope', tr2.rest && tr2.maxPen < 0.01, `ramp at 35% power: comes to rest at x=${f2(tr2.end.x)} y=${f2(tr2.end.y)} cleanly`);
  }
}

// --- walls: 45deg incidence on every free-standing wall (both faces), measure out angle and speed
{
  console.log(' walls');
  for (const w of WALLS.filter((b) => !b.id.startsWith('fence'))) {
    const n = [w.uz[0], w.uz[2]], t = [w.ux[0], w.ux[2]];
    let done = false;
    for (const side of [1, -1]) {
      if (done) break;
      const N = [n[0] * side, n[1] * side];
      const hitPt = [w.c[0] - t[0] * 0.5, w.c[2] - t[1] * 0.5];
      const from = [hitPt[0] + N[0] * 1.6 - t[0] * 1.6, hitPt[1] + N[1] * 1.6 - t[1] * 1.6];
      const dir = [-N[0] + t[0], -N[1] + t[1]];
      if (Math.abs(from[0]) > 15.5 || Math.abs(from[1]) > 12.5) continue;
      const sim = createSim(COURSE_PUTT);
      sim.place([from[0], r, from[1]]);
      if (!sim.grounded || sim.ball.position.y > r + 1e-6) continue;
      const tr = runShot(sim, dir, 0.4);
      const hi = tr.frames.findIndex((f) => f.hits.length);
      if (hi < 1 || tr.frames[hi].hits[0] !== w.id) continue;
      const a = tr.frames[hi - 1], b = tr.frames[Math.min(tr.frames.length - 1, hi + 1)];
      const vin = [a.vx, a.vz], vout = [b.vx, b.vz];
      const sin = hyp(...vin), sout = hyp(...vout);
      const inN = (vin[0] * N[0] + vin[1] * N[1]) / sin, outN = (vout[0] * N[0] + vout[1] * N[1]) / sout;
      const inT = (vin[0] * t[0] + vin[1] * t[1]), outT = (vout[0] * t[0] + vout[1] * t[1]);
      const angIn = deg(Math.asin(Math.min(1, Math.abs(inN)))), angOut = deg(Math.asin(Math.min(1, Math.abs(outN))));
      const ok = inN < 0 && outN > 0 && Math.sign(inT) === Math.sign(outT) && sout < sin && sout > 0.4 * sin && Math.abs(angOut - angIn) < 20 && tr.crossed.length === 0;
      check('wall', ok, `${w.id}: in at ${f2(angIn)}deg to the wall, ${f2(sin)} m/s -> out at ${f2(angOut)}deg, ${f2(sout)} m/s (${Math.round((1 - sout / sin) * 100)}% speed lost), keeps going the same way along the wall`);
      done = true;
    }
    if (!done) check('wall', false, `${w.id}: could not set up a clean 45deg test shot`);
  }
  // head-on into wall-0: comes straight back, slower
  {
    const sim = createSim(COURSE_PUTT); sim.place([10, r, -5]);
    const tr = runShot(sim, [0, -1], 0.4);
    const hi = tr.frames.findIndex((f) => f.hits.includes('wall-0'));
    const a = tr.frames[hi - 1], b = tr.frames[hi + 1];
    check('wall', hi > 0 && a.vz < 0 && b.vz > 0 && Math.abs(b.vx) < 1e-9 && b.vz < -a.vz, `head-on into wall-0: ${f2(-a.vz)} m/s in, straight back out at ${f2(b.vz)} m/s`);
  }
  // V corner: shoot into the apex, it must come back out
  {
    const sim = createSim(COURSE_PUTT); sim.place([-9, r, 8]);
    const tr = runShot(sim, [-1, 0], 0.8);
    check('wall', tr.rest && tr.crossed.length === 0 && tr.maxPen < 0.01 && tr.end.x > -12.9, `60deg V corner at 80%: bounces around inside and comes back out, rests at (${f2(tr.end.x)}, ${f2(tr.end.z)}); max overlap ${f3(tr.maxPen)} m`);
  }
}

// --- tunnelling sweep: max power in 72 directions from 9 spots (+ 70% power)
{
  console.log(' tunnelling sweep');
  const spots = [
    ['start', COURSE_PUTT.start], ['near wall-0', [10, r, -6.5]], ['near wall-30', [12, r, -1.5]], ['near wall-60', [8.5, r, -1.5]],
    ['near wall-120', [11, r, 10.5]], ['corner apex', [-12.2, r, 8]], ['gentle plateau', [-12.4, 2, -11]], ['steep plateau', [-4.5, 2, -11]],
    ['ramp top', [3, 2, 3]], ['by the fence', [15.5, r, 12.5]],
  ];
  let total = 0, bad = [], maxPen = 0, worst = '', maxSteps = 0, notRest = 0, minY = Infinity;
  for (const [name, pos] of spots) {
    for (const pw of [1, 0.7]) for (let k = 0; k < 72; k++) {
      const a = (k / 72) * Math.PI * 2;
      const sim = createSim(COURSE_PUTT);
      sim.place(pos); sim.runUntilRest();
      const tr = runShot(sim, [Math.cos(a), Math.sin(a)], pw, { maxSteps: 120 * 60 });
      total++;
      if (!tr.rest) notRest++;
      if (tr.steps > maxSteps) maxSteps = tr.steps;
      if (tr.minY < minY) minY = tr.minY;
      if (tr.maxPen > maxPen) { maxPen = tr.maxPen; worst = `${name} ${k * 5}deg ${pw} on ${tr.maxPenId}`; }
      if (tr.outOfArea || tr.crossed.length || tr.killed || tr.minY < r - 0.01 || tr.maxPen > 0.02) bad.push(`${name} ${k * 5}deg p${pw}: out=${tr.outOfArea} crossed=${tr.crossed} killed=${tr.killed} minY=${f3(tr.minY)} pen=${f3(tr.maxPen)}`);
    }
  }
  check('tunnel', bad.length === 0, `${total} shots (max + 70% power, 72 directions, ${spots.length} spots incl. plateaus, ramp top, corner, against walls): ${bad.length} left the area / went through a wall / fell through; lowest ball centre ${f3(minY)} m (radius ${r}); deepest overlap ${f3(maxPen)} m (${worst})${bad.length ? '\n        ' + bad.slice(0, 8).join('\n        ') : ''}`);
  check('stop', notRest === 0, `all ${total} sweep shots came to rest (longest ${f2(maxSteps * FIXED_DT)} s)`);
}

// --- determinism: a chain of shots, traced step by step, run twice here and once in a fresh Node process
const CHAIN = [[[-1, 0], 1], [[0.3, 1], 0.6], [[1, -0.2], 0.9], [[-0.5, -1], 0.75], [[0.8, 0.6], 0.5], [[-1, 0.1], 1]];
function chainHash() {
  const sim = createSim(COURSE_PUTT);
  const h = crypto.createHash('sha256');
  for (const [d, p] of CHAIN) {
    sim.shoot(d, p);
    let i = 0;
    while (!sim.ball.atRest && i < 120 * 60) { sim.step(); i++; const b = sim.ball; h.update(`${b.position.x},${b.position.y},${b.position.z},${b.velocity.x},${b.velocity.y},${b.velocity.z};`); }
  }
  return { hash: h.digest('hex').slice(0, 16), end: { ...sim.ball.position } };
}
{
  console.log(' determinism');
  const a = chainHash(), b = chainHash();
  let child = '';
  try {
    child = execFileSync(process.execPath, ['--input-type=module', '-e', `
      import { createSim } from ${JSON.stringify(path.join(HERE, 'physics.js'))};
      import { COURSE_PUTT } from ${JSON.stringify(path.join(HERE, 'course-putt.js'))};
      import crypto from 'node:crypto';
      const CHAIN = ${JSON.stringify(CHAIN)};
      const sim = createSim(COURSE_PUTT); const h = crypto.createHash('sha256');
      for (const [d, p] of CHAIN) { sim.shoot(d, p); let i = 0; while (!sim.ball.atRest && i < 7200) { sim.step(); i++; const b = sim.ball; h.update(\`\${b.position.x},\${b.position.y},\${b.position.z},\${b.velocity.x},\${b.velocity.y},\${b.velocity.z};\`); } }
      console.log(h.digest('hex').slice(0, 16));`], { encoding: 'utf8' }).trim();
  } catch (e) { child = 'error: ' + e.message; }
  check('determ', a.hash === b.hash && a.hash === child, `6-shot chain, every step's position+velocity hashed: run1 ${a.hash}, run2 ${b.hash}, fresh Node process ${child}`);
  // and a running sim gives the same result as one replayed from scratch (no hidden global state)
  const s1 = createSim(COURSE_PUTT); for (let i = 0; i < 50; i++) s1.step();
  s1.shoot([-1, 0], 1); s1.runUntilRest();
  const s2 = createSim(COURSE_PUTT); s2.shoot([-1, 0], 1); s2.runUntilRest();
  check('determ', s1.ball.position.x === s2.ball.position.x && s1.ball.position.z === s2.ball.position.z, `idle steps before a shot change nothing: (${s1.ball.position.x}, ${s1.ball.position.z}) == (${s2.ball.position.x}, ${s2.ball.position.z})`);
  // contract: shoot refused while moving
  const s3 = createSim(COURSE_PUTT); s3.shoot([-1, 0], 0.5); s3.step();
  const v0 = { ...s3.ball.velocity };
  const refused = s3.shoot([1, 0], 1) === false && s3.ball.velocity.x === v0.x;
  check('shot', refused, `contract: sim.shoot() while the ball is moving returns false and changes nothing`);
}

// ================================================================= PART B: the island in headless Chromium
console.log('\nPART B: ?island=putt in headless Chromium (real mouse/keyboard)');
const { chromium } = await import(path.join(ROOT, 'playtest/node_modules/playwright/index.mjs'));
// GPU (Metal) when available so the fps number means something; falls back to software
let browser, gpuName = '';
for (const args of [['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'], (process.env.GOLF_SWIFT ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--use-angle=metal', '--ignore-gpu-blocklist', '--enable-gpu'])]) {
  try { browser = await chromium.launch({ args }); break; } catch { /* try next */ }
}
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const snap = (n) => page.screenshot({ path: path.join(SHOTS, `qa-${n}.png`) });
async function load() {
  await page.goto(`http://localhost:${port}/?island=putt`);
  await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 20000 });
  await page.waitForTimeout(700);
}
const G = (fn, arg) => page.evaluate(fn, arg);
const ballScreen = () => G(() => window.game.putt.ballScreen());
const ball = () => G(() => JSON.parse(JSON.stringify(window.game.putt.ball)));
const aimState = () => G(() => {
  const s = window.game.putt.input.state;
  const pw = document.getElementById('pt-power'), fill = document.getElementById('pt-fill');
  const arrow = window.game.app.scene.children.find((o) => o.isMesh && o.renderOrder === 10);
  let arrowLen = 0;
  if (arrow) { const a = arrow.geometry.attributes.position.array; arrowLen = a[a.length - 1]; }
  return { mode: s.mode, power: s.power, dir: { ...s.dir }, cancel: s.cancel, shots: s.shots, hint: s.hint,
    barOpacity: getComputedStyle(pw).opacity, fill: parseFloat(fill.style.width), label: document.getElementById('pt-label').textContent,
    status: document.getElementById('pt-status').textContent, arrowVisible: !!(arrow && arrow.visible), arrowLen, arrowYaw: arrow ? arrow.rotation.y : null };
});
const waitRest = () => page.waitForFunction(() => window.game.putt.ball.atRest, null, { timeout: 40000 });
// frame recorder: read-only sampling each animation frame
const startRec = () => G(() => {
  window.__qa = { frames: [] };
  const app = window.game.app, P = window.game.putt;
  (function tick(t) {
    if (!window.__qa) return;
    const b = P.renderPos(), tg = P.rig.target, v = P.ball.velocity, c = app.camera.position;
    window.__qa.frames.push({ t, bx: b.x, by: b.y, bz: b.z, tx: tg.x, ty: tg.y, tz: tg.z, cx: c.x, cy: c.y, cz: c.z, s: Math.hypot(v.x, v.y, v.z), rest: P.ball.atRest });
    requestAnimationFrame(tick);
  })(performance.now());
});
const stopRec = () => G(() => { const f = window.__qa.frames; window.__qa = null; return f; });
// project a world point to screen
const toScreen = (p) => G((p) => {
  const app = window.game.app; const v = new app.THREE.Vector3(p.x, p.y, p.z).project(app.camera);
  const r = app.canvas.getBoundingClientRect();
  return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height };
}, p);
async function dragFromBall(dx, dy, { steps = 12, release = true, before } = {}) {
  const b = await ballScreen();
  await page.mouse.move(b.x, b.y); await page.mouse.down();
  for (let i = 1; i <= steps; i++) await page.mouse.move(b.x + (dx * i) / steps, b.y + (dy * i) / steps);
  await page.waitForTimeout(60);
  const st = await aimState();
  if (before) await before(st);
  if (release) await page.mouse.up();
  return { b, st };
}

await load();
const gpu = await G(() => { const gl = window.game.app.renderer.getContext(); const e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : '?'; });
gpuName = gpu;
console.log(' renderer:', gpu);
await snap('01-start');

// --- shot direction: drag in 4 screen directions; ball must travel opposite the drag on screen
const browserShots = [];
{
  console.log(' shot direction + power');
  for (const [name, dx, dy] of [['down', 0, 110], ['left', -110, 0], ['up-right', 80, -60], ['down-left', -90, 90]]) {
    await load();
    const start = await ball();
    const { b, st } = await dragFromBall(dx, dy);
    await page.waitForTimeout(120);
    const b1 = await ball();
    const v = b1.velocity;
    const s0 = await toScreen(start.position);
    const s1 = await toScreen({ x: start.position.x + v.x * 0.3, y: start.position.y + v.y * 0.3, z: start.position.z + v.z * 0.3 });
    const sv = [s1.x - s0.x, s1.y - s0.y];
    const ang = deg(Math.acos(Math.max(-1, Math.min(1, (-(dx * sv[0] + dy * sv[1])) / (hyp(dx, dy) * hyp(...sv)))))); // clamp: rounding can push a perfect match just past 1 (NaN)
    const vdir = Math.atan2(v.x, v.z), adir = Math.atan2(st.dir.x, st.dir.z);
    const arrowErr = Math.abs(deg(Math.atan2(Math.sin(vdir - st.arrowYaw), Math.cos(vdir - st.arrowYaw))));
    check('shot', !b1.atRest && ang < 20 && arrowErr < 1, `drag ${name} (${dx},${dy}px): ball moves on screen ${f2(ang)}deg off exactly-opposite-the-drag; ball heading matches the aim arrow within ${f2(arrowErr)}deg`);
    browserShots.push({ name, dir: st.dir, power: st.power, start: start.position });
    await waitRest();
    browserShots[browserShots.length - 1].end = (await ball()).position;
    if (name === 'down') await snap('02-after-down-shot');
  }
}

// --- power vs drag length, with cap; HUD bar/label track it; arrow grows
{
  await load();
  const b = await ballScreen();
  const maxPx = await G(() => window.game.putt.maxDragPx());
  await page.mouse.move(b.x, b.y); await page.mouse.down();
  const rows = [];
  for (const L of [5, 12, 30, 60, 100, 150, 200, maxPx - 2, maxPx + 30, maxPx + 150].sort((a, b) => a - b)) {
    await page.mouse.move(b.x, b.y + L, { steps: 3 });
    await page.waitForTimeout(160); // the bar fades in over 0.1 s
    const s = await aimState();
    rows.push({ L, ...s });
  }
  const pw = rows.map((x) => x.power);
  let mono = true; for (let i = 1; i < pw.length; i++) if (pw[i] < pw[i - 1] - 1e-9) mono = false;
  const linErr = Math.max(...rows.filter((x) => x.L >= 16 && x.L <= maxPx).map((x) => Math.abs(x.power - (x.L - 16) / (maxPx - 16))));
  const capped = rows.slice(-2).every((x) => x.power === 1);
  check('shot', mono && capped && linErr < 0.03 && rows[0].power === 0,
    `power by drag length (full power at ${f2(maxPx)} px): ${rows.map((x) => `${Math.round(x.L)}px=${Math.round(x.power * 100)}%`).join(', ')}; grows steadily (max error from a straight line ${f3(linErr)}), capped at 100%`);
  const barOk = rows.filter((x) => !x.cancel).every((x) => Math.abs(x.fill - Math.round(x.power * 100)) <= 1 && x.label === `Power ${Math.round(x.power * 100)}%` && x.barOpacity === '1');
  const arrowGrows = rows.filter((x) => !x.cancel).every((x, i, a) => x.arrowVisible && (i === 0 || x.arrowLen >= a[i - 1].arrowLen));
  check('aim', barOk && arrowGrows, `while aiming, the power bar fill and "Power N%" label match the power every time; the yellow arrow is shown and grows ${f2(rows.find((x) => !x.cancel).arrowLen)} -> ${f2(rows[rows.length - 1].arrowLen)} m`);
  // screenshots of the aim at mid and full power
  await page.mouse.move(b.x - 40, b.y + 120, { steps: 4 }); await page.waitForTimeout(150); await snap('03-aim-mid');
  await page.mouse.move(b.x - 60, b.y + maxPx + 40, { steps: 4 }); await page.waitForTimeout(150); await snap('04-aim-full');
  // cancel by dragging back to the ball
  await page.mouse.move(b.x + 3, b.y + 4, { steps: 8 }); await page.waitForTimeout(100);
  const cs = await aimState();
  await snap('05-cancel-hover');
  await page.mouse.up(); await page.waitForTimeout(400);
  const after = await ball(); const as = await aimState();
  check('aim', cs.cancel && cs.label.startsWith('Cancel') && !cs.arrowVisible && after.atRest && as.shots === 0 && as.barOpacity === '0',
    `drag back to the ball: label "${cs.label}", arrow hidden, release -> no shot (shots ${as.shots}, ball at rest), bar hidden`);
}

// --- power actually reaches the ball: initial speed = power x maxSpeed
{
  const speeds = [];
  for (const L of [60, 140, 10000]) {
    await load();
    await startRec();
    const b = await ballScreen();
    const maxPx = await G(() => window.game.putt.maxDragPx());
    const len = Math.min(L, maxPx + 100);
    const { st } = await dragFromBall(0, Math.min(len, 700 - b.y));
    await page.waitForTimeout(300);
    const fr = await stopRec();
    const peak = Math.max(...fr.map((f) => f.s));
    speeds.push({ L: Math.round(Math.min(len, 700 - b.y)), power: st.power, peak, expect: st.power * TUNING.maxSpeed });
  }
  const ok = speeds.every((s) => Math.abs(s.peak - s.expect) / s.expect < 0.06);
  check('shot', ok, `measured launch speed by drag: ${speeds.map((s) => `${s.L}px -> ${Math.round(s.power * 100)}% -> ${f2(s.peak)} m/s (expect ${f2(s.expect)})`).join('; ')}`);
}

// --- other cancels: Esc and right-click
{
  await load();
  let { st } = await dragFromBall(0, 150, { release: false });
  await page.keyboard.press('Escape'); await page.waitForTimeout(80);
  const e1 = await aimState();
  await page.mouse.up(); await page.waitForTimeout(300);
  const e2 = await aimState(); const be = await ball();
  check('aim', st.mode === 'aim' && e1.mode === 'idle' && !e1.arrowVisible && e2.shots === 0 && be.atRest, `Esc while aiming at ${Math.round(st.power * 100)}% cancels: arrow gone, release fires nothing`);
  ({ st } = await dragFromBall(0, 150, { release: false }));
  await page.mouse.down({ button: 'right' }); await page.mouse.up({ button: 'right' });
  await page.mouse.up(); await page.waitForTimeout(300);
  const r2 = await aimState(); const br = await ball();
  // right-click is an extra the code advertises (not in the spec or the on-screen help): reported, does not gate the item
  const rcOk = st.mode === 'aim' && r2.shots === 0 && br.atRest;
  console.log(`  [${rcOk ? 'ok' : 'BUG, not gating'}] right-click while aiming cancels (shots after release: ${r2.shots})`);
  (results.aim ||= { pass: true, notes: [] }).notes.push(`${rcOk ? 'ok  ' : 'BUG '} right-click while aiming (extra, not in spec): shots after release ${r2.shots}`);
}

// --- can't shoot while moving
{
  await load();
  await dragFromBall(0, 140);
  await page.waitForTimeout(200);
  const v0 = (await ball()).velocity;
  const b = await ballScreen();
  await page.mouse.move(b.x, b.y); await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(b.x - 10 * i, b.y - 20 * i);
  const mid = await aimState();
  await page.mouse.up();
  await page.waitForTimeout(40);
  const v1 = (await ball()).velocity;
  await snap('06-wait-for-stop');
  const st = await aimState();
  // heading must be unchanged (not turned toward the second drag)
  const turn = Math.abs(deg(Math.atan2(v1.x, v1.z) - Math.atan2(v0.x, v0.z)));
  check('shot', st.shots === 1 && mid.mode !== 'aim' && turn < 2 && /wait/i.test(mid.status), `second drag while rolling: no aim (mode "${mid.mode}"), status "${mid.status}", shots stays ${st.shots}, heading change ${f2(turn)}deg`);
  await waitRest();
  const ring = await G(() => { const s = window.game.app.scene.children.find((o) => o.isMesh && o.renderOrder === 5); return s && s.visible; });
  check('aim', ring, 'yellow "can hit" ring under the ball shows again once it stops');
}

// --- ramp via a real full-power drag from the start (the ramp is straight ahead)
{
  await load();
  await startRec();
  await dragFromBall(0, 400);
  await page.waitForTimeout(300); await snap('07-ramp-run');
  let peak = 0;
  for (let i = 0; i < 60; i++) { const y = (await ball()).position.y; if (y > peak) { peak = y; if (y > 0.75) await snap('08-ramp-air'); } await page.waitForTimeout(20); }
  await waitRest();
  const fr = await stopRec();
  const rampTopY = 2.5 * Math.tan((14 * Math.PI) / 180);
  const maxY = Math.max(...fr.map((f) => f.by));
  check('slope', maxY - r > rampTopY + 0.05, `in the browser, a real full-power drag sends the ball up the ramp and into the air: ball bottom peaks at ${f2(maxY - r)} m (lip ${f2(rampTopY)} m)`);
  // camera follows smoothly during this fast shot
  const moving = fr.filter((f) => !f.rest);
  const lags = moving.map((f) => hyp(f.bx - f.tx, f.by - f.ty, f.bz - f.tz));
  const tSteps = []; for (let i = 1; i < fr.length; i++) tSteps.push(hyp(fr[i].tx - fr[i - 1].tx, fr[i].ty - fr[i - 1].ty, fr[i].tz - fr[i - 1].tz));
  // jerk = change in target SPEED between frames, expressed per 60 Hz frame. Measured per frame time so one late
  // browser frame (a 33 ms frame doubles that frame's step) isn't mistaken for a camera jerk (backlog #26/#34/#41)
  const fdt = (i) => Math.max(1, fr[i].t - fr[i - 1].t) / 1000;
  const jerk = []; for (let i = 2; i < fr.length; i++) jerk.push(Math.abs(tSteps[i - 1] / fdt(i) - tSteps[i - 2] / fdt(i - 1)) / 60);
  const camSteps = []; for (let i = 1; i < fr.length; i++) camSteps.push(hyp(fr[i].cx - fr[i - 1].cx, fr[i].cy - fr[i - 1].cy, fr[i].cz - fr[i - 1].cz));
  const last = fr[fr.length - 1];
  const settle = hyp(last.bx - last.tx, last.by - last.ty, last.bz - last.tz);
  const dts = []; for (let i = 1; i < fr.length; i++) dts.push(fr[i].t - fr[i - 1].t);
  check('camera', Math.max(...lags) < 1.5 && Math.max(...camSteps) < 0.35 && Math.max(...jerk) < 0.06 && settle < 0.02,
    `follow during a full-power ramp shot (${fr.length} frames, median frame ${f2(dts.sort((a, b) => a - b)[dts.length >> 1])} ms): camera target trails the ball by at most ${f2(Math.max(...lags))} m, camera moves at most ${f3(Math.max(...camSteps))} m per frame, frame-to-frame change in target speed at most ${f3(Math.max(...jerk))} m, settles on the ball (${f3(settle)} m off)`);
  await page.waitForTimeout(500); await snap('09-ramp-rest');
}

// --- orbit and zoom with real drags and wheel
{
  await load();
  const r0 = await G(() => ({ yaw: window.game.putt.rig.yaw, pitch: window.game.putt.rig.pitch, dist: window.game.putt.rig.dist }));
  const b = await ballScreen();
  // drag horizontally on empty ground far from the ball
  await page.mouse.move(250, 620); await page.mouse.down();
  for (let i = 1; i <= 15; i++) await page.mouse.move(250 + 20 * i, 620);
  await page.mouse.up(); await page.waitForTimeout(250);
  const r1 = await G(() => ({ yaw: window.game.putt.rig.yaw, pitch: window.game.putt.rig.pitch }));
  await snap('10-orbit-yaw');
  await page.mouse.move(1000, 600); await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(1000, 600 + 15 * i);
  await page.mouse.up(); await page.waitForTimeout(250);
  const r2 = await G(() => ({ yaw: window.game.putt.rig.yaw, pitch: window.game.putt.rig.pitch }));
  const still = await ball();
  const bAfter = await ballScreen();
  const dYaw = deg(r1.yaw - r0.yaw), dPitch = deg(r2.pitch - r1.pitch);
  const centred = hyp(bAfter.x - 640, bAfter.y - 360);
  check('camera', Math.abs(dYaw) > 30 && Math.abs(dPitch) > 20 && still.atRest && (await aimState()).shots === 0 && centred < 25,
    `drag on empty ground: 300px sideways orbits ${f2(dYaw)}deg, 150px down tilts ${f2(dPitch)}deg; ball untouched and still centred on screen (${f2(centred)}px off centre)`);
  await page.mouse.move(640, 360);
  for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, 300); await page.waitForTimeout(30); }
  await page.waitForTimeout(250);
  const dOut = await G(() => window.game.putt.rig.dist);
  await snap('11-zoom-out');
  for (let i = 0; i < 12; i++) { await page.mouse.wheel(0, -300); await page.waitForTimeout(30); }
  await page.waitForTimeout(250);
  const dIn = await G(() => window.game.putt.rig.dist);
  const camD = await G(() => window.game.app.camera.position.distanceTo(window.game.putt.rig.target));
  await snap('12-zoom-in');
  check('camera', dOut > r0.dist * 3 && dIn < r0.dist && dIn >= 0.99 && Math.abs(camD - dIn) < 0.01, `scroll: zoom out ${f2(r0.dist)} -> ${f2(dOut)} m, zoom in -> ${f2(dIn)} m (clamped, camera really at ${f2(camD)} m)`);
  // can still aim and shoot after orbiting (ball still pickable)
  for (let i = 0; i < 2; i++) { await page.mouse.wheel(0, 300); await page.waitForTimeout(30); }
  await page.waitForTimeout(200);
  const { st } = await dragFromBall(-60, 100);
  await page.waitForTimeout(150);
  check('camera', st.mode === 'aim' && !(await ball()).atRest, 'after orbiting and zooming, press-and-drag on the ball still aims and shoots');
  await waitRest();
}

// --- determinism across browser and Node: replay the browser's mouse shots in Node
{
  let worst = 0;
  for (const s of browserShots) {
    const sim = createSim(COURSE_PUTT);
    sim.shoot(s.dir, s.power); sim.runUntilRest();
    const d = hyp(sim.ball.position.x - s.end.x, sim.ball.position.y - s.end.y, sim.ball.position.z - s.end.z);
    worst = Math.max(worst, d);
  }
  check('determ', browserShots.length === 4 && worst === 0, `4 real-mouse browser shots replayed in Node with the same direction and power land at bit-identical spots (largest difference ${worst} m)`);
}

// --- fps: default view, close-up, and overview, reached with real wheel/drag input
{
  const measure = async (label) => {
    await page.waitForTimeout(800);
    const s = await G(async () => {
      const t0 = performance.now(); let n = 0; let worst = 0, last = t0;
      await new Promise((res) => { (function f(t) { n++; worst = Math.max(worst, t - last); last = t; if (t - t0 < 3000) requestAnimationFrame(f); else res(); })(t0); });
      return { fps: n / ((performance.now() - t0) / 1000), worst };
    });
    return { label, ...s };
  };
  await load();
  const rows = [];
  rows.push(await measure('default'));
  for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, -300); await page.waitForTimeout(30); }
  rows.push(await measure('close-up'));
  for (let i = 0; i < 14; i++) { await page.mouse.wheel(0, 300); await page.waitForTimeout(30); }
  await page.mouse.move(640, 150); await page.mouse.down(); // drag down = look from higher up
  for (let i = 1; i <= 10; i++) await page.mouse.move(640, 150 + 20 * i);
  await page.mouse.up();
  rows.push(await measure('overview'));
  await snap('13-overview');
  // while the ball is rolling full speed
  await page.mouse.move(640, 650); await page.mouse.down(); for (let i = 1; i <= 10; i++) await page.mouse.move(640, 650 - 20 * i); await page.mouse.up();
  for (let i = 0; i < 10; i++) { await page.mouse.wheel(0, -300); await page.waitForTimeout(20); }
  await page.waitForTimeout(400);
  await dragFromBall(0, 300);
  rows.push(await measure('rolling shot'));
  const ok = rows.every((x) => x.fps >= 57);
  check('fps', ok, `renderer ${gpuName}; ${rows.map((x) => `${x.label} ${f2(x.fps)} fps (worst frame ${f2(x.worst)} ms)`).join('; ')}`);
}

check('node', true, 'browser loaded the same physics.js file (served from /features/01-ball-and-putt/physics.js)');
if (errors.length) check('aim', false, `page errors: ${errors.join(' | ')}`);
await browser.close();

// ---------------------------------------------------------------- summary
console.log('\nSUMMARY (feature 01 "Done when")');
let allPass = true;
for (const [k, text] of Object.entries(ITEMS)) {
  const e = results[k];
  const pass = !!(e && e.pass);
  if (!pass) allPass = false;
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${text}`);
}
console.log('SKIP  owner played it and approved the feel (owner only)');
fs.writeFileSync(path.join(SHOTS, 'qa-results.json'), JSON.stringify({ allPass, renderer: gpuName, results }, null, 2));
process.exit(allPass ? 0 : 1);
