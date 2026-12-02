// Clubs (feature 05). Pure JS: no browser or Node APIs, no clock, no randomness, so the same code runs in
// the browser now and on the server later (decision 9). Same club + power + aim from the same spot = same result.
//
// It sits on top of feature 02's terrain sim (or feature 03's hole flow, which wraps it):
// the shot goes through the sim's own shoot() (so strokes, last spot and surface power loss all still work),
// then the club sets the launch velocity with sim.launch(). Air clubs also get a "pitch mark" on their first
// landing (they lose speed along the ground, more on soft surfaces and steep landings). That rule lives in
// feature 02's terrain physics (AIR_LANDING, armed per shot by sim.launch), so the server sim applies it too.
//
// API (see API.md)
//   CLUBS                                 the three clubs (data)
//   const clubs = createClubs(shooter)    shooter = a hole flow (03) or a terrain sim (02)
//   clubs.list                            [{ id, key, name, ... }] in key order (1, 2, 3)
//   clubs.current                         the selected club object
//   clubs.select(n)                       n = 1..3, or a club id ('putter' | 'chipper' | 'driver')
//   clubs.cycle(+1 | -1)                  next / previous (scroll)
//   clubs.suggest(distanceToCup, surface, rise?) -> club id that fits (pure, no side effects)
//   clubs.autoSelect(distanceToCup, surface, rise?)  selects the suggestion ("stepping up to the ball")
//   clubs.shoot(direction, power, club?, curve?, wind?)  hit with the given (or current) club; false if the ball is moving.
//                                         curve (feature 11, default 0): signed sideways acceleration (m/s², + = to the
//                                         right of the shot direction) applied while the ball is in its first flight
//                                         wind (feature 12, default none): the wind's push {x,z} (m/s², world axes, from
//                                         features/12-wind/wind.js windAccel), locked at impact and applied, like the
//                                         curve, only while an air club's ball is in its first flight. Putts: never.
//   clubs.windDrift                       {x,z} m: how far the wind has moved the ball so far this shot (null if no wind)
//   clubs.relockWind(wind)                multiplayer: the server's wind for the shot in flight wins over the predicted one
//   clubs.step()                          one fixed step: just shooter.step() (the sim applies the landing
//                                         rule itself since feature 05b); kept so existing callers still work
//   clubs.on('change', fn)                fn({ club, reason: 'key' | 'scroll' | 'suggest' | 'api' })
//   launchVelocity(club, dir, power, groundNormal)   the raw launch (pure), used by shoot and the preview
//   predictShot(sim, from, dir, power, club)          runs the shot on a spare sim: { landing, rest, path }
import { FIXED_DT, AIR_LANDING } from '../02-terrain-and-surfaces/terrain-physics.js';

// Starting values: agents propose, the owner judges the feel (decision 5 sets the distances).
//   speed        launch speed (m/s) at full power on a perfect lie
//   angle        launch angle above the ground (degrees); 0 = rolls along the ground
//   maxDistance  what full power gives on flat fairway (green for the putter), carry + roll; the HUD shows it
//   powerCurve   'linear' (putter, like feature 01) or 'sqrt' (air clubs: half power = about half the distance)
export const CLUBS = [
  { id: 'putter',  key: 1, name: 'Putter',  short: 'P', speed: 8.3,  angle: 0,  maxDistance: 30,  powerCurve: 'linear', air: false, use: 'rolls, up to ~30 m' },
  { id: 'chipper', key: 2, name: 'Chipper', short: 'C', speed: 27.3, angle: 52, maxDistance: 80,  powerCurve: 'sqrt',   air: true,  use: 'high lob, ~30-80 m' },
  { id: 'driver',  key: 3, name: 'Driver',  short: 'D', speed: 50.1, angle: 17, maxDistance: 180, powerCurve: 'sqrt',   air: true,  use: 'long low arc, ~150-180 m' },
];

// First landing of an air shot ("pitch mark"): now part of feature 02's terrain physics (AIR_LANDING there).
export const LANDING = AIR_LANDING;

// Which club fits (decision 5: "the game suggests the club that fits the distance when you step up").
export const SUGGEST = {
  // Each limit is about how far that club reaches at full power from that lie (flat ground, measured with
  // tools/tune-clubs.mjs), so the suggested club can always get there.
  // Putter: green 30 m, fairway 18.8 m flat (more when it rolls onto the green), rough ~4 m, sand never.
  putterMax: { green: Infinity, fairway: 20, rock: 20, rough: 4, sand: 0 },
  putterMaxDefault: 20,
  // Chipper: ~80 m total on fairway; from rough/sand the lie keeps 75% / 60% of the power.
  chipperMax: 80,
  chipperLieKeep: { rough: 0.75, sand: 0.6 },
  chipRise: 1.5,    // a cup this much higher than the ball (a raised green) asks for the chipper, not the putter
};

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

export function clubById(id) {
  if (typeof id === 'number') return CLUBS[id - 1] || null;
  return CLUBS.find((c) => c.id === id) || null;
}

// rise (optional): how much higher the cup is than the ball (m). A cup up on a plateau needs a chip.
export function suggestClub(distanceToCup, surface, rise = 0) {
  const d = Number(distanceToCup) || 0;
  if (surface === 'green') return 'putter';
  const putMax = SUGGEST.putterMax[surface] ?? SUGGEST.putterMaxDefault;
  if (d <= putMax && !(rise > SUGGEST.chipRise)) return 'putter';
  if (d <= SUGGEST.chipperMax * (SUGGEST.chipperLieKeep[surface] ?? 1)) return 'chipper';
  return 'driver';
}

// Effective power (0..1, after the lie's power loss) -> share of the club's launch speed.
export function speedShare(club, effPower) {
  const p = clamp01(effPower);
  return club.powerCurve === 'sqrt' ? Math.sqrt(p) : p;
}

// Launch velocity for a club. dir: {x,z} on the ground (any length); effPower 0..1 after the lie's loss;
// groundNormal: the ground under the ball (null = flat). The putter rolls along the slope (like feature 01);
// air clubs launch at their angle above the horizontal, in the aim direction.
export function launchVelocity(club, dir, effPower, groundNormal) {
  let dx = dir.x, dz = dir.z;
  const l = Math.sqrt(dx * dx + dz * dz);
  if (!(l > 1e-9)) return { x: 0, y: 0, z: 0 };
  dx /= l; dz /= l;
  const sp = club.speed * speedShare(club, effPower);
  if (!club.air) {
    let vx = dx, vy = 0, vz = dz;
    const g = groundNormal;
    if (g) {
      const dn = vx * g.x + vz * g.z;
      vx -= g.x * dn; vy -= g.y * dn; vz -= g.z * dn;
      const m = Math.sqrt(vx * vx + vy * vy + vz * vz);
      vx /= m; vy /= m; vz /= m;
    }
    return { x: vx * sp, y: vy * sp, z: vz * sp };
  }
  const a = (club.angle * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return { x: dx * c * sp, y: s * sp, z: dz * c * sp };
}

export function createClubs(shooter, options = {}) {
  const sim = shooter.sim || shooter; // a hole flow exposes .sim; a terrain sim is its own sim
  const T = sim.tuning;
  let current = clubById(options.club || 'putter');
  const listeners = {};
  const emit = (type, ev) => { for (const fn of listeners[type] || []) fn(ev); };

  function setClub(c, reason) {
    if (!c) return false;
    const changed = c !== current;
    current = c;
    if (changed) emit('change', { club: c, reason });
    return true;
  }

  function shoot(direction, power, club, curve = 0, wind = null) {
    const c = club ? (typeof club === 'object' ? club : clubById(club)) : current;
    if (!c) return false;
    let dx, dz;
    if (Array.isArray(direction)) { dx = direction[0]; dz = direction.length > 2 ? direction[2] : direction[1]; }
    else { dx = direction.x; dz = direction.z; }
    // the sim's own shoot: stroke count, last spot, surface power loss, the ball leaves rest
    if (!shooter.shoot({ x: dx, z: dz }, power)) return false;
    // feature 11: a hook / slice. Sideways (to the right of the shot) acceleration while the ball is in the air,
    // air clubs only; 0 (the default) leaves the shot exactly as before
    const cv = Number(curve) || 0, dl = Math.sqrt(dx * dx + dz * dz);
    curveAcc = cv && c.air && dl > 1e-9 ? { x: (-dz / dl) * cv, z: (dx / dl) * cv } : null;
    // feature 12: the wind at impact is this shot's wind for its whole flight (a later shift never bends it)
    const wx = wind ? Number(wind.x) || 0 : 0, wz = wind ? Number(wind.z) || 0 : 0;
    windAcc = (wx || wz) && c.air ? { x: wx, z: wz } : null;
    windDrift = windAcc ? { x: 0, z: 0, vx: 0, vz: 0 } : null;
    const ls = sim.lastShot;
    const eff = ls ? ls.power * ls.powerKept : clamp01(power);
    const v = launchVelocity(c, { x: dx, z: dz }, eff, sim.groundNormal);
    sim.launch(v, { airLanding: c.air, club: c.id });
    lastShot = { club: c.id, power: clamp01(power), effPower: eff, speed: Math.hypot(v.x, v.y, v.z), from: { ...sim.lastShotFrom } };
    return true;
  }
  let lastShot = null, curveAcc = null, windAcc = null, windDrift = null;

  // the landing rule now runs inside the sim's own step (feature 02), so this is a thin wrapper
  // (feature 11: plus the shot's curve while the ball is still in its first flight)
  function step() { curveStep(); shooter.step(); }
  function curveStep() {
    if (!curveAcc && !windAcc) return;
    const a = sim.airShot;
    if (a && a.inFlight) {
      const v = sim.ball.velocity;
      if (!windAcc) { v.x += curveAcc.x * FIXED_DT; v.z += curveAcc.z * FIXED_DT; return; } // exactly as before feature 12
      const ax = (curveAcc ? curveAcc.x : 0) + windAcc.x, az = (curveAcc ? curveAcc.z : 0) + windAcc.z;
      v.x += ax * FIXED_DT; v.z += az * FIXED_DT;
      // how far the wind alone has moved it (for the result plank's note)
      windDrift.vx += windAcc.x * FIXED_DT; windDrift.vz += windAcc.z * FIXED_DT;
      windDrift.x += windDrift.vx * FIXED_DT; windDrift.z += windDrift.vz * FIXED_DT;
    } else { curveAcc = null; windAcc = null; }
  }

  return {
    get list() { return CLUBS; },
    get current() { return current; },
    get lastShot() { return lastShot ? { ...lastShot } : null; },
    get curve() { return curveAcc ? { ...curveAcc } : null; },
    get wind() { return windAcc ? { ...windAcc } : null; },
    relockWind(w) {
      const a = sim.airShot;
      if (!a || !a.inFlight) return false;
      const wx = w ? Number(w.x) || 0 : 0, wz = w ? Number(w.z) || 0 : 0;
      windAcc = wx || wz ? { x: wx, z: wz } : null;
      if (windAcc && !windDrift) windDrift = { x: 0, z: 0, vx: 0, vz: 0 };
      return true;
    },
    get windDrift() { return windDrift ? { x: windDrift.x, z: windDrift.z } : null; },
    get landing() { const a = sim.airShot; return a && a.landing ? a.landing : null; },
    get inFlight() { const a = sim.airShot; return !!(a && a.inFlight); },
    select(n, reason = 'api') { return setClub(clubById(n), reason); },
    cycle(d, reason = 'scroll') {
      const i = CLUBS.indexOf(current);
      return setClub(CLUBS[(i + (d > 0 ? 1 : -1) + CLUBS.length) % CLUBS.length], reason);
    },
    suggest: suggestClub,
    autoSelect(distanceToCup, surface, rise) { const id = suggestClub(distanceToCup, surface, rise); setClub(clubById(id), 'suggest'); return id; },
    shoot, step,
    runUntilRest(maxSteps = 120 * 90) { let i = 0; while (!sim.ball.atRest && i < maxSteps && (!shooter.status || shooter.status === 'playing')) { step(); i++; } return i; },
    on(type, fn) { (listeners[type] ||= []).push(fn); return () => { listeners[type] = listeners[type].filter((f) => f !== fn); }; },
    tuning: T,
  };
}

// Runs a shot on a spare terrain sim (made from the same terrain data) and reports where it lands first,
// where it stops, and the flight path. Exact (same code as the real shot), so the preview never lies,
// except for other balls (multiplayer) and the cup.
//   sim: a spare createTerrainSim(...) used only for previews; from: [x,y,z] the ball's spot
//   returns { landing: {x,y,z,surface}|null, rest: {x,y,z}, outOfBounds: cause|null, path: [x,y,z, ...] (flight only) }
export function predictShot(sim, from, dir, power, club, opts = {}) {
  const maxSteps = opts.maxSteps ?? 120 * 30;
  const every = opts.pathEvery ?? 3;
  sim.place(from);
  const path = [from[0], from[1], from[2]];
  if (!sim.shoot({ x: dir.x, z: dir.z }, power)) return null;
  const ls = sim.lastShot;
  const v = launchVelocity(club, dir, ls.power * ls.powerKept, sim.groundNormal);
  sim.launch(v, { airLanding: club.air, club: club.id });
  let oob = null, i = 0, landing = null;
  const stopAtLanding = !!opts.stopAtLanding;
  for (; i < maxSteps && !sim.ball.atRest; i++) {
    sim.step();
    const a = sim.airShot;
    if (sim.events.length && sim.events.some((e) => e.type === 'outOfBounds')) {
      const e = sim.events.find((ev) => ev.type === 'outOfBounds');
      oob = e.cause;
      landing = a && a.landed ? a.landing : { x: e.at[0], y: e.at[1], z: e.at[2], surface: e.cause };
      break;
    }
    const landed = !!(a && a.landed);
    if (landed) landing = a.landing;
    const p = sim.ball.position;
    if (!landed && club.air && i % every === 0) path.push(p.x, p.y, p.z);
    if (landed && stopAtLanding) break;
  }
  const p = sim.ball.position;
  if (club.air && !landing) path.push(p.x, p.y, p.z);
  else if (landing) path.push(landing.x, landing.y, landing.z);
  return { landing: club.air ? landing : null, rest: oob ? null : { x: p.x, y: p.y, z: p.z }, outOfBounds: oob, path, steps: i, dt: FIXED_DT };
}
