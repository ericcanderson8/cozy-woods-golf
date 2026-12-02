// Dev repro: the landing ring drawn over terrain in front of it (owner 2026-12-01). Usage: node playtest/dev-ringdepth.mjs <port> <outdir> [tag]
import { chromium } from 'playwright';
const port = process.argv[2] || 8080, out = process.argv[3] || '.', tag = process.argv[4] || 'x';
const VW = 1280, VH = 720;
const browser = await chromium.launch({ args: ['--use-angle=metal', '--ignore-gpu-blocklist', '--enable-gpu'] });
const page = await browser.newPage({ viewport: { width: VW, height: VH } });
await page.goto(`http://localhost:${port}/?island=golfer&hole=2`);
await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 60000 });
await page.waitForTimeout(1200);
const G = (fn, a) => page.evaluate(fn, a);
const prof = await G(() => { const g = window.game.golfer; const r = []; for (let x = 100; x <= 165; x += 5) r.push([x, +(g.heightAt(x, 0) ?? NaN).toFixed(2), g.surfaceAt(x, 0)]); return r; });
console.log(JSON.stringify(prof));
// put the ball and golfer below the bank, facing the raised green
const spot = await G(() => { const g = window.game.golfer; const x = 128, z = 0, h = g.heightAt(x, z); g.flow.place([x, h + 0.06, z]); Object.assign(g.golfer.position, { x: x - 1.2, y: h + 0.1, z }); return { x, h }; });
await page.waitForTimeout(800);
await page.mouse.click(VW / 2, VH / 3); await page.waitForTimeout(300);
await page.keyboard.press('e'); await page.waitForTimeout(600);
await page.keyboard.press('2'); await page.waitForTimeout(200);
console.log('state', await G(() => window.game.golfer.state), 'spot', JSON.stringify(spot));
for (const [i, pull] of (process.env.PULLS || "60,90,120").split(",").map(Number).entries()) {
  await page.mouse.move(VW / 2, VH * 0.2); await page.mouse.down();
  for (let k = 1; k <= 10; k++) { await page.mouse.move(VW / 2, VH * 0.2 + pull * k / 10); await page.waitForTimeout(12); }
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}/ring-${tag}-${i}.png` });
  console.log(pull, JSON.stringify(await G(() => window.game.golfer.preview && window.game.golfer.preview.landing)));
  await page.mouse.down({ button: 'right' }); await page.mouse.up({ button: 'right' }); await page.mouse.up(); await page.waitForTimeout(300);
}
await browser.close();
