// Dev check for the tree v2 POC (not QA's test): screenshot ?island=golfer&hole=2 at 1280x720 and measure frame cost.
// Usage: node playtest/dev-tree-v2.mjs <port> <tag>   -> playtest/shots/tree-v2-<tag>-*.png + a JSON line of numbers
// Uses the real GPU (Metal ANGLE) so frame times mean something; app.fps is capped by vsync, so it also times
// 120 forced renders (gl.finish via a 1-pixel readPixels after each) = GPU+CPU cost per frame.
import { chromium } from 'playwright';
const port = process.argv[2] || 8750, tag = process.argv[3] || 'run', kind = process.argv[4] || 'tree_round', q = process.argv[5] || '';
const out = new URL('./shots/', import.meta.url).pathname;
const browser = await chromium.launch({ headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await page.goto(`http://localhost:${port}/?island=golfer&hole=2${q}`);
await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 90000 });
await page.waitForFunction(() => !window.game.art || window.game.art.holes.every((h) => h.grass), null, { timeout: 60000 }).catch(() => {});
await page.waitForTimeout(2500);
await page.keyboard.press('h'); await page.waitForTimeout(500);   // close the how-to-play card
await page.screenshot({ path: `${out}tree-v2-${tag}-tee.png` });
const res = await page.evaluate(async () => {
  const { renderer, scene, camera } = window.game.app;
  const gl = renderer.getContext(), px = new Uint8Array(4);
  const fpsS = [];
  for (let i = 0; i < 8; i++) { await new Promise((r) => setTimeout(r, 500)); fpsS.push(window.game.app.fps); }
  // forced renders, synced
  for (let i = 0; i < 10; i++) { renderer.render(scene, camera); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); }
  const t0 = performance.now();
  for (let i = 0; i < 120; i++) { renderer.render(scene, camera); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); }
  const ms = (performance.now() - t0) / 120;
  renderer.info.autoReset = false; renderer.info.reset(); renderer.render(scene, camera);
  const info = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles }; renderer.info.autoReset = true;
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  const trees = {}; scene.traverse((o) => { if (o.isInstancedMesh && /tree|bush/.test(o.parent?.name || '')) trees[o.parent.name] = o.count; });
  return { gpu: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : '?', fps: fpsS.map((f) => Math.round(f)), msPerFrame: +ms.toFixed(2), ...info, trees };
});
console.log(JSON.stringify({ tag, ...res, errors: errs.slice(0, 5) }));
await page.mouse.click(640, 360); await page.waitForTimeout(400);
// a closer look: pin the camera (an onFrame hook runs after the game's camera code) on the tree_round nearest the tee
await page.evaluate((kind) => {
  const { scene, camera, THREE } = window.game.app;
  let im = null; scene.traverse((o) => { if (o.isInstancedMesh && o.parent?.name === `kit-${kind}`) im = im || o; });
  const m = new THREE.Matrix4(), p = new THREE.Vector3(), cam = camera.position.clone();
  let best = null, bd = 1e9;
  for (let i = 0; i < im.count; i++) { im.getMatrixAt(i, m); p.setFromMatrixPosition(m); const d = p.distanceTo(cam); if (d < bd) { bd = d; best = p.clone(); } }
  const dir = new THREE.Vector3(cam.x - best.x, 0, cam.z - best.z).normalize();
  const eye = best.clone().addScaledVector(dir, 11).add(new THREE.Vector3(0, 2.2, 0)), look = best.clone().add(new THREE.Vector3(0, 3.2, 0));
  window.game.pin = { eye, look };
  window.game.app.onFrame(() => { camera.position.copy(window.game.pin.eye); camera.lookAt(window.game.pin.look); });
  // second pose: golfer eye height (1.6 m), 10 m away, side-on (closer and the camera-clearance code hides the tree)
  window.game.low = { eye: best.clone().addScaledVector(dir, 10).add(new THREE.Vector3(0, 1.6, 0)), look: best.clone().add(new THREE.Vector3(0, 2.4, 0)) };
}, kind);
// optional debug hook: EVAL="<js>" runs in the page (THREE, scene in scope) before the close shots
if (process.env.EVAL) await page.evaluate((src) => { const { scene, THREE } = window.game.app; new Function('scene', 'THREE', src)(scene, THREE); }, process.env.EVAL);
await page.waitForTimeout(1200);
await page.screenshot({ path: `${out}tree-v2-${tag}-close-${kind}.png` });
for (let f = 0; f < 3; f++) { await page.waitForTimeout(450); await page.screenshot({ path: `${out}tree-v2-${tag}-sway${f}-${kind}.png`, clip: { x: 340, y: 120, width: 600, height: 480 } }); }
await page.evaluate(() => { window.game.pin = window.game.low; }); await page.waitForTimeout(800);
await page.screenshot({ path: `${out}tree-v2-${tag}-low-${kind}.png` });
await browser.close();
