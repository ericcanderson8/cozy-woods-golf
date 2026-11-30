// Dev playtest for feature 07a (not QA's test): 9 tabs on ?island=party with real mouse clicks, screenshots prefixed dev-.
// Usage: node playtest/dev-party.mjs [port]
import { chromium } from 'playwright';
import fs from 'node:fs';
const port = process.argv[2] || 8801;
const URL0 = `http://localhost:${port}/?island=party`;
const out = new URL('./shots/', import.meta.url).pathname; fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const logs = [];
let fails = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) fails++; };
async function tab(label, url = URL0) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') logs.push(`[${label} ${m.type()}] ${m.text()}`); });
  page.on('pageerror', (e) => logs.push(`[${label} pageerror] ${e.message}`));
  await page.goto(url);
  await page.waitForFunction(() => window.game && window.game.ready && window.game.party && window.game.party.state.connected && window.game.party.state.colors.length, null, { timeout: 30000 });
  page.label = label;
  return page;
}
async function click(page, sel) {
  const el = await page.waitForSelector(sel, { timeout: 5000 });
  const b = await el.boundingBox();
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  await page.waitForTimeout(150);
}
async function typeInto(page, sel, text) {
  const el = await page.waitForSelector(sel); const b = await el.boundingBox();
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2, { clickCount: 3 });
  await page.keyboard.press('Backspace');
  await page.keyboard.type(text);
}
const st = (page) => page.evaluate(() => { const s = window.game.party.state; return { id: s.id, name: s.name, color: s.color, party: s.party, parties: s.parties, err: s.lastError, rtt: s.rttMs }; });
const until = (page, fn, arg, ms = 6000) => page.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
const shot = (page, n) => page.screenshot({ path: `${out}dev-party-${n}.png` });

// --- host creates a party
const A = await tab('A');
await shot(A, '01-empty');
await typeInto(A, '#pl-name', 'Ann'); await click(A, '#pl-rename');
await typeInto(A, '#pl-pname', 'Sunday golf'); await click(A, '#pl-create');
check(await until(A, () => window.game.party.state.party?.name === 'Sunday golf'), 'A created "Sunday golf"');
check((await st(A)).name === 'Ann', 'A is named Ann');

// --- B with the same name joins from the list
const B = await tab('B');
await typeInto(B, '#pl-name', 'Ann'); await click(B, '#pl-rename');
check(await until(B, () => document.querySelector('#pl-list .pl-join')), 'B sees the party in the list');
await shot(B, '02-list');
await click(B, '#pl-list .pl-join');
check(await until(B, () => window.game.party.state.party?.members.length === 2), 'B joined');
const sb = await st(B), sa = await st(A);
check(sb.name !== 'Ann' && sb.name.startsWith('Ann'), `duplicate name resolved: "${sb.name}"`);
check(sa.color !== sb.color, `different colours ${sa.color} / ${sb.color}`);
check(await until(A, () => window.game.party.state.party?.members.length === 2), 'A sees B live');

// --- 6 more join -> 8, 9th refused
const more = [];
for (let i = 0; i < 6; i++) {
  const P = await tab('P' + i);
  await until(P, () => document.querySelector('#pl-list .pl-join'));
  await click(P, '#pl-list .pl-join');
  await until(P, () => !!window.game.party.state.party);
  more.push(P);
}
check(await until(A, () => window.game.party.state.party?.members.length === 8), 'party has 8 players');
const colors = new Set((await st(A)).party.members.map((m) => m.color));
check(colors.size === 8, '8 distinct colours');
const N = await tab('Ninth');
await until(N, () => document.querySelector('#pl-list .pl-join'));
await click(N, '#pl-list .pl-join');
check(await until(N, () => /full/i.test(document.querySelector('#pl-err')?.textContent || '')), '9th player refused with a message');
check(!(await st(N)).party, '9th is not in the party');
await shot(N, '03-ninth-refused');

// --- ready + colour change live
await click(B, '#pl-ready');
check(await until(A, (id) => window.game.party.state.party.members.find((m) => m.id === id)?.ready, sb.id), 'B ready shows in A');
await click(B, '#pl-ready');
check(await until(A, (id) => !window.game.party.state.party.members.find((m) => m.id === id)?.ready, sb.id), 'B un-ready shows in A');
// colour: kick P5 first to free a colour, then B takes it
const p5 = await st(more[5]);
await click(A, `.pl-kick[data-id="${p5.id}"]`);
check(await until(more[5], () => !window.game.party.state.party && /removed/.test(document.querySelector('#pl-err')?.textContent || '')), 'kicked player is out and told');
check(await until(A, () => window.game.party.state.party.members.length === 7), 'A sees 7 after kick');
await click(B, `#pl-colors .sw[data-color="${p5.color}"]`);
check(await until(A, ([id, c]) => window.game.party.state.party.members.find((m) => m.id === id)?.color === c, [sb.id, p5.color]), 'B colour change shows in A');
await shot(A, '04-host-view');

// --- pings + fake lag
check(await until(A, () => window.game.party.state.party.members.every((m) => m.ping != null), null, 8000), 'every member has a ping');
console.log('pings before lag', (await st(A)).party.members.map((m) => m.ping).join(' '), 'B own', (await st(B)).rtt);
await typeInto(B, '#pl-lag', '200'); await typeInto(B, '#pl-jit', '20'); await click(B, '#pl-lagapply');
check(await until(B, () => window.game.party.state.rttMs >= 380, null, 15000), 'fake lag raises B ping');
await B.waitForTimeout(3000); console.log('B ping with 200±20 lag', (await st(B)).rtt, 'value', await B.evaluate(() => [window.game.party.state.fakeLag, window.game.party.state.fakeJitter]));
check(await until(A, (id) => (window.game.party.state.party.members.find((m) => m.id === id)?.ping || 0) >= 380, sb.id, 8000), 'A sees B\'s high ping');
const t0 = await B.evaluate(() => window.game.party.net.serverTime() - Date.now());
console.log('B server clock offset ms', Math.round(t0));
await shot(B, '05-lag');
await typeInto(B, '#pl-lag', '0'); await typeInto(B, '#pl-jit', '0'); await click(B, '#pl-lagapply');

// --- game channel relay
await more[0].evaluate(() => { window.__got = []; window.game.party.net.on('hi', (d, meta) => window.__got.push({ d, meta })); });
await A.evaluate(() => window.game.party.net.send('hi', { x: 1 }));
check(await until(more[0], () => window.__got.length === 1 && window.__got[0].d.x === 1 && window.__got[0].meta.st > 0), 'net.send / net.on relay works');

// --- refresh: drops out, then rejoins
const p1 = await st(more[1]);
await more[1].reload();
await more[1].waitForFunction(() => window.game?.party?.state.connected, null, { timeout: 30000 });
const back = await until(more[1], () => window.game.party.state.party?.name === 'Sunday golf', null, 8000);
if (!back) console.log('refresh debug', await more[1].evaluate(() => JSON.stringify({ err: window.game.party.state.lastError, id: window.game.party.state.id, ss: { ...sessionStorage } })), JSON.stringify((await st(A)).party.members.map((m) => [m.id, m.name])));
check(back, 'refreshed tab is back in the party');
const p1b = await st(more[1]);
check(p1b.id !== p1.id && p1b.name === p1.name, `same name after refresh (${p1b.name})`);
check(await until(A, (old) => !window.game.party.state.party.members.some((m) => m.id === old) && window.game.party.state.party.members.length === 7, p1.id), 'old connection dropped from list, rejoined');
// hard disconnect: close a tab
await more[2].context().close();
check(await until(A, () => window.game.party.state.party.members.length === 6), 'closed tab drops out');

// --- host leaves -> hand-over
await click(A, '#pl-leave');
check(await until(B, (id) => window.game.party.state.party?.hostId === id, sb.id), 'host role handed to B');
check(await until(A, () => !window.game.party.state.party && document.querySelector('#pl-list .pl-join')), 'A back at the list');
await shot(B, '06-new-host');

// --- everyone ready, B starts -> all go to the hole island
const inParty = [B, more[0], more[1], more[3], more[4]];
for (const P of inParty) await click(P, '#pl-ready');
check(await until(B, () => !document.querySelector('#pl-start').disabled), 'Start unlocks when all are ready');
await shot(B, '07-all-ready');
for (const P of inParty) await P.evaluate(() => { window.game.party.net.on('gameStart', (m) => { sessionStorage.setItem('__gs', JSON.stringify(m)); }); });
await click(B, '#pl-start');
for (const P of inParty) {
  const ok = await P.waitForURL(/island=hole/, { timeout: 10000, waitUntil: 'commit' }).then(() => true, () => false);
  const gs = ok ? await P.evaluate(() => JSON.parse(sessionStorage.getItem('golf.gameStart') || 'null')) : null;
  if (!gs) console.log(P.label, P.url(), ok, await P.evaluate(() => JSON.stringify({ ss: { ...sessionStorage }, err: window.game?.party?.state.lastError, html: document.getElementById('pl')?.innerText.slice(0, 300) })).catch((e) => String(e)));
  check(ok && gs && gs.players.length === 5, `${P.label} got gameStart (${gs && gs.players.length} players) and loaded the hole`);
}
await B.waitForFunction(() => window.game && window.game.ready, null, { timeout: 30000 }).catch(() => {});
await B.waitForTimeout(800);
await shot(B, '08-hole');

console.log(logs.length ? logs.join('\n') : 'no console errors');
console.log(fails ? `${fails} FAILED` : 'ALL OK');
await browser.close();
process.exit(fails ? 1 : 0);
