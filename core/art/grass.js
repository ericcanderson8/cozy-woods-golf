// Grass tufts on the rough (feature A1, backlog #9, owner's performance plan in art/ART-NOTES.md):
// - tufts are split into ~10 x 10 m tiles, one InstancedMesh per tile and tuft kind, so tiles outside the camera
//   are skipped by three.js' frustum culling
// - density thins with distance: full near the player, none past FAR m; each tuft has its own random 'keep'
//   value and shrinks smoothly to nothing as its tile's density drops below it, so nothing pops
// - each tile only draws the prefix of its (shuffled) instances that can still be visible (count), so far tiles
//   cost nothing
// Visual only: never changes physics. Never on fairway, fringe, green, sand, rock or water; 0.5 m off the tee.
import * as THREE from 'three';
import { kitMesh } from './kit.js';

export const GRASS = { TILE: 10, NEAR: 14, FAR: 50, DENSITY: 8 }; // per m² at full density

function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// density factor at distance d (1 near, 0 at FAR)
export const densityAt = (d) => (d <= GRASS.NEAR ? 1 : d >= GRASS.FAR ? 0 : 1 - (d - GRASS.NEAR) / (GRASS.FAR - GRASS.NEAR));

export async function buildGrass(hole, look, heightAt, seed = 7) {
  const kinds = await Promise.all(['grass_tuft_short', 'grass_tuft_tall', 'grass_tuft_seed'].map(kitMesh));
  const share = [0.55, 0.35, 0.10];
  const t = hole.terrain, [nx, nz] = t.size, s = t.spacing, [x0, z0] = t.origin;
  const W = nx * s, D = nz * s, T = GRASS.TILE;
  const group = new THREE.Group(); group.name = 'art-grass';
  const camPos = { value: new THREE.Vector3() };
  const far = { value: GRASS.FAR }, near = { value: GRASS.NEAR };
  const mats = kinds.map((m) => {
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uCam = camPos; sh.uniforms.uFar = far; sh.uniforms.uNear = near;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aKeep;\nuniform vec3 uCam;\nuniform float uFar;\nuniform float uNear;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
  vec3 artBase = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  float artD = distance(artBase.xz, uCam.xz);
  float artDens = 1.0 - clamp((artD - uNear) / (uFar - uNear), 0.0, 1.0);
  transformed *= smoothstep(aKeep - 0.12, aKeep, artDens);`);
    };
    mat.customProgramCacheKey = () => 'art-grass';
    return mat;
  });
  const tiles = [];
  const R = rng(seed);
  const teeX = hole.tee ? hole.tee[0] : 1e9, teeZ = hole.tee ? hole.tee[1] : 1e9;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), sc = new THREE.Vector3();
  let total = 0;
  for (let tz = z0; tz < z0 + D; tz += T) for (let tx = x0; tx < x0 + W; tx += T) {
    const pts = [[], [], []];
    const n = Math.round(T * T * GRASS.DENSITY);
    for (let k = 0; k < n; k++) {
      const x = tx + R() * T, z = tz + R() * T;
      if (x > x0 + W - 0.1 || z > z0 + D - 0.1) continue;
      if (look.at(x, z) !== 'rough') continue;
      if (look.F.green && look.F.green(x, z) > 0.12) continue;     // keep the fringe clean
      if (look.F.fairway && look.F.fairway(x, z) > 0.3) continue;  // and the first cut
      if (Math.hypot(x - teeX, z - teeZ) < 2.5) continue;
      const y = heightAt(x, z); if (y == null) continue;
      const r = R(); const kind = r < share[0] ? 0 : r < share[0] + share[1] ? 1 : 2;
      pts[kind].push([x, y, z, R() * Math.PI * 2, 0.75 + R() * 0.5, R()]);
    }
    for (let kind = 0; kind < 3; kind++) {
      const list = pts[kind]; if (!list.length) continue;
      // sort by keep value so the drawn prefix (count) is always the tufts that are still visible
      list.sort((a, b) => a[5] - b[5]);
      const im = new THREE.InstancedMesh(kinds[kind].geometry, mats[kind], list.length);
      const keep = new Float32Array(list.length);
      list.forEach(([x, y, z, rot, scl, kp], i) => {
        e.set((R() - 0.5) * 0.2, rot, (R() - 0.5) * 0.2); q.setFromEuler(e);
        p.set(x, y - 0.01, z); sc.set(scl, scl * (0.85 + R() * 0.3), scl);
        im.setMatrixAt(i, m4.compose(p, q, sc)); keep[i] = kp;
      });
      im.geometry = im.geometry.clone();
      im.geometry.setAttribute('aKeep', new THREE.InstancedBufferAttribute(keep, 1));
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingBox(); im.computeBoundingSphere();
      im.receiveShadow = false; im.castShadow = false;
      im.userData = { cx: tx + T / 2, cz: tz + T / 2, keep, full: list.length };
      im.name = 'grass-tile';
      group.add(im); tiles.push(im); total += list.length;
    }
  }
  const stats = { tiles: tiles.length, total, drawnTiles: 0, drawnTufts: 0 };
  const frustum = new THREE.Frustum(), pm = new THREE.Matrix4();
  // per frame: camera position for the fade, and per tile how many (sorted) instances can still show
  function update(camera, focus) {
    camPos.value.copy(focus || camera.position);
    pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); frustum.setFromProjectionMatrix(pm);
    let dt = 0, dn = 0;
    for (const im of tiles) {
      const u = im.userData;
      const d = Math.max(0, Math.hypot(u.cx - camPos.value.x, u.cz - camPos.value.z) - GRASS.TILE * 0.71);
      const dens = densityAt(d);
      // instances with keep < dens are shown (sorted ascending, so it is a prefix)
      let c = 0; const k = u.keep; let lo = 0, hi = k.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (k[mid] < dens) lo = mid + 1; else hi = mid; }
      c = lo;
      im.count = c; im.visible = c > 0;
      if (im.visible && frustum.intersectsSphere(im.boundingSphere)) { dt++; dn += c; }
    }
    stats.drawnTiles = dt; stats.drawnTufts = dn;
  }
  return { group, update, stats };
}
