// Renders the v2 UI mock-ups: A/B/C (+ -help) PNGs, the split-flap demo video and an 8-frame strip.
// Needs any static server rooted at the worktree (the 8096 game server does not mount /art/):
//   python3 -m http.server 9440 --bind 127.0.0.1   then   node art/look-dev/ui/v2/shoot.mjs [http://127.0.0.1:9440]
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(HERE, '../../../../playtest/package.json'));
const { chromium } = require('playwright');
const BASE = (process.argv[2] || 'http://127.0.0.1:9440') + '/art/look-dev/ui/v2/';
const browser = await chromium.launch({ args: ['--use-angle=metal', '--ignore-gpu-blocklist', '--enable-gpu'] });

// 1. stills
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
for (const [name, q] of [['A', 'still&n=2'], ['A2', 'still'], ['B', 'still&n=1'], ['C', 'still&n=2']]) {
  for (const help of [false, true]) {
    await page.goto(BASE + name + '.html?' + q + (help ? '&help' : ''));
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(HERE, name + (help ? '-help' : '') + '.png') });
    console.log('shot', name, help ? 'help' : '');
  }
}

// 2. video: stroke 1 -> 2 -> 3 on all three displays
const vdir = path.join(HERE, '.video'); fs.rmSync(vdir, { recursive: true, force: true });
const ctx = await browser.newContext({ viewport: { width: 1200, height: 400 }, recordVideo: { dir: vdir, size: { width: 1200, height: 400 } } });
const vp = await ctx.newPage();
await vp.goto(BASE + 'splitflap.html?still&n=1');
await vp.waitForTimeout(1200);
await vp.evaluate(() => window.flaps.forEach((f) => f.set(2))); await vp.waitForTimeout(1500);
await vp.evaluate(() => window.flaps.forEach((f) => f.set(3))); await vp.waitForTimeout(1500);
const vid = vp.video(); await ctx.close();
fs.renameSync(await vid.path(), path.join(HERE, 'splitflap.webm')); fs.rmSync(vdir, { recursive: true, force: true });
console.log('video splitflap.webm');

// 3. strip: one flip (2 -> 3) frozen at 8 points with the Web Animations API
const sp = await browser.newPage({ viewport: { width: 1200, height: 400 } });
await sp.goto(BASE + 'splitflap.html?still&n=2');
await sp.evaluate(() => document.documentElement.style.setProperty('--sf-t', '1000ms'));
await sp.evaluate(() => window.flaps.forEach((f) => f.set(3)));
await sp.waitForTimeout(60);
const frames = [];
for (let k = 0; k < 8; k++) {
  const t = Math.round((k / 7) * 1999);
  await sp.evaluate((t) => document.getAnimations().forEach((a) => { a.pause(); a.currentTime = t; }), t);
  await sp.waitForTimeout(40);
  frames.push({ t, b64: (await sp.screenshot({ clip: { x: 40, y: 70, width: 1120, height: 200 } })).toString('base64') });
}
const sheet = await browser.newPage({ viewport: { width: 920, height: 400 } });
await sheet.setContent(`<body style="margin:0;background:#120d0a;color:#cdbb98;font:14px Rockwell,Georgia,serif;padding:20px">
  <div style="margin-bottom:8px;letter-spacing:2px">SPLIT-FLAP 2 → 3 · TOP HALF FALLS (0–50%), BOTTOM HALF LANDS (50–100%)</div>
  <div style="display:grid;grid-template-columns:840px;gap:4px">${frames.map((f, i) => `<div style="position:relative"><img src="data:image/png;base64,${f.b64}" style="width:840px;display:block">
  <span style="position:absolute;left:8px;top:6px">${i + 1} · ${Math.round(f.t / 20)}%</span></div>`).join('')}</div></body>`);
await sheet.screenshot({ path: path.join(HERE, 'splitflap-strip.png'), fullPage: true });
console.log('strip splitflap-strip.png');
await browser.close();
