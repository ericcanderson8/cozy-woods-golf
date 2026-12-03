// QA test for feature A4 (trees & vegetation pass, merged from poc/tree-v2 rounds 1-10).
// Usage: node features/A4-trees-vegetation/test.mjs <port> [--skip-old]   (server must be running)
//   Headless Chromium on the GPU. Page state is only read. Screenshot: playtest/shots/qa-a4-hole2.png
//   --skip-old: accepted for regress.mjs; this test never runs older features' tests.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const SHOTS = path.join(ROOT, 'playtest/shots'); fs.mkdirSync(SHOTS, { recursive: true });
const port = process.argv[2] || 8704;
const BASE = `http://localhost:${port}/`;
const { chromium } = await import(path.join(ROOT, 'playtest/node_modules/playwright/index.mjs'));

let failed = 0;
function check(key, ok, note) { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} [${key}] ${note}`); }
async function step(name, fn) { try { await fn(); } catch (err) { check(name, false, `step threw: ${String(err && err.stack || err).split('\n').slice(0, 3).join(' / ')}`); } }

const browser = await chromium.launch({ headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });

// one load of hole 2: tree meshes, their materials, a hash of every instance (matrix + tint), page errors
async function loadHole(query = '') {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));
  await page.goto(`${BASE}?island=golfer&hole=2${query}`);
  await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 90000 });
  await page.waitForTimeout(2500);
  const info = await page.evaluate(() => {
    const { scene } = window.game.app;
    const meshes = [];
    scene.traverse((o) => { if (o.isInstancedMesh && /^kit-(tree|bush)/.test(o.parent?.name || '')) meshes.push(o); });
    meshes.sort((a, b) => a.parent.name.localeCompare(b.parent.name));
    const parts = [], kinds = {}, yaws = new Set();
    let tinted = 0, alphaTested = 0, toon = 0, lambert = 0;
    for (const im of meshes) {
      const name = im.parent.name;
      kinds[name] = im.count;
      parts.push(name, im.count, Array.from(im.instanceMatrix.array).map((v) => v.toFixed(3)).join(','));
      if (im.instanceColor) { tinted++; parts.push(Array.from(im.instanceColor.array).map((v) => v.toFixed(3)).join(',')); }
      const mats = Array.isArray(im.material) ? im.material : [im.material];
      for (const m of mats) { if (m.alphaTest > 0) alphaTested++; if (m.isMeshToonMaterial) toon++; if (m.isMeshLambertMaterial) lambert++; }
      if (/tree/.test(name)) for (let i = 0; i < Math.min(im.count, 20); i++) { const e = im.instanceMatrix.array.slice(i * 16, i * 16 + 16); yaws.add(Math.atan2(e[8], e[0]).toFixed(1)); }
    }
    return { kinds, data: parts.join('|'), tinted, alphaTested, toon, lambert, meshes: meshes.length, yaws: yaws.size };
  });
  return { page, errors, info, hash: createHash('md5').update(info.data).digest('hex') };
}

let first = null;
await step('variants', async () => {
  first = await loadHole();
  const names = Object.keys(first.info.kinds);
  const families = ['tree_round', 'tree_autumn', 'tree_birch', 'tree_spruce'].filter((f) => names.some((n) => n.includes(f)));
  const treeMeshes = names.filter((n) => /tree/.test(n)).length;
  check('variants', families.length >= 3, `tree families on hole 2: ${families.join(', ')} (${treeMeshes} tree meshes, ${first.info.meshes} incl. bushes)`);
  check('variants', treeMeshes >= 8, `at least 8 tree variant meshes drawn (got ${treeMeshes})`);
  check('variants', names.some((n) => /bush/.test(n)), `leaf-card bushes present (${names.filter((n) => /bush/.test(n)).join(', ')})`);
  check('jitter', first.info.tinted >= first.info.meshes * 0.8, `per-instance tint on ${first.info.tinted}/${first.info.meshes} meshes`);
  check('jitter', first.info.yaws >= 6, `trees face many directions (${first.info.yaws} distinct yaw buckets in a sample)`);
  check('look', first.info.toon > 0, `toon foliage by default (${first.info.toon} toon materials)`);
  check('look', first.info.alphaTested > 0, `spruce strand cards alpha-tested (${first.info.alphaTested} materials)`);
  check('errors', first.errors.length === 0, `no page errors on hole 2${first.errors.length ? ': ' + first.errors.slice(0, 2).join(' / ') : ''}`);
  await first.page.screenshot({ path: path.join(SHOTS, 'qa-a4-hole2.png') });
});

await step('determinism', async () => {
  const second = await loadHole();
  check('determinism', !!first && second.hash === first.hash, `tree and bush layout identical on two loads (${first?.hash.slice(0, 8)} vs ${second.hash.slice(0, 8)})`);
  await second.page.close();
});

await step('soft', async () => {
  const soft = await loadHole('&toon=0');
  check('look', soft.info.toon === 0 && soft.info.lambert > 0, `&toon=0 switches foliage to the soft material (toon ${soft.info.toon}, lambert ${soft.info.lambert})`);
  check('errors', soft.errors.length === 0, `no page errors with &toon=0`);
  await soft.page.close();
});

await step('labels', async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto(`${BASE}?island=clubs&hole=2`);
  await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 90000 });
  await page.waitForTimeout(1500);
  const r = await page.evaluate(() => {
    const out = [];
    window.game.app.scene.traverse((o) => { if (o.isSprite && o.parent?.name === 'terrain-island') out.push({ depthTest: o.material.depthTest, order: o.renderOrder }); });
    return out;
  });
  const onTop = r.filter((s) => s.depthTest === false && s.order >= 20).length;
  check('labels', r.length > 0 && onTop === r.length, `distance labels draw over trees (${onTop}/${r.length} with depthTest off, renderOrder >= 20)`);
  await page.close();
});

if (first) await first.page.close();
await browser.close();
console.log(failed ? `\n${failed} check(s) failed` : '\nall A4 checks passed');
process.exit(failed ? 1 : 0);
