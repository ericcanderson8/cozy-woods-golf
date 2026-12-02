// Dev check (round 8 HUD bug): the distance-marker labels ("30 m", terrain-view.js) must draw over trees.
// Puts the camera so a tree stands between it and a marker label, then shots with the label's depthTest as it
// was (true: hidden behind the crown) and as fixed (false).  Usage: node playtest/dev-label-over-tree.mjs <port> [island]
import { chromium } from 'playwright';
const port = process.argv[2] || 8750, island = process.argv[3] || 'clubs';
const out = new URL('./shots/', import.meta.url).pathname;
const browser = await chromium.launch({ headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.goto(`http://localhost:${port}/?island=${island}&hole=2`);
await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 90000 });
await page.waitForTimeout(4000);
const info = await page.evaluate(() => {
  const { scene, camera, THREE } = window.game.app;
  const labels = [], trees = [];
  scene.traverse((o) => { if (o.isSprite && /m$/.test('') === false && o.parent?.name === 'terrain-island') labels.push(o); });
  const m = new THREE.Matrix4(), p = new THREE.Vector3();
  scene.traverse((o) => { if (o.isInstancedMesh && /^kit-tree/.test(o.parent?.name || '')) for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, m); p.setFromMatrixPosition(m); if (m.elements[0] !== 0) trees.push(p.clone()); } });
  if (window.game.art) for (const h of window.game.art.state.holes) if (h.scenery) h.scenery.update = () => {};
  let best = null;
  for (const l of labels) for (const t of trees) { const d = Math.hypot(l.position.x - t.x, l.position.z - t.z); if (d > 4 && d < 14 && (!best || d < best.d)) best = { l, t, d }; }
  if (!best) return { labels: labels.length, trees: trees.length };
  const L = best.l.position, T = best.t, dir = new THREE.Vector3(T.x - L.x, 0, T.z - L.z).normalize();
  const eye = new THREE.Vector3(T.x, L.y, T.z).addScaledVector(dir, 9); eye.y = L.y + 0.4;
  window.game.labelSprite = best.l;
  window.game.app.onFrame(() => { camera.position.copy(eye); camera.lookAt(L); });
  return { labels: labels.length, trees: trees.length, d: best.d };
});
console.log(JSON.stringify(info));
await page.waitForTimeout(800);
await page.evaluate(() => { const s = window.game.labelSprite; s.material.depthTest = true; s.renderOrder = 0; s.material.needsUpdate = true; });
await page.waitForTimeout(500);
await page.screenshot({ path: `${out}label-over-tree-before.png` });
await page.evaluate(() => { const s = window.game.labelSprite; s.material.depthTest = false; s.renderOrder = 20; s.material.needsUpdate = true; });
await page.waitForTimeout(500);
await page.screenshot({ path: `${out}label-over-tree-after.png` });
await browser.close();
