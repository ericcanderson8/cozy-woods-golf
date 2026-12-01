// Screenshots of the lobby mock-ups: A-1..3 at 1600x900, A-720 at 1280x720 (state 3), A-starting, A-1-720 and A-2-720 (720p fit check), and board.png.
//   python3 -m http.server 9450 --bind 127.0.0.1   (repo root)   then   node art/look-dev/ui/lobby/shoot.mjs [A|board] ...
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(HERE, '../../../../playtest/package.json'));
const { chromium } = require('playwright');
const BASE = 'http://127.0.0.1:9450/art/look-dev/ui/lobby/';
const want = process.argv.slice(2); const all = !want.length;
const browser = await chromium.launch({ args: ['--use-angle=metal', '--ignore-gpu-blocklist', '--enable-gpu'] });
const errors = [];
async function shot(file, url, w, h) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  page.on('pageerror', (e) => errors.push(file + ': ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(file + ': ' + m.text()); });
  await page.goto(BASE + url);
  await page.waitForFunction(() => document.body.dataset.ready === '1', null, { timeout: 30000 }).catch(() => errors.push(file + ': not ready'));
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(HERE, file) });
  await page.close(); console.log('shot', file);
}
for (const o of ['A']) {
  if (!all && !want.includes(o)) continue;
  for (const n of [1, 2, 3]) await shot(`${o}-${n}.png`, `${o}.html?state=${n}`, 1600, 900);
  await shot(`${o}-720.png`, `${o}.html?state=3`, 1280, 720);
  await shot(`${o}-starting.png`, `${o}.html?state=3&starting`, 1600, 900);
  for (const n of [1, 2]) await shot(`${o}-${n}-720.png`, `${o}.html?state=${n}`, 1280, 720);
}
if (all || want.includes('board')) {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  await page.goto(BASE + 'board.html'); await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(HERE, 'board.png'), fullPage: true }); console.log('shot board.png');
}
if (errors.length) console.log('ERRORS\n' + errors.join('\n'));
await browser.close();
