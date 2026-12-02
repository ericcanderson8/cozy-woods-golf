// Dev playtest for feature A3 (lobby stage): 1 tab, then 3, then 8 (bots fill), real mouse; screenshots dev-a3-*.png.
// Usage: node playtest/dev-lobbystage.mjs <port> [w h]
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const SHOTS = path.join(HERE, 'shots'); fs.mkdirSync(SHOTS, { recursive: true });
const port = process.argv[2] || 8701;
const W = +(process.argv[3] || 1600), H = +(process.argv[4] || 900);
const { chromium } = await import(path.join(HERE, 'node_modules/playwright/index.mjs'));
const { createBot } = await import(path.join(ROOT, 'features/07-multiplayer/tools/bot.mjs'));
const args = process.env.GOLF_SWIFT ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--use-angle=metal', '--ignore-gpu-blocklist', '--enable-gpu'];
const browser = await chromium.launch({ args });
const errs = [];
const tab = async (label, q = '', w = W, h = H) => {
  const ctx = await browser.newContext({ viewport: { width: w, height: h } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(`[${label}] ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error') errs.push(`[${label}] ${m.text()}`); });
  await p.goto(`http://localhost:${port}/${q}`);
  await p.waitForFunction(() => window.game && window.game.party && window.game.party.state.connected && window.game.party.state.colors.length, null, { timeout: 30000 });
  return p;
};
const click = async (p, sel) => { let b = null; for (let k = 0; k < 5 && !b; k++) { const e = await p.waitForSelector(sel, { state: 'visible', timeout: 5000 }); b = await e.boundingBox(); } await p.mouse.click(b.x + b.width / 2, b.y + b.height / 2); await p.waitForTimeout(150); };
const type = async (p, sel, text) => { await click(p, sel); await p.keyboard.press('Meta+A'); await p.keyboard.press('Backspace'); await p.keyboard.type(text); await p.keyboard.press('Enter'); await p.waitForTimeout(200); };
const shot = (p, n) => p.screenshot({ path: path.join(SHOTS, `dev-a3-${n}.png`) });
const overlaps = (p) => p.evaluate(() => {
  const els = [...document.querySelectorAll('#pl .tag, #pl .modeboard, #pl .locker, #pl .board, #pl .topbar, #pl .plus')].filter((e) => e.offsetParent !== null && getComputedStyle(e).visibility !== 'hidden');
  const r = els.map((e) => ({ n: (e.className + ' ' + (e.dataset.slot || '')).trim(), b: e.getBoundingClientRect() }));
  const out = []; const off = [];
  for (const a of r) { if (a.b.left < -1 || a.b.top < -1 || a.b.right > innerWidth + 1 || a.b.bottom > innerHeight + 1) off.push(a.n); }
  for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) { const a = r[i].b, b = r[j].b; if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top) out.push(`${r[i].n} x ${r[j].n}`); }
  return { overlaps: out, off, fps: Math.round(window.game.party.stage.fps), golfers: window.game.party.stage.golfers() };
});

const A = await tab('A', process.argv.includes('--dev') ? '?dev=1' : '');
await A.waitForTimeout(2500);
await shot(A, '1-solo');
console.log('solo', JSON.stringify(await overlaps(A)));
await type(A, '#pl-name', 'Golfer-687');
await click(A, '#pl-create');
await A.waitForFunction(() => window.game.party.state.party);
const pid = await A.evaluate(() => window.game.party.state.partyId);
const B = await tab('B'); await type(B, '#pl-name', 'Mia'); await click(B, '#pl-chars .ch[data-char="puddle"]'); await click(B, `.pl-join[data-id="${pid}"]`);
const C = await tab('C'); await type(C, '#pl-name', 'Sam'); await click(C, '#pl-chars .ch[data-char="brock"]'); await click(C, `.pl-join[data-id="${pid}"]`);
await click(B, '#pl-ready');
await A.waitForTimeout(2500);
await shot(A, '2-party3');
console.log('party3', JSON.stringify(await overlaps(A)));
// live change in B shows in A
await click(B, '#pl-chars .ch[data-char="pro"]');
await A.waitForTimeout(2000);
console.log('after B->pro, A sees', JSON.stringify((await A.evaluate(() => window.game.party.stage.golfers()))));
const partyId = await A.evaluate(() => window.game.party.state.partyId);
const NAMES = ['Fairway_Fernando', 'Wilhelmina Foxes', 'Theodora Quinnly', 'Maximilian Wardo', 'Ozzie'];
const bots = NAMES.map((n) => createBot({ url: `ws://localhost:${port}/ws`, name: n, root: ROOT, play: false }));
await Promise.all(bots.map((b) => b.ready));
for (const b of bots) await b.joinParty(partyId);
for (const [i, b] of bots.entries()) if (i % 2 === 0) b.setReady();
await click(C, '#pl-ready');
await A.waitForTimeout(3500);
await shot(A, '3-party8');
await shot(B, '3-party8-B');
console.log('party8', JSON.stringify(await overlaps(A)));
for (const [w, h] of [[1280, 720], [1920, 1080], [2560, 1440]]) {
  await A.setViewportSize({ width: w, height: h }); await A.waitForTimeout(1200);
  await shot(A, `4-party8-${w}`);
  console.log(`party8 ${w}x${h}`, JSON.stringify(await overlaps(A)));
}
await A.setViewportSize({ width: W, height: H });
// one bot leaves: pads/golfers go cleanly
bots[4].close(); await A.waitForTimeout(2500);
console.log('after a bot left', JSON.stringify((await A.evaluate(() => window.game.party.stage.golfers())).map((g) => g && g.key)));
for (const b of bots) b.setReady();
await A.waitForTimeout(800);
await click(A, '#pl-start');
await A.waitForTimeout(400);
await shot(A, '5-starting');
await A.waitForURL(/island=play/, { timeout: 20000 });
console.log('went to play; errors:', errs.length ? errs.slice(0, 8).join('\n') : 'none');
for (const b of bots) b.close();
await browser.close();
