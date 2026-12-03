// Shared terrain ball physics (feature 02). Pure JS: no browser or Node APIs, no clock, no randomness.
// Runs the same in the browser and in Node (server physics later, decision 9).
// It reuses feature 01's constants and tuning, and adds heightfield ground, surfaces and out of bounds.
//
// Contract (a superset of feature 01's sim, so feature 01's controls drive it unchanged)
//   const sim = createTerrainSim(terrain)   terrain = parsed terrain data (see README "Terrain data")
//   sim.ball                 { position, velocity, atRest }
//   sim.shoot(dir, power)    power 0..1 is scaled by the surface under the ball (powerKept)
//   sim.step() / sim.runUntilRest(max) / sim.place([x,y,z])
//   sim.surface              name of the surface under the ball right now ('green', 'sand', ... or null off the map)
//   sim.surfaceSettings      that surface's settings (rolling, bounce, power kept)
//   sim.on('outOfBounds', fn)  fn({ type:'outOfBounds', cause:'water'|'chasm'|'offIsland', at:[x,y,z], lastSpot:[x,y,z], step })
//   sim.events               events raised during the last step() (same objects as passed to on())
//   sim.heightAt(x, z), sim.surfaceAt(x, z)   terrain queries (null outside the map)
//   sim.launch(velocity, { airLanding })   (optional, after shoot) set the launch velocity yourself (clubs, 05);
//                            airLanding: true (or a rule like AIR_LANDING) arms the air-shot first-landing rule
//   sim.airShot              { club, landed, landing, inFlight } for the current launched shot (null if none)
//   terrain.trees            (optional, POC poc/oak) trees with colliders: [{ kind, pos:[x,z], yaw, scale }] (see
//                            tree-colliders.js): trunks/limbs bounce the ball, leafy shelves slow it and drop it.
//                            sim.trees = their world colliders (null if none); sim.treeHits = { canopy, solid } this shot
//
// Units: metres, seconds, +y up. Fixed step FIXED_DT; sub-steps depend only on the state.
import { FIXED_DT, BALL_RADIUS, TUNING as BALL_TUNING, pieceAxes } from '../01-ball-and-putt/physics.js';
import { buildTreeColliders, createTreePhysics } from './tree-colliders.js';

export { FIXED_DT, BALL_RADIUS };

// Per-surface settings. Starting values: agents propose, the owner judges the feel.
//   rollFriction  m/s^2 constant rolling resistance (also decides how steep a slope the ball can rest on)
//   rollDrag      1/s slow-down proportional to speed
//   bounce        restitution when landing on it from the air
//   powerKept     share of the shot's power kept when hitting FROM this surface
//   sink          metres the ball sits down into it (drawn only; sand)
export const SURFACES = {
  green:   { label: 'Green',   rollFriction: 0.35, rollDrag: 0.16, bounce: 0.22, powerKept: 1.00, sink: 0 },
  fairway: { label: 'Fairway', rollFriction: 0.60, rollDrag: 0.25, bounce: 0.40, powerKept: 1.00, sink: 0 },
  rough:   { label: 'Rough',   rollFriction: 1.60, rollDrag: 0.90, bounce: 0.18, powerKept: 0.75, sink: 0.012 },
  sand:    { label: 'Sand',    rollFriction: 2.50, rollDrag: 0.80, bounce: 0.04, powerKept: 0.60, sink: 0.03 },
  rock:    { label: 'Rock',    rollFriction: 0.50, rollDrag: 0.20, bounce: 0.50, powerKept: 1.00, sink: 0 },
  water:   { label: 'Water',   rollFriction: 3.00, rollDrag: 3.00, bounce: 0, powerKept: 1.00, sink: 0, outOfBounds: true },
  chasm:   { label: 'Chasm',   rollFriction: 3.00, rollDrag: 3.00, bounce: 0, powerKept: 1.00, sink: 0, outOfBounds: true },
};

export const TERRAIN_TUNING = {
  ...BALL_TUNING,
  terrainWallBounce: 0.3, // restitution off steep terrain (cliff faces, chasm walls)
  steepRestRatio: 1.2,    // slope pull over this x grip on open ground: never rested early by the stuck rule
  bounceMin: 0.9,         // m/s: slower landings do not bounce (any surface)
};

// Air-shot first landing ("pitch mark", from feature 05): an opt-in rule the sim applies itself, armed per shot
// by sim.launch(v, { airLanding: true }). On the first real touchdown the speed along the ground is multiplied by
//   keep = surface keep x (1 - angleLoss x sin(landing angle against the ground))
// so a flat skid keeps more than a steep drop, a downslope more than an upslope, and soft ground grabs.
// Walls and cliff faces use the sim's own wall bounce. Plain shoot() shots never use it.
export const AIR_LANDING = {
  keep: { green: 0.26, fairway: 0.22, rough: 0.1, sand: 0.02, rock: 0.6, water: 0, chasm: 0 },
  defaultKeep: 0.35,
  angleLoss: 0.7,
  minImpact: 2,     // m/s into the ground: softer touches are just rolling
};

const SKIN = 0.002;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

// ------------------------------------------------------------------ heightfield
// Grid of (nx+1) x (nz+1) vertex heights, row-major by z then x. Each cell is split into two
// triangles along its (i,j)-(i+1,j+1) diagonal; the view uses the same split.
export function createHeightfield(t) {
  const nx = t.size[0], nz = t.size[1], s = t.spacing, x0 = t.origin[0], z0 = t.origin[1];
  const H = t.heights, vx = nx + 1;
  const legend = t.legend;
  const map = t.surfaces;
  const hv = (i, j) => H[j * vx + i];
  function cellOf(x, z) {
    const fx = (x - x0) / s, fz = (z - z0) / s;
    if (!(fx >= 0 && fz >= 0 && fx < nx && fz < nz)) return null;
    return [Math.floor(fx), Math.floor(fz), fx - Math.floor(fx), fz - Math.floor(fz)];
  }
  function heightAt(x, z) {
    const c = cellOf(x, z);
    if (!c) return null;
    const [i, j, fx, fz] = c;
    const h00 = hv(i, j), h10 = hv(i + 1, j), h01 = hv(i, j + 1), h11 = hv(i + 1, j + 1);
    return fx >= fz ? h00 + fx * (h10 - h00) + fz * (h11 - h10) : h00 + fz * (h01 - h00) + fx * (h11 - h01);
  }
  function surfaceAt(x, z) {
    const c = cellOf(x, z);
    return c ? legend[map[c[1] * nx + c[0]]] : null;
  }
  // up-facing unit normal of the triangle under (x, z)
  function normalAt(x, z) {
    const c = cellOf(x, z);
    if (!c) return null;
    const [i, j, fx, fz] = c;
    const h00 = hv(i, j), h10 = hv(i + 1, j), h01 = hv(i, j + 1), h11 = hv(i + 1, j + 1);
    const dx = (fx >= fz ? h10 - h00 : h11 - h01) / s, dz = (fx >= fz ? h11 - h10 : h01 - h00) / s;
    const l = Math.sqrt(dx * dx + 1 + dz * dz);
    return { x: -dx / l, y: 1 / l, z: -dz / l };
  }
  return { nx, nz, s, x0, z0, hv, heightAt, surfaceAt, normalAt, cellOf, minX: x0, minZ: z0, maxX: x0 + nx * s, maxZ: z0 + nz * s };
}

// Closest point on triangle abc to p (Ericson, Real-Time Collision Detection 5.1.5). Writes q into out.
function closestOnTri(px, py, pz, ax, ay, az, bx, by, bz, cx, cy, cz, out) {
  const abx = bx - ax, aby = by - ay, abz = bz - az;
  const acx = cx - ax, acy = cy - ay, acz = cz - az;
  const apx = px - ax, apy = py - ay, apz = pz - az;
  const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz;
  if (d1 <= 0 && d2 <= 0) { out.x = ax; out.y = ay; out.z = az; out.face = false; return; }
  const bpx = px - bx, bpy = py - by, bpz = pz - bz;
  const d3 = abx * bpx + aby * bpy + abz * bpz, d4 = acx * bpx + acy * bpy + acz * bpz;
  if (d3 >= 0 && d4 <= d3) { out.x = bx; out.y = by; out.z = bz; out.face = false; return; }
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); out.x = ax + abx * v; out.y = ay + aby * v; out.z = az + abz * v; out.face = false; return; }
  const cpx = px - cx, cpy = py - cy, cpz = pz - cz;
  const d5 = abx * cpx + aby * cpy + abz * cpz, d6 = acx * cpx + acy * cpy + acz * cpz;
  if (d6 >= 0 && d5 <= d6) { out.x = cx; out.y = cy; out.z = cz; out.face = false; return; }
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); out.x = ax + acx * w; out.y = ay + acy * w; out.z = az + acz * w; out.face = false; return; }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / ((d4 - d3) + (d5 - d6));
    out.x = bx + (cx - bx) * w; out.y = by + (cy - by) * w; out.z = bz + (cz - bz) * w; out.face = false; return;
  }
  const den = 1 / (va + vb + vc), v = vb * den, w = vc * den;
  out.x = ax + abx * v + acx * w; out.y = ay + aby * v + acy * w; out.z = az + abz * v + acz * w; out.face = true;
}

// ------------------------------------------------------------------ boxes (cliffs, bridges, rocks)
function buildBoxes(pieces = []) {
  const boxes = [];
  for (const p of pieces) {
    if (p.solid === false) continue;
    const a = pieceAxes(p.yaw || 0, p.tilt || 0);
    boxes.push({
      id: p.id, kind: p.kind, surface: p.surface || 'rock',
      c: p.pos.slice(), ux: a.ux, uy: a.uy, uz: a.uz,
      hx: p.size[0] / 2, hy: p.size[1] / 2, hz: p.size[2] / 2,
      br: Math.sqrt(p.size[0] * p.size[0] + p.size[1] * p.size[1] + p.size[2] * p.size[2]) / 2,
    });
  }
  return boxes;
}

function sphereBox(px, py, pz, r, b, out) {
  const dx = px - b.c[0], dy = py - b.c[1], dz = pz - b.c[2];
  if (dx * dx + dy * dy + dz * dz > (b.br + r + SKIN) * (b.br + r + SKIN)) return false;
  const lx = dx * b.ux[0] + dy * b.ux[1] + dz * b.ux[2];
  const ly = dx * b.uy[0] + dy * b.uy[1] + dz * b.uy[2];
  const lz = dx * b.uz[0] + dy * b.uz[1] + dz * b.uz[2];
  const cx = clamp(lx, -b.hx, b.hx), cy = clamp(ly, -b.hy, b.hy), cz = clamp(lz, -b.hz, b.hz);
  if (cx === lx && cy === ly && cz === lz) {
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

function pointInPoly(x, z, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], zi = poly[i][1], xj = poly[j][0], zj = poly[j][1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

// ------------------------------------------------------------------ the sim
export function createTerrainSim(terrain, tuning = {}) {
  const T = { ...TERRAIN_TUNING, ...tuning };
  const surfaces = { ...SURFACES, ...(terrain.surfaceSettings || {}) };
  const hf = createHeightfield(terrain);
  const boxes = buildBoxes(terrain.pieces);
  const zones = (terrain.zones || []).map((z) => ({ ...z, minX: Math.min(...z.poly.map((p) => p[0])), maxX: Math.max(...z.poly.map((p) => p[0])), minZ: Math.min(...z.poly.map((p) => p[1])), maxZ: Math.max(...z.poly.map((p) => p[1])) }));
  const r = BALL_RADIUS;
  const start = terrain.start;
  const ball = { position: { x: start[0], y: start[1], z: start[2] }, velocity: { x: 0, y: 0, z: 0 }, atRest: true };
  const st = {
    ground: null, groundSurface: null, wall: false, rising: 0, lastLow: 0, slopeY: 1, plane: null, low: 0, lowPeak: 0,
    from: { ...ball.position }, steps: 0, lastHits: [], events: [], lastShot: null,
    air: null, // the armed air-shot landing rule for the current shot (see AIR_LANDING)
    treeZone: -1, treeSide: 0, treeAng: 0, treeHits: { canopy: 0, solid: 0 }, treeLow: 0, treeGhost: -1, // trees (tree-colliders.js)
  };
  const treeCol = buildTreeColliders(terrain.trees, hf.heightAt);
  const trees = treeCol ? createTreePhysics(treeCol, terrain.treeTuning) : null;
  const listeners = {};
  const c = { nx: 0, ny: 0, nz: 0, pen: 0, px: 0, py: 1, pz: 0 };
  const q = { x: 0, y: 0, z: 0, face: false };

  // Contact between the ball and one terrain triangle (vertices given CCW seen from above).
  function sphereTri(px, py, pz, ax, ay, az, bx, by, bz, cx, cy, cz, out, faceOnly) {
    // quick vertical reject
    if (py - r - SKIN > Math.max(ay, by, cy)) return false;
    closestOnTri(px, py, pz, ax, ay, az, bx, by, bz, cx, cy, cz, q);
    const ex = px - q.x, ey = py - q.y, ez = pz - q.z;
    const d2 = ex * ex + ey * ey + ez * ez;
    // plane normal (up-facing)
    const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
    let nx = uz * vy - uy * vz, ny = ux * vz - uz * vx, nz = uy * vx - ux * vy;
    const nl = Math.sqrt(nx * nx + ny * ny + nz * nz);
    nx /= nl; ny /= nl; nz /= nl;
    if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
    out.px = nx; out.py = ny; out.pz = nz; // the triangle's own plane normal (true slope), whatever the contact type
    const sd = ex * nx + ey * ny + ez * nz;
    if (q.face && sd < r + SKIN && sd > -r) {
      // over (or just under) the face: always push out along the face normal (never down through it)
      out.nx = nx; out.ny = ny; out.nz = nz; out.pen = r - sd; out.face = true;
      return true;
    }
    if (faceOnly || q.face) return false;
    out.face = false;
    if (d2 > (r + SKIN) * (r + SKIN)) return false;
    const d = Math.sqrt(d2);
    if (d < 1e-9 || sd < 0) { out.nx = nx; out.ny = ny; out.nz = nz; out.pen = r - sd; return true; }
    out.nx = ex / d; out.ny = ey / d; out.nz = ez / d; out.pen = r - d;
    return true;
  }

  // Calls fn(out, surfaceName, isTerrain) for every contact, re-testing each candidate at the ball's
  // CURRENT position (fn may move the ball), so contacts resolve one after another.
  function contacts(fn) {
    const p = ball.position;
    for (const b of boxes) {
      if (sphereBox(p.x, p.y, p.z, r, b, c)) fn(c, b.surface, false, b.id);
    }
    const s = hf.s, ext = r + SKIN;
    const i0 = Math.max(0, Math.floor((p.x - ext - hf.x0) / s)), i1 = Math.min(hf.nx - 1, Math.floor((p.x + ext - hf.x0) / s));
    const j0 = Math.max(0, Math.floor((p.z - ext - hf.z0) / s)), j1 = Math.min(hf.nz - 1, Math.floor((p.z + ext - hf.z0) / s));
    // Face contacts first. Edge and corner contacts only count when the ball touches no face at all
    // (a crest or a cliff lip): on a heightfield, an edge touched while the ball is over a face is an
    // internal seam, and using it would make the ball hop over every triangle edge ("ghost bumps").
    let faceHit = false;
    for (let pass = 0; pass < 2 && !(pass === 1 && faceHit); pass++) {
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const xa = hf.x0 + i * s, xb = xa + s, za = hf.z0 + j * s, zb = za + s;
          const h00 = hf.hv(i, j), h10 = hf.hv(i + 1, j), h01 = hf.hv(i, j + 1), h11 = hf.hv(i + 1, j + 1);
          const surf = terrain.legend[terrain.surfaces[j * hf.nx + i]];
          if (sphereTri(p.x, p.y, p.z, xa, h00, za, xb, h11, zb, xb, h10, za, c, pass === 0)) { faceHit = true; fn(c, surf, true, null); }
          if (sphereTri(p.x, p.y, p.z, xa, h00, za, xa, h01, zb, xb, h11, zb, c, pass === 0)) { faceHit = true; fn(c, surf, true, null); }
        }
      }
    }
  }

  // Also returns the steepest ground slope the ball touches, judged by each touched triangle's PLANE
  // normal. Contact normals alone lie at a grid vertex or edge: they point from the vertex straight to
  // the ball centre, so a ball dropped on a vertex of a steep incline would look level and stick.
  function settleGround() {
    let gx = 0, gy = 0, gz = 0, any = false, surf = null, steepY = 1, sx = 0, sy = 0, sz = 0;
    contacts((k, s, isTerrain) => {
      if (k.ny > T.groundNormalY) {
        gx += k.nx; gy += k.ny; gz += k.nz; if (!any) surf = s; any = true;
        const pn = groundPlane(k, isTerrain);
        sx += pn.x; sy += pn.y; sz += pn.z;
        if (pn.y < steepY) steepY = pn.y;
      }
    });
    if (any) {
      const l = Math.sqrt(gx * gx + gy * gy + gz * gz); st.ground = { x: gx / l, y: gy / l, z: gz / l }; st.groundSurface = surf;
      const sl = Math.sqrt(sx * sx + sy * sy + sz * sz); st.plane = { x: sx / sl, y: sy / sl, z: sz / sl }; st.slopeY = st.plane.y;
    } else { st.ground = null; st.groundSurface = null; st.plane = null; st.slopeY = 1; }
    return steepY;
  }

  function gentleAt(x, z) {
    const cl = hf.cellOf(x, z);
    if (!cl) return false;
    const i = cl[0], j = cl[1];
    const a = hf.hv(i, j), b = hf.hv(i + 1, j), d = hf.hv(i, j + 1), e = hf.hv(i + 1, j + 1);
    return Math.max(a, b, d, e) - Math.min(a, b, d, e) < hf.s;
  }

  const S = (name) => surfaces[name] || surfaces.fairway;

  // The slope a ground contact really stands for (used for the downhill pull and the rest rule; the
  // contact normal itself still does the collision). A face contact: that face's plane. A grid edge or
  // vertex contact: its normal points straight from the vertex to the ball centre and reads far too flat
  // (a ball on a vertex of a steep incline would look level and stick), so use the face under the ball's
  // centre, the way it is about to roll. A box: its contact normal.
  function groundPlane(k, isTerrain) {
    if (!isTerrain) return { x: k.nx, y: k.ny, z: k.nz };
    if (k.face && k.py > T.groundNormalY) return { x: k.px, y: k.py, z: k.pz };
    const n = hf.normalAt(ball.position.x, ball.position.z);
    if (n && n.y > T.groundNormalY) return n;
    return k.py > T.groundNormalY ? { x: k.px, y: k.py, z: k.pz } : { x: k.nx, y: k.ny, z: k.nz };
  }

  function substep(h) {
    const p = ball.position, v = ball.velocity, G = T.gravity;
    const g = st.ground;
    if (g) {
      const sf = S(st.groundSurface);
      const gdn = -G * g.y;
      const gnx = g.x * gdn, gny = g.y * gdn, gnz = g.z * gdn;
      // The downhill pull follows the true slope of the touched faces (plane normal), not the contact
      // normal: over a grid vertex or edge the contact normal points straight up and would leave the
      // ball balanced on the vertex of an incline that is too steep to hold it.
      const pn = st.plane || g, pdn = -G * pn.y;
      const gtx = -pn.x * pdn, gty = -G - pn.y * pdn, gtz = -pn.z * pdn;
      v.x += (gtx * T.slopeFactor + gnx) * h;
      v.y += (gty * T.slopeFactor + gny) * h;
      v.z += (gtz * T.slopeFactor + gnz) * h;
      const vn = v.x * g.x + v.y * g.y + v.z * g.z;
      let tx = v.x - g.x * vn, ty = v.y - g.y * vn, tz = v.z - g.z * vn;
      const sp = Math.sqrt(tx * tx + ty * ty + tz * tz);
      const dec = (sf.rollFriction + sf.rollDrag * sp) * h;
      const k = sp > dec ? (sp - dec) / sp : 0;
      tx *= k; ty *= k; tz *= k;
      v.x = tx + g.x * vn; v.y = ty + g.y * vn; v.z = tz + g.z * vn;
    } else {
      v.y -= G * h;
    }
    if (trees) trees.canopy(p, v, h, st.from, st);   // inside a leafy shelf: drag and a small sideways push
    p.x += v.x * h; p.y += v.y * h; p.z += v.z * h;

    let gx = 0, gy = 0, gz = 0, grounded = false, gsurf = null, sx = 0, sy = 0, sz = 0;
    for (let pass = 0; pass < 3; pass++) {
      let touched = false;
      contacts((k, surf, isTerrain, id) => {
        touched = true;
        if (k.pen > 0) { p.x += k.nx * k.pen; p.y += k.ny * k.pen; p.z += k.nz * k.pen; }
        const isGround = k.ny > T.groundNormalY;
        if (!isGround) st.wall = true;
        if (isGround && pass === 0) {
          gx += k.nx; gy += k.ny; gz += k.nz; if (!grounded) gsurf = surf; grounded = true;
          const pn = groundPlane(k, isTerrain);
          sx += pn.x; sy += pn.y; sz += pn.z;
        }
        const vn = v.x * k.nx + v.y * k.ny + v.z * k.nz;
        if (vn < 0) {
          let e;
          if (isGround) e = -vn > T.bounceMin ? S(surf).bounce : 0;
          else e = -vn > T.wallBounceMin ? (isTerrain ? T.terrainWallBounce : T.wallBounce) : 0;
          v.x -= k.nx * vn * (1 + e); v.y -= k.ny * vn * (1 + e); v.z -= k.nz * vn * (1 + e);
          if (!isGround) {
            const vn2 = v.x * k.nx + v.y * k.ny + v.z * k.nz;
            const tx = v.x - k.nx * vn2, ty = v.y - k.ny * vn2, tz = v.z - k.nz * vn2;
            v.x = k.nx * vn2 + tx * T.wallSlide; v.y = k.ny * vn2 + ty * T.wallSlide; v.z = k.nz * vn2 + tz * T.wallSlide;
            if (id && -vn > T.wallBounceMin && st.lastHits.indexOf(id) < 0) st.lastHits.push(id);
          }
        }
      });
      if (!touched) break;
    }
    // trunks and limbs: solid, a soft bounce (counts as a wall for the rest rule)
    if (trees && trees.solids(p, v, r, st)) st.wall = true;
    // last-resort guard: the centre must never end up under the terrain surface
    // (only on walkable ground: on a cliff face the contacts above are the right answer)
    const th = hf.heightAt(p.x, p.z);
    if (th !== null && p.y < th && gentleAt(p.x, p.z)) {
      p.y = th + r;
      if (v.y < 0) v.y = 0;
    }
    if (grounded) {
      const l = Math.sqrt(gx * gx + gy * gy + gz * gz);
      st.ground = { x: gx / l, y: gy / l, z: gz / l };
      st.groundSurface = gsurf;
      const sl = Math.sqrt(sx * sx + sy * sy + sz * sz);
      st.plane = { x: sx / sl, y: sy / sl, z: sz / sl };
      st.slopeY = st.plane.y;
    } else { st.ground = null; st.groundSurface = null; st.slopeY = 1; st.plane = null; }
  }

  function emit(ev) {
    st.events.push(ev);
    const fns = listeners[ev.type];
    if (fns) for (const fn of fns) fn(ev);
  }

  function checkOutOfBounds() {
    const p = ball.position;
    let cause = null;
    for (const z of zones) {
      if (p.x < z.minX || p.x > z.maxX || p.z < z.minZ || p.z > z.maxZ) continue;
      if (p.y - r < z.y && pointInPoly(p.x, p.z, z.poly)) { cause = z.type; break; }
    }
    if (!cause && st.ground && S(st.groundSurface).outOfBounds) cause = st.groundSurface;
    if (!cause && (p.x < hf.minX || p.x >= hf.maxX || p.z < hf.minZ || p.z >= hf.maxZ) && !st.ground) cause = 'offIsland';
    if (!cause && p.y < (terrain.killY !== undefined ? terrain.killY : T.killY)) cause = 'offIsland';
    if (!cause) return false;
    const ev = { type: 'outOfBounds', cause, at: [p.x, p.y, p.z], lastSpot: [st.from.x, st.from.y, st.from.z], step: st.steps };
    place(ev.lastSpot);
    emit(ev);
    return true;
  }

  // The air-shot first-landing rule. Same maths and order as feature 05's clubs.step() had around sim.step():
  // airBefore() at the start of the step, airAfter() once the step (and its rest rule) is done.
  function airBefore(air) {
    const v = ball.velocity;
    air.wasAir = !st.ground;
    air.vx = v.x; air.vy = v.y; air.vz = v.z;
  }
  function airAfter(air) {
    if (!air.active || air.landed || !air.wasAir || ball.atRest) return;
    const v0 = ball.velocity;
    // it touched the ground during the step: still on it, or bounced up off it (the sim's own bounce)
    if (!st.ground && v0.y - air.vy < 0.5) return;
    const p = ball.position;
    const n = st.ground ? { ...st.ground } : hf.normalAt(p.x, p.z);
    if (!n || n.y < 0.5) return; // a wall or a cliff face: the sim's wall bounce is the whole answer
    const L = air.rule;
    // speed into the ground before the step
    const vin = -(air.vx * n.x + air.vy * n.y + air.vz * n.z);
    if (vin < L.minImpact) return;
    const tx = air.vx + n.x * vin, ty = air.vy + n.y * vin, tz = air.vz + n.z * vin;
    const vt = Math.sqrt(tx * tx + ty * ty + tz * tz);
    const sinA = vin / Math.sqrt(vin * vin + vt * vt);
    const surf = currentSurface();
    const sk = L.keep[surf] ?? L.defaultKeep;
    const keep = sk * (1 - L.angleLoss * sinA);
    const v = ball.velocity;
    const vn = v.x * n.x + v.y * n.y + v.z * n.z; // the bounce, already applied by the sim
    v.x = n.x * vn + (v.x - n.x * vn) * keep;
    v.y = n.y * vn + (v.y - n.y * vn) * keep;
    v.z = n.z * vn + (v.z - n.z * vn) * keep;
    air.landed = true;
    air.landing = { x: p.x, y: p.y, z: p.z, surface: surf, keep };
  }

  function step() {
    const air = st.air;
    if (air) airBefore(air);
    stepBall();
    if (!air) return;
    if (st.events.length && st.events.some((e) => e.type === 'outOfBounds')) { air.active = false; return; }
    airAfter(air);
    if (ball.atRest) air.active = false;
  }

  function stepBall() {
    st.lastHits.length = 0;
    st.events.length = 0;
    if (ball.atRest) return;
    st.steps++;
    const v = ball.velocity;
    const speed = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
    const n = Math.min(64, Math.max(1, Math.ceil((speed * FIXED_DT) / T.maxMovePerSubstep)));
    const h = FIXED_DT / n;
    st.wall = false;
    for (let i = 0; i < n; i++) substep(h);
    if (checkOutOfBounds()) return;

    const s2 = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
    const g = st.ground;
    if (g && s2 < T.stopSpeed) {
      st.low++;
      // judged by the average PLANE normal of the touched faces (true slope even at a grid vertex,
      // where contact normals read level; in a valley the opposite faces still cancel out)
      const slopeAcc = T.gravity * T.slopeFactor * Math.sqrt(Math.max(0, 1 - st.slopeY * st.slopeY));
      // Stuck rule: a slow ball the slope should move rests anyway only when it is not speeding up
      // (pinned against a wall, or jittering in a crease). A ball still gathering speed down a slope
      // steeper than its grip keeps rolling; a hard cap still guarantees it settles eventually.
      // On open ground that is clearly too steep (no wall touched), "not speeding up yet" is no reason to
      // rest: the ball may be easing over a grid fold onto the steeper face. Only the hard cap applies there.
      const fr = S(st.groundSurface).rollFriction;
      const openSteep = !st.wall && slopeAcc > fr * T.steepRestRatio;
      // A ball that has sped up on every one of its last stuckSteps steps is rolling away (however
      // slowly: a slope just past its grip), not stuck; the cap for it is much later.
      st.rising = s2 > st.lastLow ? st.rising + 1 : 0;
      st.lastLow = s2;
      const accelerating = st.rising >= T.stuckSteps;
      const speedingUp = openSteep || s2 > st.lowPeak * 0.98 + 1e-4;
      const stuck = st.low >= T.stuckSteps && (!speedingUp || st.low >= T.stuckSteps * (accelerating ? 16 : 4));
      if ((slopeAcc <= fr && st.low >= T.restSteps) || stuck) {
        v.x = 0; v.y = 0; v.z = 0;
        ball.atRest = true;
        st.low = 0;
      }
      if (s2 > st.lowPeak) st.lowPeak = s2;
    } else st.low = 0;
    if (st.low === 0) { st.lowPeak = 0; st.rising = 0; st.lastLow = 0; }
  }

  function currentSurface() {
    if (st.ground) return st.groundSurface;
    return hf.surfaceAt(ball.position.x, ball.position.z);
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
      const dn = vx * g.x + vz * g.z;
      vx -= g.x * dn; vy -= g.y * dn; vz -= g.z * dn;
      const l = Math.sqrt(vx * vx + vy * vy + vz * vz);
      vx /= l; vy /= l; vz /= l;
    }
    const surf = currentSurface();
    const kept = S(surf).powerKept;
    const sp = pw * kept * T.maxSpeed;
    ball.velocity.x = vx * sp; ball.velocity.y = vy * sp; ball.velocity.z = vz * sp;
    st.from = { ...ball.position };
    st.low = 0;
    st.lastShot = { power: pw, surface: surf, powerKept: kept, speed: sp };
    st.air = null;
    st.treeZone = -1; st.treeHits = { canopy: 0, solid: 0 }; st.treeLow = 0; st.treeGhost = -1;
    ball.atRest = false;
    return true;
  }

  // Replace the launch velocity of the shot just started by shoot() (clubs, feature 05), and optionally arm the
  // air-shot first-landing rule: opts.airLanding = true (AIR_LANDING) or a rule object of the same shape.
  function launch(vel, opts = {}) {
    if (ball.atRest) return false;
    ball.velocity.x = vel.x; ball.velocity.y = vel.y; ball.velocity.z = vel.z;
    const rule = opts.airLanding === true ? AIR_LANDING : opts.airLanding || null;
    st.air = rule ? { rule, club: opts.club ?? null, active: true, landed: false, wasAir: false, vx: 0, vy: 0, vz: 0, landing: null } : null;
    return true;
  }

  function place(pos) {
    ball.position.x = pos[0]; ball.position.y = pos[1]; ball.position.z = pos[2];
    ball.velocity.x = 0; ball.velocity.y = 0; ball.velocity.z = 0;
    ball.atRest = true;
    st.low = 0;
    st.treeZone = -1; st.treeLow = 0; st.treeGhost = -1;
    const steepY = settleGround();
    if (!st.ground) ball.atRest = false; // placed in the air: let it drop and settle
    // Touching any face too steep for the grip: let the physics decide (it rolls away, or settles
    // straight back if it is really wedged in a crease).
    else if (T.gravity * T.slopeFactor * Math.sqrt(Math.max(0, 1 - steepY * steepY)) > S(st.groundSurface).rollFriction) ball.atRest = false;
  }

  function runUntilRest(maxSteps = 120 * 60) {
    let i = 0;
    while (!ball.atRest && i < maxSteps) { step(); i++; }
    return i;
  }

  settleGround();
  return {
    ball, shoot, launch, step, place, runUntilRest,
    tuning: T, surfaces, boxes, zones, heightfield: hf, trees: treeCol,
    get treeHits() { return { ...st.treeHits }; },
    heightAt: hf.heightAt, surfaceAt: hf.surfaceAt,
    on(type, fn) { (listeners[type] ||= []).push(fn); return () => { listeners[type] = listeners[type].filter((f) => f !== fn); }; },
    get events() { return st.events; },
    get surface() { return currentSurface(); },
    get surfaceSettings() { const s = currentSurface(); return s ? { name: s, ...S(s) } : null; },
    get grounded() { return !!st.ground; },
    get groundNormal() { return st.ground ? { ...st.ground } : null; },
    get lastShotFrom() { return { ...st.from }; },
    get lastShot() { return st.lastShot ? { ...st.lastShot } : null; },
    get lastHits() { return st.lastHits; },
    get steps() { return st.steps; },
    get airShot() {
      const a = st.air;
      return a ? { club: a.club, landed: a.landed, landing: a.landing ? { ...a.landing } : null, inFlight: a.active && !a.landed && !ball.atRest } : null;
    },
  };
}
