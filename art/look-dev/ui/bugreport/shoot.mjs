// Renders the bug-report mock-ups. Serve the repo root first:
//   python3 -m http.server 9451 --bind 127.0.0.1   then   node art/look-dev/ui/bugreport/shoot.mjs
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(HERE, '../../../../playtest/package.json'));
const { chromium } = require('playwright');
const BASE = (process.argv[2] || 'http://127.0.0.1:9451') + '/art/look-dev/ui/bugreport/';
const only = process.argv[3];
const browser = await chromium.launch({ args: ['--use-angle=metal', '--ignore-gpu-blocklist', '--enable-gpu'] });
const shots = [
  ['A-entry', 'entry'], ['menu', 'menu'], ['menu-lobby', 'menu-lobby'], ['menu-720', 'menu&ann=0', 1280, 720], ['A-note', 'A-note'], ['A-thanks', 'A-thanks'], ['A-error', 'A-error'],
  ['B-note', 'B-note'], ['B-thanks', 'B-thanks'], ['inbox', 'inbox'], ['A-note-720', 'A-note&ann=0', 1280, 720],
];
for (const [name, v, w = 1600, h = 900] of shots) {
  if (only && !name.startsWith(only)) continue;
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  page.on('console', (m) => m.type() === 'error' && console.log('  console:', m.text()));
  page.on('pageerror', (e) => console.log('  pageerror:', e.message));
  await page.goto(BASE + 'mock.html?v=' + v);
  await page.waitForFunction(() => window.ready);
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(HERE, name + '.png') });
  console.log('shot', name);
  await page.close();
}
if (!only || only === 'board') {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  await page.goto(BASE + 'board.html'); await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(HERE, 'board.png'), fullPage: true });
  console.log('shot board');
}
await browser.close();
