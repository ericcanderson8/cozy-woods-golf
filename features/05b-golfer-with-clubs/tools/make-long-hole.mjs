// Builds the 160 m golfer-with-clubs test hole as plain hole data (feature 03 format): ../long-hole.json
// The game never runs this; it only loads the JSON. Usage: node features/05b-golfer-with-clubs/tools/make-long-hole.mjs
//
// Layout (x = down the hole, metres from the tee; every club is needed):
//   tee at x=0 on a small rise; fairway to x=84
//   a 14 m chasm at x=86..100 across the hole: carry it with the driver. A 3 m land bridge on the far left
//   (z = +19) lets the golfer walk across (it is rough, out on the edge)
//   fairway again to x=143; a pond on the right at 55 m, bunkers at 118 m and at the foot of the plateau
//   a raised green on a 4 m plateau with rock banks at x=146..170, cup at (160, 0): chip up onto it
//   a walkable ramp up the plateau's left side (z > 0), so you can run up to the green
//   (POC poc/oak) a big oak at (60, 15) on the left of the drive, its canopy reaching over the fairway edge
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, '..', 'long-hole.json');
const SP = 0.5;
const ss = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const lerp = (a, b, t) => a + (b - a) * t;
const LEGEND = { G: 'green', F: 'fairway', R: 'rough', S: 'sand', W: 'water', C: 'chasm', K: 'rock' };
const ellipse = (x, z, e) => Math.hypot((x - e.x) / e.rx, (z - e.z) / e.rz);
function ellipsePoly(e, n = 32) {
  const out = [];
  for (let k = 0; k < n; k++) { const a = (k / n) * Math.PI * 2; out.push([+(e.x + Math.cos(a) * e.rx).toFixed(3), +(e.z + Math.sin(a) * e.rz).toFixed(3)]); }
  return out;
}

const x0 = -12, z0 = -26, nx = 396, nz = 104; // 198 m x 52 m
const CHASM = { x0: 86, x1: 100, floor: -10 };
const BRIDGE = { z: 19, half: 1.6 };
const CUP = [160, 0];
const GREEN = { x: 159, z: 0, rx: 7.5, rz: 6.5 };
const PLATEAU = { x: 158, z: 0, rx: 10, rz: 9 };
const RAISE = 4, BANK = 2.5;
const RAMP = { a: [138, 17.5], b: [154.5, 8.6], half: 1.8 }; // centre line, foot to top
const POND = { x: 55, z: -13, rx: 9, rz: 5 };
const BUNKERS = [
  { x: 118, z: 6, rx: 3.2, rz: 2.4, depth: 0.5 },
  { x: 141, z: -5, rx: 3, rz: 2.4, depth: 0.45 },
];

const roll = (x, z) => 0.3 * Math.sin(x * 0.06 + z * 0.13) + 0.2 * Math.cos(x * 0.1 - z * 0.08);
const pondH0 = roll(POND.x, POND.z);
const WATER_Y = pondH0 - 0.2;

// distance from (x, z) to the ramp's centre line, and how far along it (0 at the foot, 1 at the top)
function rampAt(x, z) {
  const [ax, az] = RAMP.a, [bx, bz] = RAMP.b, dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
  const t = ((x - ax) * dx + (z - az) * dz) / L2, tc = Math.max(0, Math.min(1, t));
  return { t, d: Math.hypot(x - (ax + dx * tc), z - (az + dz * tc)) };
}

function height(x, z) {
  const edge = Math.min(x - x0, x0 + nx * SP - x, z - z0, z0 + nz * SP - z);
  const berm = 3 * ss((5 - edge) / 5);
  let h = roll(x, z);
  h += 0.8 * (1 - ss((x - 3) / 6)); // the tee rise
  h += 1.2 * ss((Math.abs(z) - 15) / 9); // a shallow valley down the hole
  const base = h;
  // plateau with cliff banks
  const dp = ellipse(x, z, { x: PLATEAU.x, z: PLATEAU.z, rx: PLATEAU.rx + BANK, rz: PLATEAU.rz + BANK });
  const plat = 1 - ss((dp - 1) / (BANK / PLATEAU.rx));
  const top = RAISE + 0.05 * ((x - GREEN.x) / GREEN.rx);
  h = lerp(h, top, plat);
  // the ramp: a gentle path from the fairway up to the plateau (grade about 0.25)
  const r = rampAt(x, z);
  if (r.t > -0.1 && r.t < 1.15) {
    const rh = lerp(base, top, ss(r.t));
    const w = 1 - ss((r.d - RAMP.half) / 1.2);
    if (w > 0) h = Math.max(h, lerp(h, rh, w));
  }
  // pond
  const dw = ellipse(x, z, POND);
  if (dw < 1.5) h = lerp(pondH0, h, ss((dw - 1) / 0.5));
  if (dw < 1) h = Math.min(h, pondH0 - 0.35 - 1.0 * (1 - dw * dw));
  for (const b of BUNKERS) { const db = ellipse(x, z, b); if (db < 1) h -= b.depth * (1 - db * db); }
  h += berm;
  if (x >= CHASM.x0 && x <= CHASM.x1 && Math.abs(z - BRIDGE.z) > BRIDGE.half) h = CHASM.floor;
  return h;
}

const heights = [];
for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) heights.push(Math.round(height(x0 + i * SP, z0 + j * SP) * 1000) / 1000);
const hv = (i, j) => heights[j * (nx + 1) + i];
let surfaces = '';
for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
  const x = x0 + (i + 0.5) * SP, z = z0 + (j + 0.5) * SP;
  const hs = [hv(i, j), hv(i + 1, j), hv(i, j + 1), hv(i + 1, j + 1)];
  const steep = Math.max(...hs) - Math.min(...hs) > SP * 1.2;
  const edge = Math.min(x - x0, x0 + nx * SP - x, z - z0, z0 + nz * SP - z);
  const onRamp = rampAt(x, z).d < RAMP.half + 0.3 && rampAt(x, z).t > -0.05 && rampAt(x, z).t < 1.1;
  let s = 'R';
  if (x > CHASM.x0 - SP && x < CHASM.x1 + SP && Math.min(...hs) < CHASM.floor + 1) s = 'C';
  else if (ellipse(x, z, POND) < 1 && Math.max(...hs) < WATER_Y) s = 'W';
  else if (BUNKERS.some((b) => ellipse(x, z, b) < 1.05)) s = 'S';
  else if (steep && !onRamp) s = 'K';
  else if (ellipse(x, z, GREEN) < 1) s = 'G';
  else if (ellipse(x, z, PLATEAU) < 1 || onRamp) s = 'F';
  else if (edge > 5 && Math.abs(z) < 12 && x > 3 && x < 146) s = 'F';
  else if (edge > 5 && Math.abs(z) < 3 && x > -4 && x <= 3) s = 'F';
  surfaces += s;
}
const zW = z0, zE = z0 + nz * SP;
const zones = [
  { id: 'pond', type: 'water', y: +WATER_Y.toFixed(3), poly: ellipsePoly(POND) },
  // the chasm, either side of the land bridge
  { id: 'chasm', type: 'chasm', y: 0, poly: [[CHASM.x0 - 0.5, zW], [CHASM.x1 + 0.5, zW], [CHASM.x1 + 0.5, BRIDGE.z - BRIDGE.half], [CHASM.x0 - 0.5, BRIDGE.z - BRIDGE.half]] },
  { id: 'chasm-far', type: 'chasm', y: 0, poly: [[CHASM.x0 - 0.5, BRIDGE.z + BRIDGE.half], [CHASM.x1 + 0.5, BRIDGE.z + BRIDGE.half], [CHASM.x1 + 0.5, zE], [CHASM.x0 - 0.5, zE]] },
];
// POC poc/oak: the landmark oak, in play on the left of the drive (the side the walk to the bridge takes), its long
// side reaching out over the fairway; the middle and the right stay open. Physics: features/02-terrain-and-surfaces/
// tree-colliders.js (trunk + limbs bounce, leafy shelves slow and drop the ball); art: core/art/scenery.js draws it.
const TREES = [{ kind: 'oak', pos: [60, 15], yaw: 90, scale: 1 }];
const terrain = { name: 'golfer-long-hole', size: [nx, nz], spacing: SP, origin: [x0, z0], legend: LEGEND, heights, surfaces, zones, pieces: [], killY: -20, trees: TREES };
const hole = {
  name: 'Long hole', subtitle: 'Drive over the chasm, chip up to the raised green, putt', par: 4,
  note: 'Feature 05b test hole, 160 m: chasm at 86-100 m (land bridge on the left for walking), pond, bunkers, raised green on a 4 m plateau with a ramp on its left, cup at 160 m. Generated by tools/make-long-hole.mjs.',
  tee: [0, 0], cup: CUP,
  terrain,
};
fs.writeFileSync(OUT, JSON.stringify(hole));
console.log('wrote long-hole.json', (fs.statSync(OUT).size / 1024).toFixed(0) + ' KB, water y', WATER_Y.toFixed(2));
