// Clubs (feature 05). Pure JS: no browser or Node APIs, no clock, no randomness, so the same code runs in
// the browser now and on the server later (decision 9). Same club + power + aim from the same spot = same result.
//
// It sits on top of feature 02's terrain sim (or feature 03's hole flow, which wraps it) without editing it:
// the shot goes through the sim's own shoot() (so strokes, last spot and surface power loss all still work),
// then the club replaces the launch velocity. Air clubs also get a "pitch mark" on their first landing
// (they lose speed along the ground, more on soft surfaces and steep landings) - see LANDING below.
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
//   clubs.shoot(direction, power, club?)  hit with the given (or current) club; false if the ball is moving
//   clubs.step()                          one fixed step: shooter.step() plus the landing rule. Use it
//                                         INSTEAD of shooter.step() so air shots land the same everywhere
//   clubs.on('change', fn)                fn({ club, reason: 'key' | 'scroll' | 'suggest' | 'api' })
//   launchVelocity(club, dir, power, groundNormal)   the raw launch (pure), used by shoot and the preview
//   predictShot(sim, from, dir, power, club)          runs the shot on a spare sim: { landing, rest, path }
import { FIXED_DT } from '../02-terrain-and-surfaces/terrain-physics.js';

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

// First landing of an air shot: the speed along the ground is multiplied by
//   keep = surface keep x (1 - angleLoss x sin(landing angle against the ground))
// so a flat skid keeps more than a steep drop, a downslope keeps more than an upslope, and soft ground grabs.
export const LANDING = {
  keep: { green: 0.26, fairway: 0.22, rough: 0.1, sand: 0.02, rock: 0.6, water: 0, chasm: 0 },
  defaultKeep: 0.35,
  angleLoss: 0.7,
  minImpact: 2,     // m/s into the ground: softer touches are just rolling
};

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

// The pitch-mark rule, shared by clubs.step() and predictShot(). `air` is the shot state:
// { active, landed, vBefore } - call before(sim, air) and after(sim, air) around sim.step().
function before(sim, air) {
  const v = sim.ball.velocity;
  air.wasAir = !sim.grounded;
  air.vx = v.x; air.vy = v.y; air.vz = v.z;
}
function after(sim, air) {
  if (!air.active || air.landed || !air.wasAir || sim.ball.atRest) return;
  const v0 = sim.ball.velocity;
  // it touched the ground during the step: still on it, or bounced up off it (the sim's own bounce)
  if (!sim.grounded && v0.y - air.vy < 0.5) return;
  const p = sim.ball.position;
  const n = sim.groundNormal || (sim.heightfield && sim.heightfield.normalAt(p.x, p.z));
  if (!n || n.y < 0.5) return; // a wall or a cliff face: the sim's wall bounce is the whole answer
  // speed into the ground before the step
  const vin = -(air.vx * n.x + air.vy * n.y + air.vz * n.z);
  if (vin < LANDING.minImpact) return;
  const tx = air.vx + n.x * vin, ty = air.vy + n.y * vin, tz = air.vz + n.z * vin;
  const vt = Math.sqrt(tx * tx + ty * ty + tz * tz);
  const sinA = vin / Math.sqrt(vin * vin + vt * vt);
  const surf = sim.surface;
  const sk = LANDING.keep[surf] ?? LANDING.defaultKeep;
  const keep = sk * (1 - LANDING.angleLoss * sinA);
  const v = sim.ball.velocity;
  const vn = v.x * n.x + v.y * n.y + v.z * n.z; // the bounce, already applied by the sim
  v.x = n.x * vn + (v.x - n.x * vn) * keep;
  v.y = n.y * vn + (v.y - n.y * vn) * keep;
  v.z = n.z * vn + (v.z - n.z * vn) * keep;
  air.landed = true;
  air.landing = { x: sim.ball.position.x, y: sim.ball.position.y, z: sim.ball.position.z, surface: surf, keep };
}

function newAir(club) { return { active: !!club.air, landed: false, wasAir: false, vx: 0, vy: 0, vz: 0, landing: null, club: club.id }; }

export function createClubs(shooter, options = {}) {
  const sim = shooter.sim || shooter; // a hole flow exposes .sim; a terrain sim is its own sim
  const T = sim.tuning;
  let current = clubById(options.club || 'putter');
  let air = newAir(current);
  air.active = false;
  const listeners = {};
  const emit = (type, ev) => { for (const fn of listeners[type] || []) fn(ev); };

  function setClub(c, reason) {
    if (!c) return false;
    const changed = c !== current;
    current = c;
    if (changed) emit('change', { club: c, reason });
    return true;
  }

  function shoot(direction, power, club) {
    const c = club ? (typeof club === 'object' ? club : clubById(club)) : current;
    if (!c) return false;
    let dx, dz;
    if (Array.isArray(direction)) { dx = direction[0]; dz = direction.length > 2 ? direction[2] : direction[1]; }
    else { dx = direction.x; dz = direction.z; }
    // the sim's own shoot: stroke count, last spot, surface power loss, the ball leaves rest
    if (!shooter.shoot({ x: dx, z: dz }, power)) return false;
    const ls = sim.lastShot;
    const eff = ls ? ls.power * ls.powerKept : clamp01(power);
    const v = launchVelocity(c, { x: dx, z: dz }, eff, sim.groundNormal);
    const bv = sim.ball.velocity;
    bv.x = v.x; bv.y = v.y; bv.z = v.z;
    air = newAir(c);
    lastShot = { club: c.id, power: clamp01(power), effPower: eff, speed: Math.hypot(v.x, v.y, v.z), from: { ...sim.lastShotFrom } };
    return true;
  }
  let lastShot = null;

  function step() {
    before(sim, air);
    shooter.step();
    if (sim.events && sim.events.some((e) => e.type === 'outOfBounds')) { air.active = false; return; }
    after(sim, air);
    if (sim.ball.atRest) air.active = false;
  }

  return {
    get list() { return CLUBS; },
    get current() { return current; },
    get lastShot() { return lastShot ? { ...lastShot } : null; },
    get landing() { return air.landing ? { ...air.landing } : null; },
    get inFlight() { return air.active && !air.landed && !sim.ball.atRest; },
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
  sim.ball.velocity.x = v.x; sim.ball.velocity.y = v.y; sim.ball.velocity.z = v.z;
  const air = newAir(club);
  let oob = null, i = 0;
  const stopAtLanding = !!opts.stopAtLanding;
  for (; i < maxSteps && !sim.ball.atRest; i++) {
    before(sim, air);
    sim.step();
    if (sim.events.length && sim.events.some((e) => e.type === 'outOfBounds')) {
      const e = sim.events.find((ev) => ev.type === 'outOfBounds');
      oob = e.cause;
      if (!air.landed) air.landing = { x: e.at[0], y: e.at[1], z: e.at[2], surface: e.cause };
      break;
    }
    after(sim, air);
    const p = sim.ball.position;
    if (!air.landed && club.air && i % every === 0) path.push(p.x, p.y, p.z);
    if (air.landed && stopAtLanding) break;
  }
  const p = sim.ball.position;
  if (club.air && !air.landing) path.push(p.x, p.y, p.z);
  else if (air.landing) path.push(air.landing.x, air.landing.y, air.landing.z);
  return { landing: club.air ? air.landing : null, rest: oob ? null : { x: p.x, y: p.y, z: p.z }, outOfBounds: oob, path, steps: i, dt: FIXED_DT };
}
