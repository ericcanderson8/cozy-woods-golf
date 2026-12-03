// Tree colliders (POC poc/oak): trees in the shared ball physics. Pure JS: no browser or Node APIs, no clock, no
// Math.random, only + - * / sqrt and integer hashing, so the server and every screen get the same result.
//
// A tree is two kinds of simple shapes, from a template per tree kind (TREE_KINDS below):
//   capsules  the trunk and the thick main limbs (segment a-b, radius r). Solid: the ball bounces off with little
//             energy (restitution ~0.25 plus friction along the bark), no hard ping-back. A ball landing on top of a
//             limb is pushed off sideways (it never rests up in the tree).
//   canopy    flattened ellipsoids, one per leafy shelf. Soft: a ball inside is slowed hard (drag that grows with
//             speed, so a drive stops within a couple of metres of leaves) and drops, and gets a small sideways
//             push so it rattles out a little. The push is NOT random: it comes from a hash of where this shot was
//             hit from and where the ball entered the shelf (both rounded to 0.5 m) and which shelf, so the server
//             and every client compute exactly the same deflection.
//
// Hole data lists the trees (terrain.trees, metres, +y up):
//   "trees": [{ "kind": "oak", "pos": [x, z], "yaw": 90, "scale": 1 }]     yaw in degrees about +y (three.js rotation.y)
// The tree stands on the terrain at (x, z) (its base height comes from the heightfield, so the art layer and the
// physics agree). The art layer draws the same list (core/art/scenery.js draws terrain.trees as fixed trees).
//
// Adding colliders for another tree kind (e.g. the scenery's round trees, next): add a template to TREE_KINDS in
// that tree's own model space (+y up, base at the origin, same axes as its .glb), then list the trees in the hole's
// terrain.trees. For scenery that is placed by a seeded script, that script must run (or have run) where the
// physics runs (server and client): either bake its output into the hole data as terrain.trees, or move the
// placement into a pure module both sides import. Colliders only exist for trees listed in terrain.trees.

// Starting values: agents propose, the owner judges the feel.
export const TREE_TUNING = {
  restitution: 0.25,  // share of the speed into the bark kept after a bounce
  bounceMin: 0.4,     // m/s: slower hits don't bounce at all
  friction: 0.6,      // share of the along-the-bark speed kept on a hit
  topSlide: 0.35,     // a hit on top of a limb bounces as if the bark sloped at least this steeply (normal y capped)
  lodgeSteps: 40,     // a ball stuck up in the tree (wedged in a fork, slower than lodgeSpeed this many sub-steps)...
  lodgeSpeed: 0.6,    // ...drops out of it: it is nudged out (lodgeOut m/s, away from the trunk) and falls past the
  lodgeOut: 1.2,      // limbs to the ground. Only above lodgeHeight (m over the tree's base): never at the trunk's foot
  lodgeHeight: 1.2,
  canopyDrag: 1.3,    // 1/m: inside the leaves the speed falls by about e^-1.3 per metre travelled (quadratic drag)...
  canopyDragLin: 1.0, // 1/s: ...plus a little plain drag. Both act on the sideways and the upward motion
  canopyFall: 0.3,    // 1/m: a ball falling through the leaves is held back much less (it drops at ~5 m/s, not floats)
  canopyPush: 4,      // m/s^2: the sideways push inside a shelf (times -1..1 from the hash)
  canopyKick: 0.08,   // on entering a shelf: a sideways kick of this share of the speed (times -1..1 from the hash)...
  canopyKickMax: 2.5, // ...capped at this many m/s
};

// Templates per tree kind, in the tree's model space (+y up, base at the origin, metres). The oak's numbers come
// from the same values its mesh is built from (art/look-dev/trees/scripts/oak.py writes them to
// art/look-dev/trees/exports/tree_oak_colliders.json, Blender z-up; here converted to +y up: [x, z, -y]).
//   capsules: [ax, ay, az, bx, by, bz, r]   canopy: [cx, cy, cz, rx, ry, rz] (axis-aligned in model space)
export const TREE_KINDS = {
  oak: {
    model: 'tree_oak',
    capsules: [
      [0, -0.3, 0, -0.02, 0.35, -0.03, 0.98],  // root flare
      [-0.02, 0.35, -0.03, 0.33, 4.05, 0, 0.62],  // the bole up to the fork
      [0.41, 4.41, -0.07, 1.4, 5.01, -0.08, 0.37],  // 5 limbs, two capsules each (the thick part; the rest is in the leaves)
      [1.4, 5.01, -0.08, 2.79, 5.27, 0.43, 0.33],
      [0.32, 4.38, 0.2, 0.87, 5.25, 0.62, 0.3],
      [0.87, 5.25, 0.62, 1.07, 5.48, 1.85, 0.27],
      [0.11, 4.44, -0.06, -0.63, 5.18, 0.49, 0.35],
      [-0.63, 5.18, 0.49, -1.79, 5.81, 0.56, 0.31],
      [0.23, 4.41, -0.22, -0.1, 5.47, -0.73, 0.32],
      [-0.1, 5.47, -0.73, 0.09, 6.55, -1.86, 0.28],
      [0.47, 4.37, -0.09, 0.61, 5.92, -0.6, 0.31],
      [0.61, 5.92, -0.6, 1.25, 7.77, -0.47, 0.27],
    ],
    canopy: [
      [4.09, 6.32, 0.39, 3.89, 1.94, 3.58],  // shelf 0: low, the long side
      [-3.34, 6.97, 1.34, 3.3, 1.95, 3.55],  // shelf 1: low-mid, the short side
      [-0.47, 8.27, -3.18, 3.49, 1.9, 2.95],  // shelf 2: mid, the back
      [0.98, 9.78, 0.71, 3.85, 2.01, 3.49],  // shelf 3: top
    ],
  },
  // round: { model: 'tree_round_v0', capsules: [[0, -0.2, 0, 0, 2.2, 0, 0.3]], canopy: [[0, 4.3, 0, 2.2, 1.6, 2.2]] },  // e.g. (not enabled)
};

const SKIN = 0.002;

// FNV-1a over a few integers, then a final avalanche: a number in [0, 1). Math.imul and >>> are exact everywhere.
function hash01(a, b, c, d, e, f) {
  let h = 2166136261;
  for (const v of [a, b, c, d, e, f]) { h = Math.imul(h ^ (v | 0), 16777619); }
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}
const q2 = (v) => Math.floor(v * 2); // 0.5 m grid

/**
 * World-space colliders for a hole's trees. heightAt(x, z) gives the ground under each tree's base.
 * Returns null when there are no trees (the sim then skips all of this).
 */
export function buildTreeColliders(trees, heightAt, kinds = TREE_KINDS) {
  if (!trees || !trees.length) return null;
  const capsules = [], zones = [], list = [];
  trees.forEach((t, ti) => {
    const K = kinds[t.kind];
    if (!K) throw new Error(`tree colliders: unknown tree kind "${t.kind}"`);
    const s = t.scale || 1, yaw = ((t.yaw || 0) * Math.PI) / 180, cy = dcos(yaw), sy = dsin(yaw);
    const x = t.pos[0], z = t.pos[1];
    const g = heightAt(x, z);
    const y = (g === null ? 0 : g) + (t.sink || 0);
    // three.js rotation.y = yaw: x' = x cos + z sin, z' = -x sin + z cos
    const w = (px, py, pz) => [x + (px * cy + pz * sy) * s, y + py * s, z + (-px * sy + pz * cy) * s];
    let br = 0, top = 0;
    for (const c of K.capsules) {
      const a = w(c[0], c[1], c[2]), b = w(c[3], c[4], c[5]);
      const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
      capsules.push({ tree: ti, ax: a[0], ay: a[1], az: a[2], dx, dy, dz, l2: dx * dx + dy * dy + dz * dz, r: c[6] * s });
    }
    K.canopy.forEach((c, k) => {
      const cw = w(c[0], c[1], c[2]);
      // model-space axes after the yaw (x axis, z axis); y stays up
      zones.push({ tree: ti, shelf: k, cx: cw[0], cy: cw[1], cz: cw[2], rx: c[3] * s, ry: c[4] * s, rz: c[5] * s, ux: cy, uz: -sy });
      br = Math.max(br, Math.sqrt(c[0] * c[0] + c[2] * c[2]) + Math.max(c[3], c[5]));
      top = Math.max(top, c[1] + c[4]);
    });
    for (const c of K.capsules) br = Math.max(br, Math.sqrt(c[0] * c[0] + c[2] * c[2]) + c[6], Math.sqrt(c[3] * c[3] + c[5] * c[5]) + c[6]);
    list.push({ kind: t.kind, model: K.model, x, y, z, yaw: t.yaw || 0, scale: s, radius: br * s, top: y + top * s });
  });
  return { capsules, zones, trees: list };
}

/**
 * The per-sim part: called from the terrain sim's substep (features/02-terrain-and-surfaces/terrain-physics.js).
 *   canopy(p, v, h, from, st)   drag + push while inside a shelf (before the move)
 *   solids(p, v, r, st)         push out of trunk/limb capsules and bounce (after the move); true if touching
 * st is the sim's own state object: this keeps st.treeZone (the shelf the ball is in, -1 = none), st.treeHits, and
 * st.treeLow / st.treeGhost (a ball wedged up in a tree: sub-steps stuck, and the tree it is dropping out of, -1 none).
 */
export function createTreePhysics(col, tuning = {}) {
  const T = { ...TREE_TUNING, ...tuning };
  // a quick reject: one bounding circle (x, z) and top per tree
  const near = (p, extra) => {
    for (const t of col.trees) {
      const dx = p.x - t.x, dz = p.z - t.z, rr = t.radius + extra;
      if (dx * dx + dz * dz < rr * rr && p.y < t.top + extra && p.y > t.y - 2) return true;
    }
    return false;
  };

  function zoneAt(p) {
    for (let k = 0; k < col.zones.length; k++) {
      const z = col.zones[k];
      const dx = p.x - z.cx, dy = p.y - z.cy, dz = p.z - z.cz;
      const lx = (dx * z.ux + dz * z.uz) / z.rx, lz = (-dx * z.uz + dz * z.ux) / z.rz, ly = dy / z.ry;
      if (lx * lx + ly * ly + lz * lz < 1) return k;
    }
    return -1;
  }

  function canopy(p, v, h, from, st) {
    if (!near(p, 0.5)) { st.treeZone = -1; return; }
    const k = zoneAt(p);
    if (k < 0) { st.treeZone = -1; return; }
    const z = col.zones[k];
    if (k !== st.treeZone) {
      // entering a shelf: this entry's deflection, from the shot's start and the entry point (0.5 m grid)
      st.treeZone = k;
      const u1 = hash01(q2(from.x), q2(from.z), q2(p.x), q2(p.y), q2(p.z), k * 7 + z.tree * 131 + 1);
      const u2 = hash01(q2(p.z), q2(p.x), q2(from.z), q2(from.x), q2(p.y), k * 13 + z.tree * 17 + 5);
      st.treeSide = u1 * 2 - 1;
      st.treeAng = u2 * 6.283185307179586;
      // the sideways kick on entry (perpendicular to the horizontal motion)
      const hs = Math.sqrt(v.x * v.x + v.z * v.z), sp = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
      let kick = T.canopyKick * sp * st.treeSide;
      if (kick > T.canopyKickMax) kick = T.canopyKickMax; else if (kick < -T.canopyKickMax) kick = -T.canopyKickMax;
      if (hs > 0.05) { const px = -v.z / hs, pz = v.x / hs; v.x += px * kick; v.z += pz * kick; }
      st.treeHits.canopy++;
    }
    // drag: quadratic in speed (fast balls lose most) plus a little linear; falling is held back much less
    // (the sideways drag goes by the sideways speed, so the push below can still move a falling ball a little)
    const hs0 = Math.sqrt(v.x * v.x + v.z * v.z), sp = Math.sqrt(hs0 * hs0 + v.y * v.y);
    let f = 1 - (T.canopyDrag * hs0 + T.canopyDragLin) * h;
    if (f < 0) f = 0;
    v.x *= f; v.z *= f;
    if (v.y > 0) { let fu = 1 - (T.canopyDrag * sp + T.canopyDragLin) * h; if (fu < 0) fu = 0; v.y *= fu; }
    else { let fv = 1 - T.canopyFall * sp * h; if (fv < 0) fv = 0; v.y *= fv; }
    // sideways push: perpendicular to the horizontal motion, or along the hashed angle when falling straight down
    const hs = Math.sqrt(v.x * v.x + v.z * v.z);
    const a = T.canopyPush * st.treeSide * h;
    if (hs > 0.3) { const px = -v.z / hs, pz = v.x / hs; v.x += px * a; v.z += pz * a; }
    else { const c = st.treeAng; v.x += a * dcos(c); v.z += a * dsin(c); }
  }

  function solids(p, v, r, st) {
    if (st.treeGhost >= 0 && p.y < col.trees[st.treeGhost].y + T.lodgeHeight * 0.6) st.treeGhost = -1; // dropped out
    if (!near(p, r + 0.5)) { st.treeLow = 0; return false; }
    let touched = false, which = -1;
    for (let i = 0; i < col.capsules.length; i++) {
      const c = col.capsules[i];
      if (c.tree === st.treeGhost) continue;
      const px = p.x - c.ax, py = p.y - c.ay, pz = p.z - c.az;
      let t = c.l2 > 0 ? (px * c.dx + py * c.dy + pz * c.dz) / c.l2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      let nx = px - c.dx * t, ny = py - c.dy * t, nz = pz - c.dz * t;
      const R = c.r + r, d2 = nx * nx + ny * ny + nz * nz;
      if (d2 > (R + SKIN) * (R + SKIN)) continue;
      touched = true; which = c.tree;
      const d = Math.sqrt(d2);
      if (d < 1e-9) { nx = 1; ny = 0; nz = 0; } else { nx /= d; ny /= d; nz /= d; }   // on the axis: out along +x
      if (d < R) { const pen = R - d; p.x += nx * pen; p.y += ny * pen; p.z += nz * pen; }
      // bounce normal: never flatter than topSlide, so a ball on top of a limb slides off
      let mx = nx, my = ny, mz = nz;
      if (my > T.topSlide) {
        let hx = nx, hz = nz, hl = Math.sqrt(hx * hx + hz * hz);
        if (hl < 1e-6) { hx = 1; hz = 0; hl = 1; }  // dead on top: fall off along +x (a fixed, shared choice)
        const k = Math.sqrt(1 - T.topSlide * T.topSlide) / hl;
        mx = hx * k; my = T.topSlide; mz = hz * k;
      }
      const vn = v.x * mx + v.y * my + v.z * mz;
      if (vn < 0) {
        const e = -vn > T.bounceMin ? T.restitution : 0;
        v.x -= mx * vn * (1 + e); v.y -= my * vn * (1 + e); v.z -= mz * vn * (1 + e);
        const vn2 = v.x * mx + v.y * my + v.z * mz;
        const tx = v.x - mx * vn2, ty = v.y - my * vn2, tz = v.z - mz * vn2;
        v.x = mx * vn2 + tx * T.friction; v.y = my * vn2 + ty * T.friction; v.z = mz * vn2 + tz * T.friction;
        if (-vn > T.bounceMin) st.treeHits.solid++;
      }
    }
    // wedged up in the tree (a fork between limbs): after a moment it drops out instead of sitting there forever
    if (touched && v.x * v.x + v.y * v.y + v.z * v.z < T.lodgeSpeed * T.lodgeSpeed && p.y > col.trees[which].y + T.lodgeHeight) {
      if (++st.treeLow >= T.lodgeSteps) {
        const t = col.trees[which];
        let ox = p.x - t.x, oz = p.z - t.z; const ol = Math.sqrt(ox * ox + oz * oz);
        if (ol < 1e-6) { ox = 1; oz = 0; } else { ox /= ol; oz /= ol; }
        v.x = ox * T.lodgeOut; v.z = oz * T.lodgeOut;
        st.treeGhost = which; st.treeLow = 0;
      }
    } else st.treeLow = 0;
    return touched;
  }

  return { canopy, solids, colliders: col, tuning: T, zoneAt };
}

// sin / cos with plain arithmetic only (range reduction + a Taylor series to ~1e-15): Math.sin / Math.cos may differ in
// the last bit between JS engines (a Safari screen vs the Node server), these can't
const TAU = 6.283185307179586;
function dsin(a) {
  let x = a - Math.floor(a / TAU) * TAU;           // 0..2pi
  if (x > Math.PI) x -= TAU;                         // -pi..pi
  if (x > Math.PI / 2) x = Math.PI - x; else if (x < -Math.PI / 2) x = -Math.PI - x; // -pi/2..pi/2
  const x2 = x * x;
  let t = x, s = x;
  for (let n = 1; n < 12; n++) { t *= -x2 / ((2 * n) * (2 * n + 1)); s += t; }
  return s;
}
const dcos = (a) => dsin(a + Math.PI / 2);
export { dsin, dcos };
