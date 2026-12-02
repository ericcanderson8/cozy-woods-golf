// Hole flow (feature 03). Pure JS: no browser or Node APIs, no clock, no randomness, so the same code
// can run in the browser now and on the server later (decision 9).
// It wraps feature 02's terrain sim (createTerrainSim) and adds the tee, the cup, strokes and the hole end.
//
// Hole data format (one JSON file per hole, see holes/):
//   {
//     "name": "Hole 1", "par": 3,
//     "tee": [x, z],               where the ball starts (height comes from the terrain)
//     "cup": [x, z],               centre of the cup (height comes from the terrain)
//     "terrain": { ... }           a feature 02 terrain (heights, surfaces, zones, pieces...);
//                                  its "start" is ignored: the tee is the start
//   }
// A course is a list of hole files (holes/course.json). Adding a hole = adding a data file to that list.
//
// Contract
//   const flow = createHoleFlow(hole)
//   flow.sim                     the feature 02 terrain sim underneath (ball, surface, heightAt...)
//   flow.ball                    = flow.sim.ball
//   flow.shoot(dir, power)       a shot: +1 stroke (returns false if the ball is moving or the hole is over)
//   flow.step()                  one fixed step (FIXED_DT): physics, then the cup and the hole end
//   flow.place([x,y,z])          put the ball somewhere at rest (test/debug helper, not a stroke)
//   flow.reset()                 back to the tee, 0 strokes
//   flow.strokes / flow.status   'playing' | 'sunk'
//   flow.on(type, fn)            events:
//       stroke       { strokes }
//       outOfBounds  { cause, at, lastSpot, strokes, penalty: 1 }   (the ball is already back on its last spot)
//       lipOut       { speed, drop }   the ball ran over the cup too fast and came out
//       sunk         { strokes, par }
//       holeEnd      { strokes, par, diff, result }   solo: right after sunk (the multiplayer timer is feature 07)
//   flow.events                  events raised during the last step() or shoot()
import { createTerrainSim, createHeightfield, FIXED_DT, BALL_RADIUS } from '../02-terrain-and-surfaces/terrain-physics.js';

export { FIXED_DT, BALL_RADIUS };

// The cup. Starting values: agents propose, the owner judges the feel.
export const HOLE_TUNING = {
  cupRadius: 0.125,  // m (DESIGN.md: cup diameter 0.25 m)
  cupDepth: 0.12,    // m (drawn only)
  sinkDrop: 0.6,     // the ball drops in once it has fallen this many ball radii while over the cup
                     // (owner 2026-12-01: putts lipped out too often; was 1.0: dead-centre limit 2.5 -> 3.2 m/s)
  tipSpeed: 0.6,     // m/s: slower than this with its centre over the cup, it just tips in (was 0.45)
  dunkSpeed: 7,      // m/s: a ball coming down from the air onto the cup slower than this (along the ground) drops in;
                     // faster ones hit the back of the cup and bounce on (owner 2026-12-01: chips and drives could never go in)
  nearGround: 0.03,  // m: the ball counts as "on the green" (not flying over the cup) within this
  lipTurnDeg: 40,    // a ball that nearly dropped is turned up to this much as it catches the far edge...
  lipSpeedKept: 0.6, // ...and keeps this share of its speed (at the nearest miss)
};

const NAMES = { '-4': 'Condor', '-3': 'Albatross', '-2': 'Eagle', '-1': 'Birdie', 0: 'Par', 1: 'Bogey', 2: 'Double bogey', 3: 'Triple bogey' };
export function scoreName(strokes, par) {
  if (strokes === 1) return 'Hole in one';
  const d = strokes - par;
  return NAMES[d] || (d > 0 ? `+${d}` : `${d}`);
}

export function holeStart(hole) {
  const hf = createHeightfield(hole.terrain);
  const h = hf.heightAt(hole.tee[0], hole.tee[1]);
  if (h === null) throw new Error(`${hole.name}: tee is outside the terrain`);
  return [hole.tee[0], h + BALL_RADIUS, hole.tee[1]];
}

export function createHoleFlow(hole, tuning = {}) {
  const T = { ...HOLE_TUNING, ...tuning };
  const start = holeStart(hole);
  const sim = createTerrainSim({ ...hole.terrain, start });
  const ball = sim.ball;
  const g = sim.tuning.gravity, r = BALL_RADIUS;
  const [cx, cz] = hole.cup;
  const cupY = sim.heightAt(cx, cz);
  if (cupY === null) throw new Error(`${hole.name}: cup is outside the terrain`);

  const st = { strokes: 0, penalties: 0, status: 'playing', overSteps: 0, drop: 0, events: [], wasAir: false, airVy: 0 };
  const listeners = {};
  function emit(ev) {
    st.events.push(ev);
    const fns = listeners[ev.type];
    if (fns) for (const fn of fns) fn(ev);
  }

  // water / chasm / off the island: the terrain sim has already put the ball back on its last spot
  sim.on('outOfBounds', (e) => {
    st.strokes++; st.penalties++;
    st.overSteps = 0; st.drop = 0;
    emit({ type: 'outOfBounds', cause: e.cause, at: e.at, lastSpot: e.lastSpot, strokes: st.strokes, penalty: 1 });
  });

  function sink() {
    st.status = 'sunk';
    ball.velocity.x = 0; ball.velocity.y = 0; ball.velocity.z = 0;
    ball.atRest = true;
    ball.position.x = cx; ball.position.y = cupY - T.cupDepth + r; ball.position.z = cz;
    emit({ type: 'sunk', strokes: st.strokes, par: hole.par });
    emit({ type: 'holeEnd', strokes: st.strokes, par: hole.par, diff: st.strokes - hole.par, result: scoreName(st.strokes, hole.par) });
  }

  // The cup is not cut into the heightfield: the ball rolls over the cup's spot on the terrain, and while
  // its centre is over the hole it falls (in time, by gravity). A slow ball has fallen far enough before
  // it reaches the far edge and drops in; a fast one crosses first and lips out.
  function cupCheck() {
    const p = ball.position, v = ball.velocity;
    const dx = p.x - cx, dz = p.z - cz;
    const d = Math.sqrt(dx * dx + dz * dz);
    const gh = sim.heightAt(p.x, p.z);
    const low = gh !== null && p.y - r - gh < T.nearGround;
    const hs = Math.sqrt(v.x * v.x + v.z * v.z);
    // landing from the air onto the cup: the ground over the hole isn't really there, so a ball that comes down
    // inside the cup drops in instead of bouncing off it (unless it is still flying along very fast)
    const landed = low && st.wasAir && st.airVy < 0;
    st.wasAir = !low; if (!low) st.airVy = v.y;
    if (landed && d < T.cupRadius && hs < T.dunkSpeed) { sink(); return; }
    if (d < T.cupRadius && low) {
      st.overSteps++;
      const t = st.overSteps * FIXED_DT;
      st.drop = 0.5 * g * t * t;
      if (st.drop >= T.sinkDrop * r || hs < T.tipSpeed || ball.atRest) sink();
      return;
    }
    if (st.overSteps > 0) {
      // it crossed the cup without dropping: it catches the far edge and comes out
      const frac = Math.min(1, st.drop / (T.sinkDrop * r));
      if (hs > 1e-6) {
        // turn away from the side of the cup it was on, harder the closer it came to dropping
        const side = v.x * dz - v.z * dx >= 0 ? 1 : -1;
        const a = side * frac * T.lipTurnDeg * Math.PI / 180;
        const k = 1 - (1 - T.lipSpeedKept) * frac;
        const ca = Math.cos(a), sa = Math.sin(a);
        const nx = (v.x * ca - v.z * sa) * k, nz = (v.x * sa + v.z * ca) * k;
        v.x = nx; v.z = nz; v.y *= k;
      }
      emit({ type: 'lipOut', speed: hs, drop: st.drop });
      st.overSteps = 0; st.drop = 0;
    }
  }

  function step() {
    st.events.length = 0;
    if (st.status !== 'playing') return;
    sim.step();
    cupCheck();
  }

  function shoot(dir, power) {
    st.events.length = 0;
    if (st.status !== 'playing') return false;
    if (!sim.shoot(dir, power)) return false;
    st.strokes++;
    st.overSteps = 0; st.drop = 0; st.wasAir = false; st.airVy = 0;
    emit({ type: 'stroke', strokes: st.strokes });
    return true;
  }

  function place(pos) {
    st.overSteps = 0; st.drop = 0; st.wasAir = false; st.airVy = 0;
    sim.place(pos);
  }

  function reset() {
    st.strokes = 0; st.penalties = 0; st.status = 'playing'; st.overSteps = 0; st.drop = 0; st.wasAir = false; st.airVy = 0;
    sim.place(start);
  }

  function runUntilRest(maxSteps = 120 * 60) {
    let i = 0;
    while (st.status === 'playing' && !ball.atRest && i < maxSteps) { step(); i++; }
    if (st.status === 'playing') cupCheck(); // a ball placed at rest over the cup still drops
    return i;
  }

  return {
    hole, sim, ball, tuning: T, start, cup: { x: cx, y: cupY, z: cz },
    shoot, step, place, reset, runUntilRest,
    on(type, fn) { (listeners[type] ||= []).push(fn); return () => { listeners[type] = listeners[type].filter((f) => f !== fn); }; },
    get events() { return st.events; },
    get strokes() { return st.strokes; },
    get penalties() { return st.penalties; },
    get status() { return st.status; },
    get overCup() { return st.overSteps > 0; },
    get drop() { return st.drop; },
    distanceToCup() { const p = ball.position; return Math.hypot(p.x - cx, p.z - cz); },
  };
}

// Scorecard: strokes per player per hole. Solo uses one player; multiplayer (feature 07) adds more.
export function createScorecard(holes, players = ['you']) {
  const rows = holes.map((h) => ({ name: h.name, par: h.par }));
  const strokes = Object.fromEntries(players.map((p) => [p, rows.map(() => null)]));
  return {
    holes: rows, players,
    record(player, index, n) { strokes[player][index] = n; },
    clear(player, index) { strokes[player][index] = null; },
    strokes(player) { return strokes[player].slice(); },
    total(player) {
      let s = 0, par = 0, played = 0;
      strokes[player].forEach((n, i) => { if (n !== null) { s += n; par += rows[i].par; played++; } });
      return { strokes: s, par, diff: s - par, played };
    },
    reset() { for (const p of players) strokes[p] = rows.map(() => null); },
  };
}
