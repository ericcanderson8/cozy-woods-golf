// Grass tufts on the rough (feature A1, backlog #9, owner's performance plan in art/ART-NOTES.md):
// - tufts are split into ~10 x 10 m tiles, one InstancedMesh per tile and tuft kind, so tiles outside the camera
//   are skipped by three.js' frustum culling
// - density thins with distance: full near the player, none past FAR m; each tuft has its own random 'keep'
//   value and shrinks smoothly to nothing as its tile's density drops below it, so nothing pops
// - each tile only draws the prefix of its (shuffled) instances that can still be visible (count), so far tiles
//   cost nothing
// Three level-of-detail bands (A1b), cross-fading so nothing pops:
//   1. near (0 to ~30 m): the kit tufts, full density to NEAR, thinning to nothing at FAR
//   2. middle (~16 to 100 m): cheap clumps of a few flat blades made here (one triangle each), larger and sparser,
//      fading in as band 1 fades out (MID_IN0..MID_IN1) and out again from MID_NEAR to MID_FAR; they also grow a
//      little with distance so they still read as grass a few pixels tall
//   3. far: no geometry; the terrain shader darkens and speckles the rough's ground colour (terrain-look.js)
// Visual only: never changes physics. Never on fairway, fringe, green, sand, rock or water; 0.5 m off the tee.
import * as THREE from 'three';
import { kitMesh } from './kit.js';

export const GRASS = {
  TILE: 10, NEAR: 14, FAR: 30, DENSITY: 10, TUFT_WIDE: 1.3,                 // band 1: kit tufts per m² at full density, x/z widening
  MID_IN0: 14, MID_IN1: 28, MID_NEAR: 60, MID_FAR: 100, MID_DENSITY: 1.1,   // band 2: blade clumps per m² (matched on screen to band 1)
};

function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// density factor at distance d (1 near, 0 at FAR)
export const densityAt = (d) => (d <= GRASS.NEAR ? 1 : d >= GRASS.FAR ? 0 : 1 - (d - GRASS.NEAR) / (GRASS.FAR - GRASS.NEAR));
// band 2: 0 inside MID_IN0, rising to 1 at MID_IN1 (while band 1 fades out), 1 to MID_NEAR, 0 again at MID_FAR
const clamp01 = (v) => Math.min(1, Math.max(0, v));
export const midDensityAt = (d) => Math.min(clamp01((d - GRASS.MID_IN0) / (GRASS.MID_IN1 - GRASS.MID_IN0)), 1 - clamp01((d - GRASS.MID_NEAR) / (GRASS.MID_FAR - GRASS.MID_NEAR)));
// the most band 2 density anywhere in [a, b] (the curve is a trapezoid)
const midDensityIn = (a, b) => (b >= GRASS.MID_IN1 && a <= GRASS.MID_NEAR ? 1 : Math.max(midDensityAt(a), midDensityAt(b)));

// The kit tufts' mean colour as drawn: each triangle's vertex colours (linear) weighted by its area, each kind
// weighted by its share of tufts, seed stalks included (they are part of what the eye averages near the seam).
function tuftMeanColour(kinds, share) {
  const out = [0, 0, 0]; let wsum = 0;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  kinds.forEach((m, k) => {
    const g = m.geometry, P = g.attributes.position, C = g.attributes.color, I = g.index;
    if (!C) return;
    const n = I ? I.count : P.count, at = (i) => (I ? I.getX(i) : i);
    const acc = [0, 0, 0]; let area = 0;
    for (let i = 0; i < n; i += 3) {
      const i0 = at(i), i1 = at(i + 1), i2 = at(i + 2);
      a.fromBufferAttribute(P, i0); b.fromBufferAttribute(P, i1); c.fromBufferAttribute(P, i2);
      const A = b.sub(a).cross(c.sub(a)).length() / 2;
      for (let ch = 0; ch < 3; ch++) acc[ch] += A * (C.getComponent(i0, ch) + C.getComponent(i1, ch) + C.getComponent(i2, ch)) / 3;
      area += A;
    }
    for (let ch = 0; ch < 3; ch++) out[ch] += share[k] * acc[ch];
    wsum += share[k] * area;
  });
  return wsum ? out.map((v) => v / wsum) : [0.07, 0.2, 0.03];
}

// band 2 clump: a few short, broad flat blades (one triangle each) - a different grass from the kit tufts, but
// drawn the same way (double-sided, normals mostly sideways like the tufts' blades) and coloured so its mean
// colour per area equals the tufts' mean colour: darker at the base, lighter at the tip, averaging to `target`.
export const CLUMP = { blades: 5, h: [0.24, 0.42], halfW: [0.07, 0.1], lean: [0.05, 0.13], spread: 0.16, base: 0.75, tip: 1.5, up: 0.35, gain: 1.03, sat: 1.2 };  // gain 1.03: re-matched after seed stalks went 10% -> 3% (A4)
function bladeClump(target, seed = 11) {
  const R = rng(seed), C = CLUMP, rr = ([lo, hi]) => lo + R() * (hi - lo);
  const pos = [], nor = [], col = [];
  // saturation: the tufts' lit faces are more saturated than their plain area mean (measured on screen at the seam)
  const ty = 0.2126 * target[0] + 0.7152 * target[1] + 0.0722 * target[2], tc = target.map((v) => Math.max(0, ty + (v - ty) * C.sat));
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), fn = new THREE.Vector3();
  for (let b = 0; b < C.blades; b++) {
    const a = (b / C.blades) * Math.PI * 2 + R() * 0.8, r = 0.03 + R() * C.spread;
    const cx = Math.cos(a) * r, cz = Math.sin(a) * r;
    const h = rr(C.h), lean = rr(C.lean), w = rr(C.halfW);
    const fa = a + Math.PI / 2 + (R() - 0.5) * 0.9;            // blade faces roughly across the lean
    const wx = Math.cos(fa) * w, wz = Math.sin(fa) * w;
    const tx = cx + Math.cos(a) * lean, tz = cz + Math.sin(a) * lean;
    const v0 = [cx - wx, 0, cz - wz], v1 = [cx + wx, 0, cz + wz], v2 = [tx, h, tz];
    pos.push(...v0, ...v1, ...v2);
    e1.set(v1[0] - v0[0], 0, v1[2] - v0[2]); e2.set(v2[0] - v0[0], v2[1], v2[2] - v0[2]);
    fn.crossVectors(e1, e2).normalize(); fn.y = Math.abs(fn.y) + C.up; fn.normalize();
    for (let k = 0; k < 3; k++) nor.push(fn.x, fn.y, fn.z);
    const j = 0.9 + R() * 0.2;                                  // a little variation per blade
    for (const f of [C.base, C.base, C.tip]) col.push(...tc.map((v) => v * f * j * C.gain));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeBoundingBox(); g.computeBoundingSphere();
  return g;
}

export async function buildGrass(hole, look, heightAt, seed = 7) {
  const kinds = await Promise.all(['grass_tuft_short', 'grass_tuft_tall', 'grass_tuft_seed'].map(kitMesh));
  const share = [0.62, 0.35, 0.03];   // tall seed stalks kept rare (owner: grass too busy)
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
  // band 2 material: the same keep/shrink fade with the trapezoid density, plus a gentle grow with distance
  const midU = { uIn: { value: new THREE.Vector2(GRASS.MID_IN0, GRASS.MID_IN1) }, uOut: { value: new THREE.Vector2(GRASS.MID_NEAR, GRASS.MID_FAR) } };
  const midMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  midMat.onBeforeCompile = (sh) => {
    sh.uniforms.uCam = camPos; sh.uniforms.uIn = midU.uIn; sh.uniforms.uOut = midU.uOut;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aKeep;\nuniform vec3 uCam;\nuniform vec2 uIn;\nuniform vec2 uOut;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
  vec3 artBase = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  float artD = distance(artBase.xz, uCam.xz);
  float artDens = min(clamp((artD - uIn.x) / (uIn.y - uIn.x), 0.0, 1.0), 1.0 - clamp((artD - uOut.x) / (uOut.y - uOut.x), 0.0, 1.0));
  transformed *= smoothstep(aKeep - 0.12, aKeep, artDens) * (1.0 + 0.15 * smoothstep(30.0, 100.0, artD));`);
  };
  midMat.customProgramCacheKey = () => 'art-grass-mid';
  const tuftMean = tuftMeanColour(kinds, share);
  const clumpGeo = bladeClump(tuftMean);
  const tint = new THREE.Color();
  const tiles = [];
  const R = rng(seed);
  const teeX = hole.tee ? hole.tee[0] : 1e9, teeZ = hole.tee ? hole.tee[1] : 1e9;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), sc = new THREE.Vector3();
  let total = 0, midTotal = 0;
  const midTiles = [];
  const R2 = rng(seed * 31 + 5);
  const okAt = (x, z) => {
    if (x > x0 + W - 0.1 || z > z0 + D - 0.1) return false;
    if (look.at(x, z) !== 'rough') return false;
    if (look.F.green && look.F.green(x, z) > 0.12) return false;     // keep the fringe clean
    if (look.F.fairway && look.F.fairway(x, z) > 0.3) return false;  // and the first cut
    if (Math.hypot(x - teeX, z - teeZ) < 2.5) return false;
    return true;
  };
  for (let tz = z0; tz < z0 + D; tz += T) for (let tx = x0; tx < x0 + W; tx += T) {
    const pts = [[], [], []];
    const n = Math.round(T * T * GRASS.DENSITY);
    for (let k = 0; k < n; k++) {
      const x = tx + R() * T, z = tz + R() * T;
      if (!okAt(x, z)) continue;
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
        p.set(x, y - 0.01, z); sc.set(scl * GRASS.TUFT_WIDE, scl * (0.85 + R() * 0.3), scl * GRASS.TUFT_WIDE);
        im.setMatrixAt(i, m4.compose(p, q, sc)); keep[i] = kp;
      });
      im.geometry = im.geometry.clone();
      im.geometry.setAttribute('aKeep', new THREE.InstancedBufferAttribute(keep, 1));
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingBox(); im.computeBoundingSphere();
      im.receiveShadow = false; im.castShadow = false;
      im.userData = { cx: tx + T / 2, cz: tz + T / 2, keep, full: list.length, band: 1 };
      im.name = 'grass-tile';
      group.add(im); tiles.push(im); total += list.length;
    }
    // band 2: blade clumps, one InstancedMesh per tile
    const mid = [];
    const nm = Math.round(T * T * GRASS.MID_DENSITY);
    for (let k = 0; k < nm; k++) {
      const x = tx + R2() * T, z = tz + R2() * T;
      if (!okAt(x, z)) continue;
      const y = heightAt(x, z); if (y == null) continue;
      mid.push([x, y, z, R2() * Math.PI * 2, 0.8 + R2() * 0.5, R2()]);
    }
    if (mid.length) {
      mid.sort((a, b) => a[5] - b[5]);
      const im = new THREE.InstancedMesh(clumpGeo, midMat, mid.length);
      const keep = new Float32Array(mid.length);
      mid.forEach(([x, y, z, rot, scl, kp], i) => {
        e.set((R2() - 0.5) * 0.15, rot, (R2() - 0.5) * 0.15); q.setFromEuler(e);
        p.set(x, y - 0.02, z); sc.set(scl, scl * (0.8 + R2() * 0.4), scl);
        im.setMatrixAt(i, m4.compose(p, q, sc)); keep[i] = kp;
        const v = 0.88 + R2() * 0.24;
        tint.setRGB(v, v, v);
        im.setColorAt(i, tint);
      });
      im.geometry = clumpGeo.clone();
      im.geometry.setAttribute('aKeep', new THREE.InstancedBufferAttribute(keep, 1));
      im.instanceMatrix.needsUpdate = true; im.instanceColor.needsUpdate = true;
      im.computeBoundingBox(); im.computeBoundingSphere();
      im.boundingSphere.radius += 0.5; // the shader grows far clumps by up to 1.15x
      im.receiveShadow = false; im.castShadow = false;
      im.userData = { cx: tx + T / 2, cz: tz + T / 2, keep, full: mid.length, band: 2 };
      im.name = 'grass-tile-mid';
      group.add(im); midTiles.push(im); midTotal += mid.length;
    }
  }
  const stats = { tiles: tiles.length, total, drawnTiles: 0, drawnTufts: 0, midTiles: midTiles.length, midTotal, drawnMidTiles: 0, drawnClumps: 0 };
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
    let mt = 0, mn = 0;
    for (const im of midTiles) {
      const u = im.userData;
      const dc = Math.hypot(u.cx - camPos.value.x, u.cz - camPos.value.z);
      const dens = midDensityIn(Math.max(0, dc - GRASS.TILE * 0.71), dc + GRASS.TILE * 0.71);
      const k = u.keep; let lo = 0, hi = k.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (k[mid] < dens) lo = mid + 1; else hi = mid; }
      im.count = lo; im.visible = lo > 0;
      if (im.visible && frustum.intersectsSphere(im.boundingSphere)) { mt++; mn += lo; }
    }
    stats.drawnMidTiles = mt; stats.drawnClumps = mn;
  }
  // build every grass shader now (at load) instead of the first frame a band comes into view: three only compiles
  // visible objects, so tiles hidden by distance are shown for the compile; the next update() sets them back
  function precompile(renderer, camera, scene) {
    for (const im of tiles.concat(midTiles)) im.visible = true;
    try { renderer.compile(group, camera, scene); } catch (e) { /* drawn on first use instead */ }
  }
  return { group, update, stats, precompile };
}
