// Loads (once) the look-dev kit pieces and golfer models exported from Blender (art/look-dev, art/golfers).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const loader = new GLTFLoader();
const TOON_DEFAULT = true;

// wind for the trees' sway (shared uniforms of every smooth kit material). setTreeWind(sample, seconds) each frame,
// sample = windAt(...) from feature 12 ({ kmh, x, z, on }) or null: a gentle baseline sway when calm or unknown.
export const treeWind = { time: { value: 0 }, dir: { value: new THREE.Vector2(0.6, 0.8) }, strength: { value: 0.35 } };
export function setTreeWind(sample, seconds) {
  treeWind.time.value = seconds;
  const ms = sample && sample.on ? Math.hypot(sample.x, sample.z) : 0;
  if (ms > 0.05) treeWind.dir.value.set(sample.x / ms, sample.z / ms);
  const kmh = sample && sample.on ? sample.kmh : 0;
  const target = 0.35 + Math.min(1, kmh / 20) * 0.9;   // calm 0.35 .. 20 km/h 1.25
  treeWind.strength.value += (target - treeWind.strength.value) * 0.05;
}
// foliage material A/B: ?toon=1 cel-shaded MeshToonMaterial (4-step light ramp), ?toon=0 soft Lambert
const TOON = (() => { try { const v = new URLSearchParams(location.search).get('toon'); return v === null ? TOON_DEFAULT : v !== '0'; } catch (e) { return TOON_DEFAULT; } })();
function toonRamp() {
  // light ramp indexed by (N.L * 0.5 + 0.5): shadow side / turning / lit / full sun
  const d = new Uint8Array([70, 70, 70, 255, 120, 120, 120, 255, 205, 205, 205, 255, 255, 255, 255, 255]);
  const t = new THREE.DataTexture(d, 4, 1, THREE.RGBAFormat);
  t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true;
  return t;
}
let ramp = null;
const cache = new Map();
export const KIT_URL = '/core/art/assets/kit/';
export const GOLFER_URL = '/core/art/assets/golfers/';

export function loadGLB(url) {
  if (!cache.has(url)) cache.set(url, new Promise((res, rej) => loader.load(url, res, undefined, rej)));
  return cache.get(url);
}
export const loadKit = (name) => loadGLB(`${KIT_URL}${name}.glb`);

// first mesh of a kit piece (each kit piece is one mesh)
export async function kitMesh(name) {
  const g = await loadKit(name);
  let mesh = null;
  g.scene.traverse((o) => { if (!mesh && o.isMesh) mesh = o; });
  return mesh;
}

// every primitive of a kit piece as { geometry, material } with its node transform baked in (for instancing)
const partsCache = new Map();
export function kitParts(name) {
  if (!partsCache.has(name)) partsCache.set(name, loadKit(name).then((g) => {
    g.scene.updateMatrixWorld(true);
    const out = [];
    // sway height: the whole piece's height (the oak is several meshes; one-mesh trees: the same as their own box)
    const sceneH = Math.max(1, new THREE.Box3().setFromObject(g.scene).max.y);
    g.scene.traverse((o) => {
      if (!o.isMesh) return;
      const geometry = o.geometry.clone().applyMatrix4(o.matrixWorld);
      // Lambert, flat shaded: the kit is matte low-poly, and it is drawn many times. Exception: materials named
      // *smooth* (tree v2) keep the exported normals: their leaves carry the crown's custom normals so the canopy
      // lights as one soft shape; they are two-sided, and the back of a leaf keeps the same (outward) normal
      const smooth = /smooth/.test(o.material.name);
      // map: the birch bark texture (tree v2 autumn); its leaves sample a white corner of it
      const opts = { color: o.material.color, vertexColors: !!geometry.attributes.color, name: o.material.name, map: o.material.map || null };
      if (opts.map) opts.map.anisotropy = 4;   // bark dashes stay crisp on the slanted trunk
      // *alpha* (spruce v3 clumps): the painted strand texture is alpha-tested, so the clump edges are a fringe of
      // pointed strokes; no blending, so no sorting. three's shadow pass picks up map + alphaTest by itself, so the
      // shadows are feathery too
      if (/alpha/.test(o.material.name)) {
        opts.alphaTest = 0.5;
        // clamp: card UVs never wrap, so nothing from the far edge of the texture can filter in
        if (opts.map) { opts.map.wrapS = opts.map.wrapT = THREE.ClampToEdgeWrapping; opts.map.needsUpdate = true; }
      }
      const material = smooth && TOON ? new THREE.MeshToonMaterial({ ...opts, gradientMap: ramp || (ramp = toonRamp()) })
        : new THREE.MeshLambertMaterial({ ...opts, flatShading: !smooth });
      if (smooth) {
        const twoSided = o.material.side === THREE.DoubleSide;
        const backdark = /backdark/.test(o.material.name);
        const facet = /facet/.test(o.material.name);   // spruce v3: back faces keep the front normal; backdark shades them
        // the landmark oak (POC poc/oak): slower, heavier sway that grows toward the shelf edges (the trunk stays
        // still), and a per-instance fade (aFade, dithered) so core/art/fixed-trees.js can thin out just the shelf
        // between the camera and the golfer
        const oak = /^oak_/.test(o.material.name);
        if (twoSided) material.side = THREE.DoubleSide;
        const h = sceneH;
        if (oak) material.defines = { ...(material.defines || {}), OAK_TREE: 1 };
        material.onBeforeCompile = (sh) => {
          sh.uniforms.uWTime = treeWind.time; sh.uniforms.uWDir = treeWind.dir; sh.uniforms.uWStr = treeWind.strength;
          sh.uniforms.uWH = { value: h };
          // wind sway (visual only): bend grows with height (none at the base, most at the crown top and branch
          // tips), leans with the game wind, plus a per-instance phase and a small faster flutter
          sh.vertexShader = sh.vertexShader
            .replace('#include <common>', '#include <common>\nuniform float uWTime;\nuniform vec2 uWDir;\nuniform float uWStr;\nuniform float uWH;\n#ifdef OAK_TREE\nattribute float aFade;\nvarying float vFade;\n#endif')
            .replace('#include <begin_vertex>', `#include <begin_vertex>
  #ifdef OAK_TREE
  vFade = aFade;
  #endif
  #ifdef USE_INSTANCING
  vec3 wOrg = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  vec3 wLoc = transpose(mat3(instanceMatrix)) * vec3(uWDir.x, 0.0, uWDir.y);
  wLoc = dot(wLoc, wLoc) > 1e-8 ? normalize(wLoc) : vec3(0.0);
  #else
  vec3 wOrg = vec3(0.0); vec3 wLoc = vec3(uWDir.x, 0.0, uWDir.y);
  #endif
  float wPh = dot(wOrg.xz, vec2(0.37, 0.61));
  wPh += 6.2832 * fract(sin(dot(wOrg.xz, vec2(12.9898, 78.233))) * 43758.5453);   // + a per-tree offset (fixed by its seeded spot)
  float wH = clamp(transformed.y / uWH, 0.0, 1.2); float wK = wH * wH * clamp(uWH / 5.0, 0.3, 1.0);   // low bushes sway less
  float wT = uWTime;
  #ifdef OAK_TREE
  // big and heavy: about half the speed; the bend grows out along the limbs (shelf edges move most, the trunk and
  // the fork stay still) and a little more amplitude at the far tips; the leaf flutter is gentler
  wT *= 0.55;
  float wR = clamp(length(transformed.xz) / 7.0, 0.0, 1.0);
  wK = clamp((transformed.y - 3.5) / (uWH - 3.5), 0.0, 1.0) * (0.25 + 0.75 * wR) * 1.25;
  #endif
  float wGust = 0.55 + 0.45 * sin(wT * 0.9 + wPh * 0.5);
  float wSw = (0.5 + 0.5 * sin(wT * 1.4 + wPh)) * wGust + 0.25 * sin(wT * 2.3 + wPh * 1.7);
  vec3 wSide = vec3(-wLoc.z, 0.0, wLoc.x);
  transformed += (wLoc * wSw + wSide * 0.25 * sin(wT * 1.1 + wPh * 1.3)) * (uWStr * 0.22 * wK);
  #ifdef OAK_TREE
  wK *= 0.6;
  #endif
  transformed += vec3(sin(uWTime * 4.1 + position.x * 2.3 + wPh), 0.0, cos(uWTime * 3.7 + position.z * 2.1 + wPh)) * (uWStr * 0.025 * wK);`);
          // oak shelves fading out of the camera's way: an ordered 4x4 dither, no blending (leaves need no sorting)
          sh.fragmentShader = sh.fragmentShader
            .replace('#include <common>', '#include <common>\n#ifdef OAK_TREE\nvarying float vFade;\n#endif')
            .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
  #ifdef OAK_TREE
  if (vFade < 0.999) {
    vec2 bp = mod(floor(gl_FragCoord.xy), 4.0), b0 = mod(bp, 2.0), b1 = floor(bp / 2.0);
    float bayer = (4.0 * mod(2.0 * b0.x + 3.0 * b0.y, 4.0) + mod(2.0 * b1.x + 3.0 * b1.y, 4.0) + 0.5) / 16.0;
    if (bayer > vFade) discard;
  }
  #endif`);
          if (twoSided && !facet) sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n#ifdef DOUBLE_SIDED\n normal *= faceDirection;\n#endif');
          // *backdark* (spruce branches): the underside of each branch is darker than its top (same normal both
          // sides, so the tree still lights as one cone, but the layers separate)
          if (backdark) sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb *= gl_FrontFacing ? 1.0 : 0.55;');
        };
        material.customProgramCacheKey = () => `kit-smooth-${TOON ? 't' : 'l'}${twoSided ? 2 : 1}${backdark ? 'b' : ''}${facet ? 'f' : ''}${oak ? 'o' : ''}-${h.toFixed(2)}`;
      }
      out.push({ geometry, material });
    });
    return out;
  }));
  return partsCache.get(name);
}

// one InstancedMesh per primitive of a kit piece, for a list of matrices
export async function instanced(name, matrices, { shadows = true, colors = null } = {}) {
  const parts = await kitParts(name);
  const g = new THREE.Group();
  g.name = `kit-${name}`;
  for (const { geometry, material } of parts) {
    const im = new THREE.InstancedMesh(geometry, material, matrices.length);
    matrices.forEach((m, i) => im.setMatrixAt(i, m));
    im.instanceMatrix.needsUpdate = true;
    // per-instance tint: three multiplies instanceColor into the vertex colours (toon and Lambert alike)
    if (colors) colors.forEach((c, i) => im.setColorAt(i, c));
    im.computeBoundingSphere();
    // tree v2 pieces don't receive shadows: each leaf card shadowing the cards under it broke the soft canopy into
    // confetti, and on the spruce the shadow map buried the lit tier tops. Their shade is baked into the normals
    // and vertex colours instead (dark puff undersides, the shadow under each spruce tier). They still cast.
    im.castShadow = shadows; im.receiveShadow = !/smooth/.test(material.name);
    g.add(im);
  }
  return g;
}
