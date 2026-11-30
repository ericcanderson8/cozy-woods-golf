// Core app shell: renderer, scene, camera, lights, resize and the frame loop.
// Features plug in through these small hooks:
//   app.onFrame(fn)      fn(dt, now) every animation frame (dt in seconds, clamped)
//   app.scene / app.camera / app.renderer / app.canvas / app.hud (DOM overlay)
//   app.expose(name, obj) puts a debug/test handle on window.game[name]
import * as THREE from 'three';
import { art } from './art/registry.js';

export function createApp({ canvas, hud }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xc9d6df);

  const camera = new THREE.PerspectiveCamera(50, 1, 0.05, 400);
  camera.position.set(0, 4, 6);

  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8f94, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.8);
  sun.position.set(-12, 30, 14);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -22; sc.right = 22; sc.top = 22; sc.bottom = -22; sc.near = 1; sc.far = 80;
  sun.shadow.bias = -0.0005;
  scene.add(sun);

  const frameFns = [];
  const app = {
    THREE, renderer, scene, camera, canvas, hud, sun,
    onFrame(fn) { frameFns.push(fn); },
    expose(name, obj) { (window.game ||= {})[name] = obj; },
    fps: 0,
  };

  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
  resize();

  let last = performance.now();
  let fpsFrames = 0, fpsT = 0;
  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    fpsFrames++; fpsT += dt;
    if (fpsT >= 0.5) { app.fps = fpsFrames / fpsT; fpsFrames = 0; fpsT = 0; }
    for (const fn of frameFns) fn(dt, now);
    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }
  // feature A1: the Cozy Woods art layer, on unless ?art=0 (hole views hand it their holes via core/art/registry.js)
  art.on = new URLSearchParams(location.search).get('art') !== '0';
  if (art.on) app.artReady = import('./art/index.js').then((m) => m.enable(app));
  app.start = () => requestAnimationFrame((t) => { last = t; frame(t); });
  app.expose('app', app);
  return app;
}
