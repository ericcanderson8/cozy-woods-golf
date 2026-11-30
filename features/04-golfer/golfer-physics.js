// Golfer movement and shot state (feature 04). Pure JS: no browser or Node APIs, no clock, no randomness.
// Runs the same in the browser and in Node (server-side golfers later, decision 9).
//
// Contract
//   const world = golferWorld(sim)            terrain queries from feature 02's sim (heights, surfaces, zones, boxes)
//   const g = createGolfer(world, [x, z], { yaw })
//   g.step(input)                             one fixed step (FIXED_DT). input = { x, z, sprint, jump, yaw }
//                                               x = right (-1..1), z = forward (-1..1), both relative to `yaw`
//                                               (the camera's heading); jump = Space held (jumps on the press)
//   g.position {x,y,z} (feet), g.velocity, g.facing (radians, heading the body faces), g.grounded
//   g.state                                    'walking' | 'running' | 'addressing' | 'swinging' | 'knocked down'
//                                              ('walking' also covers standing still: see g.speed)
//   g.canAddress(ballPos)                      near enough (and allowed) to address that ball
//   g.address(ballPos, aimYaw)                 lock in beside the ball, aim along aimYaw
//   g.setAim(aimYaw) / g.setPower(0..1)        while addressing (power = the pull-back)
//   g.release()                                start the swing with the current power (false if power ~0)
//   g.cancel()                                 leave address (walking away, Esc)
//   g.events                                   events raised during the last step():
//       { type: 'impact', dir: {x, z}, power }   the club meets the ball: launch it NOW
//       { type: 'swingEnd' }
//   g.swing                                    { t, phase: 'back'|'down'|'through', angle } for the animation
//   knockDown(g, impulse)                      hook for feature 08 (a cartoony fall, then get up)
//   enterCart(g, cart) / exitCart(g, [x, z])   hooks for feature 06
//
// Headings: yaw 0 looks along -z; the direction for a yaw is (-sin yaw, -cos yaw) (same as the camera).
// Units: metres, seconds, +y up.
import { FIXED_DT } from '../02-terrain-and-surfaces/terrain-physics.js';

export { FIXED_DT };

// Starting values: agents propose, the owner judges the feel.
export const GOLFER_TUNING = {
  walkSpeed: 3.6,      // m/s
  runSpeed: 7.6,       // m/s (sprint key): 100 m on the flat in about 13 s
  groundAccel: 32,     // m/s^2 to reach the wished speed
  airAccel: 6,
  turnRate: 14,        // rad/s the body turns toward where it moves
  jumpSpeed: 5.2,      // m/s up
  gravity: 16,         // a bit more than real: snappier jumps
  uphillSlow: 1.8,     // speed x 1 / (1 + uphillSlow * grade) going uphill
  maxGrade: 1.25,      // steeper than this (about 51 degrees) can't be walked up: cliffs, chasm walls
  gradeProbe: 0.25,    // m: the ground's steepness is measured over this distance (not per step: see canStand)
  flyOver: 1.0,        // m: feet this far above the ground ahead are flying over it, not climbing it
  stepUp: 0.4,         // m: ledges up to this high are stepped onto
  snapDown: 0.45,      // m: walking downhill keeps the feet on the ground within this
  radius: 0.3,         // m: body radius (water / chasm edges keep this far away)
  addressReach: 2.5,   // m: E works this close to the ball
  stanceDist: 0.62,    // m: feet stand this far beside the ball when addressing
  surfaceSpeed: { green: 1, fairway: 1, rough: 0.85, sand: 0.55, rock: 1 },
  blocked: ['water', 'chasm'],
  // swing timing (s)
  downswing: 0.16, downswingPerPower: 0.08, // impact comes this long after release
  followThrough: 0.45,
  backswingMax: 2.5,   // rad of backswing at full power
  throughAngle: 2.3,   // rad at the end of the follow-through
  knockTime: 1.6,      // s on the ground after a knock-down (feature 08 decides the real rules)
};

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

function pointInPoly(x, z, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], zi = poly[i][1], xj = poly[j][0], zj = poly[j][1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

// Terrain queries the golfer needs, from a feature 02 terrain sim (or a hole flow's flow.sim).
export function golferWorld(sim) {
  const hf = sim.heightfield;
  return {
    heightAt: hf.heightAt, surfaceAt: hf.surfaceAt,
    zones: sim.zones || [], boxes: sim.boxes || [],
    bounds: { minX: hf.minX, minZ: hf.minZ, maxX: hf.maxX, maxZ: hf.maxZ },
  };
}

export function createGolfer(world, start, opts = {}) {
  const T = { ...GOLFER_TUNING, ...(opts.tuning || {}) };
  const blocked = new Set(T.blocked);
  const g = {
    position: { x: start[0], y: 0, z: start[1] },
    velocity: { x: 0, y: 0, z: 0 },
    facing: opts.yaw ?? 0,
    grounded: true,
    state: 'walking',
    speed: 0,
    surface: null,
    aimYaw: 0, power: 0,
    ball: null,              // the ball spot being addressed {x,y,z}
    swing: { t: 0, phase: null, angle: 0, power: 0 },
    knockT: 0,
    cart: null,
    events: [],
    tuning: T,
    steps: 0,
  };
  let jumpHeld = false;

  // ---- terrain helpers
  // ground under (x, z) for feet at y: the heightfield, or the top of a rock box we are standing over
  function groundAt(x, z, y) {
    let h = world.heightAt(x, z);
    if (h === null) return null;
    for (const b of world.boxes) {
      const top = b.c[1] + b.hy;
      if (y < top - T.stepUp) continue; // below the top: the box is a wall, not ground
      if (inBox(b, x, z, 0)) h = Math.max(h, top);
    }
    return h;
  }
  function inBox(b, x, z, pad) {
    const dx = x - b.c[0], dz = z - b.c[2];
    const lx = dx * b.ux[0] + dz * b.ux[2], lz = dx * b.uz[0] + dz * b.uz[2];
    return Math.abs(lx) < b.hx + pad && Math.abs(lz) < b.hz + pad;
  }
  // can the golfer's body be at (x, z)? (feet at y, coming from height fromH)
  function canStand(x, z, y, fromX, fromZ) {
    const b = world.bounds, r = T.radius;
    if (x - r < b.minX || x + r > b.maxX || z - r < b.minZ || z + r > b.maxZ) return false;
    // water and chasm: the centre and a ring at body radius must stay out
    for (let k = 0; k < 9; k++) {
      const a = (k / 8) * Math.PI * 2;
      const px = k === 8 ? x : x + Math.cos(a) * r, pz = k === 8 ? z : z + Math.sin(a) * r;
      const s = world.surfaceAt(px, pz);
      if (s === null || blocked.has(s)) return false;
    }
    for (const zn of world.zones) {
      if (!blocked.has(zn.type)) continue;
      if (x < zn.minX - r || x > zn.maxX + r || z < zn.minZ - r || z > zn.maxZ + r) continue;
      if (pointInPoly(x, z, zn.poly)) return false;
    }
    // rocks: a wall unless we are up on top of them
    for (const bx of world.boxes) {
      const top = bx.c[1] + bx.hy;
      if (y >= top - T.stepUp) continue;
      if (inBox(bx, x, z, r)) return false;
    }
    // too steep to walk up (or a ledge too high to step onto)
    const hNew = groundAt(x, z, y), hOld = groundAt(fromX, fromZ, y);
    if (hNew === null) return false;
    const d = Math.hypot(x - fromX, z - fromZ);
    if (hNew > y + 0.02) {
      const rise = hNew - Math.max(y, hOld ?? y);
      if (rise > T.stepUp) return false;
      if (d > 1e-6 && rise / d > T.maxGrade && rise > 0.03) return false;
    }
    // Too steep to walk up (backlog #10): judged by the terrain's own steepness at the new spot, not by this
    // step's rise, so slow steps, sliding sideways along the face and hop after hop all stay at the bottom.
    // Only moves that go uphill are blocked (walking down or along a steep face is fine).
    if (d > 1e-6 && tooSteepUp(x, z, fromX, fromZ, y)) return false;
    return true;
  }
  // the heightfield's steepest grade around (x, z) (rocks are handled by stepUp above)
  function gradeAt(x, z) {
    const e = T.gradeProbe;
    const hx0 = world.heightAt(x - e, z), hx1 = world.heightAt(x + e, z);
    const hz0 = world.heightAt(x, z - e), hz1 = world.heightAt(x, z + e);
    if (hx0 === null || hx1 === null || hz0 === null || hz1 === null) return 0;
    return Math.hypot(hx1 - hx0, hz1 - hz0) / (2 * e);
  }
  function tooSteepUp(x, z, fromX, fromZ, y) {
    const hNew = world.heightAt(x, z), hOld = world.heightAt(fromX, fromZ);
    if (hNew === null || hOld === null || hNew <= hOld + 1e-6) return false; // not going up
    if (y > hNew + T.flyOver) return false; // well above it (falling past, never from a hop)
    return gradeAt(x, z) > T.maxGrade;
  }
  // can stand where we are now? (if not, e.g. placed in water by address, any move is allowed)
  const okHere = () => canStand(g.position.x, g.position.z, g.position.y + 1, g.position.x, g.position.z);

  // ---- the shot
  function canAddress(ball) {
    if (!ball || g.state !== 'walking' && g.state !== 'running') return false;
    if (!g.grounded || g.cart) return false;
    return Math.hypot(ball.x - g.position.x, ball.z - g.position.z) <= T.addressReach && Math.abs(ball.y - g.position.y) < 2;
  }
  function stance() {
    // golfer faces the ball, the target on their left (right-handed): facing = aim turned 90 degrees right
    const ax = -Math.sin(g.aimYaw), az = -Math.cos(g.aimYaw);
    const fx = -az, fz = ax; // aim is the body's left
    const x = g.ball.x - fx * T.stanceDist, z = g.ball.z - fz * T.stanceDist;
    const h = groundAt(x, z, g.ball.y + 1);
    g.position.x = x; g.position.z = z; g.position.y = h ?? g.ball.y;
    g.facing = Math.atan2(-fx, -fz);
  }
  function address(ball, aimYaw) {
    if (!canAddress(ball)) return false;
    g.ball = { x: ball.x, y: ball.y, z: ball.z };
    g.aimYaw = aimYaw; g.power = 0;
    g.velocity.x = 0; g.velocity.y = 0; g.velocity.z = 0;
    g.state = 'addressing';
    g.swing = { t: 0, phase: null, angle: 0, power: 0 };
    stance();
    return true;
  }
  function setAim(yaw) {
    if (g.state !== 'addressing') return;
    g.aimYaw = wrap(yaw);
    stance();
  }
  function setPower(p) {
    if (g.state !== 'addressing') return;
    g.power = clamp(p, 0, 1);
    g.swing.angle = -g.power * T.backswingMax;
    g.swing.phase = g.power > 0 ? 'back' : null;
  }
  function release() {
    if (g.state !== 'addressing' || g.power < 0.01) { if (g.state === 'addressing') setPower(0); return false; }
    g.state = 'swinging';
    g.swing = { t: 0, phase: 'down', angle: -g.power * T.backswingMax, power: g.power, from: -g.power * T.backswingMax };
    return true;
  }
  function cancel() {
    if (g.state !== 'addressing') return false;
    g.state = 'walking'; g.power = 0; g.ball = null;
    g.swing = { t: 0, phase: null, angle: 0, power: 0 };
    return true;
  }

  function stepSwing() {
    const s = g.swing;
    s.t += FIXED_DT;
    const down = T.downswing + T.downswingPerPower * (1 - s.power);
    if (s.phase === 'down') {
      const k = Math.min(1, s.t / down);
      s.angle = s.from * (1 - k * k); // speeds up into the ball
      if (k >= 1) {
        s.phase = 'through'; s.t = 0; s.angle = 0;
        const a = g.aimYaw;
        g.events.push({ type: 'impact', dir: { x: -Math.sin(a), z: -Math.cos(a) }, power: s.power, aimYaw: a });
      }
    } else if (s.phase === 'through') {
      const k = Math.min(1, s.t / T.followThrough);
      s.angle = T.throughAngle * (1 - (1 - k) * (1 - k));
      if (k >= 1) {
        g.state = 'walking'; g.ball = null; g.power = 0;
        g.swing = { t: 0, phase: null, angle: 0, power: 0 };
        g.events.push({ type: 'swingEnd' });
      }
    }
  }

  // ---- movement
  function step(input = {}) {
    g.events.length = 0;
    g.steps++;
    const dt = FIXED_DT, p = g.position, v = g.velocity;
    if (g.cart) return;
    if (g.state === 'swinging') stepSwing();

    let wx = 0, wz = 0;
    const free = g.state === 'walking' || g.state === 'running';
    const ix = clamp(input.x || 0, -1, 1), iz = clamp(input.z || 0, -1, 1);
    if (free && (ix || iz)) {
      const yaw = input.yaw || 0;
      const fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
      wx = fx * iz + rx * ix; wz = fz * iz + rz * ix;
      const l = Math.hypot(wx, wz); wx /= l; wz /= l;
    }
    g.surface = world.surfaceAt(p.x, p.z);
    let target = 0;
    if (wx || wz) {
      target = input.sprint ? T.runSpeed : T.walkSpeed;
      target *= T.surfaceSpeed[g.surface] ?? 1;
      const probe = 0.5, h0 = world.heightAt(p.x, p.z), h1 = world.heightAt(p.x + wx * probe, p.z + wz * probe);
      if (h0 !== null && h1 !== null && h1 > h0) target /= 1 + T.uphillSlow * ((h1 - h0) / probe);
      // turn the body toward the way we go
      const want = Math.atan2(-wx, -wz);
      const d = wrap(want - g.facing), mx = T.turnRate * dt;
      g.facing = wrap(g.facing + clamp(d, -mx, mx));
    }
    // horizontal velocity toward the wished one
    const tx = wx * target, tz = wz * target;
    const acc = (g.grounded ? T.groundAccel : T.airAccel) * dt;
    if (g.state === 'knocked down') {
      const k = Math.max(0, 1 - (g.grounded ? 4 : 0.5) * dt);
      v.x *= k; v.z *= k;
      g.knockT -= dt;
      if (g.knockT <= 0 && g.grounded) g.state = 'walking';
    } else {
      const dx = tx - v.x, dz = tz - v.z, dl = Math.hypot(dx, dz);
      if (dl <= acc) { v.x = tx; v.z = tz; } else { v.x += dx / dl * acc; v.z += dz / dl * acc; }
    }

    // jump on the press
    const jump = !!input.jump;
    if (jump && !jumpHeld && g.grounded && free) { v.y = T.jumpSpeed; g.grounded = false; }
    jumpHeld = jump;

    // move across the ground, sliding along anything blocked
    if (v.x || v.z) {
      const nx = p.x + v.x * dt, nz = p.z + v.z * dt;
      const here = okHere();
      if (!here || canStand(nx, nz, p.y, p.x, p.z)) { p.x = nx; p.z = nz; }
      else if (canStand(nx, p.z, p.y, p.x, p.z)) { p.x = nx; v.z = 0; }
      else if (canStand(p.x, nz, p.y, p.x, p.z)) { p.z = nz; v.x = 0; }
      else { v.x = 0; v.z = 0; }
    }

    // up and down: gravity, landing, and keeping the feet on the ground walking downhill
    const gh = groundAt(p.x, p.z, p.y);
    if (g.grounded && v.y <= 0) {
      if (gh !== null && p.y - gh <= T.snapDown + Math.hypot(v.x, v.z) * dt) { p.y = gh; v.y = 0; }
      else g.grounded = false;
    }
    if (!g.grounded) {
      v.y -= T.gravity * dt;
      p.y += v.y * dt;
      if (gh !== null && p.y <= gh) { p.y = gh; v.y = 0; g.grounded = true; }
    }
    if (gh !== null && p.y < gh) p.y = gh; // never below the ground

    g.speed = Math.hypot(v.x, v.z);
    if (free) g.state = input.sprint && g.speed > T.walkSpeed * 1.02 ? 'running' : 'walking';
  }

  function settle() {
    const h = groundAt(g.position.x, g.position.z, 1e9);
    if (h !== null) g.position.y = h;
  }
  settle();

  return Object.assign(g, {
    step, canAddress, address, setAim, setPower, release, cancel,
    groundAt: (x, z) => groundAt(x, z, g.position.y),
    canStand: (x, z) => canStand(x, z, g.position.y, g.position.x, g.position.z),
    place(xz, yaw) {
      g.position.x = xz[0]; g.position.z = xz[1]; g.position.y = 0;
      g.velocity.x = g.velocity.y = g.velocity.z = 0;
      if (yaw !== undefined) g.facing = yaw;
      g.state = 'walking'; g.ball = null; g.power = 0; g.grounded = true; g.cart = null;
      g.swing = { t: 0, phase: null, angle: 0, power: 0 };
      settle();
    },
    snapshot() {
      return { p: { ...g.position }, v: { ...g.velocity }, facing: g.facing, state: g.state, grounded: g.grounded, power: g.power, aimYaw: g.aimYaw };
    },
  });
}

// ---- hooks for later features
// Feature 08: a cartoony knock-down. impulse = {x, y, z} m/s added to the golfer. Cancels any address or swing.
export function knockDown(g, impulse = { x: 0, y: 0, z: 0 }) {
  if (g.cart) return false;
  g.ball = null; g.power = 0;
  g.swing = { t: 0, phase: null, angle: 0, power: 0 };
  g.state = 'knocked down';
  g.knockT = g.tuning.knockTime;
  g.velocity.x += impulse.x || 0; g.velocity.z += impulse.z || 0;
  if (impulse.y) { g.velocity.y += impulse.y; g.grounded = false; }
  return true;
}
// Feature 06: get into a cart (the cart then moves the golfer; the golfer's own movement stops) and out again.
export function enterCart(g, cart) {
  if (g.state !== 'walking' && g.state !== 'running') return false;
  g.cart = cart; g.velocity.x = g.velocity.y = g.velocity.z = 0;
  return true;
}
export function exitCart(g, xz) {
  if (!g.cart) return false;
  g.cart = null;
  if (xz) { g.position.x = xz[0]; g.position.z = xz[1]; }
  const h = g.groundAt(g.position.x, g.position.z);
  if (h !== null) g.position.y = h;
  g.state = 'walking'; g.grounded = true;
  return true;
}
