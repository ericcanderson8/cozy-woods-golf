// Feature 07 rules: pure JS (browser + Node), no clock, no randomness.
// Points per hole (DESIGN.md decision 24), the hole timer and penalty (decision 25), ball-to-ball bumps,
// and the multiplayer course (the golfer island's two holes until the real 3-hole course exists).
import { BALL_RADIUS } from '../02-terrain-and-surfaces/terrain-physics.js';

// The multiplayer course: feature 04's 95 m hole, then feature 05b's 160 m hole.
export const COURSE = ['/features/04-golfer/golfer-hole.json', '/features/05b-golfer-with-clubs/long-hole.json'];

export const RULES = {
  maxPlayers: 8,
  holeTimerMs: 45000,       // decision 25: after the first player sinks it
  penaltyOverPar: 3,        // unfinished: par + 3 (or strokes + 1 if higher), no finish-order points
  orderPoints: [5, 4, 3, 2], // 1st..4th; everyone else who finished gets 1
  orderPointsRest: 1,
  scoresMs: 8000,           // the scoreboard between holes stays up this long
  holdMs: 60000,            // decision 22: a dropped player's place is held this long
  ballRestitution: 0.9,     // ball-to-ball bumps (proposal; the owner judges the feel)
};

/** Strokes vs par points: eagle or better +3, birdie +2, par +1, bogey 0, double bogey or worse -1. */
export function parPoints(strokes, par) {
  const d = strokes - par;
  if (d <= -2) return 3;
  if (d === -1) return 2;
  if (d === 0) return 1;
  if (d === 1) return 0;
  return -1;
}
export function orderPoints(place) { // place 0 = first
  return place < RULES.orderPoints.length ? RULES.orderPoints[place] : RULES.orderPointsRest;
}
export function penaltyStrokes(strokes, par) { return Math.max(par + RULES.penaltyOverPar, strokes + 1); }

/**
 * Score one hole. finishers: [{ id, strokes }] in finish order; unfinished: [{ id, strokes }].
 * Returns { [id]: { strokes, place|null, orderPts, parPts, pts, penalty } }.
 */
export function scoreHole(par, finishers, unfinished) {
  const out = {};
  finishers.forEach((f, i) => {
    const o = orderPoints(i), pp = parPoints(f.strokes, par);
    out[f.id] = { strokes: f.strokes, place: i + 1, orderPts: o, parPts: pp, pts: o + pp, penalty: false };
  });
  for (const u of unfinished) {
    const s = penaltyStrokes(u.strokes, par), pp = parPoints(s, par);
    out[u.id] = { strokes: s, place: null, orderPts: 0, parPts: pp, pts: pp, penalty: true };
  }
  return out;
}

/**
 * Ball-to-ball bumps between balls living in separate sims (each player has their own hole flow).
 * balls: [{ ball }] where ball = { position, velocity, atRest }. Equal masses, restitution RULES.ballRestitution.
 * Mutates the balls; returns the list of pairs that touched [[i, j], ...]. Deterministic (fixed order).
 */
export function collideBalls(balls, restitution = RULES.ballRestitution) {
  const hits = [];
  const R2 = BALL_RADIUS * 2;
  for (let i = 0; i < balls.length; i++) {
    for (let j = i + 1; j < balls.length; j++) {
      const a = balls[i].ball, b = balls[j].ball;
      if (a.atRest && b.atRest) continue;
      const pa = a.position, pb = b.position;
      let nx = pb.x - pa.x, ny = pb.y - pa.y, nz = pb.z - pa.z;
      const d = Math.sqrt(nx * nx + ny * ny + nz * nz);
      if (!(d < R2)) continue;
      if (d < 1e-9) { nx = 1; ny = 0; nz = 0; } else { nx /= d; ny /= d; nz /= d; }
      const va = a.velocity, vb = b.velocity;
      const rel = (vb.x - va.x) * nx + (vb.y - va.y) * ny + (vb.z - va.z) * nz;
      // push apart (half each)
      const push = (R2 - d) / 2 + 1e-4;
      pa.x -= nx * push; pa.z -= nz * push; pb.x += nx * push; pb.z += nz * push;
      if (rel >= 0) continue; // already separating
      const k = -(1 + restitution) * rel / 2;
      va.x -= k * nx; va.y -= k * ny; va.z -= k * nz;
      vb.x += k * nx; vb.y += k * ny; vb.z += k * nz;
      a.atRest = false; b.atRest = false;
      hits.push([i, j]);
    }
  }
  return hits;
}

/** Each player's ball starts on its own spot across the tee box (0.4 m apart), so balls don't start inside each other. */
export function teeFor(hole, slot) {
  const dx = hole.cup[0] - hole.tee[0], dz = hole.cup[1] - hole.tee[1], l = Math.hypot(dx, dz) || 1;
  const side = ((slot % 8) - 3.5) * 0.4; // across the 3 m tee box
  return [hole.tee[0] - (dz / l) * side, hole.tee[1] + (dx / l) * side];
}
/** The hole as one player plays it: same terrain and cup, their own tee spot. */
export function holeForSlot(hole, slot) { return { ...hole, tee: teeFor(hole, slot) }; }
/** Where a player's golfer starts: just behind their own ball, facing the cup. */
export function startSpot(hole, slot) {
  const t = teeFor(hole, slot), y = yawToCup(hole);
  return [t[0] + Math.sin(y) * 1.6, t[1] + Math.cos(y) * 1.6];
}
export function yawToCup(hole) {
  const dx = hole.cup[0] - hole.tee[0], dz = hole.cup[1] - hole.tee[1], l = Math.hypot(dx, dz) || 1;
  return Math.atan2(-dx / l, -dz / l);
}
