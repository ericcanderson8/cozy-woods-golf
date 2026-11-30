// Screenshots the UI mock-ups to PNG. Run: node art/look-dev/scripts/shoot-ui.mjs
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(HERE, '../../../playtest/package.json'));
const { chromium } = require('playwright');
const UI = path.join(HERE, '..', 'ui');
const pages = process.argv.slice(2).length ? process.argv.slice(2) : ['ui-1-trail-signs', 'ui-2-glass', 'ui-3-party'];
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
for (const p of pages) {
  await page.goto('file://' + path.join(UI, p + '.html'));
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(UI, p + '.png') });
  console.log('shot', p);
}
await browser.close();
