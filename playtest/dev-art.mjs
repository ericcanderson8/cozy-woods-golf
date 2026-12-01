// Dev playtest for feature A1 (art pass; not QA's test). Real mouse + keyboard on ?island=golfer&hole=2 and
// ?island=hole. Screenshots prefixed dev-art-. Usage: node playtest/dev-art.mjs [port]
import { chromium } from 'playwright';
const port = process.argv[2] || 9101;
const out = new URL('./shots/', import.meta.url).pathname;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const logs = [];
page.on('console', (m) => { if (!/GPU stall|ReadPixels/.test(m.text())) logs.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
const snap = (n) => page.screenshot({ path: `${out}dev-art-${n}.png` });
const only = process.argv[3] || 'all';

async function open(q) {
  await page.goto(`http://localhost:${port}/?${q}`);
  await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 60000 });
  await page.waitForFunction(() => !window.game.art || window.game.art.holes.every((h) => h.grass), null, { timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(1500);
}

if (only === 'all' || only === 'golfer') {
  await open('island=golfer&hole=2');
  console.log('art', JSON.stringify(await page.evaluate(() => window.game.art && window.game.art.holes)));
  await page.mouse.click(640, 360); await page.waitForTimeout(500);
  await snap('01-tee');
  // walk forward a bit
  await page.keyboard.down('w'); await page.waitForTimeout(900); await snap('02-walk'); await page.keyboard.up('w');
  await page.keyboard.down('Shift'); await page.keyboard.down('w'); await page.waitForTimeout(900); await snap('03-run');
  await page.keyboard.up('w'); await page.keyboard.up('Shift');
  await page.evaluate(() => window.game.golfer.restart()); await page.waitForTimeout(600);
  // walk up to the ball and address it
  const st = () => page.evaluate(() => ({ s: window.game.golfer.state, can: window.game.golfer.canAddress(), club: window.game.golfer.club, fps: window.game.app.fps, grass: window.game.art && window.game.art.state.grassStats }));
  await page.keyboard.down('w'); for (let i = 0; i < 20 && !(await st()).can; i++) await page.waitForTimeout(100); await page.keyboard.up('w');
  await page.keyboard.press('e'); await page.waitForTimeout(500);
  console.log('addr', JSON.stringify(await st()));
  await snap('04-address');
  await page.mouse.move(640, 360); await page.mouse.down();
  for (let i = 1; i <= 10; i++) { await page.mouse.move(640, 360 + i * 20); await page.waitForTimeout(30); }
  await page.waitForTimeout(200);
  await snap('05-top');
  await page.mouse.up();
  for (let i = 0; i < 6; i++) { await page.waitForTimeout(70); await snap(`06-swing-${i}`); }
  await page.waitForTimeout(1500); await snap('07-after');
  console.log('impacts', JSON.stringify(await page.evaluate(() => { const c = window.game.golfer && document && window.game.app.scene.getObjectByName('golfer').userData.character; return c && c.impacts; })));
  console.log('state', JSON.stringify(await st()));
  // every character and club: posed at impact
  const checks = await page.evaluate(async () => {
    const { createCharacter, CHARACTER_IDS } = await import('/core/art/characters.js');
    const res = [];
    for (const id of CHARACTER_IDS) { const c = await createCharacter(id); for (const club of ['putter', 'chipper', 'driver']) res.push(c.impactCheck(club, { x: 3, y: 1.05, z: -2 }, 0.7)); }
    return res.map((r) => `${r.character}/${r.club}: ${(r.gap * 100).toFixed(2)} cm`);
  });
  console.log('impactCheck', checks.join(' | '));
  // cycle characters at address on the tee
  await page.evaluate(() => window.game.golfer.restart()); await page.waitForTimeout(400);
  for (let k = 0; k < 4; k++) {
    await page.keyboard.press('c'); await page.waitForTimeout(800);
    await snap(`08-char-${k}`);
  }
  console.log('fps', await page.evaluate(() => window.game.app.fps), JSON.stringify(await page.evaluate(() => window.game.art.state.grassStats)));
}
if (only === 'all' || only === 'hole') {
  await open('island=hole');
  await snap('10-hole');
  await page.keyboard.press('f'); await page.waitForTimeout(800); await snap('11-hole-f');
}
if (only === 'all' || only === 'off') {
  await open('island=golfer&hole=2&art=0');
  await snap('12-art-off');
}
console.log(logs.slice(0, 20).join('\n'));
await browser.close();
