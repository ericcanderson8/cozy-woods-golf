// Dev playtest for feature 07 (not QA's test). Two browser tabs + 2 Node bots: tab A creates a party in the lobby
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
await A.screenshot({ path: `${out}dev-mp-01-lobby.png` });
// fake lag 150 ms on tab A (set in the lobby's latency box, it carries over to the game page)
await A.fill('#pl-lag', '75'); await A.click('#pl-lagapply');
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
await A.screenshot({ path: `${out}dev-mp-02-tee-A.png` });
await B.screenshot({ path: `${out}dev-mp-03-tee-B.png` });

// tab A: capture the mouse, address, pull back, release
await A.mouse.click(640, 300); await A.waitForTimeout(400);
await A.keyboard.press('e'); await A.waitForTimeout(300);
a = await st(A); console.log('A addressing:', a.gs, 'can', a.can);
await A.mouse.move(640, 300); await A.mouse.down();
for (let i = 1; i <= 10; i++) { await A.mouse.move(640, 300 + i * 18); await A.waitForTimeout(16); }
await A.waitForTimeout(150);
await A.screenshot({ path: `${out}dev-mp-04-pull-A.png` });
const before = (await st(A)).my;
await A.mouse.up();
// how soon does the ball move on A's own screen (prediction) vs the server echo?
const t0 = Date.now();
await A.waitForFunction((y) => { const b = window.game.play.myBall(); return !b.atRest; }, before.y, { timeout: 5000, polling: 'raf' });
console.log('A ball moving locally after', Date.now() - t0, 'ms (swing downswing included)');
await A.waitForTimeout(700);
await A.screenshot({ path: `${out}dev-mp-05-flight-A.png` });
await B.screenshot({ path: `${out}dev-mp-06-flight-B.png` });
// wait until rest, then compare balls across tabs
await A.waitForFunction(() => { const g = window.game.play; return g.myBall().atRest && g.strokes === 1; }, null, { timeout: 30000 });
await A.waitForTimeout(1500);
a = await st(A); b = await st(B);
const ids = Object.keys(a.balls);
for (const id of ids) {
  const p = a.balls[id], q = b.balls[id];
  console.log('ball', id, 'A', p.x.toFixed(2), p.z.toFixed(2), 'B', q && q.x.toFixed(2), q && q.z.toFixed(2), 'diff', q ? Math.hypot(p.x - q.x, p.z - q.z).toFixed(3) : '-');
}
console.log('A corrections', a.corr, 'strokes', a.strokes, 'my events', JSON.stringify(await A.evaluate(() => window.game.play.S.log.filter((e) => e.id === window.game.play.me || e.type === 'myShot').map((e) => e.type + (e.cause ? ':' + e.cause : '')))));
await A.screenshot({ path: `${out}dev-mp-07-rest-A.png` });
// B holds Tab: scoreboard
await B.keyboard.down('Tab'); await B.waitForTimeout(300);
await B.screenshot({ path: `${out}dev-mp-08-board-B.png` });
await B.keyboard.up('Tab');
// disconnect B (close the tab): A sees "away"
await B.close();
await A.waitForTimeout(6000);
a = await st(A);
console.log('after B left: golfers on A', JSON.stringify(Object.values(a.golfers).map((g) => [g.name, g.away])));
await A.screenshot({ path: `${out}dev-mp-09-away-A.png` });
console.log(logs.slice(0, 20).join('\n'));
for (const b2 of bots) b2.close();
await browser.close();
