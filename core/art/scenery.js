// Scenery from the look-dev kit round the edges of a hole (feature A1): trees, bushes and rocks placed by a
// seeded script from the hole data. Never on playable surfaces (fairway, green, sand, water, chasm), kept
// back from them, off the line of play from tee to cup, and clear of the tee and the cup, so they frame the
// hole without blocking play. Mix per the style guide: ~half broadleaf, a quarter pine, a fifth golden birch.
// Drawn only: the physics has no trees (golfers walk through them, balls fly through them). So they are also
// kept off the walking routes to the cup (routes.js: e.g. the rough ramp up to the long hole's raised green),
// and update(camera) hides any tree or bush the camera is inside or that stands between the camera and the
// point it looks at, so the third-person camera never sits in a crown.
// Fixed trees (POC poc/oak): trees the hole data places by hand (terrain.trees, e.g. hole 2's landmark oak) are in play
// and DO have colliders; fixed-trees.js draws them, and the seeded scenery leaves their footprint clear (dropped after
// placement, so every other tree, bush and rock stays exactly where it was).
import * as THREE from 'three';
import { instanced } from './kit.js';
import { walkingRoutes } from './routes.js';
import { buildFixedTrees } from './fixed-trees.js';

function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// tree kinds the placement asks for -> the kit variants drawn (5 each, tree_<type>_v0..4). 'tree_autumn' is the
// warm-coloured slot: a mix of round autumn trees and birches; 'tree_pine' is the spruce (v3, round 8).
const TREE_VARIANTS = ['tree_round', 'tree_autumn', 'tree_birch', 'tree_spruce'];
const TREE_KIND = { tree_round: () => 'tree_round', tree_autumn: (r) => (r() < 0.5 ? 'tree_autumn' : 'tree_birch'), tree_pine: () => 'tree_spruce' };
const BUSH_VARIANTS = ['bush_round', 'bush_flower'];
const PLAY = new Set(['fairway', 'green', 'sand', 'water', 'chasm', 'ice', 'mud']);

function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

// distance (m) from every 1 m cell to the nearest playable surface (two-pass chamfer)
function playDistance(t, look) {
  const [nx, nz] = t.size, s = t.spacing, [x0, z0] = t.origin;
  const W = Math.ceil(nx * s), D = Math.ceil(nz * s);
  const d = new Float32Array(W * D);
  for (let j = 0; j < D; j++) for (let i = 0; i < W; i++) d[j * W + i] = PLAY.has(look.at(x0 + i + 0.5, z0 + j + 0.5)) ? 0 : 1e6;
  const r2 = Math.SQRT2;
  for (let j = 0; j < D; j++) for (let i = 0; i < W; i++) {
    let v = d[j * W + i];
    if (i > 0) v = Math.min(v, d[j * W + i - 1] + 1);
    if (j > 0) { v = Math.min(v, d[(j - 1) * W + i] + 1); if (i > 0) v = Math.min(v, d[(j - 1) * W + i - 1] + r2); if (i < W - 1) v = Math.min(v, d[(j - 1) * W + i + 1] + r2); }
    d[j * W + i] = v;
  }
  for (let j = D - 1; j >= 0; j--) for (let i = W - 1; i >= 0; i--) {
    let v = d[j * W + i];
    if (i < W - 1) v = Math.min(v, d[j * W + i + 1] + 1);
    if (j < D - 1) { v = Math.min(v, d[(j + 1) * W + i] + 1); if (i < W - 1) v = Math.min(v, d[(j + 1) * W + i + 1] + r2); if (i > 0) v = Math.min(v, d[(j + 1) * W + i - 1] + r2); }
    d[j * W + i] = v;
  }
  return (x, z) => { const i = Math.floor(x - x0), j = Math.floor(z - z0); return i < 0 || j < 0 || i >= W || j >= D ? 0 : d[j * W + i]; };
}

export async function buildScenery(hole, look, heightAt, surfaceAt, { shadows = true, seed = 11 } = {}) {
  const t = hole.terrain, [nx, nz] = t.size, s = t.spacing, [x0, z0] = t.origin;
  const W = nx * s, D = nz * s;
  const R = rng(seed);
  const dist = playDistance(t, look);
  const routes = surfaceAt ? walkingRoutes(hole, heightAt, surfaceAt) : null;
  const [tx, tz] = hole.tee, [cx, cz] = hole.cup;
  const kinds = { rock_boulder: [], rock_cluster: [], rock_slab: [] };
  const fixed = await buildFixedTrees(t.trees || [], heightAt, { shadows });
  // a seeded piece overlapping a fixed tree is left out (after the draws, so the random stream is unchanged)
  const underFixed = (x, z, kind, r) => fixed.list.some((f) => Math.hypot(x - f.x, z - f.z) < (kind.startsWith('tree') ? f.radius + r * 0.6 : 2.6 + r));
  for (const v of TREE_VARIANTS) for (let i = 0; i < 5; i++) kinds[`${v}_v${i}`] = [];
  for (const v of BUSH_VARIANTS) for (let i = 0; i < 3; i++) kinds[`${v}_v${i}`] = [];
  const tint = {};                       // per-instance colour shift (instanceColor), trees only
  // per-tree variety (variant, size, squash, tilt, tint) comes from its own seeded stream so the positions drawn
  // from R stay exactly where they were; the same seed gives the same course on every load
  const RV = rng(seed * 7919 + 17);
  const placed = [];
  const items = []; // { kind, i, x, z, r (drawn crown radius), m }
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  const tryPlace = (x, z, kind, radius, minPlay, scale, sink = 0) => {
    if (x < x0 + 1 || z < z0 + 1 || x > x0 + W - 1 || z > z0 + D - 1) return false;
    if (look.at(x, z) !== 'rough' && look.at(x, z) !== 'rock') return false;
    if (dist(x, z) < minPlay) return false;
    if (segDist(x, z, tx, tz, cx, cz) < 10 + radius) return false;          // keep the line of play open
    if (routes && routes.dist(x, z) < radius * scale + (kind.startsWith('tree') ? 4.5 : 2.5)) return false; // and the walk to the cup
    if (Math.hypot(x - tx, z - tz) < 9 || Math.hypot(x - cx, z - cz) < 12) return false;
    for (const p of placed) if (Math.hypot(p[0] - x, p[1] - z) < p[2] + radius) return false;
    // stand on the lowest corner of the footprint so nothing floats on a slope
    let y = Infinity;
    for (const [ox, oz] of [[0, 0], [radius * 0.5, 0], [-radius * 0.5, 0], [0, radius * 0.5], [0, -radius * 0.5]]) {
      const h = heightAt(x + ox, z + oz); if (h == null) return false; y = Math.min(y, h);
    }
    placed.push([x, z, radius]);
    const yaw = R() * Math.PI * 2, sq = 0.9 + R() * 0.2;
    let m;
    if (kind.startsWith('tree')) {
      // trees: one of 5 shape variants, full turn, 0.8-1.2 size with width and height varied a little apart,
      // a tilt of up to 3 degrees, sunk a touch so the tilted foot stays in the ground
      kind = TREE_KIND[kind](RV) + '_v' + Math.floor(RV() * 5);
      scale = 0.8 + RV() * 0.4;
      const sxz = scale * (0.94 + RV() * 0.12), sy = scale * (0.94 + RV() * 0.12);
      const ta = RV() * Math.PI * 2, tilt = RV() * 3 * Math.PI / 180;
      q.setFromAxisAngle(up, yaw).premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(Math.cos(ta), 0, Math.sin(ta)), tilt));
      m = m4.compose(new THREE.Vector3(x, y - 0.12, z), q, new THREE.Vector3(sxz, sy, sxz)).clone();
      // tint: brightness 0.9-1.08, and a small warm/cool hue shift (multiplies the baked vertex colours)
      const b = 0.9 + RV() * 0.18, w = (RV() - 0.5) * 0.1;
      (tint[kind] = tint[kind] || []).push(new THREE.Color(b * (1 + w), b * (1 + w * 0.3), b * (1 - w)));
      scale = Math.max(sxz, sy);
    } else {
      if (kind.startsWith('bush')) {
        // bushes (round 9, leaf cards on puffs): one of 3 variants, and a tint like the trees
        kind = `${kind}_v${Math.floor(RV() * 3)}`;
        const b = 0.92 + RV() * 0.16, w = (RV() - 0.5) * 0.08;
        (tint[kind] = tint[kind] || []).push(new THREE.Color(b * (1 + w), b * (1 + w * 0.3), b * (1 - w)));
      }
      q.setFromAxisAngle(up, yaw);
      m = m4.compose(new THREE.Vector3(x, y - sink * scale, z), q, new THREE.Vector3(scale, scale * sq, scale)).clone();
    }
    if (underFixed(x, z, kind, radius * scale)) return true;
    items.push({ kind, i: kinds[kind].length, x, y, z, r: radius * scale, m, hidden: false });
    kinds[kind].push(m);
    return true;
  };
  // trees: dense toward the edges of the map, thinning toward the playable surfaces
  const area = W * D, nTry = Math.round(area / 9);
  for (let k = 0; k < nTry; k++) {
    const x = x0 + R() * W, z = z0 + R() * D, dp = dist(x, z);
    const edge = Math.min(x - x0, z - z0, x0 + W - x, z0 + D - z);
    const want = dp > 14 || edge < 12 ? 0.9 : dp > 9 ? 0.35 : 0;
    if (R() > want) continue;
    const r = R();
    const kind = r < 0.5 ? 'tree_round' : r < 0.77 ? 'tree_pine' : 'tree_autumn';
    tryPlace(x, z, kind, 2.4, 7, 0.9 + R() * 0.35);
  }
  // bushes and rocks: in the gaps, a little closer in
  for (let k = 0; k < nTry / 2; k++) {
    const x = x0 + R() * W, z = z0 + R() * D;
    const r = R();
    if (r < 0.45) tryPlace(x, z, R() < 0.6 ? 'bush_round' : 'bush_flower', 1.1, 5, 0.8 + R() * 0.4);
    else if (r < 0.7) tryPlace(x, z, ['rock_boulder', 'rock_cluster', 'rock_slab'][Math.floor(R() * 3)], 1.2, 5, 0.6 + R() * 0.6, 0.12);
  }
  const group = new THREE.Group(); group.name = 'art-scenery';
  group.add(fixed.group);
  const counts = {};
  for (const [kind, list] of Object.entries(kinds)) {
    counts[kind] = list.length;
    if (list.length) group.add(await instanced(kind, list, { shadows: shadows && (kind.startsWith('tree') || kind.startsWith('rock')), colors: tint[kind] }));
  }
  // camera clearance: hide (zero-scale) trees and bushes the camera is in, or that block its view of the
  // point it looks at (the golfer, ~6 m ahead); shown again as soon as the camera has moved on
  const meshes = {};
  group.children.forEach((g) => { meshes[g.name.replace(/^kit-/, '')] = g.children; });
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  const fwd = new THREE.Vector3();
  const clearable = items.filter((it) => !it.kind.startsWith('rock'));
  const update = (camera) => {
    const c = camera.position;
    camera.getWorldDirection(fwd);
    const fl = Math.hypot(fwd.x, fwd.z) || 1, LOOK = 7;
    const ex = c.x + (fwd.x / fl) * LOOK, ez = c.z + (fwd.z / fl) * LOOK;
    let hiddenNow = 0;
    for (const it of clearable) {
      const tall = it.kind.startsWith('tree') ? 6 * it.r / 2.4 + 1 : 2;
      const near = Math.abs(c.y - it.y) < tall + 2 && (Math.hypot(c.x - it.x, c.z - it.z) < it.r + 1.2 || segDist(it.x, it.z, c.x, c.z, ex, ez) < it.r * 0.8 + 0.4);
      if (near) hiddenNow++;
      if (near === it.hidden) continue;
      it.hidden = near;
      for (const im of meshes[it.kind] || []) { im.setMatrixAt(it.i, near ? zero : it.m); im.instanceMatrix.needsUpdate = true; }
    }
    stats.hidden = hiddenNow;
    fixed.update(camera);
    stats.fadedShelves = fixed.stats.faded;
  };
  const stats = { hidden: 0, routeCells: routes ? routes.routeCells : 0 };
  for (const f of fixed.list) counts[`fixed_${f.kind}`] = (counts[`fixed_${f.kind}`] || 0) + 1;
  return { group, counts, placed, items, routes, update, stats, fixed };
}
