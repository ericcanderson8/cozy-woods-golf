// Dev probe (tree v2 POC): what normals/material reach the GPU for the kit trees in the live game.
import { chromium } from 'playwright';
const port = process.argv[2] || 8750, q = process.argv[3] || '';
const browser = await chromium.launch({ headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
await page.goto(`http://localhost:${port}/?island=golfer&hole=2${q}`);
await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 90000 });
await page.waitForTimeout(2000);
const r = await page.evaluate(() => {
  const { scene, renderer, THREE } = window.game.app;
  const out = {};
  scene.traverse((o) => {
    if (!o.isInstancedMesh || !/kit-tree/.test(o.parent?.name || '')) return;
    const g = o.geometry, n = g.attributes.normal, p = g.attributes.position, idx = g.index;
    const mat = o.material;
    // compare each triangle's vertex normals to its face normal and to the radial direction from the crown centre
    g.computeBoundingBox(); const bb = g.boundingBox;
    const c = new THREE.Vector3((bb.min.x + bb.max.x) / 2, bb.max.y * 0.72, (bb.min.z + bb.max.z) / 2);
    const a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3(), fn = new THREE.Vector3(), vn = new THREE.Vector3(), rad = new THREE.Vector3();
    let nt = 0, faceDot = 0, radDot = 0, flatish = 0, hi = 0;
    const tris = idx ? idx.count / 3 : p.count / 3;
    for (let t = 0; t < tris; t++) {
      const i0 = idx ? idx.getX(t * 3) : t * 3, i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1, i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
      a.fromBufferAttribute(p, i0); b.fromBufferAttribute(p, i1); d.fromBufferAttribute(p, i2);
      if (a.y < bb.max.y * 0.45) continue;   // crown only
      fn.subVectors(b, a).cross(d.clone().sub(a)).normalize();
      vn.fromBufferAttribute(n, i0).add(new THREE.Vector3().fromBufferAttribute(n, i1)).add(new THREE.Vector3().fromBufferAttribute(n, i2)).normalize();
      rad.copy(a).sub(c).normalize();
      const fd = Math.abs(fn.dot(vn)); faceDot += fd; radDot += vn.dot(rad); nt++;
      if (fd > 0.98) flatish++;
    }
    out[o.parent.name + '/' + mat.name] = { type: mat.type, flatShading: mat.flatShading, side: mat.side, receiveShadow: o.receiveShadow, castShadow: o.castShadow,
      hasNormal: !!n, indexed: !!idx, verts: p.count, crownTris: nt, meanAbsDotFace: +(faceDot / nt).toFixed(3), meanDotRadial: +(radDot / nt).toFixed(3), fracNormalEqualsFace: +(flatish / nt).toFixed(3),
      prog: (renderer.info.programs || []).length };
  });
  // shader defines actually compiled for the tree program
  const progs = (renderer.info.programs || []).filter((p) => /kit-smooth/.test(p.cacheKey)).map((p) => p.cacheKey.slice(0, 60));
  return { out, progs, shadowType: renderer.shadowMap.type };
});
console.log(JSON.stringify(r, null, 1));
await browser.close();
