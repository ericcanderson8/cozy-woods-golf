// Cozy Woods terrain look (feature A1, art/look-dev/STYLE-GUIDE.md sections 1 and 3).
// Bakes a colour map for a hole from its surface map with the style guide's blur-and-cut rule: each surface's
// cells become a 0/1 field, the field is blurred a little and cut at one half, so straight edges stay on the
// physics grid and only corners and stair-steps round off (drawn edge within ~20 cm of the physics edge).
// On top: mowing stripes along the line of play, soft patches, a fringe ring round greens, a first cut at the
// fairway edge, darker sand toward its soil lip. Visual only: the physics keeps reading the grid.
// Far grass (A1b, grass band 3): a second small map marks the rough (not its fringe ring or bunker lips); the
// terrain shader darkens and speckles those parts with distance, so rough past the blade clumps still reads as
// long grass. Fairway stripes and every other surface are untouched.
import * as THREE from 'three';

export const PAL = {
  green: [0x7cc850, 0x88d25a, 0x70bb47], fringe: 0x62b040,
  fairway: [0x5aa43a, 0x68b244, 0x4e9533],
  rough: [0x3f7d2c, 0x4c8c33, 0x346a25],
  sand: 0xead39a, sandEdge: 0xd6b97e, lip: 0x7a5838,
  water: 0x3c93a6, waterDeep: 0x2a6e86, bed: 0x4f6b45,
  rock: 0x8e877c, rockDark: 0x6f695f, moss: 0x6f8f37,
  chasm: 0x2b2420, woods: 0x3a7029,
  ice: 0xcfe8f2, mud: 0x6e5236, pad: 0xe4c23c,
};
const BLUR = { green: 0.6, sand: 0.8, fairway: 1.0 }; // metres, as measured on the look-dev board

const rgb = (h) => [(h >> 16) & 255, (h >> 8) & 255, h & 255];
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const mul = (a, f) => [a[0] * f, a[1] * f, a[2] * f];
const sstep = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

// smooth value noise (seeded, deterministic)
function hash(i, j, seed) { let h = (i * 374761393 + j * 668265263 + seed * 2147483647) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967295; }
export function noise(x, y, seed = 1) {
  const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash(i, j, seed), b = hash(i + 1, j, seed), c = hash(i, j + 1, seed), d = hash(i + 1, j + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const fbm = (x, y, seed) => noise(x, y, seed) * 0.6 + noise(x * 2.1, y * 2.1, seed + 7) * 0.3 + noise(x * 4.3, y * 4.3, seed + 13) * 0.1;

// 0/1 field per surface name at cell resolution, blurred (separable gaussian) by sigma metres
function field(t, names, sigma) {
  const [nx, nz] = t.size, s = t.spacing;
  const f = new Float32Array(nx * nz);
  // legend: { char: name } with surfaces a string (or an array of names / indices into a name array)
  const want = new Set(names);
  let any = false;
  for (let k = 0; k < f.length; k++) { const v = want.has(t.legend[t.surfaces[k]]) ? 1 : 0; f[k] = v; if (v) any = true; }
  if (!any) return null;
  const sg = sigma / s, r = Math.ceil(sg * 2.5);
  if (r < 1) return f;
  const w = []; let ws = 0;
  for (let i = -r; i <= r; i++) { const v = Math.exp(-(i * i) / (2 * sg * sg)); w.push(v); ws += v; }
  for (let i = 0; i < w.length; i++) w[i] /= ws;
  const tmp = new Float32Array(f.length);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    let a = 0; for (let q = -r; q <= r; q++) { const ii = Math.min(nx - 1, Math.max(0, i + q)); a += f[j * nx + ii] * w[q + r]; }
    tmp[j * nx + i] = a;
  }
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    let a = 0; for (let q = -r; q <= r; q++) { const jj = Math.min(nz - 1, Math.max(0, j + q)); a += tmp[jj * nx + i] * w[q + r]; }
    f[j * nx + i] = a;
  }
  return f;
}
// bilinear sample of a cell field at world (x, z)
function sampler(t, f) {
  const [nx, nz] = t.size, s = t.spacing, [x0, z0] = t.origin;
  return (x, z) => {
    if (!f) return 0;
    const fx = Math.min(nx - 1, Math.max(0, (x - x0) / s - 0.5)), fz = Math.min(nz - 1, Math.max(0, (z - z0) / s - 0.5));
    const i = Math.min(nx - 2, Math.floor(fx)), j = Math.min(nz - 2, Math.floor(fz)), u = fx - i, v = fz - j;
    const a = f[j * nx + i], b = f[j * nx + i + 1], c = f[(j + 1) * nx + i], d = f[(j + 1) * nx + i + 1];
    return a * (1 - u) * (1 - v) + b * u * (1 - v) + c * (1 - u) * v + d * u * v;
  };
}

// The drawn surface at (x, z) using the same blur-and-cut rule as the colour map (used by grass and scenery).
export function createSurfaceLook(t) {
  const F = {};
  const names = [...new Set(Object.values(t.legend))];
  for (const name of names) F[name] = sampler(t, field(t, [name], BLUR[name] ?? 0.6));
  const order = ['green', 'sand', 'fairway', 'water', 'chasm', 'rock'];
  const at = (x, z) => {
    for (const n of order) if (F[n] && F[n](x, z) >= 0.5) return n;
    let best = 'rough', bv = -1;
    for (const n of names) { if (order.includes(n)) continue; const v = F[n](x, z); if (v > bv) { bv = v; best = n; } }
    return best;
  };
  return { at, F };
}

export function bakeColourMap(hole, look) {
  const t = hole.terrain, [nx, nz] = t.size, s = t.spacing, [x0, z0] = t.origin;
  const W = nx * s, D = nz * s;
  const ppm = Math.min(8, 4096 / Math.max(W, D));
  const cw = Math.round(W * ppm), chh = Math.round(D * ppm);
  const canvas = document.createElement('canvas'); canvas.width = cw; canvas.height = chh;
  const g = canvas.getContext('2d'); const img = g.createImageData(cw, chh); const px = img.data;
  const F = look.F;
  const zero = () => 0;
  const fG = F.green || zero, fS = F.sand || zero, fF = F.fairway || zero, fR = F.rough || zero;
  // line of play: tee -> cup
  const [tx, tz] = hole.tee || [x0, z0], [cx, cz] = hole.cup || [x0 + W, z0 + D];
  const pl = Math.hypot(cx - tx, cz - tz) || 1, ax = (cx - tx) / pl, az = (cz - tz) / pl;
  const C = {}; for (const [k, v] of Object.entries(PAL)) C[k] = Array.isArray(v) ? v.map(rgb) : rgb(v);
  for (let py = 0; py < chh; py++) for (let pxi = 0; pxi < cw; pxi++) {
    const x = x0 + (pxi + 0.5) / ppm, z = z0 + (py + 0.5) / ppm;
    const name = look.at(x, z);
    const patch = fbm(x / 7, z / 7, 3), grain = noise(x * 3, z * 3, 9);
    let c;
    if (name === 'green') {
      const stripe = (Math.floor((x * 0.7071 + z * 0.7071) / 1.6) & 1) ? 1.03 : 0.97;
      c = mul(mix(C.green[2], C.green[1], patch), stripe * (0.985 + grain * 0.03));
    } else if (name === 'fairway') {
      const across = (x - tx) * -az + (z - tz) * ax;
      const stripe = (Math.floor(across / 2.2) & 1) ? 1.07 : 0.93;
      c = mul(mix(C.fairway[2], C.fairway[1], patch), stripe);
      const r = fR(x, z); // first cut: soften toward the rough
      if (r > 0.18) c = mix(c, mix(C.rough[1], C.fairway[2], 0.5), sstep(0.18, 0.45, r) * 0.8);
      const gv = fG(x, z); if (gv > 0.2) c = C.fringe;
    } else if (name === 'sand') {
      const v = fS(x, z);
      c = mix(C.sandEdge, C.sand, sstep(0.5, 0.8, v));
      c = mul(c, 0.97 + grain * 0.05);
      if (v < 0.545) c = C.lip;
    } else if (name === 'water') c = C.bed;
    else if (name === 'chasm') c = C.chasm;
    else if (name === 'rock') c = mix(C.rockDark, C.rock, patch);
    else if (name === 'rough') {
      c = patch < 0.5 ? mix(C.rough[2], C.rough[0], patch * 2) : mix(C.rough[0], C.rough[1], (patch - 0.5) * 2);
      const gv = fG(x, z); if (gv > 0.2) c = C.fringe;   // fringe ring round the green
      else { const sv = fS(x, z); if (sv > 0.45) c = C.lip; }
    } else c = C[name] ? (Array.isArray(C[name]) ? C[name][0] : C[name]) : C.rough[0];
    const k = (py * cw + pxi) * 4;
    px[k] = c[0]; px[k + 1] = c[1]; px[k + 2] = c[2]; px[k + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.flipY = false; tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4; tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.userData = { ppm, roughMask: roughMask(hole, look) };
  return tex;
}

// rough mask for the far-grass speckle: 1 on rough (same rules as the colour map: not the fringe ring, not a lip), 2 px/m
function roughMask(hole, look) {
  const t = hole.terrain, [nx, nz] = t.size, s = t.spacing, [x0, z0] = t.origin;
  const W = nx * s, D = nz * s, ppm = Math.min(2, 2048 / Math.max(W, D));
  const cw = Math.round(W * ppm), chh = Math.round(D * ppm);
  const canvas = document.createElement('canvas'); canvas.width = cw; canvas.height = chh;
  const g = canvas.getContext('2d'); const img = g.createImageData(cw, chh); const px = img.data;
  const zero = () => 0, fG = look.F.green || zero, fS = look.F.sand || zero;
  for (let py = 0; py < chh; py++) for (let pxi = 0; pxi < cw; pxi++) {
    const x = x0 + (pxi + 0.5) / ppm, z = z0 + (py + 0.5) / ppm;
    const v = look.at(x, z) === 'rough' && fG(x, z) <= 0.2 && fS(x, z) <= 0.45 ? 255 : 0;
    const k = (py * cw + pxi) * 4; px[k] = v; px[k + 1] = v; px[k + 2] = v; px[k + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.flipY = false; tex.colorSpace = THREE.NoColorSpace; tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter;
  return tex;
}

// A terrain material using the colour map, with holes cut at the cups (the kit cup sits in the hole).
// farGrass: [start, full] metres from the camera for the rough's far-grass speckle (grass band 3); null = off
export function terrainMaterial(tex, cups = [], { farGrass = [45, 105] } = {}) {
  const mat = new THREE.MeshLambertMaterial({ map: tex });
  const cupVec = cups.slice(0, 4).map((c) => new THREE.Vector4(c.x, c.z, c.r, 1));
  while (cupVec.length < 4) cupVec.push(new THREE.Vector4(0, 0, 0, 0));
  mat.userData.cups = cupVec;
  const mask = farGrass && tex.userData && tex.userData.roughMask;
  const farU = { value: new THREE.Vector2(...(farGrass || [0, 0])) };
  if (mask) mat.userData.farGrass = farU; // [start, full] m, live (tests and tuning)
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uCups = { value: cupVec };
    if (mask) {
      sh.defines = { ...(sh.defines || {}), ART_FAR_GRASS: 1 };
      sh.uniforms.uRoughMask = { value: mask };
      sh.uniforms.uFarGrass = farU;
    }
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vArtWorld;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvArtWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vArtWorld;\nuniform vec4 uCups[4];')
      .replace('void main() {', 'void main() {\n  for (int i = 0; i < 4; i++) { if (uCups[i].w > 0.5 && distance(vArtWorld.xz, uCups[i].xy) < uCups[i].z) discard; }')
      .replace('#include <common>', `#include <common>
#ifdef ART_FAR_GRASS
uniform sampler2D uRoughMask;
uniform vec2 uFarGrass;
float artH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float artN(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(artH(i), artH(i + vec2(1, 0)), u.x), mix(artH(i + vec2(0, 1)), artH(i + vec2(1, 1)), u.x), u.y); }
#endif`)
      .replace('#include <map_fragment>', `#include <map_fragment>
#ifdef ART_FAR_GRASS
  {
    float artFar = texture2D(uRoughMask, vMapUv).r * smoothstep(uFarGrass.x, uFarGrass.y, distance(vArtWorld.xz, cameraPosition.xz));
    if (artFar > 0.002) {
      vec2 wp = vArtWorld.xz;
      float fw = length(fwidth(wp));                       // metres per pixel here
      // two octaves of speckle (clumps ~0.6 m and ~0.25 m); each fades to its mean once it is smaller than a few px
      float a1 = 1.0 - smoothstep(0.12, 0.45, fw), a2 = 1.0 - smoothstep(0.05, 0.18, fw);
      float n = 0.5 + (artN(wp * 1.7) - 0.5) * a1 * 0.9 + (artN(wp * 4.1 + 17.0) - 0.5) * a2 * 0.7;
      n += (artN(wp * vec2(0.35, 0.9) + 3.0) - 0.5) * 0.35;  // long soft streaks, visible at any distance
      vec3 base = diffuseColor.rgb;
      vec3 g = base * 0.78;                                   // long grass reads darker than mown ground
      g = mix(g, base * 0.5, smoothstep(0.52, 0.85, n));      // shaded hollows between clumps
      g = mix(g, base * vec3(1.12, 1.18, 0.92), smoothstep(0.42, 0.12, n) * 0.6);  // sunlit blade tips
      diffuseColor.rgb = mix(base, g, artFar);
    }
  }
#endif`);
  };
  mat.customProgramCacheKey = () => (mask ? 'art-terrain-fg' : 'art-terrain');
  return mat;
}
