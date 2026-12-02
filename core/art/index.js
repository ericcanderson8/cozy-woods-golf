// The Cozy Woods art layer (feature A1). core/app.js turns it on unless the page has ?art=0.
// It only dresses: warm sky, sun and haze (STYLE-GUIDE.md section 4), and for every hole a hole view hands it
// (registry.art.dressHole): the colour map with curved edges, stripes, patches and fringe; the real cup and
// flag; wooden tee markers; water and rock colours; grass tufts on the rough; trees, bushes and rocks.
// The grey shapes stay in the scene for the physics' sake (they ARE the physics' shapes); nothing here is read
// by any physics code.
import * as THREE from 'three';
import { art } from './registry.js';
import { createSurfaceLook, bakeColourMap, terrainMaterial, PAL } from './terrain-look.js';
import { buildGrass } from './grass.js';
import { buildScenery } from './scenery.js';
import { loadKit, setTreeWind } from './kit.js';
import { detectQuality } from './quality.js';
import { GRASS } from './grass.js';

const SKY = { horizon: 0xffdda6, low: 0xf7c9a0, mid: 0x9cc6ec, zenith: 0x5e93d8 };
const SUN_DIR = (() => { // 27 degrees high, from behind-left of the usual tee view (holes play toward +x / -z)
  const el = 27 * Math.PI / 180, az = 215 * Math.PI / 180;
  return new THREE.Vector3(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)).normalize();
})();

function buildSky(lite) {
  const geo = new THREE.SphereGeometry(1, 32, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false, defines: { ART_LITE: lite ? 1 : 0 },
    uniforms: {
      cH: { value: new THREE.Color(SKY.horizon) }, cL: { value: new THREE.Color(SKY.low) },
      cM: { value: new THREE.Color(SKY.mid) }, cZ: { value: new THREE.Color(SKY.zenith) },
      sun: { value: SUN_DIR.clone() }, cloud: { value: new THREE.Color(0xfff1e2) }, under: { value: new THREE.Color(0xf2c6b4) },
    },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }',
    fragmentShader: `varying vec3 vDir; uniform vec3 cH, cL, cM, cZ, sun, cloud, under;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.0-2.0*f);
        return mix(mix(h(i), h(i+vec2(1,0)), u.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), u.x), u.y); }
      void main(){
        float y = vDir.y;
        vec3 c = y < 0.0 ? cH : y < 0.08 ? mix(cH, cL, y / 0.08) : y < 0.35 ? mix(cL, cM, (y - 0.08) / 0.27) : mix(cM, cZ, min(1.0, (y - 0.35) / 0.65));
        float s = max(0.0, dot(normalize(vDir), normalize(sun)));
        c += vec3(1.0, 0.85, 0.6) * (pow(s, 12.0) * 0.35 + pow(s, 400.0) * 0.8);
        // sparse low clouds, rosy undersides (not on software renderers: per-pixel noise is too dear there)
        if (ART_LITE == 0 && y > 0.02 && y < 0.4) {
          vec2 q = vDir.xz / (y + 0.12) * 1.6;
          float k = n(q) * 0.6 + n(q * 2.3) * 0.3 + n(q * 5.1) * 0.1;
          float a = smoothstep(0.62, 0.78, k) * smoothstep(0.02, 0.08, y) * (1.0 - smoothstep(0.25, 0.4, y));
          c = mix(c, mix(under, cloud, smoothstep(0.62, 0.8, k)), a * 0.85);
        }
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(geo, mat);
  sky.name = 'art-sky'; sky.frustumCulled = false; sky.renderOrder = -100;
  sky.scale.setScalar(100);
  return sky;
}

let appRef = null; // for compiling grass shaders at load
export function enable(app) {
  appRef = app;
  const { scene, sun, camera } = app;
  const quality = detectQuality(app.renderer);
  art.quality = quality;
  if (quality.lite) {
    GRASS.FAR = 26; GRASS.NEAR = 8; GRASS.DENSITY = 3;
    // grass band 2 (blade clumps) sparser and shorter-reaching; band 3 (ground speckle) starts nearer to match
    Object.assign(GRASS, { MID_IN0: 12, MID_IN1: 22, MID_NEAR: 35, MID_FAR: 60, MID_DENSITY: 0.5 });
    // software rendering is paid per pixel: draw at 0.6 resolution (the canvas is scaled up by the page)
    app.renderer.setPixelRatio(Math.min(app.renderer.getPixelRatio(), 0.6));
    app.renderer.setSize(window.innerWidth, window.innerHeight, false);
    sun.shadow.mapSize.set(1024, 1024);
    if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
  }
  scene.background = new THREE.Color(SKY.horizon);
  const sky = buildSky(quality.lite);
  if (quality.lite) {
    // software renderer: a screen-space gradient instead of the sky dome (a full-screen shader pass is dear there)
    const cv = document.createElement('canvas'); cv.width = 2; cv.height = 128;
    const g = cv.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 128);
    const hex = (c) => '#' + c.toString(16).padStart(6, '0');
    gr.addColorStop(0, hex(SKY.zenith)); gr.addColorStop(0.45, hex(SKY.mid)); gr.addColorStop(0.8, hex(SKY.low)); gr.addColorStop(1, hex(SKY.horizon));
    g.fillStyle = gr; g.fillRect(0, 0, 2, 128);
    const bg = new THREE.CanvasTexture(cv); bg.colorSpace = THREE.SRGBColorSpace;
    scene.background = bg; sky.visible = false;
  }
  scene.add(sky);
  scene.fog = new THREE.Fog(0xf3d6b4, 70, 520);
  sun.color.set(0xffe2bc); sun.intensity = 2.3;
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
  scene.traverse((o) => { if (o.isHemisphereLight) { o.color.set(0xb9cce0); o.groundColor.set(0x6f6a4a); o.intensity = 1.35; } });
  // keep the sun at the style guide's angle wherever an island moves it (islands move it to follow the player)
  scene.onBeforeRender = (renderer, sc, cam) => {
    sky.position.copy(cam.position);
    const tgt = sun.target.position;
    sun.position.copy(tgt).addScaledVector(SUN_DIR, 40);
    sun.shadow.camera.far = 120;
  };
  const holes = [];
  const state = { holes, grassStats: null, scenery: null, quality };
  const layer = {
    dressHole(group, hole, flow) { dress(group, hole, flow, holes).catch((e) => console.error('art: dressHole failed', e)); },
  };
  art.layer = layer;
  for (const q of art.queue.splice(0)) layer.dressHole(...q);
  // per frame: the grass of every dressed hole that is still in the scene
  const focus = new THREE.Vector3();
  const t0 = performance.now();
  app.onFrame(() => {
    // tree sway follows the game wind (feature 12) when an island exposes it; visual only
    const g = window.game || {};
    let ws = null;
    try { ws = (g.golfer && g.golfer.wind && g.golfer.wind()) || (g.play && g.play.wind && g.play.wind()) || null; } catch (e) { ws = null; }
    setTreeWind(ws, (performance.now() - t0) / 1000);
    for (const h of holes) {
      if (!h.grass || !h.group.parent) continue;
      // fade the grass around the camera's target (the golfer) so the near ring is full where you stand
      focus.copy(camera.position);
      h.grass.update(camera, focus);
      state.grassStats = h.grass.stats;
      if (h.scenery && h.scenery.update) h.scenery.update(camera);
    }
  });
  app.expose('art', { on: true, quality, state, sky, grass: GRASS, get holes() { return holes.map((h) => ({ name: h.hole.name, dressed: h.dressed, grass: h.grass && h.grass.stats, scenery: h.scenery && h.scenery.counts })); } });
  return layer;
}

async function dress(group, hole, flow, holes) {
  const t = hole.terrain;
  const entry = { group, hole, dressed: false, grass: null, scenery: null };
  holes.push(entry);
  const heightAt = (x, z) => flow.sim.heightAt(x, z);
  const look = createSurfaceLook(t);
  const cup = flow.cup;
  const CUP_CUT = 0.4; // m: the kit cup's turf ring covers this
  // ---- terrain colour map + cup hole
  const terrain = group.getObjectByName('terrain');
  if (terrain) {
    const tex = bakeColourMap(hole, look);
    if (art.quality && art.quality.lite) { tex.anisotropy = 1; tex.minFilter = THREE.LinearMipmapNearestFilter; } // software renderer: cheaper sampling
    // far grass (band 3) fades in as the blade clumps (band 2) thin out
    terrain.material = terrainMaterial(tex, cup ? [{ x: cup.x, z: cup.z, r: CUP_CUT }] : [], { farGrass: [GRASS.MID_NEAR - 15, GRASS.MID_FAR + 5] });
  }
  const hide = (name) => group.traverse((o) => { if (o.name === name) o.visible = false; });
  // ---- water, rocks / cliffs (box pieces), tee markers
  group.traverse((o) => {
    if (!o.isMesh || o === terrain) return;
    const m = o.material;
    if (m && m.transparent && m.color && m.color.getHex() === 0x3a7bd5) {
      o.material = new THREE.MeshPhongMaterial({ color: PAL.water, specular: 0x6f8f9a, shininess: 60, transparent: true, opacity: 0.82, flatShading: false });
      o.position.y += 0.0;
    } else if (o.children.some((c) => c.isLineSegments)) {
      for (const c of o.children) if (c.isLineSegments) c.visible = false;
      o.material = new THREE.MeshLambertMaterial({ color: PAL.rock, flatShading: true });
    } else if (o.name === 'tee-marker') {
      o.material = new THREE.MeshLambertMaterial({ color: 0x9a6a3c });
      o.scale.set(1, 1.4, 1);
    }
  });
  group.traverse((o) => { if (o.name === 'tee-box') o.material = new THREE.LineBasicMaterial({ color: 0xf4efe4, transparent: true, opacity: 0.6 }); });
  // ---- the real cup and flag (kit K12 / K13)
  if (cup) {
    const [cupG, flagG] = await Promise.all([loadKit('cup'), loadKit('flagstick')]);
    hide('cup'); hide('cup-rim'); hide('flagstick'); hide('flag');
    const hf = flow.sim.heightfield;
    const n = (hf && hf.normalAt && hf.normalAt(cup.x, cup.z)) || { x: 0, y: 1, z: 0 };
    const c = cupG.scene.clone(true);
    c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(n.x, n.y, n.z));
    c.position.set(cup.x, cup.y + 0.004, cup.z);
    c.traverse((o) => {
      if (!o.isMesh) return;
      o.material = o.material.clone();
      if (o.material.name === 'cw_green' || o.material.name === 'cw_green_dk') o.material.color.set(PAL.green[0]);
      o.receiveShadow = true;
    });
    c.name = 'art-cup';
    const f = flagG.scene.clone(true);
    f.position.set(cup.x, cup.y - 0.25, cup.z);
    f.rotation.y = Math.PI * 0.8;
    f.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.material = o.material.clone(); } });
    f.name = 'art-flag';
    group.add(c, f);
  }
  entry.dressed = true;
  // ---- grass and scenery (heavier: after the first frame)
  await new Promise((r) => setTimeout(r, 0));
  if (hole.tee && cup) {
    const sc = await buildScenery({ ...hole, cup: [cup.x, cup.z] }, look, heightAt, (x, z) => flow.sim.surfaceAt(x, z), { shadows: !art.quality?.lite });
    group.add(sc.group); entry.scenery = sc;
  }
  const grass = await buildGrass(hole, look, heightAt);
  group.add(grass.group); entry.grass = grass;
  // compile the grass shaders (both bands) and the terrain's now, not mid-swing when a band first comes into view
  if (appRef) { grass.precompile(appRef.renderer, appRef.camera, appRef.scene); grass.update(appRef.camera, appRef.camera.position); }
}
