// QA test for feature 07a (party lobby). Owned by QA.
// Usage: node features/07a-party-lobby/test.mjs <port> [--skip-old]   (server must be running: node server.js --port <port>)
//   Part A: up to 10 headless Chromium tabs on ?island=party, driven ONLY by real mouse clicks and real keyboard typing.
//     The page state (window.game.party.state) and the DOM are only READ, never written. Every "live" check is made
//     in EVERY tab that should see it, from the panel the player sees (DOM), not just from the state object.
//   Part B: server-side fake lag: the test starts its own extra server with --lag/--jitter on a free port and checks it.
//   Part C: Linkbreak reuse: compares the adapted code with chained-game's server.js / public/js/net.js.
//   Part D: earlier features' tests: runs feature 03's QA test (which runs 02, which runs 01). --skip-old skips it.
//   Screenshots: playtest/shots/qa-party-*.png. Results: playtest/shots/qa-party-results.json. Exit 1 on any failure.
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const SHOTS = path.join(ROOT, 'playtest/shots');
const LINKBREAK = path.resolve(ROOT, '../../chained-game');
const port = process.argv[2] || 8802;
const SKIP_OLD = process.argv.includes('--skip-old');
const BASE = `http://localhost:${port}/?island=party&dev=1`; // A3: the latency test only shows with ?dev=1
fs.mkdirSync(SHOTS, { recursive: true });
const { chromium } = await import(path.join(ROOT, 'playtest/node_modules/playwright/index.mjs'));

// ---------------------------------------------------------------- reporting
const ITEMS = {
  parties: 'create, list, join and leave parties; up to 8 players; the 9th is refused',
  live: 'names, colours and ready states update live in every tab',
  host: 'host can kick and start; host leaving hands the host role to someone else',
  rejoin: 'disconnect and rejoin work',
  ping: 'ping per player is shown; the fake-lag option works',
  start: 'on Start every client receives gameStart and goes to the hole island',
  reuse: "reuses Linkbreak's party code (adapted), not a rewrite",
  old: "earlier features' tests still pass",
};
const results = {};
function check(key, ok, note) {
  const e = (results[key] ||= { pass: true, notes: [] });
  if (!ok) e.pass = false;
  e.notes.push(`${ok ? 'ok  ' : 'FAIL'} ${note}`);
  console.log(`${ok ? 'ok  ' : 'FAIL'} [${key}] ${note}`);
}
async function step(name, fn) {
  try { await fn(); } catch (err) { check(name, false, `step threw: ${String(err && err.stack || err).split('\n').slice(0, 3).join(' / ')}`); }
}

// ---------------------------------------------------------------- browser helpers (real input only)
const browser = await chromium.launch({ args: (process.env.GOLF_SWIFT ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--use-angle=metal', '--ignore-gpu-blocklist', '--enable-gpu']) });
const consoleErrors = [];
const tabs = [];
async function openTab(label, url = BASE) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  page.label = label;
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(`[${label}] ${m.text()}`); });
  page.on('pageerror', (e) => consoleErrors.push(`[${label} pageerror] ${e.message}`));
  await page.goto(url);
  await page.waitForFunction(() => window.game && window.game.party && window.game.party.state.connected && window.game.party.state.id && window.game.party.state.colors.length, null, { timeout: 30000 });
  tabs.push(page);
  return page;
}
/** The element's on-screen box. The lobby redraws every second (live pings), so a handle found a moment ago can be
 *  detached by the time it is measured (boundingBox() null under load, backlog #48/#50): look it up again until it
 *  has a box. */
async function boxOf(page, sel, timeout = 10000) {
  const t0 = Date.now();
  for (;;) {
    const el = await page.waitForSelector(sel, { timeout: Math.max(500, timeout - (Date.now() - t0)), state: 'visible' });
    const b = await el.boundingBox().catch(() => null);
    if (b && b.width > 0 && b.height > 0) return b;
    if (Date.now() - t0 > timeout) throw new Error(`${sel}: no on-screen box after ${timeout} ms`);
    await page.waitForTimeout(50);
  }
}
async function clickSel(page, sel, timeout = 10000) {
  const b = await boxOf(page, sel, timeout);
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  await page.waitForTimeout(120);
}
/** Click, then wait for its effect; if a redraw swallowed the click (it landed between the old and new panel), click
 *  once more. The check stays the same: the effect must happen. */
async function clickUntil(page, sel, effect, arg, ms = 8000) {
  await clickSel(page, sel);
  if (await until(page, effect, arg, ms)) return true;
  if (!(await page.$(sel))) return false;
  await clickSel(page, sel);
  return until(page, effect, arg, ms);
}
/** Click into a text field, select all with the keyboard, type, and press Enter. */
async function typeEnter(page, sel, text, enter = true) {
  const b = await boxOf(page, sel);
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A');
  await page.keyboard.press('Backspace');
  await page.keyboard.type(String(text), { delay: 15 });
  if (enter) await page.keyboard.press('Enter');
  await page.waitForTimeout(120);
}
const until = (page, fn, arg, ms = 15000) => page.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
const S = (page) => page.evaluate(() => { const s = window.game.party.state; return JSON.parse(JSON.stringify({ id: s.id, name: s.name, color: s.color, party: s.party, parties: s.parties, err: s.lastError, rtt: s.rttMs, fakeLag: s.fakeLag, fakeJitter: s.fakeJitter, serverLag: s.serverLag })); });
/** What the player sees in the member table: [{id, name, color, ready, ping, host, you}] */
const rows = (page) => page.evaluate(() => [...document.querySelectorAll('#pl-members tr')].map((tr) => ({
  id: tr.dataset.id,
  name: tr.querySelector('td:nth-child(2) b')?.textContent,
  color: getComputedStyle(tr.querySelector('.dot')).backgroundColor,
  ready: /^ready$/.test(tr.querySelector('.pl-ready')?.textContent.trim() || ''),
  ping: tr.querySelector('.pl-ping')?.textContent.trim(),
  host: /host/.test(tr.textContent),
  kick: !!tr.querySelector('.pl-kick'),
})));
const hexToRgb = (h) => { const n = parseInt(h.slice(1), 16); return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`; };
const snap = (page, n) => page.screenshot({ path: path.join(SHOTS, `qa-party-${n}.png`) });
/** wait until every tab's visible member table satisfies pred(rows) */
async function allSee(pages, pred, ms = 20000) { // polls, so a generous limit costs nothing when it passes
  const t0 = Date.now(); let last = [];
  while (Date.now() - t0 < ms) {
    last = await Promise.all(pages.map((p) => rows(p)));
    if (last.every((r, i) => pred(r, pages[i]))) return { ok: true, last };
    await new Promise((r) => setTimeout(r, 200));
  }
  return { ok: false, last };
}
const errText = (page) => page.evaluate(() => document.querySelector('#pl-err')?.textContent || '');

// ================================================================= PART A: the lobby, 9+ tabs, real input
let A, B, P = [], N, sa, sb;
await step('parties', async () => {
  // --- host creates a party: type a name with Enter, then the party name with Enter
  A = await openTab('A');
  await snap(A, '01-empty');
  check('parties', await until(A, () => /No parties yet/.test(document.getElementById('pl').innerText)), 'fresh tab shows "No parties yet" (empty list)');
  await typeEnter(A, '#pl-name', 'Ann');
  await until(A, () => window.game.party.state.name === 'Ann');
  await typeEnter(A, '#pl-pname', 'QA Sunday', false);
  await clickSel(A, '#pl-create');
  check('parties', await until(A, () => document.querySelector('#pl-partyname')?.textContent === 'QA Sunday'), 'A typed "QA Sunday" and clicked Create: the panel shows the party');
  sa = await S(A);
  check('parties', sa.party && sa.party.hostId === sa.id && sa.name === 'Ann', `A is host and named "${sa.name}"`);

  // --- B sees it in the list (with host + count) and joins with a click; same name "Ann"
  B = await openTab('B');
  await typeEnter(B, '#pl-name', 'Ann');
  const listed = await until(B, () => [...document.querySelectorAll('#pl-list tr')].some((tr) => /QA Sunday/.test(tr.textContent) && /host Ann/.test(tr.textContent) && /1\/8/.test(tr.textContent)));
  check('parties', listed, 'B sees "QA Sunday · host Ann · 1/8" in the party list');
  await snap(B, '02-list');
  await clickSel(B, '#pl-list .pl-join');
  check('parties', await until(B, () => window.game.party.state.party?.members.length === 2), 'B clicked Join and is in (2 members)');
  sb = await S(B);

  // --- 6 more join -> 8
  for (let i = 0; i < 6; i++) {
    const p = await openTab('P' + i);
    await until(p, () => document.querySelector('#pl-list .pl-join'));
    await clickSel(p, '#pl-list .pl-join');
    await until(p, () => !!window.game.party.state.party, null, 6000);
    P.push(p);
  }
  const eight = await allSee([A, B, ...P], (r) => r.length === 8);
  check('parties', eight.ok, `all 8 tabs show 8 rows in the member table (${eight.last.map((r) => r.length).join(',')})`);

  // --- the 9th sees "8/8 Full" and is refused with a message
  N = await openTab('Ninth');
  const fullShown = await until(N, () => [...document.querySelectorAll('#pl-list tr')].some((tr) => /8\/8/.test(tr.textContent) && /Full/.test(tr.textContent)));
  check('parties', fullShown, 'the 9th tab sees the party as "8/8 ... Full" in the list');
  await clickSel(N, '#pl-list .pl-join');
  const refused = await until(N, () => /full/i.test(document.querySelector('#pl-err')?.textContent || ''));
  check('parties', refused && !(await S(N)).party, `9th clicked Join and is refused: "${await errText(N)}"`);
  check('parties', (await S(A)).party.members.length === 8, 'party still has exactly 8 after the 9th tried');
  await snap(N, '03-ninth-refused');

  // --- leave: P0 clicks Leave -> back to list, others see 7, then 9th can join; then P0 rejoins? no: 8 again
  const p0id = (await S(P[0])).id;
  await clickSel(P[0], '#pl-leave');
  const backToList = await until(P[0], () => !window.game.party.state.party && !!document.querySelector('#pl-create'));
  const seven = await allSee([A, B, ...P.slice(1)], (r) => r.length === 7 && !r.some((x) => x.id === p0id));
  check('parties', backToList && seven.ok, `P0 clicked Leave: P0 back at the create/list screen; the other 7 tabs show 7 rows (${seven.last.map((r) => r.length).join(',')})`);
  check('parties', await until(N, () => [...document.querySelectorAll('#pl-list tr')].some((tr) => /7\/8/.test(tr.textContent) && /Join/.test(tr.textContent))), 'the 9th tab\'s list updates live to 7/8 with a Join button');
  await clickSel(N, '#pl-list .pl-join');
  check('parties', await until(N, () => window.game.party.state.party?.members.length === 8), 'after a slot frees up the 9th tab joins with a click (8 again)');
  // P0 now creates a second party: two parties show in the list for a fresh tab
  await typeEnter(P[0], '#pl-pname', 'Second', false);
  await clickSel(P[0], '#pl-create');
  const L = await openTab('Lister');
  check('parties', await until(L, () => document.querySelectorAll('#pl-list tr').length === 2 && /Parties \(2\)/.test(document.getElementById('pl').textContent)), 'a fresh tab lists both parties ("Parties (2)")');
  await snap(L, '04-two-parties');
  await clickSel(P[0], '#pl-leave');
  check('parties', await until(L, () => document.querySelectorAll('#pl-list tr').length === 1, null, 6000), 'the emptied party disappears from the list (no ghost parties)');
  await L.context().close(); tabs.splice(tabs.indexOf(L), 1);
});

// members now: A(host), B, P1..P5, N  (8)
let IN = [];
await step('live', async () => {
  IN = [A, B, ...P.slice(1), N];
  sb = await S(B);
  // duplicate name
  check('live', sb.name !== 'Ann' && /^Ann \d$/.test(sb.name), `two players typed "Ann": the second shows as "${sb.name}"`);
  const dup = await allSee(IN, (r) => r.filter((x) => x.name === 'Ann').length === 1 && r.some((x) => x.name === sb.name));
  check('live', dup.ok, `every tab shows one "Ann" and one "${sb.name}"`);
  // distinct colours, shown in every tab
  const cols = new Set(dup.last[0].map((x) => x.color));
  check('live', cols.size === 8, `8 members have 8 different colour dots (${[...cols].join(' ')})`);
  // rename while in the party (keyboard Enter), seen in all tabs
  await typeEnter(P[1], '#pl-name', 'Zed');
  const zid = (await S(P[1])).id;
  const ren = await allSee(IN, (r) => r.find((x) => x.id === zid)?.name === 'Zed');
  check('live', ren.ok, `P1 types "Zed" + Enter: all ${IN.length} tabs show "Zed"`);
  // rename to an existing name in the party
  await typeEnter(P[2], '#pl-name', 'zed');
  const z2 = (await S(P[2]));
  check('live', z2.name.toLowerCase() !== 'zed' && /^zed \d$/i.test(z2.name), `P2 renames to "zed" (taken, any case) -> "${z2.name}"`);
  // ready on / off in all tabs
  await clickSel(B, '#pl-ready');
  const r1 = await allSee(IN, (r) => r.find((x) => x.id === sb.id)?.ready === true);
  check('live', r1.ok, `B clicks "Ready up": all ${IN.length} tabs show B "ready"`);
  await clickSel(B, '#pl-ready');
  const r2 = await allSee(IN, (r) => r.find((x) => x.id === sb.id)?.ready === false);
  check('live', r2.ok, `B clicks again: all ${IN.length} tabs show B "not ready"`);
  // colour: a taken colour is disabled in the picker; kick nobody: 8 players use all 8 colours, so first make room
  const taken = await B.evaluate(() => [...document.querySelectorAll('#pl-colors .sw')].filter((b) => b.disabled).length);
  check('live', taken === 7, `with 8 players, B's picker greys out the 7 colours others use (${taken} disabled)`);
  // N leaves -> its colour frees; B clicks that swatch
  const nc = (await S(N)).color;
  await clickSel(N, '#pl-leave');
  IN = IN.filter((p) => p !== N);
  await until(B, (c) => !document.querySelector(`#pl-colors .sw[data-color="${c}"]`)?.disabled, nc);
  await clickSel(B, `#pl-colors .sw[data-color="${nc}"]`);
  const cc = await allSee(IN, (r) => r.find((x) => x.id === sb.id)?.color === hexToRgb(nc));
  check('live', cc.ok, `B clicks the freed colour ${nc}: all ${IN.length} tabs show B's dot in it`);
  // the 3D capsule follows too (read-only check of the figure material)
  const fig = await A.evaluate((id) => '#' + window.game.party.figures.get(id)?.mat.color.getHexString(), sb.id);
  check('live', fig.toLowerCase() === nc.toLowerCase(), `A's 3D capsule for B is ${fig} too`);
  await snap(A, '05-host-view');
});

await step('ping', async () => {
  // every row shows a ping in ms, in every tab
  const pr = await allSee(IN, (r) => r.every((x) => /^\d+ ms$/.test(x.ping)), 10000);
  check('ping', pr.ok, `every member row in all ${IN.length} tabs shows a ping, e.g. A's view: ${pr.last[0].map((x) => x.ping).join(', ')}`);
  check('ping', await until(A, () => /^\d+ ms$/.test(document.querySelector('#pl-myping')?.textContent || '')), `own ping in the status line: "${await A.evaluate(() => document.querySelector('#pl-myping')?.textContent)}"`);
  const base = (await S(B)).rtt;
  // fake lag via the panel: type 200 / 20 and press Enter
  await typeEnter(B, '#pl-lag', '200', false);
  await typeEnter(B, '#pl-jit', '20');
  check('ping', await until(B, () => /200 ms ± 20 ms/.test(document.getElementById('pl-lagstate')?.textContent || '')), 'B types 200 ± 20 in the latency test + Enter: panel says "This tab adds 200 ms ± 20 ms each way"');
  const up = await until(B, () => window.game.party.state.rttMs >= 400, null, 20000);
  await B.waitForTimeout(2000);
  const lagged = (await S(B)).rtt;
  check('ping', up && lagged >= 400 && lagged < 600, `B's ping rises from ${base} ms to ${lagged} ms (expected about 2 x 200 + jitter)`);
  const others = await allSee(IN.filter((p) => p !== B), (r) => parseInt(r.find((x) => x.id === sb.id)?.ping) >= 400, 10000);
  check('ping', others.ok, `the other tabs show B's row at ${others.last[0].find((x) => x.id === sb.id)?.ping}`);
  // other players unaffected
  const aPing = (await S(A)).rtt;
  check('ping', aPing != null && aPing < 100, `A (no lag) stays at ${aPing} ms`);
  // relay messages also delayed for B (game channel)
  await B.evaluate(() => { window.__qa = []; window.game.party.net.on('qa', (d, m) => window.__qa.push({ d, m, at: performance.now() })); });
  const tSend = await A.evaluate(() => { window.game.party.net.send('qa', { n: 7 }); return Date.now(); });
  check('ping', await until(B, () => window.__qa.length === 1 && window.__qa[0].d.n === 7 && window.__qa[0].m.st > 0, null, 5000), 'net.send("qa", {n:7}) from A arrives at B through net.on with sender + server time');
  const tGot = await B.evaluate(() => Date.now() - (performance.now() - window.__qa[0].at));
  check('ping', tGot - tSend >= 190, `with fake lag that message reached B ${Math.round(tGot - tSend)} ms after A sent it (>= 200 lag)`);
  const off = await B.evaluate(() => window.game.party.net.serverTime() - Date.now());
  check('ping', Math.abs(off) < 50, `net.serverTime() on B is within ${Math.round(Math.abs(off))} ms of the server clock (same machine)`);
  await snap(B, '06-lag');
  // turn it off
  await typeEnter(B, '#pl-lag', '0', false);
  await typeEnter(B, '#pl-jit', '0');
  const down = await until(B, () => window.game.party.state.rttMs != null && window.game.party.state.rttMs < 100, null, 20000);
  check('ping', down && /Off for this tab/.test(await B.evaluate(() => document.getElementById('pl-lagstate').textContent)), `B sets 0 ± 0: "Off for this tab", ping back to ${(await S(B)).rtt} ms`);
  // URL option
  const U = await openTab('URLlag', BASE + '&lag=120&jitter=0');
  const ul = await until(U, () => window.game.party.state.rttMs >= 230, null, 15000);
  check('ping', ul && /120 ms ± 0 ms/.test(await U.evaluate(() => document.getElementById('pl-lagstate').textContent)), `?lag=120 in the URL: panel says so, ping ${(await S(U)).rtt} ms`);
  await U.context().close(); tabs.splice(tabs.indexOf(U), 1);
});

await step('host', async () => {
  // only the host sees Kick buttons and Start
  const rb = await rows(B), ra = await rows(A);
  check('host', !rb.some((x) => x.kick) && ra.filter((x) => x.kick).length === ra.length - 1 && !(await B.$('#pl-start')) && !!(await A.$('#pl-start')),
    `only the host has Kick (on ${ra.filter((x) => x.kick).length} of ${ra.length} rows) and a Start button`);
  // kick P5
  const victim = P[5]; const vid = (await S(victim)).id;
  await clickSel(A, `.pl-kick[data-id="${vid}"]`);
  const told = await until(victim, () => !window.game.party.state.party && /removed/i.test(document.querySelector('#pl-err')?.textContent || ''));
  check('host', told, `host clicks Kick on P5: P5 is out and told "${await errText(victim)}"`);
  IN = IN.filter((p) => p !== victim);
  const k = await allSee(IN, (r) => r.length === IN.length && !r.some((x) => x.id === vid));
  check('host', k.ok, `the remaining ${IN.length} tabs no longer list P5`);
  await snap(victim, '07-kicked');
  // start is locked until everyone is ready
  check('host', await A.evaluate(() => document.querySelector('#pl-start').disabled), 'Start is disabled while not everyone is ready');
  // host leaves -> longest-standing member (B) becomes host, in every tab
  await clickUntil(A, '#pl-leave', () => !window.game.party.state.party);
  IN = IN.filter((p) => p !== A);
  const ho = await allSee(IN, (r) => r.find((x) => x.id === sb.id)?.host && r.filter((x) => x.host).length === 1);
  check('host', ho.ok, `host A clicks Leave: all ${IN.length} remaining tabs show B as the one host`);
  check('host', await until(B, () => !!document.querySelector('#pl-start') && document.querySelectorAll('.pl-kick').length > 0), 'B now has the Start and Kick buttons');
  check('host', await until(A, () => /QA Sunday/.test(document.querySelector('#pl-list')?.textContent || '')), 'A is back at the list and still sees the party');
  await snap(B, '08-new-host');
});

await step('rejoin', async () => {
  // refresh: drop out and come back on its own with the same name and colour
  const R = P[3]; const before = await S(R);
  await R.reload();
  await R.waitForFunction(() => window.game?.party?.state.connected, null, { timeout: 30000 });
  const back = await until(R, () => document.querySelector('#pl-partyname')?.textContent === 'QA Sunday', null, 10000);
  const after = await S(R);
  check('rejoin', back && after.name === before.name && after.color === before.color, `P3 refreshes: back in "QA Sunday" as "${after.name}" ${after.color} (was "${before.name}" ${before.color})`);
  const one = await allSee(IN, (r) => r.length === IN.length && !r.some((x) => x.id === before.id) && r.filter((x) => x.name === before.name).length === 1);
  check('rejoin', one.ok, `every tab shows P3 once (old connection gone, ${IN.length} members)`);
  // hard disconnect: close the tab
  const C = P[4]; const cid = (await S(C)).id, cname = (await S(C)).name;
  await C.context().close(); tabs.splice(tabs.indexOf(C), 1);
  IN = IN.filter((p) => p !== C);
  const gone = await allSee(IN, (r) => r.length === IN.length && !r.some((x) => x.id === cid));
  check('rejoin', gone.ok, `P4 closes its tab: all ${IN.length} remaining tabs drop it from the list`);
  // that player opens a new tab and rejoins from the list with the same name
  const C2 = await openTab('P4b');
  await typeEnter(C2, '#pl-name', cname);
  await until(C2, () => [...document.querySelectorAll('#pl-list .pl-join')].some((b) => b.textContent === 'Join'));
  await clickUntil(C2, '#pl-list .pl-join', () => !!window.game.party.state.party);
  IN.push(C2);
  const re = await allSee(IN, (r) => r.length === IN.length && r.some((x) => x.name === cname));
  check('rejoin', re.ok, `P4 opens a new tab and clicks Join: back in every tab as "${cname}"`);
  // lost network link (offline, no close frame): it must drop out on the server and come back when online
  const O = P[1]; const oid = (await S(O)).id;
  await O.context().setOffline(true);
  const others = IN.filter((p) => p !== O);
  const drop = await allSee(others, (r) => !r.some((x) => x.id === oid), 25000);
  check('rejoin', drop.ok, `P1 goes offline: the other tabs drop it (${drop.last[0]?.length} rows)`);
  await O.context().setOffline(false);
  const ob = await until(O, () => document.querySelector('#pl-partyname')?.textContent === 'QA Sunday', null, 20000);
  const obo = await allSee(others, (r) => r.some((x) => x.name === 'Zed'), 10000);
  check('rejoin', ob && obo.ok, `P1 back online: it reconnects and rejoins on its own as "Zed" in every tab`);
  await snap(O, '09-rejoined');
});

await step('start', async () => {
  const members = IN.slice();
  const ready = async (p) => { const id = (await S(p)).id; const me = (await rows(p)).find((x) => x.id === id); if (!me.ready) await clickSel(p, '#pl-ready'); };
  // owner rule (2026-11-30): the host does not need to ready up. Start stays locked until every OTHER member is ready.
  const others = members.filter((p) => p !== B);
  check('start', await until(B, () => document.querySelector('#pl-start')?.disabled === true), 'Start is locked while others are not ready');
  for (const p of others) await ready(p);
  check('start', await until(B, () => document.querySelector('#pl-start')?.disabled === false), 'Start unlocks when everyone else is ready, host not ready');
  await ready(B);
  const all = await allSee(members, (r) => r.every((x) => x.ready));
  check('start', all.ok, `all ${members.length} tabs show everyone ready`);
  await snap(B, '10-all-ready');
  // capture the raw gameStart message in each tab (listen only)
  for (const p of members) await p.evaluate(() => { window.game.party.net.on('gameStart', (m) => sessionStorage.setItem('__qa_gs', JSON.stringify(m))); });
  const ids = await Promise.all(members.map((p) => S(p).then((s) => s.id)));
  await clickSel(B, '#pl-start');
  let ok = 0;
  for (let i = 0; i < members.length; i++) {
    const p = members[i];
    const went = await p.waitForURL(/[?&]island=(play|hole)\b/, { timeout: 15000, waitUntil: 'commit' }).then(() => true, () => false);
    let gs = null, loaded = false;
    if (went) {
      loaded = await p.waitForFunction(() => window.game && window.game.ready && (window.game.play || window.game.hole), null, { timeout: 40000 }).then(() => true, () => false);
      gs = await p.evaluate(() => JSON.parse(sessionStorage.getItem('__qa_gs') || 'null')).catch(() => null);
    }
    const good = went && loaded && gs && gs.t === 'gameStart' && gs.players.length === members.length && gs.you === ids[i] && gs.players.every((x) => ids.includes(x.id) && x.name && x.color);
    if (good) ok++;
    check('start', good, `${p.label}: gameStart with ${gs && gs.players.length} players (you=${gs && gs.you}) and the hole island loaded (${p.url().replace(/^.*\?/, '?')})`);
  }
  check('start', ok === members.length, `${ok}/${members.length} clients reached the hole island`);
  await snap(B, '11-hole');
  // the party now shows as "playing" and refuses joins
  check('start', await until(A, () => /playing/.test(document.querySelector('#pl-list')?.textContent || '') || document.querySelectorAll('#pl-list tr').length === 0, null, 6000), 'A\'s list shows the started party as "playing" (or gone)');
});

await browser.close();
check('start', consoleErrors.length === 0, `no console errors in any tab (${consoleErrors.length}${consoleErrors.length ? ': ' + consoleErrors.slice(0, 4).join(' | ') : ''})`);

// ================================================================= PART B: server-side --lag / --jitter
await step('ping', async () => {
  const freePort = await new Promise((res) => { const s = net.createServer(); s.listen(0, () => { const p = s.address().port; s.close(() => res(p)); }); });
  const srv = spawn(process.execPath, [path.join(ROOT, 'server.js'), '--port', String(freePort), '--lag', '100', '--jitter', '10'], { stdio: 'ignore' });
  try {
    await new Promise((r) => setTimeout(r, 1200));
    const b2 = await chromium.launch({ args: (process.env.GOLF_SWIFT ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--use-angle=metal', '--ignore-gpu-blocklist', '--enable-gpu']) });
    const pg = await (await b2.newContext()).newPage();
    await pg.goto(`http://localhost:${freePort}/?island=party`);
    await pg.waitForFunction(() => window.game?.party?.state.connected && window.game.party.state.rttMs != null, null, { timeout: 30000 });
    await pg.waitForTimeout(4000);
    const r = await pg.evaluate(() => ({ rtt: window.game.party.state.rttMs, txt: document.getElementById('pl-lagstate').textContent }));
    check('ping', r.rtt >= 195 && r.rtt < 320 && /Server adds 100 ms ± 10 ms/.test(r.txt), `server started with --lag 100 --jitter 10: ping ${r.rtt} ms, panel says "${r.txt.trim()}"`);
    await b2.close();
  } finally { srv.kill('SIGTERM'); }
});

// ================================================================= PART C: Linkbreak reuse
await step('reuse', async () => {
  if (!fs.existsSync(path.join(LINKBREAK, 'server.js'))) { check('reuse', true, `skipped: ${LINKBREAK} is not on this machine any more (reuse was checked when 07a was approved)`); return; }
  const ours = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  const theirs = fs.readFileSync(path.join(LINKBREAK, 'server.js'), 'utf8');
  const oursNet = fs.readFileSync(path.join(ROOT, 'core/net.js'), 'utf8');
  const theirsNet = fs.readFileSync(path.join(LINKBREAK, 'public/js/net.js'), 'utf8');
  const marks = ['function partyView(p)', 'function pushParty(p, asker, rid)', 'function withRid(obj, rid)', 'function sweepParties()', 'function partyList() { sweepParties(); return [...parties.values()].map(partyView); }', 'function broadcastList()', "case 'list': c.browsing = true;", "const error = !p ? 'not_found' : p.state !== 'lobby' ? 'in_game' : 'full'", 'c.alive = false;'];
  const shared = marks.filter((m) => ours.includes(m) && (theirs.includes(m) || theirs.includes(m.replace("const error = ", "error: "))));
  const netMarks = ['const outbox = []', 'SILENCE_MS = 8000', 'samples.push(rtt); if (samples.length > 10) samples.shift();', 'for (const q of outbox.splice(0)) if (now - q.at < 5000)', "for (const w of waiters.splice(0)) w.fn({ error: 'not_connected' });", 'function sendQ(obj)'];
  const sharedNet = netMarks.filter((m) => oursNet.includes(m) && theirsNet.includes(m));
  // identical non-trivial lines between the two servers
  const lines = (s) => new Set(s.split('\n').map((l) => l.trim()).filter((l) => l.length > 25));
  const lt = lines(theirs), ln = lines(theirsNet);
  const same = [...lines(ours)].filter((l) => lt.has(l)).length, sameNet = [...lines(oursNet)].filter((l) => ln.has(l)).length;
  check('reuse', shared.length >= 7 && sharedNet.length >= 5, `server.js shares ${shared.length}/${marks.length} Linkbreak party structures (partyView/pushParty/withRid/sweepParties/broadcastList/heartbeat...), core/net.js shares ${sharedNet.length}/${netMarks.length} (outbox, silence timeout, ping median, request waiters); ${same} identical long lines with Linkbreak server.js, ${sameNet} with net.js`);
  check('reuse', /Adapted from Linkbreak/i.test(ours) && /adapted from Linkbreak/i.test(oursNet), 'both files say where they were adapted from');
});

// ================================================================= PART D: earlier features' tests
if (!SKIP_OLD) {
  console.log('\nPART D: feature 03 QA test (runs 02, which runs 01)');
  const t0 = Date.now();
  const run = spawnSync(process.execPath, [path.join(ROOT, 'features/03-hole-flow/test.mjs'), String(port)], { encoding: 'utf8', timeout: 2400000 });
  const out = (run.stdout || '') + (run.stderr || '');
  fs.writeFileSync(path.join(SHOTS, 'qa-party-old-tests.log'), out);
  const summaries = out.split('SUMMARY').slice(1).flatMap((s) => s.split('\n').filter((l) => /^(PASS|FAIL)\b/.test(l)));
  const fails = summaries.filter((l) => l.startsWith('FAIL'));
  const own = out.slice(out.lastIndexOf('SUMMARY')).split('\n').filter((l) => /^(PASS|FAIL)\b/.test(l));
  check('old', run.status === 0 && own.length >= 7 && !own.some((l) => l.startsWith('FAIL')),
    `feature 03 test.mjs (with 02 and 01 inside) exit ${run.status}, its items ${own.filter((l) => l.startsWith('PASS')).length}/${own.length} PASS in ${Math.round((Date.now() - t0) / 1000)} s${fails.length ? '; FAIL lines: ' + fails.join(' | ') : ''} (log playtest/shots/qa-party-old-tests.log)`);
} else check('old', false, 'skipped (--skip-old)');

// ---------------------------------------------------------------- summary
console.log('\nSUMMARY');
const outR = [];
for (const [k, item] of Object.entries(ITEMS)) {
  const e = results[k];
  const pass = !!(e && e.pass);
  outR.push({ key: k, item, pass, notes: e ? e.notes : ['not checked'] });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${item}`);
}
fs.writeFileSync(path.join(SHOTS, 'qa-party-results.json'), JSON.stringify(outR, null, 2));
process.exit(outR.every((o) => o.pass) ? 0 : 1);
