// Shared ball physics (feature 01). Pure JS, no imports, no browser or Node APIs:
// the same file runs in the browser and in Node (server physics later, decision 9).
//
// Contract
//   const sim = createSim(course)   course = { pieces: [...], start: [x, y, z] } (see course-putt.js)
//   sim.ball                        { position:{x,y,z}, velocity:{x,y,z}, atRest:boolean }
//   sim.shoot(direction, power)     the ONLY way to hit the ball. direction: {x,z} (or [x,z]) on the
//                                   ground, any length; power 0..1 (clamped). Returns false (and does
//                                   nothing) while the ball is still moving.
//   sim.step()                      advance exactly one fixed step of FIXED_DT seconds
//   sim.runUntilRest(maxSteps)      step until the ball rests; returns steps taken
//   sim.place([x, y, z])            put the ball at rest somewhere (island/test helper, not a shot)
//
// Determinism: fixed time step, a sub-step count that depends only on the state, plain float
// arithmetic (+ - * / sqrt) inside the step. Same course + same shots = same result, every time.
// Units: metres, seconds. +y is up.

export const FIXED_DT = 1 / 120;
export const BALL_RADIUS = 0.05;

// Open tuning (owner approves the feel). Agents may propose values.
export const TUNING = {
  gravity: 9.81,
  maxSpeed: 9,           // m/s at power 1
  rollFriction: 0.5,     // m/s^2 constant rolling resistance on the ground
  rollDrag: 0.22,        // 1/s extra slow-down proportional to speed (fast balls slow quicker)
  slopeFactor: 5 / 7,    // share of gravity felt along a slope (a rolling solid ball)
  groundBounce: 0.35,    // restitution when landing from the air
  groundBounceMin: 0.9,  // m/s: slower landings do not bounce
  wallBounce: 0.6,       // restitution off walls (the speed into the wall kept after the bounce)
  wallBounceMin: 0.1,
  wallSlide: 0.9,        // share of the along-the-wall speed kept on a hit
  stopSpeed: 0.04,       // m/s: below this the ball may come to rest
  restSteps: 12,         // steps below stopSpeed (where the slope can't move it) before resting
  stuckSteps: 60,        // steps below stopSpeed before resting anyway (pinned against a wall)
  maxMovePerSubstep: 0.02, // m: sub-steps keep each move under this, so nothing is tunnelled
  groundNormalY: 0.5,    // contacts whose normal points up more than this count as ground
  killY: -5,             // safety net: below this the ball goes back to where it was hit from
};

const SKIN = 0.002; // contact distance tolerance (keeps "touching the ground" stable)
const DEG = Math.PI / 180;

// Piece transform: rotation = Ry(yaw) * Rx(tilt), angles in degrees (three.js Euler order 'YXZ').
export function pieceAxes(yawDeg = 0, tiltDeg = 0) {
  const cy = Math.cos(yawDeg * DEG), sy = Math.sin(yawDeg * DEG);
  const ct = Math.cos(tiltDeg * DEG), st = Math.sin(tiltDeg * DEG);
  const ry = (x, y, z) => [x * cy + z * sy, y, -x * sy + z * cy];
  return {
    ux: ry(1, 0, 0),
    uy: ry(0, ct, st),
    uz: ry(0, -st, ct),
  };
}

function buildBoxes(pieces) {
  const boxes = [];
  for (const p of pieces) {
    if (p.solid === false) continue;
    const a = pieceAxes(p.yaw || 0, p.tilt || 0);
    boxes.push({
      id: p.id, kind: p.kind,
      c: p.pos.slice(), ux: a.ux, uy: a.uy, uz: a.uz,
      hx: p.size[0] / 2, hy: p.size[1] / 2, hz: p.size[2] / 2,
      // cheap bounding radius for early-out
      br: Math.sqrt(p.size[0] * p.size[0] + p.size[1] * p.size[1] + p.size[2] * p.size[2]) / 2,
    });
  }
  return boxes;
}

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

// Closest contact between the ball (centre p, radius r) and an oriented box.
// Writes into out {nx,ny,nz,pen}; returns false when not within r + SKIN.
function sphereBox(px, py, pz, r, b, out) {
  const dx = px - b.c[0], dy = py - b.c[1], dz = pz - b.c[2];
  if (dx * dx + dy * dy + dz * dz > (b.br + r + SKIN) * (b.br + r + SKIN)) return false;
  const lx = dx * b.ux[0] + dy * b.ux[1] + dz * b.ux[2];
  const ly = dx * b.uy[0] + dy * b.uy[1] + dz * b.uy[2];
  const lz = dx * b.uz[0] + dy * b.uz[1] + dz * b.uz[2];
  const cx = clamp(lx, -b.hx, b.hx), cy = clamp(ly, -b.hy, b.hy), cz = clamp(lz, -b.hz, b.hz);
  if (cx === lx && cy === ly && cz === lz) {
    // centre inside the box: leave through the nearest face
    const fx = b.hx - Math.abs(lx), fy = b.hy - Math.abs(ly), fz = b.hz - Math.abs(lz);
    let ax, s, f;
    if (fy <= fx && fy <= fz) { ax = b.uy; s = ly < 0 ? -1 : 1; f = fy; }
    else if (fx <= fz) { ax = b.ux; s = lx < 0 ? -1 : 1; f = fx; }
    else { ax = b.uz; s = lz < 0 ? -1 : 1; f = fz; }
    out.nx = ax[0] * s; out.ny = ax[1] * s; out.nz = ax[2] * s; out.pen = r + f;
    return true;
  }
  const qx = b.c[0] + b.ux[0] * cx + b.uy[0] * cy + b.uz[0] * cz;
  const qy = b.c[1] + b.ux[1] * cx + b.uy[1] * cy + b.uz[1] * cz;
  const qz = b.c[2] + b.ux[2] * cx + b.uy[2] * cy + b.uz[2] * cz;
  const ex = px - qx, ey = py - qy, ez = pz - qz;
  const d2 = ex * ex + ey * ey + ez * ez;
  if (d2 > (r + SKIN) * (r + SKIN)) return false;
  const d = Math.sqrt(d2);
  out.nx = ex / d; out.ny = ey / d; out.nz = ez / d; out.pen = r - d;
  return true;
}

export function createSim(course, tuning = {}) {
  const T = { ...TUNING, ...tuning };
  const boxes = buildBoxes(course.pieces);
  const r = BALL_RADIUS;
  const start = course.start || [0, r, 0];
  const ball = {
    position: { x: start[0], y: start[1], z: start[2] },
    velocity: { x: 0, y: 0, z: 0 },
    atRest: true,
  };
  // internal state (part of the deterministic state, but not part of the contract)
  const st = {
    ground: null,             // {x,y,z} ground normal while touching the ground, else null
    low: 0,                   // consecutive steps below stopSpeed
    from: { ...ball.position }, // where the last shot was hit from
    steps: 0,
    lastHits: [],             // ids of pieces hit in the last step (for the view: wall-hit feedback)
  };
  const c = { nx: 0, ny: 0, nz: 0, pen: 0 };

  function settleGround() {
    // find what the ball is resting on (used after place() and at start)
    const p = ball.position;
    let gx = 0, gy = 0, gz = 0, any = false;
    for (const b of boxes) {
      if (sphereBox(p.x, p.y, p.z, r, b, c) && c.ny > T.groundNormalY) { gx += c.nx; gy += c.ny; gz += c.nz; any = true; }
    }
    if (any) { const l = Math.sqrt(gx * gx + gy * gy + gz * gz); st.ground = { x: gx / l, y: gy / l, z: gz / l }; }
    else st.ground = null;
  }

  function substep(h) {
    const p = ball.position, v = ball.velocity, G = T.gravity;
    const g = st.ground;
    if (g) {
      // gravity split into the part along the slope (scaled) and the part into the ground
      const gdn = -G * g.y; // (0,-G,0) . n
      const gnx = g.x * gdn, gny = g.y * gdn, gnz = g.z * gdn;
      const gtx = -gnx, gty = -G - gny, gtz = -gnz;
      v.x += (gtx * T.slopeFactor + gnx) * h;
      v.y += (gty * T.slopeFactor + gny) * h;
      v.z += (gtz * T.slopeFactor + gnz) * h;
      // rolling resistance along the ground
      const vn = v.x * g.x + v.y * g.y + v.z * g.z;
      let tx = v.x - g.x * vn, ty = v.y - g.y * vn, tz = v.z - g.z * vn;
      const s = Math.sqrt(tx * tx + ty * ty + tz * tz);
      const dec = (T.rollFriction + T.rollDrag * s) * h;
      const k = s > dec ? (s - dec) / s : 0;
      tx *= k; ty *= k; tz *= k;
      v.x = tx + g.x * vn; v.y = ty + g.y * vn; v.z = tz + g.z * vn;
    } else {
      v.y -= G * h;
    }
    p.x += v.x * h; p.y += v.y * h; p.z += v.z * h;

    // collisions: a few passes so corners (two walls at once) resolve cleanly
    let gx = 0, gy = 0, gz = 0, grounded = false;
    for (let pass = 0; pass < 3; pass++) {
      let touched = false;
      for (const b of boxes) {
        if (!sphereBox(p.x, p.y, p.z, r, b, c)) continue;
        touched = true;
        if (c.pen > 0) { p.x += c.nx * c.pen; p.y += c.ny * c.pen; p.z += c.nz * c.pen; }
        const isGround = c.ny > T.groundNormalY;
        if (isGround && pass === 0) { gx += c.nx; gy += c.ny; gz += c.nz; grounded = true; }
        const vn = v.x * c.nx + v.y * c.ny + v.z * c.nz;
        if (vn < 0) {
          const e = isGround ? (-vn > T.groundBounceMin ? T.groundBounce : 0) : (-vn > T.wallBounceMin ? T.wallBounce : 0);
          v.x -= c.nx * vn * (1 + e); v.y -= c.ny * vn * (1 + e); v.z -= c.nz * vn * (1 + e);
          if (!isGround) {
            const vn2 = v.x * c.nx + v.y * c.ny + v.z * c.nz;
            const tx = v.x - c.nx * vn2, ty = v.y - c.ny * vn2, tz = v.z - c.nz * vn2;
            v.x = c.nx * vn2 + tx * T.wallSlide; v.y = c.ny * vn2 + ty * T.wallSlide; v.z = c.nz * vn2 + tz * T.wallSlide;
            if (-vn > T.wallBounceMin && st.lastHits.indexOf(b.id) < 0) st.lastHits.push(b.id);
          }
        }
      }
      if (!touched) break;
    }
    if (grounded) {
      const l = Math.sqrt(gx * gx + gy * gy + gz * gz);
      st.ground = { x: gx / l, y: gy / l, z: gz / l };
    } else st.ground = null;
  }

  function step() {
    st.lastHits.length = 0;
    if (ball.atRest) return;
    st.steps++;
    const v = ball.velocity;
    const speed = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
    const n = Math.min(64, Math.max(1, Math.ceil((speed * FIXED_DT) / T.maxMovePerSubstep)));
    const h = FIXED_DT / n;
    for (let i = 0; i < n; i++) substep(h);

    const p = ball.position;
    if (p.y < T.killY) { place([st.from.x, st.from.y, st.from.z]); return; }

    // coming to rest: no endless creeping
    const s2 = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
    const g = st.ground;
    if (g && s2 < T.stopSpeed) {
      st.low++;
      const slopeAcc = T.gravity * T.slopeFactor * Math.sqrt(Math.max(0, 1 - g.y * g.y));
      if ((slopeAcc <= T.rollFriction && st.low >= T.restSteps) || st.low >= T.stuckSteps) {
        v.x = 0; v.y = 0; v.z = 0;
        ball.atRest = true;
        st.low = 0;
      }
    } else st.low = 0;
  }

  function shoot(direction, power) {
    if (!ball.atRest) return false;
    let dx, dz;
    if (Array.isArray(direction)) { dx = direction[0]; dz = direction.length > 2 ? direction[2] : direction[1]; }
    else { dx = direction.x; dz = direction.z; }
    const len = Math.sqrt(dx * dx + dz * dz);
    const pw = clamp(Number(power) || 0, 0, 1);
    if (!(len > 1e-9) || pw <= 0) return false;
    dx /= len; dz /= len;
    let vx = dx, vy = 0, vz = dz;
    const g = st.ground;
    if (g) {
      // aim along the ground plane so a shot on a slope doesn't dig in or hop
      const dn = vx * g.x + vz * g.z;
      vx -= g.x * dn; vy -= g.y * dn; vz -= g.z * dn;
      const l = Math.sqrt(vx * vx + vy * vy + vz * vz);
      vx /= l; vy /= l; vz /= l;
    }
    const sp = pw * T.maxSpeed;
    ball.velocity.x = vx * sp; ball.velocity.y = vy * sp; ball.velocity.z = vz * sp;
    st.from = { ...ball.position };
    st.low = 0;
    ball.atRest = false;
    return true;
  }

  function place(pos) {
    ball.position.x = pos[0]; ball.position.y = pos[1]; ball.position.z = pos[2];
    ball.velocity.x = 0; ball.velocity.y = 0; ball.velocity.z = 0;
    ball.atRest = true;
    st.low = 0;
    settleGround();
    if (!st.ground) ball.atRest = false; // placed in the air: let it drop and settle
  }

  function runUntilRest(maxSteps = 120 * 60) {
    let i = 0;
    while (!ball.atRest && i < maxSteps) { step(); i++; }
    return i;
  }

  settleGround();
  return {
    ball, shoot, step, place, runUntilRest,
    tuning: T, boxes,
    get grounded() { return !!st.ground; },
    get groundNormal() { return st.ground ? { ...st.ground } : null; },
    get lastShotFrom() { return { ...st.from }; },
    get lastHits() { return st.lastHits; },
    get steps() { return st.steps; },
  };
}
