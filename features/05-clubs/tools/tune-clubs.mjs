// Prints how far each club goes at full and part power on flat ground (and finds the launch speed that
// gives each club's maxDistance at full power). Usage: node features/05-clubs/tools/tune-clubs.mjs [--fit]
import { createTerrainSim } from '../../02-terrain-and-surfaces/terrain-physics.js';
import { CLUBS, createClubs } from '../clubs.js';

function flat(surface) {
  const nx = 600, nz = 20, sp = 1;
  return { size: [nx, nz], spacing: sp, origin: [-10, -10], legend: { a: surface }, heights: new Array((nx + 1) * (nz + 1)).fill(0), surfaces: 'a'.repeat(nx * nz), zones: [], pieces: [], start: [0, 0.05, 0], killY: -20 };
}
function run(club, power, surface, from = 'fairway') {
  const t = flat(surface);
  if (from !== surface) { t.legend.b = from; t.surfaces = t.surfaces.split('').map((c, k) => (k % 600 === 10 ? 'b' : c)).join(''); }
  const sim = createTerrainSim(t);
  const clubs = createClubs(sim);
  clubs.shoot({ x: 1, z: 0 }, power, club);
  let apex = 0, oob = false;
  sim.on("outOfBounds", () => { oob = true; });
  for (let i = 0; i < 120 * 90 && !sim.ball.atRest; i++) { clubs.step(); apex = Math.max(apex, sim.ball.position.y); }
  return { total: oob ? 9999 : sim.ball.position.x, carry: clubs.landing ? clubs.landing.x : 0, apex };
}
const fit = process.argv.includes('--fit');
for (const c of CLUBS) {
  const surf = c.id === 'putter' ? 'green' : 'fairway';
  if (fit) {
    let lo = 1, hi = 120;
    for (let k = 0; k < 40; k++) { const m = (lo + hi) / 2; c.speed = m; if (run(c.id, 1, surf).total < c.maxDistance) lo = m; else hi = m; }
    c.speed = +((lo + hi) / 2).toFixed(1);
  }
  const rows = [1, 0.75, 0.5, 0.25].map((p) => { const r = run(c.id, p, surf); return `${p * 100}%: ${r.total.toFixed(1)} m (carry ${r.carry.toFixed(1)}, apex ${r.apex.toFixed(1)})`; });
  console.log(`${c.name} speed ${c.speed} on ${surf}: ${rows.join(' | ')}`);
  if (c.air) for (const s of ['green', 'rough', 'sand']) { const r = run(c.id, 1, s); console.log(`   lands on ${s}: ${r.total.toFixed(1)} m`); }
  else console.log(`   on fairway: ${run(c.id, 1, 'fairway').total.toFixed(1)} m`);
}
