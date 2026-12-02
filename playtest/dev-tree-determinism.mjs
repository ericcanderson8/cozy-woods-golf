// Dev check (round 7): is the tree layout the same on every load? Loads hole 2 twice in fresh pages and, for each,
// (1) hashes every tree instance's matrix + instanceColor, and (2) renders the scenery alone (terrain, grass,
// golfer hidden; wind frozen) from a fixed camera into a render target -> PNG. Prints both hashes + pixel diff.
// Usage: node playtest/dev-tree-determinism.mjs <port>  -> playtest/shots/tree-det-load{1,2}.png
import { chromium } from 'playwright';
import { writeFileSync } from 'fs';
import { createHash } from 'crypto';
const port = process.argv[2] || 8750;
const out = new URL('./shots/', import.meta.url).pathname;
const browser = await chromium.launch({ headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const runs = [];
for (let n = 1; n <= 2; n++) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto(`http://localhost:${port}/?island=golfer&hole=2`);
  await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 90000 });
  await page.waitForTimeout(2000);
  const r = await page.evaluate(async () => {
    const THREE = await import('three');
    const kit = await import('/core/art/kit.js');
    const { renderer, scene } = window.game.app;
    const data = [];
    const trees = [];
    scene.traverse((o) => { if (o.isInstancedMesh && /^kit-tree/.test(o.parent?.name || '')) trees.push(o); });
    trees.sort((a, b) => a.parent.name.localeCompare(b.parent.name));
    for (const im of trees) data.push(im.parent.name, im.count, Array.from(im.instanceMatrix.array).map((v) => v.toFixed(4)).join(','), im.instanceColor ? Array.from(im.instanceColor.array).map((v) => v.toFixed(4)).join(',') : '-');
    // scenery-only render: hide everything else, freeze the wind, show every tree (no camera clearance)
    const hidden = [];
    scene.traverse((o) => { if ((o.isMesh || o.isPoints || o.isSprite || o.isLine) && !/^kit-/.test(o.parent?.name || '') && o.visible) { o.visible = false; hidden.push(o); } });
    for (const h of window.game.art.state.holes) if (h.scenery) h.scenery.update({ position: new THREE.Vector3(0, 9999, 0), getWorldDirection: (v) => v.set(0, 0, 1) });
    kit.treeWind.time.value = 0; kit.treeWind.strength.value = 0.35; kit.treeWind.dir.value.set(0.6, 0.8);   // the game wind itself is random per load
    // the tee camera, pulled back and up so a whole side of the hole is in frame
    const cam = window.game.app.camera.clone(); const f = cam.getWorldDirection(new THREE.Vector3()); f.set(+f.x.toFixed(2), 0, +f.z.toFixed(2)).normalize();
    cam.position.addScaledVector(f, -14).y += 9; cam.lookAt(cam.position.clone().addScaledVector(f, 50).add(new THREE.Vector3(0, -12, 0)));
    cam.position.set(+cam.position.x.toFixed(1), +cam.position.y.toFixed(1), +cam.position.z.toFixed(1)); cam.updateMatrixWorld();
    // sun shadows off for this still: the shadow camera follows the golfer, whose idle pose differs per load
    const shadowOn = renderer.shadowMap.enabled; renderer.shadowMap.enabled = false;
    const W = 960, H = 540, rt = new THREE.WebGLRenderTarget(W, H);
    renderer.setRenderTarget(rt); renderer.render(scene, cam); renderer.setRenderTarget(null);
    const px = new Uint8Array(W * H * 4); renderer.readRenderTargetPixels(rt, 0, 0, W, H, px);
    hidden.forEach((o) => { o.visible = true; }); renderer.shadowMap.enabled = shadowOn;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const ctx = cv.getContext('2d'), img = ctx.createImageData(W, H);
    for (let y = 0; y < H; y++) img.data.set(px.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4);
    ctx.putImageData(img, 0, 0);
    return { data: data.join('|'), png: cv.toDataURL('image/png'), px: Array.from(px) };
  });
  writeFileSync(`${out}tree-det-load${n}.png`, Buffer.from(r.png.split(',')[1], 'base64'));
  runs.push({ hash: createHash('md5').update(r.data).digest('hex'), img: createHash('md5').update(Buffer.from(r.px)).digest('hex'), px: r.px });
  await page.close();
}
let diff = 0; for (let i = 0; i < runs[0].px.length; i++) if (runs[0].px[i] !== runs[1].px[i]) diff++;
console.log(JSON.stringify({ instanceHash: runs.map((r) => r.hash), imageHash: runs.map((r) => r.img), differingBytes: diff, same: runs[0].hash === runs[1].hash && diff === 0 }));
await browser.close();
