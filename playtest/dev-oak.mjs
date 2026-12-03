// Dev check for the landmark oak POC (poc/oak), not QA's test: ?island=golfer&hole=2 on the real GPU.
//   tee view, fairway view, under the canopy, shelf fade (camera behind a shelf), shadow close-up, frame cost / draw
//   calls / triangles, and two real shots hit through the game's own clubs (a drive into the trunk, one into the
//   canopy) filmed from a pinned camera, plus the ball's tree hits.
// Usage: node playtest/dev-oak.mjs <port> <tag> [extra query]   -> playtest/shots/oak-<tag>-*.png + a JSON line
import { chromium } from 'playwright';
const port = process.argv[2] || 8770, tag = process.argv[3] || 'run', q = process.argv[4] || '';
const only = process.argv[5] || 'all';
const out = new URL('./shots/', import.meta.url).pathname;
const browser = await chromium.launch({ headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await page.goto(`http://localhost:${port}/?island=golfer&hole=2&wind=0${q}`);
await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 90000 });
await page.waitForFunction(() => window.game.art && window.game.art.holes.length && window.game.art.holes.every((h) => h.grass && h.scenery), null, { timeout: 90000 });
await page.waitForTimeout(2500);
await page.keyboard.press('h'); await page.waitForTimeout(400);
const shot = (name) => page.screenshot({ path: `${out}oak-${tag}-${name}.png` });
await shot('tee');
const cost = await page.evaluate(async () => {
  const { renderer, scene, camera } = window.game.app;
  const gl = renderer.getContext(), px = new Uint8Array(4);
  const fps = []; for (let i = 0; i < 6; i++) { await new Promise((r) => setTimeout(r, 400)); fps.push(Math.round(window.game.app.fps)); }
  for (let i = 0; i < 10; i++) { renderer.render(scene, camera); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); }
  const t0 = performance.now();
  for (let i = 0; i < 120; i++) { renderer.render(scene, camera); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); }
  const ms = (performance.now() - t0) / 120;
  renderer.info.autoReset = false; renderer.info.reset(); renderer.render(scene, camera);
  const info = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles }; renderer.info.autoReset = true;
  const h = window.game.art.holes[0];
  const oak = []; scene.traverse((o) => { if (o.isInstancedMesh && /^fixed-/.test(o.name)) oak.push([o.name, o.geometry.index ? o.geometry.index.count / 3 : o.geometry.attributes.position.count / 3]); });
  return { fps, msPerFrame: +ms.toFixed(2), ...info, scenery: h.scenery, oak, oakTris: oak.reduce((s, p) => s + p[1], 0) };
});
console.log(JSON.stringify({ tag, ...cost }));
await page.mouse.click(640, 360); await page.waitForTimeout(300);
// pinned camera (an onFrame hook after the game's camera code)
await page.evaluate(() => {
  const { camera, THREE } = window.game.app;
  window.game.pin = null;
  window.game.app.onFrame(() => { const p = window.game.pin; if (!p) return; camera.position.set(...p.eye); camera.lookAt(new THREE.Vector3(...p.look)); });
});
const pin = async (eye, look, name, wait = 900) => { await page.evaluate(([e, l]) => { window.game.pin = { eye: e, look: l }; }, [eye, look]); await page.waitForTimeout(wait); if (name) await shot(name); };
const g = (x, z) => page.evaluate(([x, z]) => window.game.golfer.heightAt(x, z), [x, z]);
const y0 = await g(60, 15);
if (only === 'all' || only === 'views') {
  await pin([30, y0 + 3.2, 2], [60, y0 + 6, 13], 'fairway');                  // from the fairway, 30 m back
  await pin([44, y0 + 1.7, 6], [60, y0 + 5.5, 15], 'approach');               // golfer eye height, 18 m away
  await pin([56.5, y0 + 1.6, 12.5], [62, y0 + 7.5, 17], 'under', 1200);       // under the canopy, looking up
  await pin([75, y0 + 3, 24], [60, y0 + 5, 14], 'back');                      // from behind
  await pin([60, y0 + 34, -8], [60, y0, 14], 'shadow', 1200);                 // high, looking down at its shadow
  await pin([52, y0 + 1.7, 9], [60, y0 + 1.2, 15], 'trunk');                  // the trunk and roots
  // the shelf fade: the camera sits up behind the low shelf, looking at a spot under the tree
  await pin([62, y0 + 7.5, 4.5], [58.5, y0 + 1.0, 14.5], 'fade', 1400);
  const fade = await page.evaluate(() => window.game.art.holes[0] && window.game.art.state ? null : null);
  console.log(JSON.stringify({ fadedShelves: await page.evaluate(() => { let n = 0; const sc = window.game.app.scene; sc.traverse((o) => { if (o.isInstancedMesh && /^fixed-oak_smooth_s/.test(o.name) && o.geometry.attributes.aFade.array[0] < 0.5) n++; }); return n; }) }));
  await pin([62, y0 + 7.5, 4.5], [58.5, y0 + 1.0, 14.5], null, 10);
  // sway frames
  await pin([40, y0 + 4, -4], [60, y0 + 6.5, 14], null, 600);
  for (let f = 0; f < 3; f++) { await page.waitForTimeout(700); await page.screenshot({ path: `${out}oak-${tag}-sway${f}.png`, clip: { x: 340, y: 60, width: 600, height: 480 } }); }
}
if (only === 'all' || only === 'near' || only === 'fade') {
  // real gameplay camera: the golfer stands near / under the oak, the game's own camera follows (shadows are drawn
  // round the golfer, so this is where the oak's shadow can be judged)
  const near = async (xz, look, name, pitch = 0.28, wait = 1500) => {
    await page.evaluate(([xz, look, pitch]) => {
      window.game.pin = null;
      const G = window.game.golfer, dx = look[0] - xz[0], dz = look[1] - xz[1];
      G.golfer.place(xz, Math.atan2(-dx, -dz));
      G.cam.yaw = Math.atan2(-dx, -dz); G.cam.pitch = pitch; if (G.cam.snap) G.cam.snap();
    }, [xz, look, pitch]);
    await page.waitForTimeout(wait); await shot(name);
    return page.evaluate(() => ({ faded: (() => { let n = 0; window.game.app.scene.traverse((o) => { if (o.isInstancedMesh && /^fixed-oak_smooth_s/.test(o.name) && o.geometry.attributes.aFade.array[0] < 0.5) n++; }); return n; })(), cam: window.game.golfer.camera() }));
  };
  if (only === 'fade') {
    // zoomed right out (14 m) with a high camera, golfer under the long low shelf facing the fairway: the camera
    // sits up in the canopy behind; only the shelves in the way fade (the trunk and other shelves stay)
    await page.evaluate(() => { window.game.golfer.cam.tuning.dist = 14; });
    console.log(JSON.stringify({ fadeA: await near([60, 7], [60, -10], 'fade-zoomed', 0.62, 2500) }));
    await page.evaluate(() => { window.game.golfer.cam.tuning.dist = 9; });
    console.log(JSON.stringify({ fadeB: await near([61, 9.5], [54, -6], 'fade-mid', 0.5, 2500) }));
    await page.evaluate(() => { window.game.golfer.cam.tuning.dist = 4; });
    console.log(JSON.stringify({ fadeC: await near([61, 9.5], [54, -6], 'fade-back', 0.5, 2500) }));
  } else {
  console.log(JSON.stringify({ near1: await near([47, 8], [60, 15], 'near-golfer') }));
  console.log(JSON.stringify({ near2: await near([57.5, 12.5], [62, 17], 'near-under', 0.1) }));
  console.log(JSON.stringify({ near3: await near([64.5, 9.5], [58, 15], 'near-shelf', 0.35) }));
  console.log(JSON.stringify({ near4: await near([60, 22], [60, 0], 'near-behind', 0.28) }));
  console.log(JSON.stringify({ near5: await near([52, 18], [70, 12], 'near-shadow', 0.55) }));
  }
}
if (only === 'all' || only === 'shadow') {
  // shadow check: the golfer stands by the oak (the shadow map follows the golfer), the camera looks at the shadow
  await page.evaluate(() => { const G = window.game.golfer; G.golfer.place([55, 9], 0); });
  await page.waitForTimeout(600);
  await pin([44, y0 + 26, 2], [64, y0, 22], 'shadow-high', 1500);
  await pin([50, y0 + 5, 14], [62, y0, 24], 'shadow-low', 1200);
  await pin([57, y0 + 2.2, 11], [62, y0 + 9, 18], 'shadow-self', 1200);
  console.log(JSON.stringify({ shadow: await page.evaluate(() => { const s = window.game.app.sun.shadow; return { map: [s.mapSize.x, s.mapSize.y], frustum: [s.camera.left, s.camera.right, s.camera.top, s.camera.bottom, s.camera.near, s.camera.far], bias: s.bias, normalBias: s.normalBias, target: window.game.app.sun.target.position.toArray().map((v) => +v.toFixed(1)) }; }) }));
}
if (only === 'all' || only === 'shots') {
  // real shots through the game's clubs (the island steps the flow each frame): film from a pinned camera
  const fire = async (from, aimDeg, power, club, name, eye, look, frames) => {
    await page.evaluate(([from, aimDeg, power, club]) => {
      const G = window.game.golfer, f = G.flow;
      const y = f.sim.heightAt(from[0], from[1]) + 0.05;
      f.place([from[0], y, from[1]]);
      const a = aimDeg * Math.PI / 180;
      G.clubs.clubs.shoot({ x: Math.cos(a), z: Math.sin(a) }, power, club, 0, null);
      window.game.track = []; window.game.trackOn = true;
      if (!window.game.trackHook) { window.game.trackHook = true; window.game.app.onFrame(() => { if (!window.game.trackOn) return; const b = window.game.golfer.flow.ball; window.game.track.push([b.position.x, b.position.y, b.position.z, b.atRest]); }); }
    }, [from, aimDeg, power, club]);
    await pin(eye, look, null, 10);
    for (let k = 0; k < frames.length; k++) { await page.waitForTimeout(frames[k]); await shot(`${name}-${k}`); }
    for (let i = 0; i < 80; i++) { if (await page.evaluate(() => window.game.golfer.flow.ball.atRest)) break; await page.waitForTimeout(100); }
    const r = await page.evaluate(() => { window.game.trackOn = false; const f = window.game.golfer.flow; return { rest: f.ball.position, hits: f.sim.treeHits, track: window.game.track.filter((_, i) => i % 6 === 0).map((p) => p.slice(0, 3).map((v) => +v.toFixed(2))) }; });
    console.log(JSON.stringify({ shot: name, ...r, track: r.track.slice(0, 60) }));
    await shot(`${name}-rest`);
  };
  // a low drive into the trunk from 30 m out on the fairway
  await fire([30, 6], 16.5, 0.32, 'driver', 'drive-trunk', [48, y0 + 2.2, 4], [60, y0 + 1.5, 15], [250, 250, 300, 400]);
  // a drive into the canopy from the tee
  await fire([0, 0], 12, 0.8, 'driver', 'drive-canopy', [48, y0 + 5.5, 0], [60, y0 + 7, 13], [1150, 200, 250, 350, 400, 500]);
  // a putt into the root flare
  await fire([56.6, 14.4], 3, 1.0, 'putter', 'putt-trunk', [55, y0 + 1.4, 11], [59.5, y0 + 0.2, 15], [300, 400]);
}
console.log(JSON.stringify({ errors: errs.slice(0, 6) }));
await browser.close();
