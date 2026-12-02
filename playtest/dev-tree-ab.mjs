// Dev A/B (tree v2 POC): canopy close-ups of the nearest tree of a kind with debug toggles applied in-page.
// node playtest/dev-tree-ab.mjs <port> <tag> <kind> <query> <mode,mode,...>   modes: asis noshadowrecv nocolor
import { chromium } from 'playwright';
const [port = 8750, tag = 'ab', kind = 'tree_round', q = '', modes = 'asis'] = process.argv.slice(2);
const out = new URL('./shots/', import.meta.url).pathname;
const browser = await chromium.launch({ headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.goto(`http://localhost:${port}/?island=golfer&hole=2${q}`);
await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 90000 });
await page.waitForTimeout(2500);
await page.keyboard.press('h'); await page.waitForTimeout(300); await page.mouse.click(640, 360); await page.waitForTimeout(300);
await page.evaluate(([kind, DIST, LOOKY, EYE]) => {
  const { scene, camera, THREE } = window.game.app;
  // close shots: switch the camera-clearance hiding off (it would hide the tree we are looking at)
  if (DIST < 10) for (const h of window.game.art.state.holes) if (h.scenery) { const u = h.scenery.update; h.scenery.update = () => u({ position: new THREE.Vector3(0, 9999, 0), getWorldDirection: (v) => v.set(0, 0, 1) }); }
  let im = null; scene.traverse((o) => { if (o.isInstancedMesh && o.parent?.name === `kit-${kind}`) im = im || o; });
  const m = new THREE.Matrix4(), p = new THREE.Vector3(), cam = camera.position.clone();
  let best = null, bd = 1e9;
  for (let i = 0; i < im.count; i++) { im.getMatrixAt(i, m); p.setFromMatrixPosition(m); const d = p.distanceTo(cam); if (d < bd) { bd = d; best = p.clone(); } }
  // camera between the sun and the tree, turned 60 degrees off the sun line: the crown shows a lit side and a
  // shadow side
  const sun = window.game.app.sun, sd = sun.position.clone().sub(sun.target.position); sd.y = 0; sd.normalize();
  // candidates round the sun line (best first); keep the first whose ground is known (on the course) and low
  const sim = window.game.golfer?.flow?.sim || {};
  const gAt = (x, z) => { try { const h = sim.heightAt(x, z); return typeof h === 'number' && isFinite(h) ? h : null; } catch (e) { return null; } };
  let eye = null, info = null;
  for (const deg of [60, -60, 30, -30, 90, -90, 0, 120, -120, 150, -150, 180]) {
    const dir = sd.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), deg * Math.PI / 180);
    const e = best.clone().addScaledVector(dir, DIST), gy = gAt(e.x, e.z);
    if (gy === null || gy > best.y + 1.2) continue;
    e.y = Math.max(gy + EYE, best.y + 1.0); eye = e; info = { deg, gy, tree: best.y }; break;
  }
  if (!eye) { eye = best.clone().addScaledVector(new THREE.Vector3(cam.x - best.x, 0, cam.z - best.z).normalize(), 11).add(new THREE.Vector3(0, 2.2, 0)); info = 'fallback'; }
  window.game.dbgGround = info;
  // close shots: clear other kit pieces standing round the eye (after the clearance code has shown everything)
  if (DIST < 10) setTimeout(() => {
    const mm = new THREE.Matrix4(), pp = new THREE.Vector3(), zero = new THREE.Matrix4().makeScale(0, 0, 0);
    scene.traverse((o) => {
      if (!o.isInstancedMesh || !/^kit-/.test(o.parent?.name || '')) return;
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, mm); pp.setFromMatrixPosition(mm);
        if (Math.hypot(pp.x - eye.x, pp.z - eye.z) < 3.5 && pp.distanceTo(best) > 0.5) { o.setMatrixAt(i, zero); o.instanceMatrix.needsUpdate = true; }
      }
    });
  }, 300);
  window.game.pin = { eye, look: best.clone().add(new THREE.Vector3(0, LOOKY, 0)) };
  window.game.app.onFrame(() => { camera.position.copy(window.game.pin.eye); camera.lookAt(window.game.pin.look); });
}, [kind, +(process.env.DIST || 10.5), +(process.env.LOOKY || 3.4), +(process.env.EYE || 1.9)]);
console.log(JSON.stringify(await page.evaluate(() => window.game.dbgGround)));
for (const mode of modes.split(',')) {
  await page.evaluate((mode) => {
    window.game.app.scene.traverse((o) => {
      if (!o.isInstancedMesh || !/kit-tree/.test(o.parent?.name || '')) return;
      o.userData.rs ??= o.receiveShadow; o.receiveShadow = mode === 'noshadowrecv' ? false : o.userData.rs;
      if (o.material.userData.vc === undefined) o.material.userData.vc = o.material.vertexColors;
      const vc = mode === 'nocolor' ? false : o.material.userData.vc;
      if (o.material.vertexColors !== vc) { o.material.vertexColors = vc; o.material.needsUpdate = true; }
    });
  }, mode);
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${out}tree-ab-${tag}-${kind}-${mode}.png` });
}
await browser.close();
