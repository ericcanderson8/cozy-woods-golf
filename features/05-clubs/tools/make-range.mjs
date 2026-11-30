// Builds the ?island=clubs driving range as plain hole data (feature 03 format): ../range.json
// The game never runs this; it only loads the JSON.
// Usage: node features/05-clubs/tools/make-range.mjs
//
// Layout (x = down the range, metres from the tee):
//   tee at x=0 on a small rise; fairway to x=96; pot bunker at 70 m; a grey wall in the left rough at 45 m
//   a 13 m chasm at x=99..112 across the whole range (carry it); fairway again to x=168
//   a pond on the right at 130 m; a pot bunker at 150 m; a greenside bunker at the foot of the plateau
//   a raised green on a 4 m plateau (cliff banks) at x=174..192, cup at 183 m
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, '..', 'range.json');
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

const x0 = -10, z0 = -30, nx = 450, nz = 120;
const CHASM = { x0: 99, x1: 112, floor: -10 };
const GREEN = { x: 183, z: 0, rx: 8, rz: 7 };
const PLATEAU = { x: 183, z: 0, rx: 11, rz: 10 }; // top of the plateau (green + a fringe of fairway)
const RAISE = 4, BANK = 2.5;
const POND = { x: 132, z: 13, rx: 8, rz: 5 };
const BUNKERS = [
  { x: 70, z: 5, rx: 3, rz: 2.4, depth: 0.5 },
  { x: 150, z: -6, rx: 3.5, rz: 2.6, depth: 0.5 },
  { x: 168, z: -9, rx: 3.2, rz: 2.2, depth: 0.45 },
];

const roll = (x, z) => 0.25 * Math.sin(x * 0.07 + z * 0.13) + 0.15 * Math.cos(x * 0.11 - z * 0.09);
const pondH0 = roll(POND.x, POND.z);
const WATER_Y = pondH0 - 0.2;

function height(x, z) {
  const edge = Math.min(x - x0, x0 + nx * SP - x, z - z0, z0 + nz * SP - z);
  const berm = 3 * ss((5 - edge) / 5);
  let h = roll(x, z);
  h += 0.8 * (1 - ss((x - 3) / 6)); // the tee rise
  h += 1.5 * ss((Math.abs(z) - 16) / 10); // the range is a shallow valley
  // plateau with cliff banks
  const dp = ellipse(x, z, { x: PLATEAU.x, z: PLATEAU.z, rx: PLATEAU.rx + BANK, rz: PLATEAU.rz + BANK });
  const plat = 1 - ss((dp - 1) / ((BANK) / PLATEAU.rx));
  h = lerp(h, RAISE + 0.1 * Math.sin(x * 0.4) * 0 + 0.06 * ((x - GREEN.x) / GREEN.rx), plat);
  // pond
  const dw = ellipse(x, z, POND);
  if (dw < 1.5) h = lerp(pondH0, h, ss((dw - 1) / 0.5));
  if (dw < 1) h = Math.min(h, pondH0 - 0.35 - 1.0 * (1 - dw * dw));
  for (const b of BUNKERS) { const db = ellipse(x, z, b); if (db < 1) h -= b.depth * (1 - db * db); }
  h += berm;
  if (x >= CHASM.x0 && x <= CHASM.x1) h = CHASM.floor;
  return h;
}

// the plateau's cliff bank (where its height falls away), drawn and played as rock all the way round
const PB = { x: PLATEAU.x, z: PLATEAU.z, rx: PLATEAU.rx + BANK, rz: PLATEAU.rz + BANK };
const bankRing = (x, z) => { const d = ellipse(x, z, PB); return d >= 0.985 && d < 1 + BANK / PLATEAU.rx; };
const heights = [];
for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) heights.push(Math.round(height(x0 + i * SP, z0 + j * SP) * 1000) / 1000);
const hv = (i, j) => heights[j * (nx + 1) + i];
let surfaces = '';
for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
  const x = x0 + (i + 0.5) * SP, z = z0 + (j + 0.5) * SP;
  const hs = [hv(i, j), hv(i + 1, j), hv(i, j + 1), hv(i + 1, j + 1)];
  const steep = Math.max(...hs) - Math.min(...hs) > SP * 1.6;
  const edge = Math.min(x - x0, x0 + nx * SP - x, z - z0, z0 + nz * SP - z);
  let s = 'R';
  if (x > CHASM.x0 - SP && x < CHASM.x1 + SP && Math.min(...hs) < CHASM.floor + 1) s = 'C';
  else if (ellipse(x, z, POND) < 1 && Math.max(...hs) < WATER_Y) s = 'W';
  else if (BUNKERS.some((b) => ellipse(x, z, b) < 1.05)) s = 'S';
  else if (steep || bankRing(x, z)) s = 'K';
  else if (ellipse(x, z, GREEN) < 1) s = 'G';
  else if (ellipse(x, z, PLATEAU) < 1) s = 'F';
  else if (edge > 5 && Math.abs(z) < 12 && x > 3 && x < 172) s = 'F';
  else if (edge > 5 && Math.abs(z) < 3 && x > -4 && x <= 3) s = 'F';
  surfaces += s;
}
const zones = [
  { id: 'pond', type: 'water', y: +WATER_Y.toFixed(3), poly: ellipsePoly(POND) },
  { id: 'chasm', type: 'chasm', y: 0, poly: [[CHASM.x0 - 0.5, z0], [CHASM.x1 + 0.5, z0], [CHASM.x1 + 0.5, z0 + nz * SP], [CHASM.x0 - 0.5, z0 + nz * SP]] },
];
// a tall grey wall in the left rough (for "an air shot hits a wall mid-flight")
const wx = 45, wz = -17;
const pieces = [{ id: 'wall', kind: 'wall', surface: 'rock', pos: [wx, height(wx, wz) + 3.5, wz], size: [1.5, 9, 10], yaw: 0 }];
const terrain = { name: 'clubs-range', size: [nx, nz], spacing: SP, origin: [x0, z0], legend: LEGEND, heights, surfaces, zones, pieces, killY: -20, markers: { every: 10, zeroX: 0, rows: [-24, 24] } };
const hole = {
  name: 'Driving range', subtitle: 'Feature 05 clubs island', par: 4,
  note: 'Feature 05 test range, 200 m: chasm at 99-112 m, pond, bunkers, raised green on a 4 m plateau, cup at 183 m. Generated by tools/make-range.mjs.',
  tee: [0, 0], cup: [183, 0],
  terrain,
};
fs.writeFileSync(OUT, JSON.stringify(hole));
console.log('wrote range.json', (fs.statSync(OUT).size / 1024).toFixed(0) + ' KB, water y', WATER_Y.toFixed(2));
