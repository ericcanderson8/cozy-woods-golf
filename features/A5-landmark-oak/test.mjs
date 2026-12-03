// QA test for feature A5 (landmark oak on hole 2, merged from poc/oak rounds 1-3).
// Usage: node features/A5-landmark-oak/test.mjs <port> [--skip-old]   (server must be running)
//   1. playtest/oak-determinism.mjs: shots into the oak are bit-identical between the server and the client replay,
//      a putt stops at the trunk, balls dropped over the tree all reach the ground, holes without trees are unchanged.
//   2. In the browser: the oak (trunk + 4 shelves) stands on ?island=golfer&hole=2 with no page errors.
//   --skip-old: accepted for regress.mjs; this test never runs older features' tests.
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const port = process.argv[2] || 8705;
const { chromium } = await import(path.join(ROOT, 'playtest/node_modules/playwright/index.mjs'));

let failed = 0;
const check = (key, ok, note) => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} [${key}] ${note}`); };

// 1. physics: the oak's own determinism and behaviour checks
const r = spawnSync(process.execPath, [path.join(ROOT, 'playtest/oak-determinism.mjs')], { cwd: ROOT, encoding: 'utf8', timeout: 15 * 60 * 1000 });
const lines = (r.stdout || '').split('\n');
const fails = lines.filter((l) => l.startsWith('FAIL'));
for (const l of fails) console.log('     ' + l);
check('physics', r.status === 0 && !fails.length, `oak-determinism.mjs: ${lines.filter((l) => l.startsWith('ok')).length} checks ok, ${fails.length} failed (exit ${r.status})`);

// 2. browser: the oak is drawn on hole 2
const browser = await chromium.launch({ headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));
  await page.goto(`http://localhost:${port}/?island=golfer&hole=2`);
  await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 90000 });
  await page.waitForFunction(() => !!window.game.app.scene.getObjectByName('art-fixed-trees'), null, { timeout: 60000 });
  const parts = await page.evaluate(() => { const n = []; window.game.app.scene.getObjectByName('art-fixed-trees').traverse((o) => { if (/^fixed-oak/.test(o.name)) n.push(o.name); }); return n; });
  check('look', parts.some((n) => /trunk/.test(n)) && parts.filter((n) => /_s\d/.test(n)).length >= 3, `oak drawn on hole 2: ${parts.join(', ')}`);
  check('errors', errors.length === 0, `no page errors${errors.length ? ': ' + errors.slice(0, 2).join(' / ') : ''}`);
} catch (e) {
  check('look', false, `browser step threw: ${String(e).split('\n')[0]}`);
}
await browser.close();
console.log(failed ? `\n${failed} check(s) failed` : '\nall A5 checks passed');
process.exit(failed ? 1 : 0);
