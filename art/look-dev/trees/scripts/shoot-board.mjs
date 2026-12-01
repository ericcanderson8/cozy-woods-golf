// Full-page screenshot of ../board.html -> ../board.png. Run: node art/look-dev/trees/scripts/shoot-board.mjs
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(HERE, '../../../../playtest/package.json'));
const { chromium } = require('playwright');
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1900, height: 1000 } });
await page.goto('file://' + path.join(HERE, '..', 'board.html'));
await page.waitForLoadState('load');
await page.waitForTimeout(500);
await page.screenshot({ path: path.join(HERE, '..', 'board.png'), fullPage: true });
await browser.close();
console.log('shot board.png');
