// Dev playtest for feature 12 (not QA's test), set up like dev-play.mjs. Two browser tabs + 2 Node bots: tab A creates a party in the lobby
// with real clicks, tab B and the bots join, tab A presses Start; then tab A shoots with real mouse input at
// ?lag=150 and we check prediction, that both tabs see the same balls, golfers and scoreboard.
// Screenshots prefixed dev-mp-. Usage: node playtest/dev-play.mjs [port]
import path from 'node:path';
import { chromium } from 'playwright';
import { createBot } from '../features/07-multiplayer/tools/bot.mjs';
const port = process.argv[2] || 9001;
const ROOT = path.resolve(new URL('..', import.meta.url).pathname);
const out = new URL('./shots/', import.meta.url).pathname;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const logs = [];
async function tab(name) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (!/GPU stall|ReadPixels/.test(m.text())) logs.push(`${name} [${m.type()}] ${m.text()}`); });
  page.on('pageerror', (e) => logs.push(`${name} [pageerror] ${e.message}`));
  await page.goto(`http://localhost:${port}/?island=party`);
  await page.waitForFunction(() => window.game && window.game.ready && window.game.party.state.connected, null, { timeout: 60000 });
  return page;
}
const A = await tab('A'), B = await tab('B');
await A.fill('#pl-name', 'Alice'); await A.click('#pl-rename');
await A.click('#pl-create');
await A.waitForFunction(() => window.game.party.state.party);
const partyId = await A.evaluate(() => window.game.party.state.partyId);
await B.fill('#pl-name', 'Bob'); await B.click('#pl-rename');
await B.waitForTimeout(300);
await B.click(`.pl-join[data-id="${partyId}"]`);
await B.waitForFunction(() => window.game.party.state.party);
await B.click('#pl-ready');
const bots = [createBot({ url: `ws://localhost:${port}/ws`, name: 'Bot 1', root: ROOT }), createBot({ url: `ws://localhost:${port}/ws`, name: 'Bot 2', root: ROOT })];
await Promise.all(bots.map((b) => b.ready));
for (const b of bots) { await b.joinParty(partyId); b.setReady(); }
await A.waitForTimeout(800);
await A.screenshot({ path: `${out}dev-wind-mp-01-lobby.png` });
// fake lag 150 ms on tab A (set in the lobby's latency box, it carries over to the game page)
await A.waitForTimeout(300);
await A.click('#pl-start');
for (const p of [A, B]) {
  await p.waitForURL(/island=play/, { timeout: 15000 });
  await p.waitForFunction(() => window.game && window.game.play && window.game.play.me && window.game.play.flow, null, { timeout: 60000 });
}
await A.waitForTimeout(1500);
const st = (p) => p.evaluate(() => { const g = window.game.play; return { me: g.me, phase: g.phase, hole: g.holeIndex, balls: g.balls(), golfers: g.golfers(), my: g.myBall(), strokes: g.strokes, can: g.canAddress(), gs: g.golfer.state, corr: g.S.corrections.length, lag: g.net.state.fakeLag, rtt: g.net.state.rttMs }; });
let a = await st(A), b = await st(B);
console.log('A', a.me, 'hole', a.hole, 'players', Object.keys(a.golfers).length, 'lag', a.lag, 'rtt', a.rtt, 'golfers seen', JSON.stringify(Object.values(a.golfers).map((g) => [g.name, g.color, g.visible])));
console.log('B', b.me, 'hole', b.hole, 'players', Object.keys(b.golfers).length);
await A.screenshot({ path: `${out}dev-wind-mp-02-tee-A.png` });
await B.screenshot({ path: `${out}dev-wind-mp-03-tee-B.png` });


// feature 12: both tabs show the same wind at the same time
const wnd = (p) => p.evaluate(() => { const g = window.game.play; return { st: g.windState, w: g.wind(), sign: g.windSign(), mini: (() => { const r = document.getElementById('mp-mini').getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; })() }; });
for (let i = 0; i < 3; i++) { const [wa, wb] = await Promise.all([wnd(A), wnd(B)]); console.log('wind A', wa.w.kmh.toFixed(2), wa.w.deg.toFixed(1), wa.w.shifting, 'B', wb.w.kmh.toFixed(2), wb.w.deg.toFixed(1), wb.w.shifting, 'same state', JSON.stringify(wa.st) === JSON.stringify(wb.st), 'sign', JSON.stringify(wa.sign.rect), 'mini', wa.mini.map(Math.round)); await A.waitForTimeout(2500); }
// tab A: real swing (feature 11: hold, pull back, push forward) with the driver
await A.mouse.click(640, 300); await A.waitForTimeout(400);
await A.keyboard.press('e'); await A.waitForTimeout(400);
await A.keyboard.press('3'); await A.waitForTimeout(200);
await A.mouse.move(640, 150); await A.mouse.down();
for (let i = 1; i <= 10; i++) { await A.mouse.move(640, 150 + i * 20); await A.waitForTimeout(14); }
await A.waitForTimeout(150);
for (let i = 1; i <= 8; i++) { await A.mouse.move(640, 350 - i * 17); await A.waitForTimeout(24); }
await A.waitForTimeout(60); await A.mouse.up();
await A.waitForTimeout(1200);
await A.screenshot({ path: `${out}dev-wind-mp-05-flight-A.png` });
await A.waitForFunction(() => { const g = window.game.play; return g.myBall().atRest && g.strokes === 1; }, null, { timeout: 30000 }).catch(() => console.log('no rest'));
await A.waitForTimeout(1500);
a = await st(A); b = await st(B);
for (const id of Object.keys(a.balls)) { const p = a.balls[id], q = b.balls[id]; console.log('ball', id, 'diff A/B', q ? Math.hypot(p.x - q.x, p.z - q.z).toFixed(3) : '-'); }
console.log('A corrections', JSON.stringify(await A.evaluate(() => window.game.play.S.corrections)));
console.log('A shot log', JSON.stringify(await A.evaluate(() => window.game.play.S.log.filter((e) => ['myShot', 'swingResult', 'windRelock'].includes(e.type) || (e.type === 'shot' && e.id === window.game.play.me)))));
await A.screenshot({ path: `${out}dev-wind-mp-07-rest-A.png` });
await A.keyboard.press('h'); await A.waitForTimeout(300); await A.screenshot({ path: `${out}dev-wind-mp-08-help-A.png` });
for (const b2 of bots) b2.close();
await browser.close();
console.log(logs.filter((l) => /error/i.test(l)).join('\n') || 'no errors');
