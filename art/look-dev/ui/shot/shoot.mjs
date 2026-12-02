// Renders the shot-mechanics mock-ups. Serve the repo root first:
//   python3 -m http.server 9452 --bind 127.0.0.1   then   node art/look-dev/ui/shot/shoot.mjs [base] [only]
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(HERE, '../../../../playtest/package.json'));
const { chromium } = require('playwright');
const BASE = (process.argv[2] || 'http://127.0.0.1:9452') + '/art/look-dev/ui/shot/';
const only = process.argv[3];
const browser = await chromium.launch({ args: ['--use-angle=metal', '--ignore-gpu-blocklist', '--enable-gpu'] });
const shots = [['A-aim', 'A-aim'], ['A-result', 'A-result'], ['B-aim', 'B-aim'], ['B-result', 'B-result'], ['C-aim', 'C-aim'], ['C-result', 'C-result'],
  ['putt', 'putt'], ['wind', 'wind'], ['B-aim-720', 'B-aim&ann=0', 1280, 720]];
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
