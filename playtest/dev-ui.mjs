// Dev playtest for feature A2 (trail-signs UI; not QA's test). Golfer island + lobby with 8 players (long names) +
// play page, at 1280x720 (and 1920x1080 with --big). Real mouse input; screenshots playtest/shots/dev-ui-*.png;
// prints the HUD boxes that overlap each other or the golfer's screen box.
// Usage: node playtest/dev-ui.mjs [port] [--big] [--fallback]   (--fallback hides Rockwell/Noteworthy to check the font fallbacks)
import path from 'node:path';
import { chromium } from 'playwright';
import { createBot } from '../features/07-multiplayer/tools/bot.mjs';
const port = process.argv.find((a) => /^\d+$/.test(a)) || 8601;
const big = process.argv.includes('--big'), fallback = process.argv.includes('--fallback');
const VW = big ? 1920 : 1280, VH = big ? 1080 : 720, tagS = `${big ? 'big-' : ''}${fallback ? 'fb-' : ''}`;
const ROOT = path.resolve(new URL('..', import.meta.url).pathname);
const out = new URL('./shots/', import.meta.url).pathname;
const args = process.env.GOLF_SWIFT ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'];
const browser = await chromium.launch({ args });
const logs = [];
async function tab(name, url) {
  const ctx = await browser.newContext({ viewport: { width: VW, height: VH } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => logs.push(`${name} [pageerror] ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') logs.push(`${name} [error] ${m.text()}`); });
  if (fallback) await page.addInitScript(() => { document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = ':root{--tr-sign:Georgia,serif !important;--tr-hand:cursive !important}'; document.head.appendChild(s); }); });
  await page.goto(`http://localhost:${port}/${url}`);
  return page;
}
const boxes = (page, golferFn) => page.evaluate((golferFn) => {
  const sel = ['.tr-hole', '.tr-stroke', '.tr-banner-wrap .tr-banner', '#mp-mini', '.tr-club', '.tr-power', '.tr-prompt', '.tr-help', '#gc-side', '.gf-surf', '.tr-pin .tr-plank'];
  const vis = (e) => { const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden') return false; let n = e; while (n) { if (n.style && n.style.opacity === '0') return false; n = n.parentElement; } return true; };
  const r = [];
  for (const s of sel) for (const e of document.querySelectorAll(s)) if (vis(e)) { const b = e.getBoundingClientRect(); if (b.width) r.push({ s, x0: b.left, y0: b.top, x1: b.right, y1: b.bottom }); }
  let g = null;
  if (golferFn === 'play') { const P = window.game.play; const gp = P.golfer.position; const a = P.screenOf({ x: gp.x, y: gp.y, z: gp.z }), b = P.screenOf({ x: gp.x, y: gp.y + 1.9, z: gp.z }); const h = a.y - b.y; g = { s: 'GOLFER', x0: a.x - h * 0.3, x1: a.x + h * 0.3, y0: b.y, y1: a.y }; }
  if (golferFn === 'golfer') { const G = window.game.golfer; const gp = G.pos; const a = G.golferScreen(); const v = window.game.golfer; g = null; }
  const off = r.filter((b) => b.x0 < -1 || b.y0 < -1 || b.x1 > innerWidth + 1 || b.y1 > innerHeight + 1).map((b) => b.s);
  const hits = [];
  const all = g ? [...r, g] : r;
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) { const a = all[i], b = all[j]; if (a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1 && !(a.s.includes('pin') || b.s.includes('pin'))) hits.push(`${a.s} x ${b.s}`); }
  return { n: r.length, hits, off, golfer: g && [Math.round(g.x0), Math.round(g.y0), Math.round(g.x1), Math.round(g.y1)] };
}, golferFn);

// ---- golfer island
const G = await tab('G', '?island=golfer&hole=2');
await G.waitForFunction(() => window.game && window.game.golfer && window.game.golfer.flow, null, { timeout: 60000 });
await G.waitForTimeout(2500);
await G.screenshot({ path: `${out}dev-ui-${tagS}01-golfer.png` });
console.log('golfer tee', JSON.stringify(await boxes(G, 'golfer')));
await G.mouse.click(VW / 2, VH / 2); await G.waitForTimeout(300);
// walk to the ball and address
for (let i = 0; i < 60 && !(await G.evaluate(() => window.game.golfer.canAddress())); i++) { await G.keyboard.down('w'); await G.waitForTimeout(100); }
await G.keyboard.up('w');
await G.keyboard.press('e'); await G.waitForTimeout(500);
await G.mouse.move(VW / 2, VH / 2); await G.mouse.down();
for (let i = 1; i <= 8; i++) { await G.mouse.move(VW / 2, VH / 2 + i * 15); await G.waitForTimeout(16); }
await G.waitForTimeout(300);
await G.screenshot({ path: `${out}dev-ui-${tagS}02-golfer-pull.png` });
console.log('golfer pull', JSON.stringify(await boxes(G, 'golfer')), await G.evaluate(() => document.getElementById('gf-label').textContent));
await G.mouse.up(); await G.waitForTimeout(400);
await G.keyboard.press('h'); await G.waitForTimeout(200);
await G.screenshot({ path: `${out}dev-ui-${tagS}03-golfer-help.png` });
console.log('golfer help open', JSON.stringify(await boxes(G, 'golfer')));
await G.evaluate(() => { window.game.golfer.flow.strokes; });
await G.context().close();

// ---- lobby: tab A + 7 bots with long names
const A = await tab('A', '?island=party');
await A.waitForFunction(() => window.game && window.game.ready && window.game.party.state.connected, null, { timeout: 60000 });
await A.screenshot({ path: `${out}dev-ui-${tagS}04-lobby-empty.png` });
await A.fill('#pl-name', 'Alexandra Bright'); await A.click('#pl-rename');
await A.fill('#pl-pname', 'Sunday Cozy Woods'); await A.click('#pl-create');
await A.waitForFunction(() => window.game.party.state.party);
const partyId = await A.evaluate(() => window.game.party.state.partyId);
const names = ['Maximilian Ward', 'Bartholomew Lee', 'Cy', 'Theodora Quinn', 'Jo', 'Christopher Abe', 'Wilhelmina Fox'];
const bots = names.map((n) => createBot({ url: `ws://localhost:${port}/ws`, name: n, root: ROOT }));
await Promise.all(bots.map((b) => b.ready));
for (const [i, b] of bots.entries()) { await b.joinParty(partyId); if (i % 2 === 0) b.setReady(); }
await A.waitForTimeout(800);
await A.click('#pl-chars .ch[data-char="puddle"]');
await A.hover('#pl-ready'); await A.waitForTimeout(200);
await A.click('#pl-ready'); await A.hover('#pl-ready'); await A.waitForTimeout(400);
await A.screenshot({ path: `${out}dev-ui-${tagS}05-lobby-8.png` });
for (const b of bots) b.setReady();
await A.waitForTimeout(600);
// a second viewer tab listing parties (the party board)
const L = await tab('L', '?island=party');
await L.waitForFunction(() => window.game && window.game.party && window.game.party.state.parties.length, null, { timeout: 30000 });
await L.screenshot({ path: `${out}dev-ui-${tagS}06-lobby-list.png` });
await L.context().close();
await A.click('#pl-start');
await A.waitForURL(/island=play/, { timeout: 15000 });
await A.waitForFunction(() => window.game && window.game.play && window.game.play.me && window.game.play.flow, null, { timeout: 60000 });
await A.waitForTimeout(3000);
await A.screenshot({ path: `${out}dev-ui-${tagS}07-play-tee.png` });
console.log('play tee', JSON.stringify(await boxes(A, 'play')));
await A.mouse.click(VW / 2, VH / 2); await A.waitForTimeout(400);
await A.keyboard.press('e'); await A.waitForTimeout(400);
await A.mouse.move(VW / 2, VH / 2); await A.mouse.down();
for (let i = 1; i <= 8; i++) { await A.mouse.move(VW / 2, VH / 2 + i * 16); await A.waitForTimeout(16); }
await A.waitForTimeout(300);
await A.screenshot({ path: `${out}dev-ui-${tagS}08-play-pull.png` });
console.log('play pull', JSON.stringify(await boxes(A, 'play')));
await A.mouse.up(); await A.waitForTimeout(1500);
await A.screenshot({ path: `${out}dev-ui-${tagS}09-play-flight.png` });
// the timer banner (dev only: fake a first-in so the banner shows) and the Tab board
await A.evaluate(() => { const S = window.game.play.S; window.__fakeTimer = setInterval(() => { S.timerEnd = window.game.play.net.serverTime() + 30000; }, 50); });
await A.waitForTimeout(3000);
await A.screenshot({ path: `${out}dev-ui-${tagS}10-play-timer.png` });
console.log('play timer', JSON.stringify(await boxes(A, 'play')), await A.evaluate(() => document.getElementById('mp-timer').textContent));
await A.keyboard.down('Tab'); await A.waitForTimeout(300);
await A.screenshot({ path: `${out}dev-ui-${tagS}11-play-tab.png` });
await A.keyboard.up('Tab');
// end-of-hole card and the final board (dev only: flip the phase locally for a look)
await A.evaluate(() => { clearInterval(window.__fakeTimer); const P = window.game.play; P.S.timerEnd = 0; const b = P.S.board; b.rows.forEach((r, i) => { r.holes[0] = { strokes: 2 + (i % 4), pts: 8 - i, place: i + 1, penalty: i === 7 }; r.total = 8 - i; }); window.__ph = 'scores'; Object.defineProperty(P.S, 'phase', { get: () => window.__ph, set() {}, configurable: true }); Object.defineProperty(P.S, 'board', { get: () => b, set() {}, configurable: true }); Object.defineProperty(P.S, 'phaseEnd', { get: () => P.net.serverTime() + 8000, set() {}, configurable: true }); });
await A.waitForTimeout(500);
await A.screenshot({ path: `${out}dev-ui-${tagS}12-play-endcard.png` });
await A.evaluate(() => { window.__ph = 'final'; });
await A.waitForTimeout(500);
await A.screenshot({ path: `${out}dev-ui-${tagS}13-play-final.png` });
console.log(logs.slice(0, 20).join('\n'));
for (const b of bots) b.close();
await browser.close();
