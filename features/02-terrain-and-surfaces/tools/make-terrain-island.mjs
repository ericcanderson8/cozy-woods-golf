// Builds the ?island=terrain landscape and writes it as plain data: ../terrain-island.json.
// The game never runs this; it only loads the JSON. A new landscape = a new data file
// (hand-made, or written by a script like this one).
// Usage: node features/02-terrain-and-surfaces/tools/make-terrain-island.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, '..', 'terrain-island.json');
const R = 0.05; // ball radius

// 120 x 60 m, 0.5 m cells. x: -60..60 (tee in the west, green in the east), z: -30..30.
const SP = 0.5, NX = 240, NZ = 120, X0 = -60, Z0 = -30;
const ss = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const lerp = (a, b, t) => a + (b - a) * t;

// ---- features of the landscape
const POND = { x: -28, z: 11, rx: 6, rz: 3.6 };
const POT = { x: -12, z: 1.5, r: 2.0, depth: 0.4 };
const CHASM = { x0: 22, x1: 28, z0: -30, z1: 13, floor: -8 };
const PLAT = { x0: 28.2, x1: 57, z0: -21, z1: 9, top: 2.3, base: 1.0, rampTo: 25.5 }; // ramp about 4.5 degrees: a ball can stop on it
const GREEN = { x: 45, z: -6, rx: 8, rz: 6.5 };
const BUNKER = { x: 45, z: -16, rx: 4.2, rz: 2.0, depth: 0.55 };

// the fairway follows this centre line
const PATH = [[-56, 0], [-30, -1], [-6, 0], [12, 4], [20, 18], [32, 19.5], [45, 13], [45, 1]];
function distToPath(x, z) {
  let best = Infinity;
  for (let k = 0; k < PATH.length - 1; k++) {
    const [ax, az] = PATH[k], [bx, bz] = PATH[k + 1];
    const dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}
const fairwayHalfWidth = (x) => (x < 14 ? 8 : 5.5);

function plateauMask(x, z) {
  const w = lerp(1.2, 5, ss((z - PLAT.z1) / 4)); // cliffs round the top, soft sides on the ramp
  const mx = ss((x - PLAT.x0) / w) * (1 - ss((x - PLAT.x1) / w));
  const mn = ss((z - PLAT.z0) / 1.2);
  const t = Math.max(0, Math.min(1, (z - PLAT.z1) / (PLAT.rampTo - PLAT.z1)));
  const ms = 1 - t; // the ramp up from the south: a straight, even grade
  return mx * mn * ms;
}

function rawHeight(x, z) {
  // west part: a valley running east between two hills, falling from the tee to a low point
  const floor = x < -42 ? 2.6 : x < -4 ? lerp(2.6, 0, ss((x + 42) / 38)) : lerp(0, 1.0, ss((x + 4) / 22));
  const taper = 1 - ss((x - 10) / 10);
  const north = 8.5 * ss((-z - 9) / 13);   // steep hill (about 30-45 degrees)
  const south = 4.5 * ss((z - 10) / 15);   // gentler hill
  const roll = 0.35 * Math.sin(x * 0.21 + z * 0.13) + 0.25 * Math.cos(x * 0.13 - z * 0.29);
  const west = floor + (north + south) * taper + roll * (0.6 + 0.4 * taper);
  // east part: flat-ish ground at 1 m with the plateau on it
  const east = PLAT.base + 0.15 * Math.sin(x * 0.3) * Math.cos(z * 0.25) + (PLAT.top - PLAT.base) * plateauMask(x, z);
  let h = lerp(west, east, ss((x - 14) / 8));
  // perimeter berm so the ball stays on the island
  const edge = Math.min(x - X0, X0 + NX * SP - x, z - Z0, Z0 + NZ * SP - z);
  h += 2.5 * ss((4 - edge) / 4);
  return h;
}

const pondH0 = rawHeight(POND.x, POND.z);
const WATER_Y = pondH0 - 0.2;

function height(x, z) {
  let h = rawHeight(x, z);
  // pond: flatten the shore, then dig the bowl
  const dp = Math.hypot((x - POND.x) / POND.rx, (z - POND.z) / POND.rz);
  if (dp < 1.6) h = lerp(pondH0, h, ss((dp - 1) / 0.6));
  if (dp < 1) h = Math.min(h, pondH0 - 0.35 - 1.1 * (1 - dp * dp));
  // pot bunker: deep, steep-sided, flat bottom
  const db = Math.hypot(x - POT.x, z - POT.z);
  h -= POT.depth * ss((POT.r - db) / 1.0);
  // greenside bunker: a shallow bowl
  const dg = Math.hypot((x - BUNKER.x) / BUNKER.rx, (z - BUNKER.z) / BUNKER.rz);
  if (dg < 1) h -= BUNKER.depth * (1 - dg * dg);
  // chasm: a deep cut with sheer walls
  if (x >= CHASM.x0 && x <= CHASM.x1 && z >= CHASM.z0 && z <= CHASM.z1) h = CHASM.floor;
  return h;
}

// ---- heights
const heights = [];
for (let j = 0; j <= NZ; j++) for (let i = 0; i <= NX; i++) heights.push(Math.round(height(X0 + i * SP, Z0 + j * SP) * 1000) / 1000);
const hv = (i, j) => heights[j * (NX + 1) + i];

// ---- surface map, one character per cell
const LEGEND = { G: 'green', F: 'fairway', R: 'rough', S: 'sand', W: 'water', C: 'chasm', K: 'rock' };
let surfaces = '';
for (let j = 0; j < NZ; j++) {
  for (let i = 0; i < NX; i++) {
    const x = X0 + (i + 0.5) * SP, z = Z0 + (j + 0.5) * SP;
    const hs = [hv(i, j), hv(i + 1, j), hv(i, j + 1), hv(i + 1, j + 1)];
    const steep = Math.max(...hs) - Math.min(...hs) > SP * 1.6; // cliff faces (> ~58 degrees)
    let c = 'R';
    if (x > CHASM.x0 - SP && x < CHASM.x1 + SP && z < CHASM.z1 + SP) c = 'C';
    else if (Math.hypot((x - POND.x) / POND.rx, (z - POND.z) / POND.rz) < 1 && Math.max(...hs) < WATER_Y) c = 'W';
    else if (Math.hypot(x - POT.x, z - POT.z) < POT.r + 0.15) c = 'S';
    else if (Math.hypot((x - BUNKER.x) / BUNKER.rx, (z - BUNKER.z) / BUNKER.rz) < 1.05) c = 'S';
    else if (steep) c = 'K';
    else if (Math.hypot((x - GREEN.x) / GREEN.rx, (z - GREEN.z) / GREEN.rz) < 1) c = 'G';
    else if (distToPath(x, z) < fairwayHalfWidth(x) && Math.min(x - X0, X0 + NX * SP - x, z - Z0, Z0 + NZ * SP - z) > 4) c = 'F';
    surfaces += c;
  }
}

// ---- water and chasm zones (out of bounds)
const pondPoly = [];
for (let k = 0; k < 32; k++) {
  const a = (k / 32) * Math.PI * 2;
  pondPoly.push([+(POND.x + Math.cos(a) * POND.rx).toFixed(3), +(POND.z + Math.sin(a) * POND.rz).toFixed(3)]);
}
const zones = [
  { id: 'pond', type: 'water', y: +WATER_Y.toFixed(3), poly: pondPoly },
  // anything that drops below the rim by more than a metre is gone
  { id: 'chasm', type: 'chasm', y: -1.5, poly: [[CHASM.x0 - 0.5, Z0], [CHASM.x1 + 0.5, Z0], [CHASM.x1 + 0.5, CHASM.z1 + 0.5], [CHASM.x0 - 0.5, CHASM.z1 + 0.5]] },
];

// ---- a grey rock behind the green (box piece: the physics still does boxes for cliffs and bridges)
const rockY = height(54.5, 0);
const pieces = [{ id: 'rock-1', kind: 'rock', surface: 'rock', pos: [54.5, +(rockY + 0.6).toFixed(3), 0], size: [2, 2, 3], yaw: 20 }];

const startX = -50, startZ = 0;
const terrain = {
  name: 'terrain',
  note: 'Feature 02 test landscape, 120 x 60 m. Generated by tools/make-terrain-island.mjs.',
  size: [NX, NZ], spacing: SP, origin: [X0, Z0],
  legend: LEGEND,
  heights, surfaces, zones, pieces,
  start: [startX, +(height(startX, startZ) + R).toFixed(4), startZ],
  killY: -20,
  markers: { every: 10, zeroX: startX, rows: [-27, 27] },
};
fs.writeFileSync(OUT, JSON.stringify(terrain));
console.log('wrote', OUT, (fs.statSync(OUT).size / 1024).toFixed(0) + ' KB', 'water y', WATER_Y.toFixed(2));
