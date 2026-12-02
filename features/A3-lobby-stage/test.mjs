// QA test for feature A3 (lobby stage: owner-approved mock-up A "Clubhouse lawn", no dev circle). Owned by QA.
// Usage: node features/A3-lobby-stage/test.mjs <port> [--skip-old]   (server must be running: node server.js --port <port>)
//   Headless Chromium on the GPU, driven ONLY by real mouse clicks and keyboard typing. Page state and DOM are only read
//   (the one exception: a beforeunload listener that records whether the stage was disposed when the page leaves).
//   Party members 4-8 are network bots (features/07-multiplayer/tools/bot.mjs) with 16-character names.
//   Screenshots: playtest/shots/qa-a3-*.png (plus qa-a3-cmp-*.png: ours next to the mock-up). Results: qa-a3-results.json.
//   --skip-old: accepted for the hand-off; this test never runs older features' tests (regress.mjs does that).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const SHOTS = path.join(ROOT, 'playtest/shots'); fs.mkdirSync(SHOTS, { recursive: true });
const MOCK = path.join(ROOT, 'art/look-dev/ui/lobby');
const port = process.argv[2] || 8702;
const BASE = `http://localhost:${port}/`;
const { chromium } = await import(path.join(ROOT, 'playtest/node_modules/playwright/index.mjs'));
const { createBot } = await import(path.join(ROOT, 'features/07-multiplayer/tools/bot.mjs'));

const ITEMS = {
  mockup: 'The lobby matches the mock-up at 1600x900 in all three states (A-1, A-2, A-3)',
  nodev: 'No dev circle; the lag controls only show with ?dev=1 and still work there',
  golfers: 'Real 3D golfers on pads; character/colour change live; another tab\'s change shows up',
  rows: 'Front row holds 4; players 5-8 on the back row; empty slots show the "+" placeholder',
  fit: 'Nothing overlaps or goes off-screen at 1280x720, 1920x1080, 2560x1440 with 8 players and long names',
  perf: '60 fps with 8 golfers; the stage is disposed when the game starts',
  looks: '(would a player notice) tags sit over their own golfer, golfers stand on their pads, no console errors',
};
const results = {};
function check(key, ok, note) {
  const e = (results[key] ||= { pass: true, notes: [] });
  if (!ok) e.pass = false;
  e.notes.push(`${ok ? 'ok  ' : 'FAIL'} ${note}`);
  console.log(`${ok ? 'ok  ' : 'FAIL'} [${key}] ${note}`);
}
const info = (key, note) => { (results[key] ||= { pass: true, notes: [] }).notes.push(`note ${note}`); console.log(`note [${key}] ${note}`); };
async function step(name, fn) { try { await fn(); } catch (err) { check(name, false, `step threw: ${String(err && err.stack || err).split('\n').slice(0, 3).join(' / ')}`); } }

// ---------------------------------------------------------------- browser helpers (real input only)
const browser = await chromium.launch({ args: process.env.GOLF_SWIFT ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--use-angle=metal', '--ignore-gpu-blocklist', '--enable-gpu'] });
const errors = [];
async function openTab(label, q = '', w = 1600, h = 900) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h } });
  const p = await ctx.newPage(); p.label = label;
  p.on('console', (m) => { if (m.type() === 'error' && !/GPU stall|ReadPixels/.test(m.text())) errors.push(`[${label}] ${m.text()}`); });
  p.on('pageerror', (e) => errors.push(`[${label} pageerror] ${e.message}`));
  await p.goto(BASE + q);
  await p.waitForFunction(() => window.game && window.game.party && window.game.party.state.connected && window.game.party.state.colors.length, null, { timeout: 30000 });
  return p;
}
async function click(p, sel) {
  let b = null; // the lobby re-renders on network events: re-find the element if it was replaced under us
  for (let k = 0; k < 6 && !b; k++) { const e = await p.waitForSelector(sel, { state: 'visible', timeout: 6000 }); b = await e.boundingBox(); if (!b) await p.waitForTimeout(100); }
  await p.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  await p.waitForTimeout(150);
}
async function typeIn(p, sel, text, enter = true) {
  await click(p, sel);
  await p.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A');
  await p.keyboard.press('Backspace');
  await p.keyboard.type(String(text), { delay: 10 });
  if (enter) await p.keyboard.press('Enter');
  await p.waitForTimeout(200);
}
const until = (p, fn, arg, ms = 8000) => p.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
const shot = async (p, n) => { const f = path.join(SHOTS, `qa-a3-${n}.png`); await p.screenshot({ path: f }); return f; };
const golfers = (p) => p.evaluate(() => window.game.party.stage.golfers());
const isVis = (p, sel) => p.evaluate((s) => { const e = document.querySelector(s); if (!e || e.offsetParent === null) return false; const cs = getComputedStyle(e); const b = e.getBoundingClientRect(); return cs.visibility !== 'hidden' && b.width > 0 && b.height > 0; }, sel);

// pixel helper: decode a PNG in a scratch page and return mean abs difference of two crops (0..255)
const scratch = await (await browser.newContext()).newPage();
async function cropDiff(bufA, bufB, r) {
  return scratch.evaluate(async ({ a, b, r }) => {
    const load = (s) => new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.src = 'data:image/png;base64,' + s; });
    const px = async (s) => { const i = await load(s); const c = document.createElement('canvas'); c.width = r.w; c.height = r.h; const g = c.getContext('2d'); g.drawImage(i, -r.x, -r.y); return g.getImageData(0, 0, r.w, r.h).data; };
    const A = await px(a), B = await px(b); let d = 0; for (let k = 0; k < A.length; k += 4) d += Math.abs(A[k] - B[k]) + Math.abs(A[k + 1] - B[k + 1]) + Math.abs(A[k + 2] - B[k + 2]);
    return d / (A.length / 4) / 3;
  }, { a: bufA.toString('base64'), b: bufB.toString('base64'), r });
}
// side-by-side comparison image: ours (left) and the mock-up (right)
async function compare(oursFile, mockName, out) {
  const p = await (await browser.newContext({ viewport: { width: 3220, height: 920 } })).newPage();
  const b64 = (f) => fs.readFileSync(f).toString('base64');
  await p.setContent(`<body style="margin:0;background:#222;display:flex;gap:20px"><img style="width:1600px" src="data:image/png;base64,${b64(oursFile)}"><img style="width:1600px" src="data:image/png;base64,${b64(path.join(MOCK, mockName))}"></body>`);
  await p.waitForTimeout(200); await p.screenshot({ path: path.join(SHOTS, `qa-a3-cmp-${out}.png`) }); await p.close();
}
// layout facts: where the main pieces are (fractions of the viewport), overlaps and off-screen pieces
const layout = (p) => p.evaluate(() => {
  const vis = (e) => e && e.offsetParent !== null && getComputedStyle(e).visibility !== 'hidden' && getComputedStyle(e).display !== 'none';
  const W = innerWidth, H = innerHeight;
  const box = (s) => { const e = document.querySelector(s); if (!vis(e)) return null; const b = e.getBoundingClientRect(); return { l: +(b.left / W).toFixed(3), t: +(b.top / H).toFixed(3), r: +(b.right / W).toFixed(3), b: +(b.bottom / H).toFixed(3) }; };
  const els = [...document.querySelectorAll('#pl .tag, #pl .modeboard, #pl .locker, #pl .board, #pl .topbar, #pl .plus, #pl .slip, #pl .devp, #pl .starting')].filter(vis);
  const r = els.map((e) => ({ n: (e.className.replace(/tr-plank|nails|top/g, '').trim() + (e.dataset.slot ? '#' + e.dataset.slot : '')), b: e.getBoundingClientRect(), e }));
  const overlaps = [], off = [];
  for (const a of r) if (a.b.left < -1 || a.b.top < -1 || a.b.right > W + 1 || a.b.bottom > H + 1) off.push(a.n);
  for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) {
    const a = r[i].b, b = r[j].b;
    if (a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1) overlaps.push(`${r[i].n} x ${r[j].n}`);
  }
  // text clipped inside the name planks or buttons
  const clipped = [...document.querySelectorAll('#pl .tag td, #pl button, #pl h2')].filter((e) => vis(e) && e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).overflow !== 'visible').map((e) => e.textContent.trim().slice(0, 30));
  return { box: { top: box('#pl .topbar'), mode: box('#pl .modeboard'), locker: box('#pl .locker'), board: box('#pl .board') }, overlaps, off, clipped, n: r.length };
});
// does each name plank sit over its own golfer? (centre-x distance to own head vs nearest other golfer's head, px)
const tagOwners = (p) => p.evaluate(() => {
  const A = window.game.party.stage.anchors;
  return [...document.querySelectorAll('#pl .tag')].map((t) => {
    const i = +t.dataset.slot, b = t.getBoundingClientRect(), cx = (b.left + b.right) / 2;
    const own = Math.abs(cx - A[i].head.x);
    let other = Infinity, otherSlot = -1;
    A.forEach((a, j) => { if (j !== i && a.visible && window.game.party.stage.golfers()[j]) { const d = Math.abs(cx - a.head.x); if (d < other) { other = d; otherSlot = j; } } });
    const over = b.left - 6 <= A[i].head.x && A[i].head.x <= b.right + 6; // plank spans its golfer's head
    const above = b.bottom <= A[i].head.y + 12;
    return { slot: i, name: t.querySelector('b').textContent, own: Math.round(own), other: Math.round(other), otherSlot, over, above };
  });
});

const NAMES = ['Fairway_Fernando', 'Wilhelmina Foxes', 'Theodora Quinnly', 'Maximilian Wardo', 'Bartholomew_Putt'];
let bots = [];
const hiddenWhileVisible = []; // planks hidden by the open party board although their golfer is in view (reported, not failed)
let A, B, C;

// ================================================================ 1. solo (A-1)
await step('mockup', async () => {
  A = await openTab('A');
  await until(A, () => window.game.party.stage.golfers()[0], null, 15000);
  await A.waitForTimeout(1500);
  const f = await shot(A, '1-solo'); await compare(f, 'A-1.png', '1');
  const L = await layout(A);
  const top = await A.evaluate(() => document.querySelector('#pl .topbar').innerText.replace(/\s+/g, ' '));
  const ok = /Cozy Woods Golf/.test(top) && /Parties \(\d+\)/.test(top) && (await isVis(A, '#pl-name')) && (await isVis(A, '#pl-rename')) && (await isVis(A, '#pl-myping'));
  check('mockup', ok, `solo top bar: "${top}"`);
  check('mockup', !!L.box.board && !!L.box.mode && !!L.box.locker && (await isVis(A, '#pl-create')) && (await isVis(A, '#pl-pname')),
    `solo: party board open by default ${JSON.stringify(L.box.board)}, CREATE board ${JSON.stringify(L.box.mode)}, locker ${JSON.stringify(L.box.locker)}`);
  const place = L.box.mode && L.box.mode.l < 0.1 && L.box.mode.b > 0.9 && L.box.locker && L.box.locker.r > 0.9 && L.box.locker.b > 0.9 && L.box.board && L.box.board.r > 0.9 && L.box.board.t < 0.3 && L.box.top.t < 0.02 && L.box.top.r - L.box.top.l > 0.95;
  check('mockup', place, `solo layout like A-1: CREATE bottom-left, locker bottom-right, party board top-right, top bar full width`);
  const bg = await A.evaluate(async () => { const s = getComputedStyle(document.getElementById('a3-bg')).backgroundImage; const u = (s.match(/url\("?(.*?)"?\)/) || [])[1]; const r = u ? await fetch(u) : null; return { s: s.slice(0, 80), status: r && r.status }; });
  check('mockup', bg.status === 200 && /lobby-bg/.test(bg.s), `background still of hole 1: ${JSON.stringify(bg)}`);
  const plus = await A.evaluate(() => [...document.querySelectorAll('#pl .plus')].map((e) => e.dataset.slot + ':' + e.innerText.replace(/\s+/g, ' ')));
  check('rows', plus.length === 3, `solo: 3 empty front slots with a "+": ${JSON.stringify(plus)}`);
  check('mockup', L.overlaps.length === 0 && L.off.length === 0, `solo 1600x900: overlaps ${JSON.stringify(L.overlaps)} off-screen ${JSON.stringify(L.off)}`);
});

// ================================================================ 2. no dev circle; lag controls only with ?dev=1
await step('nodev', async () => {
  const d = await A.evaluate(() => {
    const vis = (e) => e && e.offsetParent !== null && getComputedStyle(e).visibility !== 'hidden';
    const devText = [...document.querySelectorAll('#pl *')].filter((e) => vis(e) && e.children.length === 0 && /^\s*dev\s*$/i.test(e.textContent)).length;
    const rounds = [...document.querySelectorAll('#pl .topbar .round')].filter(vis).map((e) => e.innerText.replace(/\s+/g, ' '));
    return { devText, rounds, lag: !!document.getElementById('pl-lag'), jit: !!document.getElementById('pl-jit'), apply: !!document.getElementById('pl-lagapply'), lagVis: vis(document.getElementById('pl-lag')), devp: vis(document.querySelector('#pl .devp')) };
  });
  check('nodev', d.devText === 0 && d.rounds.length === 1 && !/dev/i.test(d.rounds[0]), `plain address: no "dev" text anywhere, top-bar circles: ${JSON.stringify(d.rounds)}`);
  check('nodev', d.lag && d.jit && d.apply && !d.lagVis && !d.devp, `plain address: #pl-lag/#pl-jit/#pl-lagapply kept in the page (${d.lag},${d.jit},${d.apply}) but hidden (visible: ${d.lagVis || d.devp})`);
  const D = await openTab('D', '?dev=1');
  await D.waitForTimeout(800);
  check('nodev', await isVis(D, '#pl-lag'), '?dev=1: the latency test is visible');
  await typeIn(D, '#pl-lag', '120', false);
  await typeIn(D, '#pl-jit', '20', false);
  await click(D, '#pl-lagapply');
  const lag = await D.evaluate(() => ({ lag: window.game.party.state.fakeLag, jit: window.game.party.state.fakeJitter, st: document.getElementById('pl-lagstate').textContent }));
  check('nodev', lag.lag === 120 && lag.jit === 20 && /120 ms/.test(lag.st), `?dev=1: typed 120 / 20 + Apply -> ${JSON.stringify(lag)}`);
  await A.waitForTimeout(1500);
  const rtt = await D.evaluate(() => window.game.party.state.rttMs);
  check('nodev', rtt >= 200, `?dev=1: fake lag really delays this tab's ping (rtt ${rtt} ms, expected >= 200 with 120 ms each way)`);
  const L = await layout(D);
  check('nodev', L.overlaps.length === 0 && L.off.length === 0, `?dev=1 1600x900: overlaps ${JSON.stringify(L.overlaps)} off ${JSON.stringify(L.off)}`);
  await shot(D, '2-dev');
  await typeIn(D, '#pl-lag', '0', false); await typeIn(D, '#pl-jit', '0', true);
  await D.context().close();
});

// ================================================================ 3. party of 3 (A-2), live character / colour changes
await step('golfers', async () => {
  await typeIn(A, '#pl-name', 'Golfer-687');
  await typeIn(A, '#pl-pname', '', false);
  await click(A, '#pl-create');
  await until(A, () => window.game.party.state.party);
  const pid = await A.evaluate(() => window.game.party.state.partyId);
  B = await openTab('B'); await typeIn(B, '#pl-name', 'Mia'); await click(B, '#pl-chars .ch[data-char="puddle"]'); await click(B, `.pl-join[data-id="${pid}"]`);
  C = await openTab('C'); await typeIn(C, '#pl-name', 'Sam'); await click(C, '#pl-chars .ch[data-char="brock"]'); await click(C, `.pl-join[data-id="${pid}"]`);
  await click(B, '#pl-ready');
  const ok3 = await until(A, () => { const g = window.game.party.stage.golfers(); return g[0] && g[1] && g[2] && g[1].key === 'puddle' && g[2].key === 'brock'; }, null, 15000);
  await A.waitForTimeout(1500);
  const g = await golfers(A);
  check('golfers', ok3 && g.slice(0, 3).every((x) => x && x.model), `party of 3: real models on slots 0-2: ${JSON.stringify(g.slice(0, 4))}`);
  const pads = await A.evaluate(() => window.game.party.stage.slots.map((s) => s.pad.visible));
  check('rows', pads.slice(0, 4).every(Boolean) && !pads.slice(4).some(Boolean), `party of 3: 4 front pads, no back row: ${JSON.stringify(pads)}`);
  const plus = await A.evaluate(() => [...document.querySelectorAll('#pl .plus')].map((e) => ({ s: e.dataset.slot, t: e.innerText.replace(/\s+/g, ' ') })));
  check('rows', plus.length === 1 && plus[0].s === '3' && /\+/.test(plus[0].t) && /Open spot · join from Parties/.test(plus[0].t), `party of 3: the 4th front slot shows ${JSON.stringify(plus)}`);
  const mb = await A.evaluate(() => document.querySelector('#pl .modeboard').innerText.replace(/\s+/g, ' '));
  check('mockup', /Golfer-687's par/.test(mb) && /3\/8 golfers/.test(mb) && /1 ready/.test(mb) && /READY UP/.test(mb) && /START/.test(mb) && /Leave/.test(mb), `party board (bottom left): "${mb}"`);
  check('mockup', await A.evaluate(() => document.getElementById('pl-start').disabled), 'START is locked until the others are ready (Sam is not)');
  const tags = await A.evaluate(() => [...document.querySelectorAll('#pl-members tr')].map((t) => t.innerText.replace(/\s+/g, ' ')));
  check('mockup', tags.length === 3 && tags.some((t) => /Golfer-687/.test(t) && /you/i.test(t) && /host/i.test(t)) && tags.some((t) => /Mia/.test(t) && /ready/i.test(t) && /Kick/.test(t) && /\d+ ms/.test(t)) && tags.some((t) => /Sam/.test(t) && /not ready/i.test(t)),
    `name planks: ${JSON.stringify(tags)}`);
  const tick = await A.evaluate(() => { const e = document.querySelector('#pl-members .pl-ready .ok'); return e ? getComputedStyle(e, '::before').content + ' ' + e.textContent : ''; });
  check('mockup', /✔/.test(tick), `ready shows a tick: ${tick}`);
  const f = await shot(A, '3-party3'); await compare(f, 'A-2.png', '2');
  const L = await layout(A);
  check('mockup', !L.box.board && L.overlaps.length === 0 && L.off.length === 0 && L.clipped.length === 0, `party of 3 1600x900: board closed as in A-2 (${!L.box.board}); overlaps ${JSON.stringify(L.overlaps)} off ${JSON.stringify(L.off)} clipped ${JSON.stringify(L.clipped)}`);
  const own = await tagOwners(A);
  check('looks', own.every((o) => o.over && o.above), `party of 3: every plank spans and sits above its own golfer's head: ${JSON.stringify(own)}`);

  // READY UP toggles to READY ✓ click to stand down and back (a non-host, as in A-3; the host's smaller button has no subtitle, as in A-2)
  const rd = (P) => P.evaluate(() => document.getElementById('pl-ready').innerText.replace(/\s+/g, ' '));
  const r0 = await rd(C);
  await click(C, '#pl-ready');
  await until(C, () => /READY ✓/.test(document.getElementById('pl-ready').innerText));
  const r1 = await rd(C);
  await click(C, '#pl-ready');
  await until(C, () => /READY UP/.test(document.getElementById('pl-ready').innerText));
  const r2 = await rd(C);
  check('mockup', /READY UP/.test(r0) && /READY ✓/.test(r1) && /click to stand down/i.test(r1) && /READY UP/.test(r2), `Sam's button: "${r0}" -> "${r1}" -> "${r2}"`);
  await click(A, '#pl-ready'); const h1 = await rd(A); await click(A, '#pl-ready');
  info('mockup', `host's ready button when ready: "${h1}"`);

  // live: my character / colour (pixels of my golfer change too)
  const pa = await A.evaluate(() => window.game.party.stage.anchors[0]);
  const reg = { x: Math.round(pa.pad.x - 110), y: Math.round(pa.head.y), w: 220, h: Math.round(pa.pad.y - pa.head.y) };
  const before = await A.screenshot();
  await click(A, '#pl-chars .ch[data-char="pro"]');
  const okPro = await until(A, () => { const g = window.game.party.stage.golfers()[0]; return g && g.key === 'pro' && g.model; }, null, 10000);
  await A.waitForTimeout(500);
  const after = await A.screenshot();
  const dChar = await cropDiff(before, after, reg);
  check('golfers', okPro && dChar > 8, `click The Pro: my golfer becomes "pro" (${okPro}); pixels over my pad change by ${dChar.toFixed(1)}/255`);
  const myCol0 = (await golfers(A))[0].color;
  const sw = await A.evaluate(() => [...document.querySelectorAll('#pl-colors .sw')].map((s) => ({ c: s.dataset.color, taken: s.classList.contains('taken'), dis: s.disabled, sel: s.classList.contains('sel'), op: +getComputedStyle(s).opacity, f: getComputedStyle(s).filter })));
  const free = sw.find((s) => !s.taken && !s.sel);
  await click(A, `#pl-colors .sw[data-color="${free.c}"]`);
  const okCol = await until(A, (c) => window.game.party.stage.golfers()[0].color === c, free.c, 6000);
  await A.waitForTimeout(400);
  const after2 = await A.screenshot();
  const dCol = await cropDiff(after, after2, reg);
  check('golfers', okCol && dCol > 2, `click colour ${free.c} (was ${myCol0}): my golfer's tint follows (${okCol}); pixels change by ${dCol.toFixed(1)}/255`);
  const mia = await B.evaluate(() => window.game.party.state.color), sam = await C.evaluate(() => window.game.party.state.color);
  const takenSw = sw.filter((s) => s.taken).map((s) => s.c);
  const dim = sw.filter((s) => s.taken).every((s) => s.dis && (s.op < 0.8 || /grayscale|brightness|saturate/.test(s.f)));
  check('golfers', takenSw.includes(mia) && takenSw.includes(sam) && dim, `colours taken by Mia (${mia}) and Sam (${sam}) are dimmed and disabled in the locker: ${JSON.stringify(sw.filter((s) => s.taken))}`);
  await shot(A, '3-party3-pro');

  // another tab's change shows up in A
  await click(B, '#pl-chars .ch[data-char="rambler"]');
  const okB = await until(A, () => { const g = window.game.party.stage.golfers()[1]; return g && g.key === 'rambler' && g.model; }, null, 10000);
  const freeB = await B.evaluate(() => [...document.querySelectorAll('#pl-colors .sw')].find((s) => !s.classList.contains('taken') && !s.classList.contains('sel')).dataset.color);
  await click(B, `#pl-colors .sw[data-color="${freeB}"]`);
  const okBc = await until(A, (c) => { const g = window.game.party.stage.golfers()[1]; return g && g.color === c; }, freeB, 6000);
  check('golfers', okB && okBc, `Mia picks The Rambler and ${freeB} in her tab: A's stage shows slot 1 = ${JSON.stringify((await golfers(A))[1])}`);
  const dotB = await A.evaluate((id) => { const t = document.querySelector(`#pl-members tr[data-id="${id}"] .dot`); return t && getComputedStyle(t).backgroundColor; }, await B.evaluate(() => window.game.party.state.id));
  info('golfers', `Mia's plank dot in A: ${dotB}`);
  await click(B, '#pl-chars .ch[data-char="puddle"]');
  await until(A, () => window.game.party.stage.golfers()[1].key === 'puddle', null, 8000);
});

// ================================================================ 4. back row: 4, 5, then 8 players (A-3)
await step('rows', async () => {
  const pid = await A.evaluate(() => window.game.party.state.partyId);
  bots = NAMES.map((n) => createBot({ url: `ws://localhost:${port}/ws`, name: n, root: ROOT, play: false }));
  await Promise.all(bots.map((b) => b.ready));
  await bots[0].joinParty(pid);
  await until(A, () => window.game.party.state.party.members.length === 4);
  await A.waitForTimeout(800);
  const p4 = await A.evaluate(() => ({ pads: window.game.party.stage.slots.map((s) => s.pad.visible), plus: document.querySelectorAll('#pl .plus').length, g: window.game.party.stage.golfers().map((g) => !!g) }));
  check('rows', p4.pads.slice(0, 4).every(Boolean) && !p4.pads.slice(4).some(Boolean) && p4.plus === 0 && p4.g.slice(0, 4).every(Boolean), `party of 4: front row full, no back row, no "+": ${JSON.stringify(p4)}`);
  await bots[1].joinParty(pid);
  await until(A, () => window.game.party.state.party.members.length === 5);
  await until(A, () => !!window.game.party.stage.golfers()[4], null, 8000);
  await A.waitForTimeout(500);
  const p5 = await A.evaluate(() => ({ pads: window.game.party.stage.slots.map((s) => s.pad.visible), plus: document.querySelectorAll('#pl .plus').length, g: window.game.party.stage.golfers().map((g) => !!g) }));
  check('rows', p5.pads.slice(0, 5).every(Boolean) && !p5.pads.slice(5).some(Boolean) && p5.g[4] && p5.plus === 0, `party of 5: the 5th player appears on the back row (slot 4), other back pads hidden: ${JSON.stringify(p5)}`);
  await shot(A, '4-party5');
  for (const b of bots.slice(2)) await b.joinParty(pid);
  for (const [i, b] of bots.entries()) if (i % 2 === 0) b.setReady();
  await click(C, '#pl-ready');
  await until(A, () => window.game.party.stage.golfers().every(Boolean), null, 15000);
  await A.waitForTimeout(2000);
  const g8 = await golfers(A);
  check('rows', g8.length === 8 && g8.every((g) => g && g.model), `party of 8: 8 real golfers ${JSON.stringify(g8.map((g) => g && g.key))}`);
  const geo = await A.evaluate(() => { const S = window.game.party.stage; return S.anchors.map((a, i) => ({ i, headY: Math.round(a.head.y), padY: Math.round(a.pad.y), h: Math.round(a.pad.y - a.head.y), x: Math.round(a.pad.x) })); });
  const front = geo.slice(0, 4), back = geo.slice(4);
  const behind = back.every((b) => front.every((f) => b.padY < f.padY)) && Math.max(...back.map((b) => b.h)) < Math.min(...front.map((f) => f.h));
  check('rows', behind, `back row stands behind the front row (pads higher on screen) and looks smaller: ${JSON.stringify(geo)}`);
  const f = await shot(A, '5-party8'); await compare(f, 'A-3.png', '3');
  const L = await layout(A);
  check('mockup', L.overlaps.length === 0 && L.off.length === 0, `party of 8 1600x900: overlaps ${JSON.stringify(L.overlaps)} off ${JSON.stringify(L.off)}`);
  const mb = await A.evaluate(() => document.querySelector('#pl .modeboard').innerText.replace(/\s+/g, ' '));
  check('mockup', /8\/8 golfers/.test(mb), `party of 8 board: "${mb}"`);
});

// ================================================================ 5. sizes with 8 players and long names
await step('fit', async () => {
  for (const [w, h] of [[1280, 720], [1366, 768], [1440, 900], [1600, 900], [1920, 1080], [2560, 1440]]) {
    await A.setViewportSize({ width: w, height: h }); await A.waitForTimeout(1500);
    await shot(A, `6-party8-${w}`);
    const L = await layout(A);
    const vis = await A.evaluate(() => ['#pl-ready', '#pl-start', '#pl-leave', '#pl-chars', '#pl-colors', '#pl-name', '#pl-tab-parties'].map((s) => { const e = document.querySelector(s); const b = e && e.getBoundingClientRect(); return [s, !!b && b.top >= 0 && b.bottom <= innerHeight && b.left >= 0 && b.right <= innerWidth]; }));
    const tagN = await A.evaluate(() => document.querySelectorAll('#pl .tag').length);
    check('fit', L.overlaps.length === 0 && L.off.length === 0 && L.clipped.length === 0 && vis.every((v) => v[1]) && tagN === 8,
      `${w}x${h}: ${L.n} pieces, ${tagN} planks; overlaps ${JSON.stringify(L.overlaps)} off ${JSON.stringify(L.off)} clipped ${JSON.stringify(L.clipped)} controls on screen ${JSON.stringify(vis.filter((v) => !v[1]))}`);
    const own = await tagOwners(A);
    const wrong = own.filter((o) => !o.over || !o.above);
    // planks pushed sideways off their golfer: a player would read the wrong name on a golfer
    check('looks', wrong.length === 0, `${w}x${h}: planks not over/above their own golfer: ${JSON.stringify(wrong)}`);
    // open the party board with 8 players too (it is a panel the player can open)
    await click(A, '#pl-tab-parties'); await A.waitForTimeout(600);
    const Lb = await layout(A);
    check('fit', Lb.overlaps.length === 0 && Lb.off.length === 0, `${w}x${h} with the party board open: overlaps ${JSON.stringify(Lb.overlaps)} off ${JSON.stringify(Lb.off)}`);
    await shot(A, `6-party8-${w}-board`);
    // board open: the planks still shown must sit over their own golfer; count planks hidden while their golfer is still in view
    const ownB = await tagOwners(A);
    const shownB = await A.evaluate(() => [...document.querySelectorAll('#pl .tag')].filter((t) => getComputedStyle(t).visibility !== 'hidden').map((t) => +t.dataset.slot));
    const wrongB = ownB.filter((o) => shownB.includes(o.slot) && (!o.over || !o.above));
    check('looks', wrongB.length === 0, `${w}x${h} board open: shown planks not over/above their own golfer: ${JSON.stringify(wrongB)}`);
    const hidB = await A.evaluate(() => { const A = window.game.party.stage.anchors; const bd = document.querySelector('#pl .board').getBoundingClientRect();
      return [...document.querySelectorAll('#pl .tag')].filter((t) => getComputedStyle(t).visibility === 'hidden').map((t) => { const a = A[+t.dataset.slot]; const under = a.head.x >= bd.left && a.head.x <= bd.right && a.head.y >= bd.top && a.head.y <= bd.bottom; return { name: t.querySelector('b').textContent, golferUnderBoard: under }; }); });
    info('looks', `${w}x${h} board open: hidden planks ${JSON.stringify(hidB)}`);
    if (hidB.some((x) => !x.golferUnderBoard)) hiddenWhileVisible.push(`${w}x${h}: ${hidB.filter((x) => !x.golferUnderBoard).map((x) => x.name).join(', ')}`);
    // the Parties tab stays readable while open and hovered (the mouse is still on it after the click)
    const tab = await A.evaluate(() => { const t = document.getElementById('pl-tab-parties'); const cs = getComputedStyle(t); const m = (s) => (s.match(/\d+(\.\d+)?/g) || []).slice(0, 3).map(Number);
      const lum = ([r, g, b]) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
      const fg = m(cs.color); const bgs = (cs.backgroundImage.match(/rgb\([^)]*\)|#[0-9a-f]{6}/gi) || []).map((c) => c[0] === '#' ? [1, 3, 5].map((k) => parseInt(c.slice(k, k + 2), 16)) : m(c));
      const ratios = bgs.map((b) => { const L1 = lum(fg), L2 = lum(b); return (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05); });
      return { text: t.innerText, hover: t.matches(':hover'), color: cs.color, minContrast: ratios.length ? Math.min(...ratios) : null }; });
    check('looks', tab.minContrast !== null && tab.minContrast >= 4.5, `${w}x${h} Parties tab while open${tab.hover ? ' and hovered' : ''}: text contrast ${tab.minContrast && tab.minContrast.toFixed(1)}:1 ${JSON.stringify(tab)}`);
    await click(A, '#pl-board-close'); await A.waitForTimeout(300);
  }
  await A.setViewportSize({ width: 1600, height: 900 }); await A.waitForTimeout(800);
});

// ================================================================ 6. fps, leave cleanly, start -> dispose
await step('perf', async () => {
  const fps = await A.evaluate(() => new Promise((res) => { let n = 0; const t0 = performance.now(); const f = (t) => { n++; if (t - t0 < 3000) requestAnimationFrame(f); else res({ raf: (n * 1000) / (t - t0), stage: window.game.party.stage.fps }); }; requestAnimationFrame(f); }));
  check('perf', fps.raf >= 55 && fps.stage >= 55, `8 golfers at 1600x900: ${fps.raf.toFixed(1)} fps (rAF over 3 s), stage's own counter ${fps.stage.toFixed(1)}`);
  const lb = await A.evaluate(() => { const r = window.game.party.stage.renderer.info; return { geo: r.memory.geometries, tex: r.memory.textures, calls: r.render.calls }; });
  info('perf', `renderer with 8 golfers: ${JSON.stringify(lb)}`);
  // a player leaves: their golfer, pad and plank go
  bots[4].close();
  const gone = await until(A, () => window.game.party.state.party.members.length === 7, null, 10000);
  await A.waitForTimeout(1500);
  const after = await A.evaluate(() => ({ g: window.game.party.stage.golfers().map((g) => !!g), pads: window.game.party.stage.slots.map((s) => s.pad.visible), tags: document.querySelectorAll('#pl .tag').length }));
  check('rows', gone && after.g.filter(Boolean).length === 7 && after.pads.filter(Boolean).length === 7 && after.tags === 7, `a player leaves: 7 golfers, 7 pads, 7 planks: ${JSON.stringify(after)}`);
  // start: record what the stage looks like as the page leaves
  await A.evaluate(() => addEventListener('beforeunload', () => { const s = window.game.party.stage; sessionStorage.setItem('a3qa', JSON.stringify({ disposed: s.disposed, lost: s.renderer.getContext().isContextLost(), canvas: !!document.getElementById('a3-stage'), raf: s.fps })); }));
  for (const b of bots) b.setReady();
  await until(A, () => !document.getElementById('pl-start').disabled, null, 8000);
  await click(A, '#pl-start');
  const banner = await until(A, () => { const e = document.getElementById('pl-starting'); return e && /Teeing off/.test(e.innerText); }, null, 5000);
  await shot(A, '7-starting');
  const bannerL = await layout(A);
  check('perf', banner, `"Teeing off…" banner on Start`);
  info('perf', `banner overlaps: ${JSON.stringify(bannerL.overlaps.filter((o) => /starting/.test(o)))}`);
  await A.waitForURL(/island=play/, { timeout: 20000 });
  await A.waitForTimeout(2500);
  const rec = await A.evaluate(() => ({ rec: JSON.parse(sessionStorage.getItem('a3qa') || 'null'), stage: !!document.getElementById('a3-stage'), bg: !!document.getElementById('a3-bg'), pl: !!document.getElementById('pl') }));
  check('perf', rec.rec && rec.rec.disposed && rec.rec.lost && !rec.rec.canvas && !rec.stage && !rec.bg, `stage disposed before leaving the lobby: ${JSON.stringify(rec)}`);
  await shot(A, '8-play');
});

// ================================================================ 7. ?art=0 still works (capsules)
await step('golfers', async () => {
  const E = await openTab('E', '?art=0', 1280, 720);
  await until(E, () => window.game.party.stage.golfers()[0], null, 8000);
  const g = (await golfers(E))[0];
  await click(E, '#pl-create');
  const inP = await until(E, () => window.game.party.state.party, null, 6000);
  await E.waitForTimeout(600);
  await shot(E, '9-art0');
  check('golfers', g && !g.model && inP && (await isVis(E, '#pl-ready')), `?art=0: capsule golfer (${JSON.stringify(g)}), CREATE works and READY UP shows`);
  await click(E, '#pl-leave');
  await E.context().close();
});

info('looks', `planks hidden while board open but golfer visible: ${JSON.stringify(hiddenWhileVisible)}`);
check('looks', errors.length === 0, `console errors: ${errors.length ? errors.slice(0, 6).join(' | ') : 'none'}`);
for (const b of bots) b.close();
await browser.close();

console.log('\n================ A3 lobby stage QA ================');
let allPass = true;
for (const [k, t] of Object.entries(ITEMS)) { const r = results[k] || { pass: false, notes: ['not checked'] }; if (!r.pass) allPass = false; console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${t}`); }
fs.writeFileSync(path.join(SHOTS, 'qa-a3-results.json'), JSON.stringify({ items: ITEMS, results, errors }, null, 2));
process.exit(allPass ? 0 : 1);
