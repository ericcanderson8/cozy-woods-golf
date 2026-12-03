// Fixed trees (POC poc/oak): trees the hole data places by hand (terrain.trees, e.g. the landmark oak on hole 2), drawn
// at exactly the spot the physics uses for their colliders (features/02-terrain-and-surfaces/tree-colliders.js).
// Unlike the seeded scenery they are in play, so the camera never hides the whole tree: only the leafy shelf that
// stands between the camera and what it looks at fades out (a dither, so no sorting problems), and back in after.
//
//   const ft = await buildFixedTrees(trees, heightAt, { shadows })
//   ft.group            add to the scene; ft.list: [{ kind, x, y, z, radius }] (for keeping scenery clear of them)
//   ft.update(camera)   each frame: fade the shelves that block the view
import * as THREE from 'three';
import { kitParts } from './kit.js';
import { TREE_KINDS, buildTreeColliders } from '../../features/02-terrain-and-surfaces/tree-colliders.js';

const FADE_TO = 0;         // a blocking shelf fades right out (dithered while it fades, so no sorting problems)
const FADE_RATE = 5;       // 1/s
const LOOK = 7.5;          // m: the camera's look segment (it looks at the golfer / ball about this far ahead)
const PAD = 1.18;          // the shelf's ellipsoid (the collider's) grown by this for the view test

// segment p0 -> p1 against the ellipsoid (centre c, radii r, rotated by the tree's yaw: model x axis = (ux, 0, uz))
function segHitsEllipsoid(p0, p1, z) {
  const tx = (p) => { const dx = p.x - z.cx, dy = p.y - z.cy, dz = p.z - z.cz; return [(dx * z.ux + dz * z.uz) / (z.rx * PAD), dy / (z.ry * PAD), (-dx * z.uz + dz * z.ux) / (z.rz * PAD)]; };
  const a = tx(p0), b = tx(p1);
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2] || 1;
  let t = -(a[0] * d[0] + a[1] * d[1] + a[2] * d[2]) / l2; t = Math.max(0, Math.min(1, t));
  const q = [a[0] + d[0] * t, a[1] + d[1] * t, a[2] + d[2] * t];
  return q[0] * q[0] + q[1] * q[1] + q[2] * q[2] < 1;
}

export async function buildFixedTrees(trees, heightAt, { shadows = true } = {}) {
  const group = new THREE.Group(); group.name = 'art-fixed-trees';
  const col = buildTreeColliders(trees, (x, z) => heightAt(x, z));
  if (!col) return { group, list: [], update() {}, stats: {} };
  // one InstancedMesh per part of each kind (oak: trunk + 4 shelves), with a per-instance fade attribute
  const byKind = new Map();
  col.trees.forEach((t, i) => { if (!byKind.has(t.kind)) byKind.set(t.kind, []); byKind.get(t.kind).push(i); });
  const shelves = [];      // { mesh, inst, tree, zone, fade, target }
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  for (const [kind, idx] of byKind) {
    const K = TREE_KINDS[kind];
    const parts = await kitParts(K.model);
    const mats = idx.map((i) => { const t = col.trees[i]; q.setFromAxisAngle(up, t.yaw * Math.PI / 180); return m4.compose(new THREE.Vector3(t.x, t.y, t.z), q, new THREE.Vector3(t.scale, t.scale, t.scale)).clone(); });
    for (const { geometry, material } of parts) {
      const geo = geometry.clone();
      const fade = new THREE.InstancedBufferAttribute(new Float32Array(idx.length).fill(1), 1);
      geo.setAttribute('aFade', fade);
      const im = new THREE.InstancedMesh(geo, material, idx.length);
      mats.forEach((m, k) => im.setMatrixAt(k, m));
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
      im.castShadow = shadows; im.receiveShadow = false;   // like every tree v2 piece (kit.js)
      im.name = `fixed-${material.name}`;
      group.add(im);
      const sm = /_s(\d+)$/.exec(material.name);           // oak_smooth_s0..3 = shelf 0..3 (the collider's canopy order)
      if (sm) idx.forEach((ti, k) => {
        const zone = col.zones.find((z) => z.tree === ti && z.shelf === Number(sm[1]));
        if (zone) shelves.push({ im, fade, inst: k, tree: ti, zone, f: 1 });
      });
    }
  }
  const fwd = new THREE.Vector3(), end = new THREE.Vector3();
  let last = performance.now();
  const stats = { faded: 0 };
  function update(camera) {
    const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000); last = now;
    camera.getWorldDirection(fwd);
    const c = camera.position;
    end.copy(c).addScaledVector(fwd, LOOK);
    let faded = 0;
    for (const s of shelves) {
      const block = segHitsEllipsoid(c, end, s.zone);
      const target = block ? FADE_TO : 1;
      if (block) faded++;
      if (s.f === target) continue;
      const k = Math.min(1, dt * FADE_RATE);
      s.f += (target - s.f) * k;
      if (Math.abs(s.f - target) < 0.01) s.f = target;
      s.fade.array[s.inst] = s.f; s.fade.needsUpdate = true;
    }
    stats.faded = faded;
  }
  const list = col.trees.map((t) => ({ kind: t.kind, x: t.x, y: t.y, z: t.z, radius: t.radius, top: t.top }));
  return { group, list, update, stats, shelves, colliders: col };
}
