// QA test for feature 07 (multiplayer). Owned by QA.
// Usage: node features/07-multiplayer/test.mjs <port> [--skip-old] [--skip-bots] [--skip-browser]
//   (server must be running: node server.js --port <port>)
//   Part N (Node, no server): decision 24/25 points table, ball-to-ball bumps, and that the server and the browser
//          import the SAME physics files (and that those run deterministically in Node).
//   Part B (scripted bots over the real WebSocket protocol):
//          B1 a 4-bot match, no lag: both holes complete, every client's final scoreboard is identical, points match
//             decision 24 recomputed from the sunk events.
//          B2 a 5-bot match at 75 ms each way (150 ms round trip): one idle bot (timer + penalty), one bot drops mid-hole
//             and reconnects with its token (held place resumes), one bot drops for good (released after 60 s).
//          B3 cheat: shots carrying fake ball positions, a claimed far-away golfer spot, a fake 'g_ball' message.
//   Part C (3 headless Chromium tabs at 0 / 50 / 150 ms fake lag EACH WAY, real mouse and keyboard only; the page
//          state is only READ): lobby -> Start -> same hole in chosen colours; own shot starts at once; a putt into a
//          friend's ball (bump) looks the same everywhere after correction; golfers seen running and swinging on
//          every screen; a tab leaves and comes back; a late-joining bot finishes so the 45 s timer runs; the scoreboard
//          is identical on every screen between holes and at the end.
//   Part D: runs the earlier features' tests (01-05b, 07a) unless --skip-old.
//   Screenshots: playtest/shots/qa-mp-*.png. Results: playtest/shots/qa-mp-results.json. Exit 1 on any failure.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const SHOTS = path.join(ROOT, 'playtest/shots');
// feature 12: wind is on by default; this test measures exact landings, so it plays on its own still-air server
const { stillAirServer } = await import(pathToFileURL(path.join(ROOT, 'features/12-wind/still-air.mjs')).href);
const port = await stillAirServer(process.argv[2] || 9002);
const has = (f) => process.argv.includes(f);
const WS = `ws://localhost:${port}/ws`;
const BASE = `http://localhost:${port}/`;
fs.mkdirSync(SHOTS, { recursive: true });
const imp = (p) => import(pathToFileURL(path.join(ROOT, p)).href);

const { scoreHole, parPoints, collideBalls, RULES, COURSE, holeForSlot } = await imp('features/07-multiplayer/rules.js');
const { createHoleFlow, FIXED_DT } = await imp('features/03-hole-flow/hole-flow.js');
const { createClubs } = await imp('features/05-clubs/clubs.js');
const { createBot, loadCourse } = await imp('features/07-multiplayer/tools/bot.mjs');
const course = loadCourse(ROOT);

// ---------------------------------------------------------------- reporting
const ITEMS = {
  hold: "a disconnected player's place is held for 1 minute and they can resume; after that it's released",
  start: 'host presses Start in the lobby and every player lands on the same hole, as their chosen colour and character',
  same: 'all players see the same balls in the same places (within a small tolerance) at 0, 50 and 150 ms lag',
  instant: 'your own shot starts immediately, even at 150 ms lag',
  bump: 'ball-to-ball bumps look the same on every screen (after correction)',
  golfers: "every player's golfer is visible running and swinging on every screen",
  scoring: '45 s timer starts when the first player finishes; penalty applied; points per hole match decision 24; scoreboard identical on every screen',
  continue: 'disconnect mid-hole: the game continues for the others',
  cheat: "can't cheat by sending a fake ball position (server ignores it)",
  old: 'tests for 01-05b and 07a still pass',
  bots: 'a headless 4-player bot match (scripted players) completes both holes with consistent scores on all clients',
  hostback: 'after a game the host is still the host back in the lobby, alone or with others (owner bug 2026-12-01)',
};
const results = {};
function check(key, ok, note) {
  const e = (results[key] ||= { pass: true, notes: [] });
  if (!ok) e.pass = false;
  e.notes.push(`${ok ? 'ok  ' : 'FAIL'} ${note}`);
  console.log(`${ok ? 'ok  ' : 'FAIL'} [${key}] ${note}`);
}
async function step(key, fn) {
  try { await fn(); } catch (err) { check(key, false, `step threw: ${String(err && err.stack || err).split('\n').slice(0, 3).join(' / ')}`); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const f2 = (v) => (typeof v === 'number' ? v.toFixed(2) : String(v));
const dist2 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const dist3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
async function waitUntil(fn, ms, every = 100) { const t = Date.now(); while (Date.now() - t < ms) { const v = await fn(); if (v) return v; await sleep(every); } return null; }

/** Recompute one hole's points from the sunk events (finish order) and the strokes of the rest (decisions 24, 25). */
function expectedHole(par, sunkEvents, playerIds, strokesOf) {
  const fin = sunkEvents.filter((e) => playerIds.includes(e.id)).sort((a, b) => a.place - b.place).map((e) => ({ id: e.id, strokes: e.strokes }));
  const done = new Set(fin.map((f) => f.id));
  const un = playerIds.filter((id) => !done.has(id)).map((id) => ({ id, strokes: strokesOf(id) }));
  return scoreHole(par, fin, un);
}

// =============================================================== Part N: Node
await step('scoring', async () => {
  // decision 24: strokes vs par
  const pp = [[2, 4, 3], [1, 3, 3], [3, 4, 2], [4, 4, 1], [5, 4, 0], [6, 4, -1], [9, 4, -1]];
  check('scoring', pp.every(([s, par, want]) => parPoints(s, par) === want), `strokes vs par: albatross/hole-in-one/eagle +3, birdie +2, par +1, bogey 0, double+ -1 (${pp.map(([s, p]) => `${s}/${p}=${parPoints(s, p)}`).join(' ')})`);
  // decision 24 order 5/4/3/2/1 + decision 25 penalty, 7 players on a par 4
  const fin = [{ id: 'a', strokes: 3 }, { id: 'b', strokes: 4 }, { id: 'c', strokes: 4 }, { id: 'd', strokes: 5 }, { id: 'e', strokes: 7 }, { id: 'f', strokes: 2 }];
  const r = scoreHole(4, fin, [{ id: 'g', strokes: 2 }, { id: 'h', strokes: 9 }]);
  const want = { a: 5 + 2, b: 4 + 1, c: 3 + 1, d: 2 + 0, e: 1 - 1, f: 1 + 3, g: 0 - 1, h: 0 - 1 };
  const ok = Object.entries(want).every(([id, v]) => r[id].pts === v);
  check('scoring', ok, `points table: ${Object.keys(want).map((id) => `${id}=${r[id].pts}(want ${want[id]})`).join(' ')}`);
  check('scoring', r.g.strokes === 7 && r.g.penalty && r.g.orderPts === 0 && r.h.strokes === 10 && r.h.orderPts === 0,
    `penalty: unfinished with 2 strokes on par 4 scores ${r.g.strokes} (par+3 = 7), with 9 strokes scores ${r.h.strokes} (strokes+1 = 10), no order points`);
  check('scoring', RULES.holeTimerMs === 45000, `hole timer constant ${RULES.holeTimerMs} ms`);
});
await step('bump', async () => {
  const mk = (x, vx) => ({ ball: { position: { x, y: 0, z: 0 }, velocity: { x: vx, y: 0, z: 0 }, atRest: vx === 0 } });
  const a = mk(0, 3), b = mk(0.09, 0);
  const hits = collideBalls([a, b]);
  const p0 = 3, p1 = a.ball.velocity.x + b.ball.velocity.x;
  check('bump', hits.length === 1 && Math.abs(p0 - p1) < 1e-9 && b.ball.velocity.x > 2 && !b.ball.atRest && dist2(a.ball.position, b.ball.position) >= 0.1 - 1e-6,
    `collideBalls: head-on bump moves the resting ball (v ${f2(b.ball.velocity.x)} m/s), momentum kept (${f2(p0)} -> ${f2(p1)}), balls pushed apart`);
});
await step('same', async () => {
  const src = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
  const srv = src('features/07-multiplayer/game-server.js'), cli = src('features/07-multiplayer/island.js');
  const physServer = /from '\.\.\/03-hole-flow\/hole-flow\.js'/.test(srv) && /from '\.\.\/05-clubs\/clubs\.js'/.test(srv);
  const physClient = /from '\.\.\/03-hole-flow\/hole-flow\.js'/.test(cli) && /createGolferClubs/.test(cli);
  check('same', physServer && physClient, `server (game-server.js) imports 03 hole-flow + 05 clubs; the browser (island.js) imports the same hole-flow (and 05b's golfer-clubs over 05 clubs)`);
  // determinism: the same shot run twice in Node gives the identical path (prediction can match the server exactly)
  const run = () => { const f = createHoleFlow(holeForSlot(course[0], 2)); const c = createClubs(f); c.shoot({ x: 0.3, z: -1 }, 0.8, 'driver'); const out = []; for (let i = 0; i < 1200; i++) { c.step(); if (i % 50 === 0) out.push(f.ball.position.x, f.ball.position.y, f.ball.position.z); } return out; };
  const a = run(), b = run();
  check('same', a.every((v, i) => v === b[i]), `shared physics is deterministic in Node at ${Math.round(1 / FIXED_DT)} Hz (two runs of the same driver shot identical over 10 s)`);
});

// =============================================================== Part B: bots
function bots(n, opts = {}) { return Array.from({ length: n }, (_, i) => createBot({ url: WS, name: `${opts.prefix || 'Q'}${i + 1}`, root: ROOT, lagMs: opts.lag || 0, play: opts.play ? opts.play(i) : true })); }
async function startMatch(list, lag = 0) {
  await Promise.all(list.map((b) => b.ready));
  const party = await list[0].createParty();
  for (const b of list.slice(1)) { await b.joinParty(party.party.id); b.setReady(); }
  await sleep(400 + lag * 3);
  list[0].start();
  await Promise.all(list.map((b) => b.waitFor((m) => m.t === 'g_welcome', 10000 + lag * 4)));
  return party.party.id;
}
const finalOf = (b) => b.events.find((e) => e.type === 'final');

if (!has('--skip-bots')) {
  // ---------------- host back in the lobby after the final board (owner bug 2026-12-01): playing alone, the host came
  // back as "Waiting for the host" because the party still named the closed play-page connection as its host
  await step('hostback', async () => {
    const back = async (b) => { // the play page closes, the lobby page opens with the same tab token and rejoins
      b.close(); await sleep(300);
      const n = createBot({ url: WS, name: b.name, root: ROOT, play: false, token: b.token });
      await n.ready; const r = await n.joinParty(b.gameStart.partyId); return { n, party: r.party };
    };
    const solo = async () => {
      const [H] = bots(1, { prefix: 'Solo' }); await startMatch([H]);
      await H.waitFor((m) => m.t === 'g_event' && m.type === 'final', 400000);
      const { n, party } = await back(H);
      check('hostback', !!party && party.hostId === n.id && party.members.length === 1, `alone: back in the lobby after the final board, still the host (hostId ${party && party.hostId}, me ${n.id})`);
      n.close();
    };
    const duo = async () => {
      const [A, B] = bots(2, { prefix: 'Duo' }); await startMatch([A, B]);
      await Promise.all([A, B].map((b) => b.waitFor((m) => m.t === 'g_event' && m.type === 'final', 400000)));
      const a = await back(A); // the host goes back first while B is still on the final board
      check('hostback', !!a.party && a.party.hostId === a.n.id, `host goes back first while the other player is on the final board: still the host (hostId ${a.party && a.party.hostId}, me ${a.n.id})`);
      const b = await back(B);
      check('hostback', !!b.party && b.party.hostId === a.n.id && b.party.members.length === 2, `then the other player comes back: the host is unchanged, 2 in the party (hostId ${b.party && b.party.hostId})`);
      a.n.close(); b.n.close();
    };
    await Promise.all([solo(), duo()]);
  });
  // ---------------- B1: 4-bot match, no lag
  await step('bots', async () => {
    const L = bots(4, { prefix: 'Alpha' });
    await startMatch(L);
    const t0 = Date.now();
    await Promise.all(L.map((b) => b.waitFor((m) => m.t === 'g_event' && m.type === 'final', 400000)));
    await sleep(500);
    const finals = L.map((b) => JSON.stringify(finalOf(b).board));
    const same = finals.every((f) => f === finals[0]);
    const board = finalOf(L[0]).board;
    const holeEnds = L[0].events.filter((e) => e.type === 'holeEnd' || e.type === 'final');
    check('bots', holeEnds.length === 2 && board.rows.length === 4 && board.rows.every((r) => r.holes.length === 2 && r.holes.every(Boolean)),
      `4 bots finished both holes in ${((Date.now() - t0) / 1000).toFixed(1)} s (${holeEnds.map((e) => e.type).join(', ')}; every row has 2 hole results)`);
    check('bots', same, `final scoreboard identical on all 4 clients: ${board.rows.map((r) => `${r.name} ${r.holes.map((h) => `${h.strokes}${h.penalty ? 'P' : ''}(${h.pts})`).join('/')} = ${r.total}`).join(' · ')}`);
    // points recomputed from the sunk events (decision 24)
    let ok = true; const notes = [];
    for (let hi = 0; hi < 2; hi++) {
      const end = holeEnds[hi];
      const startT = hi ? holeEnds[0].st : 0;
      const sunk = L[0].events.filter((e) => e.type === 'sunk' && (hi ? e.st > startT : true) && e.st <= end.st);
      const ids = board.rows.map((r) => r.id);
      const exp = expectedHole(course[hi].par, sunk, ids, () => 0);
      for (const id of ids) { const got = end.result[id]; if (!got || got.pts !== exp[id].pts || got.strokes !== exp[id].strokes) { ok = false; notes.push(`${id} h${hi + 1} got ${JSON.stringify(got)} want ${JSON.stringify(exp[id])}`); } }
    }
    const totalsOk = board.rows.every((r) => r.total === r.holes.reduce((s, h) => s + h.pts, 0));
    check('bots', ok && totalsOk, `points per hole match decision 24 recomputed from the sunk order + strokes; totals = sum${notes.length ? ': ' + notes.join('; ') : ''}`);
    check('scoring', ok && totalsOk && same, `4-bot match: hole points recomputed from events match the server; boards identical on all clients`);
    console.log(`     bumps seen: ${L[0].events.filter((e) => e.type === 'bump').length}, shots ${L.map((b) => b.shots).join(',')}, rejects ${L.map((b) => b.rejects.length).join(',')}`);
    for (const b of L) b.close();
  });

  // ---------------- B3: cheating
  await step('cheat', async () => {
    const L = bots(2, { prefix: 'Cheat', play: () => false });
    await startMatch(L);
    const [c] = L;
    await c.waitFor((m) => m.t === 'g_snap');
    const me = c.welcome.you, slot = c.welcome.players.find((p) => p.id === me).slot;
    const ball0 = () => c.snap.balls.find((b) => b.id === me);
    const b0 = ball0();
    const hole = course[0], cup = hole.cup;
    // 1) a fake 'g_ball' / 'g_pos' message: nothing moves
    c.send({ t: 'g_ball', p: [cup[0], 0, cup[1]], id: me, r: 1 });
    c.send({ t: 'g_pos', x: cup[0], z: cup[1] });
    await sleep(400);
    const b1 = ball0();
    check('cheat', b1.p.every((v, i) => v === b0.p[i]) && b1.s === 0, `fake 'g_ball'/'g_pos' with the cup's position: server ball unchanged (${b1.p.map(f2).join(',')}), strokes ${b1.s}`);
    // 2) a shot claiming to stand by a fake ball 40 m down the fairway: rejected (the golfer must be by the SERVER's ball)
    const fx = b0.p[0] + 40 * Math.sign(cup[0] - b0.p[0] || 1), fz = b0.p[2] + 40 * Math.sign(cup[1] - b0.p[2] || 1);
    c.send({ t: 'g_shot', shotId: 1, dir: { x: 0, z: -1 }, power: 0.5, club: 'putter', gx: fx, gz: fz, p: [fx, b0.p[1], fz], ball: { x: fx, y: b0.p[1], z: fz } });
    const rej = await c.waitFor((m) => m.t === 'g_shotReject', 3000).catch(() => null);
    check('cheat', !!rej && rej.reason === 'far' && ball0().s === 0, `shot from a claimed far spot rejected (${rej && rej.reason}); strokes still ${ball0().s}`);
    // 3) a valid shot that also carries a fake ball position: accepted, but the ball flies from the SERVER's spot.
    //    The rest spot must equal the same shot run here from the real tee (same physics files).
    const dx = cup[0] - b0.p[0], dz = cup[1] - b0.p[2], l = Math.hypot(dx, dz), dir = { x: dx / l, z: dz / l };
    c.send({ t: 'g_shot', shotId: 2, dir, power: 0.6, club: 'putter', gx: b0.p[0], gz: b0.p[2] + 0.5, p: [cup[0], 5, cup[1]], ball: { x: cup[0], y: 5, z: cup[1] }, x: cup[0], z: cup[1], pos: [cup[0], 0, cup[1]] });
    await c.waitFor((m) => m.t === 'g_snap' && m.balls.find((b) => b.id === me).sh === 2, 3000);
    const rest = await c.waitFor((m) => m.t === 'g_snap' && (() => { const b = m.balls.find((q) => q.id === me); return b.sh === 2 && b.r; })(), 20000);
    const srvRest = rest.balls.find((b) => b.id === me);
    const f = createHoleFlow(holeForSlot(hole, slot)), cl = createClubs(f);
    cl.shoot(dir, 0.6, 'putter'); cl.runUntilRest();
    const local = f.ball.position;
    const d = Math.hypot(local.x - srvRest.p[0], local.z - srvRest.p[2]);
    check('cheat', d < 0.01 && Math.hypot(srvRest.p[0] - cup[0], srvRest.p[2] - cup[1]) > 5, `shot with a fake ball position (the cup) in the message: ball rolled from the real tee to (${f2(srvRest.p[0])}, ${f2(srvRest.p[2])}); the same shot in Node rests ${(d * 100).toFixed(2)} cm away; claimed spot ignored`);
    check('same', d < 0.01, `server ball result = the same shot through the shared physics in Node (${(d * 100).toFixed(2)} cm)`);
    // 4) shooting while the ball is moving is refused
    c.send({ t: 'g_shot', shotId: 3, dir, power: 1, club: 'driver', gx: srvRest.p[0], gz: srvRest.p[2] });
    c.send({ t: 'g_shot', shotId: 4, dir, power: 1, club: 'driver', gx: srvRest.p[0], gz: srvRest.p[2] });
    await sleep(300);
    const rj = c.rejects.map((r) => r.reason);
    check('cheat', rj.includes('moving') || ball0().s === 3, `two shots in a row: second ${rj.includes('moving') ? 'refused as "moving"' : 'counted'} (strokes ${ball0().s})`);
    // 5) invalid inputs: power > 1, NaN direction, unknown club
    for (const [i, bad] of [[10, { power: 5, club: 'driver' }], [11, { power: 0.5, club: 'rocket' }], [12, { power: 0.5, club: 'driver', dir: { x: NaN, z: 1 } }]].entries()) {
      await c.waitFor((m) => m.t === 'g_snap' && m.balls.find((b) => b.id === me).r, 20000);
      c.send({ t: 'g_shot', shotId: 20 + i, dir, gx: ball0().p[0], gz: ball0().p[2], ...bad[1] });
    }
    await sleep(500);
    check('cheat', c.rejects.filter((r) => r.reason === 'bad').length >= 3, `bad inputs (power 5, club 'rocket', NaN direction) all refused: ${c.rejects.map((r) => r.reason).join(',')}`);
    for (const b of L) b.close();
  });

  // ---------------- B2: lag, idle player (timer + penalty), drop + reconnect, drop for good
  await step('hold', async () => {
    const LAG = 75;
    const L = bots(5, { prefix: 'Lag', lag: LAG, play: (i) => i <= 2 }); // 0,1,2 play; 3 idle; 4 idle + drops for good
    const [P1, P2, R, I, X] = L;
    await startMatch(L, LAG);
    const ids = Object.fromEntries(L.map((b) => [b.name, b.welcome.you]));
    // R plays its first shot; once at rest, R and X drop
    const rb = () => P1.snap && P1.snap.balls.find((b) => b.id === ids[R.name]);
    await waitUntil(() => { const b = rb(); return b && b.sh >= 1 && b.r; }, 40000);
    const held = rb();
    const dropT = Date.now();
    R.terminate(); X.terminate();
    const awayR = await P1.waitFor((m) => m.t === 'g_event' && m.type === 'away' && m.id === ids[R.name], 5000).catch(() => null);
    check('hold', !!awayR && Math.abs(awayR.until - awayR.st - 60000) < 5, `R dropped mid-hole after ${held.s} stroke(s): others got 'away', held until +${awayR ? awayR.until - awayR.st : '?'} ms`);
    // the game goes on for the others for 8 s
    const shots0 = P1.events.filter((e) => e.type === 'shot').length;
    const snapsBefore = P1.snap.step;
    await sleep(8000);
    const shots1 = P1.events.filter((e) => e.type === 'shot' && e.id !== ids[R.name]).length;
    const rNow = rb();
    const pAway = P1.snap.players.find((p) => p.id === ids[R.name]);
    check('continue', P1.snap.step - snapsBefore > 800 && shots1 > shots0 - 0 && P1.snap.phase !== undefined,
      `with 2 players gone the server kept stepping (${P1.snap.step - snapsBefore} steps in 8 s) and others kept shooting (${P1.events.filter((e) => e.type === 'shot').length - shots0} new shots)`);
    check('hold', rNow && rNow.p.every((v, i) => v === held.p[i]) && rNow.s === held.s && pAway && pAway.away,
      `while away R's ball stays put (${rNow && rNow.p.map(f2).join(',')}), strokes ${rNow && rNow.s}, shown away to others: ${pAway && pAway.away}`);
    // R comes back with the same token
    const R2 = createBot({ url: WS, name: R.name, root: ROOT, lagMs: LAG, token: R.token, play: true });
    await R2.ready; R2.send({ t: 'g_join' });
    const w = await R2.waitFor((m) => m.t === 'g_welcome', 5000);
    const back = await P1.waitFor((m) => m.t === 'g_event' && m.type === 'back' && m.id === ids[R.name], 5000).catch(() => null);
    const s2 = await R2.waitFor((m) => m.t === 'g_snap', 3000);
    const rb2 = s2.balls.find((b) => b.id === w.you);
    check('hold', w.you === ids[R.name] && rb2 && rb2.s === held.s && dist3({ x: rb2.p[0], y: rb2.p[1], z: rb2.p[2] }, { x: held.p[0], y: held.p[1], z: held.p[2] }) < 1e-6 && !!back,
      `R reconnected after ${((Date.now() - dropT) / 1000).toFixed(1)} s with its token: same player ${w.you}, strokes ${rb2 && rb2.s}, same ball, others saw 'back': ${!!back}`);
    await R2.waitFor((m) => m.t === 'g_event' && m.type === 'shot' && m.id === w.you, 30000).then(() => check('hold', true, 'R resumed playing (its next shot was accepted)'), () => check('hold', false, 'R could not shoot after reconnecting'));
    // X never comes back: released after 60 s
    const rel = await P1.waitFor((m) => m.t === 'g_event' && m.type === 'released' && m.id === ids[X.name], 70000).catch(() => null);
    const awayX = P1.events.find((e) => e.type === 'away' && e.id === ids[X.name]);
    const relAfter = rel && awayX ? rel.st - awayX.st : null;
    check('hold', !!rel && relAfter >= 60000 && relAfter < 61500, `X released ${relAfter} ms after dropping (hold ${RULES.holdMs} ms)`);
    await sleep(600);
    check('hold', !P1.snap.players.some((p) => p.id === ids[X.name]) && !P1.snap.board.rows.some((r) => r.id === ids[X.name]), `after release X is gone from the players and the scoreboard`);
    const X2 = createBot({ url: WS, name: X.name, root: ROOT, token: X.token, play: false });
    await X2.ready; X2.send({ t: 'g_join' });
    const w2 = await X2.waitFor((m) => m.t === 'g_welcome', 5000).catch(() => null);
    check('hold', !!w2 && w2.error === 'no_game', `X comes back after release: ${w2 ? (w2.error ? `refused (${w2.error}: "${w2.text}")` : 'got its place back') : 'no answer'}`);
    X2.close();
    // the match runs to the end (I idle -> timers and penalties)
    const live = [P1, P2, R2, I];
    await Promise.all(live.map((b) => b.waitFor((m) => m.t === 'g_event' && m.type === 'final', 400000)));
    await sleep(800);
    const finals = live.map((b) => JSON.stringify(finalOf(b).board));
    check('scoring', finals.every((f) => f === finals[0]), `150 ms match: final scoreboard identical on all 4 connected clients (incl. the reconnected one)`);
    check('same', finals.every((f) => f === finals[0]), `at 150 ms round trip every client got the same results`);
    const ends = P1.events.filter((e) => e.type === 'holeEnd' || e.type === 'final');
    for (let hi = 0; hi < ends.length; hi++) {
      const from = hi ? ends[hi - 1].st : 0;
      const sunk = P1.events.filter((e) => e.type === 'sunk' && e.st > from && e.st <= ends[hi].st).sort((a, b) => a.place - b.place);
      const first = sunk[0];
      const timerOk = first && Math.abs(first.timerEnd - first.st - 45000) < 5 && Math.abs(ends[hi].st - first.timerEnd) < 120;
      check('scoring', !!timerOk, `hole ${hi + 1}: first finisher at server t=${first ? first.st : '?'}, timer ends +${first ? first.timerEnd - first.st : '?'} ms, hole ended ${first ? ends[hi].st - first.st : '?'} ms after the first finish (idle player kept it open)`);
      const res = ends[hi].result, idle = res[ids[I.name]], par = course[hi].par;
      check('scoring', idle && idle.penalty && idle.orderPts === 0 && idle.strokes === par + 3 && idle.pts === -1, `hole ${hi + 1}: idle player scores ${idle && idle.strokes} (par ${par} + 3), penalty, no order points, ${idle && idle.pts} pts`);
      const unfinishedStrokes = (id) => { const s = P1.events.filter((e) => e.id === id && e.st <= ends[hi].st && e.st > from && (e.type === 'shot' || e.type === 'oob')).map((e) => e.strokes); return s.length ? Math.max(...s) : 0; };
      const exp = expectedHole(par, sunk, Object.keys(res), unfinishedStrokes);
      const bad = Object.keys(res).filter((id) => res[id].pts !== exp[id].pts || res[id].strokes !== exp[id].strokes);
      check('scoring', !bad.length, `hole ${hi + 1}: every player's points match decision 24/25 recomputed from events${bad.length ? ': ' + bad.map((id) => `${id} got ${JSON.stringify(res[id])} want ${JSON.stringify(exp[id])}`).join('; ') : ''}`);
    }
    for (const b of [...L, R2]) b.close();
  });
}

// =============================================================== Part C: browser
if (!has('--skip-browser')) {
  const { chromium } = await import(path.join(ROOT, 'playtest/node_modules/playwright/index.mjs'));
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const errors = [];
  const VW = 960, VH = 540;
  async function openTab(label) {
    const ctx = await browser.newContext({ viewport: { width: VW, height: VH } });
    const page = await ctx.newPage();
    page.label = label;
    page.on('console', (m) => { if (m.type() === 'error' && !/GPU stall|ReadPixels/.test(m.text())) errors.push(`[${label}] ${m.text()}`); });
    page.on('pageerror', (e) => errors.push(`[${label} pageerror] ${e.message}`));
    await page.goto(`${BASE}?island=party&dev=1`); // A3: the latency test only shows with ?dev=1
    await page.waitForFunction(() => window.game && window.game.party && window.game.party.state.connected && window.game.party.state.colors.length, null, { timeout: 30000 });
    return page;
  }
  async function clickSel(page, sel) {
    const el = await page.waitForSelector(sel, { timeout: 8000, state: 'visible' });
    const b = await el.boundingBox();
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    await page.waitForTimeout(150);
  }
  async function typeInto(page, sel, text) {
    await clickSel(page, sel);
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A');
    await page.keyboard.press('Backspace');
    await page.keyboard.type(String(text), { delay: 10 });
  }
  const until = (page, fn, arg, ms = 10000) => page.waitForFunction(fn, arg, { timeout: ms, polling: 100 }).then(() => true, () => false);
  const st = (p) => p.evaluate(() => { const g = window.game.play; return { me: g.me, phase: g.phase, hole: g.holeIndex, balls: g.balls(), golfers: g.golfers(), my: g.myBall(), strokes: g.strokes, gs: g.golfer.state, corr: g.S.corrections.length, fakeLag: g.net.state.fakeLag, rtt: g.net.state.rttMs, players: [...g.S.players.values()].map((q) => ({ id: q.id, name: q.name, color: q.color, character: q.character, away: q.away })) }; });
  const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, `qa-mp-${name}.png`) });
  // read-only recorder: every frame, what this screen shows of the other golfers + my own ball's start time
  const installRecorder = (page) => page.evaluate(() => {
    const g = window.game.play, rec = { golfers: {}, ballStart: [], ack: [], fps: [], last: performance.now() };
    window.__qa = rec;
    let wasRest = true, lastShotSeen = 0;
    const W = innerWidth, H = innerHeight;
    function f() {
      const now = performance.now(); rec.fps.push(now - rec.last); if (rec.fps.length > 600) rec.fps.shift(); rec.last = now;
      try {
        const gs = g.golfers();
        for (const [id, o] of Object.entries(gs)) {
          if (id === g.me) continue;
          const r = (rec.golfers[id] ||= { states: {}, visibleOnScreen: {}, minX: 1e9, maxX: -1e9, minZ: 1e9, maxZ: -1e9 });
          const s = g.screenOf({ x: o.x, y: o.y + 1, z: o.z }); const on = o.visible && !s.behind && s.x > 0 && s.x < W && s.y > 0 && s.y < H;
          r.states[o.state] = (r.states[o.state] || 0) + 1;
          if (on) r.visibleOnScreen[o.state] = (r.visibleOnScreen[o.state] || 0) + 1;
          r.minX = Math.min(r.minX, o.x); r.maxX = Math.max(r.maxX, o.x); r.minZ = Math.min(r.minZ, o.z); r.maxZ = Math.max(r.maxZ, o.z);
        }
        for (const t of document.querySelectorAll('.mp-tag')) if (t.style.display === 'block') (rec.tags ||= {})[t.textContent.split(' · ')[0].trim()] = 1;
        const b = g.myBall();
        if (wasRest && !b.atRest) rec.ballStart.push(now);
        wasRest = b.atRest;
        if (g.S.serverShotId > lastShotSeen) { lastShotSeen = g.S.serverShotId; rec.ack.push({ at: now, id: lastShotSeen }); }
      } catch { /* between holes */ }
      requestAnimationFrame(f);
    }
    requestAnimationFrame(f);
  });
  const rec = (p) => p.evaluate(() => window.__qa);
  const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

  const A = await openTab('A'), B = await openTab('B'), C = await openTab('C');
  const tabs = [A, B, C];
  const NAMES = ['Ada', 'Ben', 'Cy'], LAGS = [0, 50, 150];
  const chosen = [];
  let partyId = null;
  await step('start', async () => {
    // each tab: name (typed), colour and character (clicked)
    for (let i = 0; i < 3; i++) {
      const p = tabs[i];
      await typeInto(p, '#pl-name', NAMES[i]); await clickSel(p, '#pl-rename');
      const colors = await p.evaluate(() => [...document.querySelectorAll('#pl-colors button.sw:not([disabled])')].map((b) => b.dataset.color));
      const col = colors[(i * 2 + 1) % colors.length];
      await clickSel(p, `#pl-colors button.sw[data-color="${col}"]`);
      const chars = await p.evaluate(() => [...document.querySelectorAll('#pl-chars .ch')].map((b) => b.dataset.char));
      const ch = chars[(i + 1) % chars.length];
      await clickSel(p, `#pl-chars .ch[data-char="${ch}"]`);
      // fake lag for this tab (carries over to the game page)
      await typeInto(p, '#pl-lag', LAGS[i]); await clickSel(p, '#pl-lagapply');
      chosen.push({ name: NAMES[i], color: col, character: ch, lag: LAGS[i] });
    }
    await clickSel(A, '#pl-create');
    await until(A, () => window.game.party.state.party);
    partyId = await A.evaluate(() => window.game.party.state.partyId);
    for (const p of [B, C]) {
      await p.waitForTimeout(400);
      await clickSel(p, `.pl-join[data-id="${partyId}"]`);
      await until(p, () => window.game.party.state.party);
      for (let k = 0; k < 3; k++) {
        await clickSel(p, '#pl-ready');
        if (await until(p, () => { const S = window.game.party.state; const me = S.party && S.party.members.find((m) => m.id === S.id); return me && me.ready; }, null, 3000)) break;
      }
    }
    await until(A, () => { const b = document.getElementById('pl-start'); return b && !b.disabled; }, null, 5000);
    await A.waitForTimeout(800 + 300);
    await shot(A, '01-lobby');
    await clickSel(A, '#pl-start');
    for (const p of tabs) {
      await p.waitForURL(/island=play/, { timeout: 20000 });
      await p.waitForFunction(() => window.game && window.game.play && window.game.play.me && window.game.play.flow && window.game.play.S.players.size >= 3 && window.game.play.golfer, null, { timeout: 60000 });
    }
    await A.waitForTimeout(2500);
    const s = await Promise.all(tabs.map(st));
    check('start', s.every((x) => x.hole === 0 && x.phase === 'playing'), `all 3 tabs on ?island=play, hole ${s.map((x) => x.hole + 1).join('/')} phase ${s.map((x) => x.phase).join('/')}`);
    check('start', s.every((x) => x.players.length === 3), `each tab knows all 3 players (${s.map((x) => x.players.length).join('/')})`);
    let colOk = true, nameOk = true; const det = [];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      const who = s[i].players.find((q) => q.name === NAMES[j]);
      if (!who || who.color.toLowerCase() !== chosen[j].color.toLowerCase()) { colOk = false; det.push(`tab ${i} sees ${NAMES[j]} as ${who && who.color} (chose ${chosen[j].color})`); }
    }
    // the golfer meshes really are in that colour on every screen
    const meshCols = await Promise.all(tabs.map((p) => p.evaluate(() => { const out = {}; const g = window.game.play; for (const q of g.S.players.values()) { const cs = new Set(); q.golfer.traverse((o) => { if (o.isMesh && o.material && o.material.color) cs.add('#' + o.material.color.getHexString()); }); out[q.name] = [...cs]; } return out; })));
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) if (!(meshCols[i][NAMES[j]] || []).includes(chosen[j].color.toLowerCase())) { colOk = false; det.push(`tab ${i}: ${NAMES[j]}'s golfer has no ${chosen[j].color} part (${meshCols[i][NAMES[j]]})`); }
    check('start', colOk, `every tab draws every golfer in its chosen colour (${chosen.map((c) => `${c.name} ${c.color}`).join(', ')})${det.length ? ': ' + det.join('; ') : ''}`);
    // character: does the game show each player's chosen character anywhere (model, tag, scoreboard)?
    const charKnown = s.every((x) => x.players.every((q) => q.character === chosen[NAMES.indexOf(q.name)].character));
    const shown = await Promise.all(tabs.map((p) => p.evaluate((ch) => {
      const txt = document.body.innerText.toLowerCase(); const imgs = [...document.querySelectorAll('img')].map((i) => i.src).join(' ');
      return ch.map((c) => txt.includes(c.toLowerCase()) || imgs.includes(c));
    }, chosen.map((c) => c.character))));
    const modelDiffers = await A.evaluate(() => { const g = window.game.play; const sig = (m) => { let n = 0; m.traverse((o) => { if (o.isMesh) n += o.geometry.attributes.position.count; }); return n; }; return [...g.S.players.values()].map((q) => sig(q.golfer)); });
    check('start', charKnown, `each player's chosen character reaches the game (${chosen.map((c) => `${c.name}: ${c.character}`).join(', ')})`);
    check('start', shown.every((r) => r.every(Boolean)) || new Set(modelDiffers).size > 1,
      `chosen character visible on the play screen: name/portrait shown per tab ${JSON.stringify(shown)}, golfer models differ by character: ${new Set(modelDiffers).size > 1} (vertex counts ${modelDiffers.join('/')})`);
    // owner 2026-11-30: "I saw the other ball, not the other characters" -> every tab draws every player as the character they picked
    const drawn = await Promise.all(tabs.map((p) => p.waitForFunction((n) => { const g = window.game.play; const v = [...g.S.players.values()]; return v.length === n && v.every((q) => q.golfer && q.golfer.userData.character) ? v.map((q) => [q.name, q.golfer.userData.characterId]) : false; }, 3, { timeout: 20000 }).then((h) => h.jsonValue(), () => null)));
    const drawnOk = drawn.every((d) => d && d.every(([n, c]) => c === chosen[NAMES.indexOf(n)].character));
    check('start', drawnOk, `every tab draws every player as their chosen character model: ${JSON.stringify(drawn)}`);
    // owner 2026-12-01: other players' name tags wobbled when the camera turned. Turn the camera for 40 frames and
    // compare each visible tag with where that golfer's head projects through the camera as rendered: within 1.5 px.
    const wob = await A.evaluate(() => new Promise((res) => {
      const g = window.game.play, cam = window.game.app.camera, can = window.game.app.canvas, V = cam.position.clone();
      let n = 0, worst = 0, seen = 0, own = 0;
      const step = () => {
        for (const p of g.S.players.values()) {
          const t = document.querySelector(`.mp-tag[data-id="${p.id}"]`) || null;
          if (!t || t.style.display !== 'block') continue;
          if (p.id === g.me) { own++; continue; }
          const v = V.set(p.golferPos.x, p.golferPos.y + ((p.golfer.userData.height || 1.85) + 0.3), p.golferPos.z).project(cam);
          const x = (v.x + 1) / 2 * can.clientWidth, y = (1 - v.y) / 2 * can.clientHeight;
          worst = Math.max(worst, Math.hypot(parseFloat(t.style.left) - x, parseFloat(t.style.top) - y)); seen++;
        }
        g.cam.look(n < 20 ? 14 : -14, 0); // like moving the mouse sideways
        if (++n < 40) requestAnimationFrame(step); else res({ worst, seen, own });
      };
      requestAnimationFrame(step);
    }));
    check('golfers', wob.seen > 20 && wob.worst < 1.5 && wob.own === 0, `name tags stay on the golfers while the camera turns: worst ${wob.worst.toFixed(2)} px over ${wob.seen} tag-frames; own tag shown ${wob.own} times`);
    for (let i = 0; i < 3; i++) await shot(tabs[i], `02-tee-${'ABC'[i]}`);
    const lagNow = s.map((x) => x.fakeLag);
    check('same', lagNow[0] === 0 && lagNow[1] === 50 && lagNow[2] === 150, `fake lag per tab, each way: ${lagNow.join(' / ')} ms (round trips ${s.map((x) => x.rtt).join(' / ')} ms)`);
  });

  let ids = {};
  for (let i = 0; i < 3; i++) ids[NAMES[i]] = (await st(tabs[i])).me;
  for (const p of tabs) await installRecorder(p);
  for (const p of tabs) { await p.mouse.click(VW / 2, VH / 2); await p.waitForTimeout(300); }

  // ------------- A putts into B's ball (bump) with real mouse; measure how soon A's ball moves
  // under pointer lock every mouse move counts, so moves are relative to where the mouse was left (no jump back)
  const mpos = new Map();
  async function moveBy(p, px, py = 0) {
    const m = mpos.get(p) || { x: VW / 2, y: VH / 2 };
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(px), Math.abs(py)) / 25));
    for (let i = 1; i <= n; i++) { await p.mouse.move(m.x + (px * i) / n, m.y + (py * i) / n); await p.waitForTimeout(20); }
    m.x += px; m.y += py; mpos.set(p, m);
  }
  // free the cursor (Esc), put the mouse back in the middle, click to capture again: lets the next turn start in bounds
  async function recentre(p) {
    await p.keyboard.press('Escape'); await p.waitForTimeout(150); { const r = p.locator('#br-resume'); if (await r.isVisible()) await r.click(); } /* B1: Esc opens Settings; Resume, then the click recaptures */
    await p.mouse.move(VW / 2, VH / 2); mpos.set(p, { x: VW / 2, y: VH / 2 });
    await p.mouse.click(VW / 2, VH / 2); await p.waitForTimeout(250);
  }
  async function turnTo(p, targetYaw, get, sens, tol, canRecentre = true) {
    for (let k = 0; k < 8; k++) {
      const yaw = await p.evaluate(get);
      const d = wrap(targetYaw - yaw); if (Math.abs(d) < tol) return;
      let px = Math.round(-d / sens);
      const m = mpos.get(p) || { x: VW / 2, y: VH / 2 };
      if (canRecentre && (m.x + px < 20 || m.x + px > VW - 20)) { await recentre(p); }
      const m2 = mpos.get(p) || { x: VW / 2, y: VH / 2 };
      px = Math.max(20 - m2.x, Math.min(VW - 20 - m2.x, px));
      await moveBy(p, px);
      await p.waitForTimeout(200);
    }
  }
  async function aimAndAddress(p, targetYaw) {
    await turnTo(p, targetYaw, () => window.game.play.cam.yaw, 0.0032, 0.01);
    await recentre(p);
    await p.keyboard.press('e'); await p.waitForTimeout(400);
    await turnTo(p, targetYaw, () => window.game.play.golfer.aimYaw, 0.0032 * 0.6, 0.008, false);
    return p.evaluate(() => ({ state: window.game.play.golfer.state, aim: window.game.play.golfer.aimYaw }));
  }
  async function pullAndRelease(p, px) {
    await p.mouse.down();
    await moveBy(p, 0, px);
    await p.waitForTimeout(400); // at least two frames on a busy 3-tab machine between the backswing and the push
    // feature 11: push forward to hit, a smooth ~210 ms push (the hit lands on the last move, so the clock starts
    // just before it). On 3 SwiftShader tabs every awaited synthetic move waits about a frame (~190 ms), which would
    // make the push "too slow": the moves are sent on a timer instead (the swing reads each move's own time).
    const m = mpos.get(p), y0 = m.y, origin = await p.evaluate(() => performance.timeOrigin);
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const sent = [];
    for (let i = 1; i <= 3; i++) { sent.push(p.mouse.move(m.x, y0 - (130 * i) / 4)); await sleep(70); }
    const t = Date.now() - origin; // the page's performance.now() for this moment
    sent.push(p.mouse.move(m.x, y0 - 130)); m.y = y0 - 130;
    await Promise.all(sent);
    await p.waitForTimeout(40);
    await p.mouse.up();
    return t;
  }
  const shotTiming = async (p, tUp) => {
    await until(p, (t) => window.__qa.ballStart.some((s) => s > t) && window.__qa.ack.length && window.__qa.ack[window.__qa.ack.length - 1].at > t, tUp, 8000);
    const r = await rec(p);
    const start = r.ballStart.find((s) => s > tUp), ack = r.ack.filter((a) => a.at > tUp)[0];
    const fps = r.fps.slice(-120); const avg = fps.reduce((a, b) => a + b, 0) / Math.max(1, fps.length);
    return { local: start ? start - tUp : null, ack: ack ? ack.at - tUp : null, frameMs: avg };
  };

  let savedTagsB = {};
  let tagsBeforeLobby = null;
  let timingA = null, timingC = null, bumpInfo = {};
  await step('bump', async () => {
    const a = await st(A);
    const myB = a.my, bB = a.balls[ids.Ben];
    bumpInfo.bBefore = { ...bB };
    const target = Math.atan2(-(bB.x - myB.x), -(bB.z - myB.z));
    const ad = await aimAndAddress(A, target);
    await A.keyboard.press('1'); await A.waitForTimeout(250);
    const club = await A.evaluate(() => window.game.play.club);
    check('bump', ad.state === 'addressing' && club === 'putter' && Math.abs(wrap(ad.aim - target)) < 0.05, `Ada addressed with real input, putter (${club}), aimed at Ben's ball (aim error ${f2(Math.abs(wrap(ad.aim - target)))} rad)`);
    const tUp = await pullAndRelease(A, 26);
    timingA = await shotTiming(A, tUp);
    console.log(`     note: Ada's bump putt: ${JSON.stringify(await A.evaluate(() => window.game.play.S.log.filter((e) => e.type === 'swing' || e.type === 'myShot').slice(-2)))}`);
    // wait for a bump event on every tab and all balls at rest
    const got = await Promise.all(tabs.map((p) => until(p, () => window.game.play.S.log.some((e) => e.type === 'bump'), null, 8000)));
    await shot(B, '03-bump-B');
    const rested = await Promise.all(tabs.map((p) => until(p, () => Object.values(window.game.play.S.players).length >= 0 && window.game.play.myBall().atRest, null, 20000)));
    await A.waitForTimeout(2500);
    const s = await Promise.all(tabs.map(st));
    const ben = s.map((x) => x.balls[ids.Ben]), ada = s.map((x) => x.balls[ids.Ada]);
    const moved = dist2(ben[1], bumpInfo.bBefore);
    check('bump', got.every(Boolean) && moved > 0.15, `the bump happened: 'bump' event on tabs ${got.map((g) => (g ? 'y' : 'n')).join('')}, Ben's ball knocked ${f2(moved)} m (Ben's own screen)`);
    const spread = (arr) => Math.max(...arr.flatMap((p) => arr.map((q) => dist3(p, q))));
    const sb = spread(ben), sa = spread(ada);
    check('bump', sb < 0.05 && sa < 0.05, `after correction both bumped balls rest in the same place on all 3 screens: Ben's ball spread ${(sb * 100).toFixed(1)} cm, Ada's ${(sa * 100).toFixed(1)} cm (positions ${ben.map((b) => `${f2(b.x)},${f2(b.z)}`).join(' | ')})`);
    const corrA = s[0].corr, offs = await A.evaluate(() => window.game.play.offset);
    console.log(`     note: Ada's screen logged ${corrA} correction(s) after the bump; visual offset now ${offs.toFixed(4)} m`);
    bumpInfo.corrections = await A.evaluate(() => window.game.play.S.corrections.slice(0, 5));
    await shot(A, '04-after-bump-A');
  });

  await step('instant', async () => {
    // C (150 ms each way) drives with the suggested club: the ball must start on C's screen before the server answers
    const c = await st(C);
    const yaw0 = await C.evaluate(() => window.game.play.cam.yaw);
    const cupYaw = await C.evaluate(() => { const g = window.game.play, b = g.myBall(), cup = g.cup(); return Math.atan2(-(cup.x - b.x), -(cup.z - b.z)); });
    await aimAndAddress(C, cupYaw);
    const tUp = await pullAndRelease(C, 160);
    timingC = await shotTiming(C, tUp);
    const sw = 0.16 + 0.08 * (1 - 160 / 260);
    check('instant', timingC.local !== null && timingC.local < sw * 1000 + 3 * timingC.frameMs + 60,
      `Cy (150 ms each way): ball moves ${timingC.local && timingC.local.toFixed(0)} ms after the mouse release (downswing ${(sw * 1000).toFixed(0)} ms, frame ${timingC.frameMs.toFixed(0)} ms)`);
    check('instant', timingC.local !== null && timingC.ack !== null && timingC.ack - timingC.local > 200,
      `Cy's ball started ${timingC.ack && timingC.local ? (timingC.ack - timingC.local).toFixed(0) : '?'} ms before the server's snapshot confirmed the shot (prediction, not waiting for the server)`);
    if (timingA) check('instant', timingA.local !== null && timingC.local - timingA.local < 3 * Math.max(timingA.frameMs, timingC.frameMs) + 40,
      `same delay as with no lag: Ada (0 ms) ${timingA.local && timingA.local.toFixed(0)} ms vs Cy (150 ms) ${timingC.local && timingC.local.toFixed(0)} ms (downswing differs by power)`);
    // golfers: A and B saw C swinging; screenshot B mid flight
    await B.waitForTimeout(500); await shot(B, '05-cy-flight-B'); await shot(C, '05-cy-flight-C');
  });

  await step('golfers', async () => {
    // everyone runs a bit with W + Shift (real keys): each other tab must see them running, on screen
    await C.waitForFunction(() => window.game.play.myBall().atRest, null, { timeout: 30000 }).catch(() => {});
    for (const p of [A, B, C]) {
      const cy = await p.evaluate(() => { const g = window.game.play, c = g.cup(), q = g.golfer.position; return Math.atan2(-(c.x - q.x), -(c.z - q.z)); });
      await turnTo(p, cy, () => window.game.play.cam.yaw, 0.0032, 0.05);
    }
    for (const p of [A, B, C]) { await p.keyboard.down('Shift'); await p.keyboard.down('w'); }
    await A.waitForTimeout(1200);
    await shot(B, '06-running-B'); await shot(A, '06-running-A');
    await A.waitForTimeout(1300);
    for (const p of [A, B, C]) { await p.keyboard.up('w'); await p.keyboard.up('Shift'); }
    await A.waitForTimeout(800);
    // B now swings at its ball? Ben's ball was knocked: run Ben back to his ball is slow; Ada swings again instead
    // anyone not yet seen running on a screen: that viewer turns to face them and they run again (real input)
    const ranOn = (r, i, n) => { const g = r[i].golfers[ids[n]]; return g && ((g.visibleOnScreen.running || 0) + (g.visibleOnScreen.sprinting || 0)) > 0; };
    let r0 = await Promise.all(tabs.map(rec));
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      if (i === j || ranOn(r0, i, NAMES[j])) continue;
      const y = await tabs[i].evaluate((id) => { const g = window.game.play, q = g.golfers()[id], me = g.golfer.position; return Math.atan2(-(q.x - me.x), -(q.z - me.z)); }, ids[NAMES[j]]);
      await turnTo(tabs[i], y, () => window.game.play.cam.yaw, 0.0032, 0.05);
      const runner = tabs[j];
      await runner.keyboard.down('Shift'); await runner.keyboard.down('w'); await runner.waitForTimeout(1500); await runner.keyboard.up('w'); await runner.keyboard.up('Shift');
      await runner.waitForTimeout(500);
      console.log(`     retry: ${'ABC'[i]} turned to watch ${NAMES[j]} run again`);
      r0 = await Promise.all(tabs.map(rec));
    }
    const r = r0;
    const others = (i) => NAMES.filter((_, j) => j !== i);
    let runOk = true, swingOk = true; const det = [];
    for (let i = 0; i < 3; i++) for (const n of others(i)) {
      const g = r[i].golfers[ids[n]] || { states: {}, visibleOnScreen: {} };
      const ranOnScreen = (g.visibleOnScreen.running || 0) + (g.visibleOnScreen.sprinting || 0) > 0;
      const swung = (g.states.swinging || 0) > 0;
      det.push(`${'ABC'[i]} sees ${n}: states ${JSON.stringify(g.states)} on-screen ${JSON.stringify(g.visibleOnScreen)}`);
      if (!ranOnScreen) runOk = false;
      if (n !== 'Ben' && !swung) swingOk = false; // Ada and Cy swung so far
    }
    check('golfers', runOk, `every tab saw each other golfer running on screen: ${det.join(' ; ')}`);
    check('golfers', swingOk, `Ada's and Cy's swings were seen (state 'swinging') on the other tabs`);
  });

  await step('golfers', async () => {
    // Ben swings too (a short putt at his knocked ball, after running to it): the other tabs see Ben swinging
    const t0 = Date.now();
    for (let k = 0; k < 40 && Date.now() - t0 < 40000; k++) {
      const s = await st(B);
      if (await B.evaluate(() => window.game.play.canAddress())) break;
      const d = Math.atan2(-(s.my.x - s.golfers[ids.Ben].x), -(s.my.z - s.golfers[ids.Ben].z));
      await aimAndAddressLook(B, d);
      await B.keyboard.down('w'); await B.waitForTimeout(Math.min(900, 150 + 150 * dist2(s.my, s.golfers[ids.Ben]))); await B.keyboard.up('w');
      await B.waitForTimeout(200);
    }
    const cupYaw = await B.evaluate(() => { const g = window.game.play, b = g.myBall(), cup = g.cup(); return Math.atan2(-(cup.x - b.x), -(cup.z - b.z)); });
    const ad = await aimAndAddress(B, cupYaw);
    for (const p of [A, C]) { // the others look at Ben
      const y = await p.evaluate((id) => { const g = window.game.play, q = g.golfers()[id], c = g.cam.camera ? g.cam.camera.position : null, me = g.golfer.position; return Math.atan2(-(q.x - me.x), -(q.z - me.z)); }, ids.Ben);
      await turnTo(p, y, () => window.game.play.cam.yaw, 0.0032, 0.05);
    }
    await pullAndRelease(B, 40);
    await A.waitForTimeout(1500);
    const r = await Promise.all([A, C].map(rec));
    const sw = r.map((x) => (x.golfers[ids.Ben] || { states: {} }).states.swinging || 0);
    const swOn = r.map((x) => (x.golfers[ids.Ben] || { visibleOnScreen: {} }).visibleOnScreen.swinging || 0);
    check('golfers', ad.state === 'addressing' && sw.every((n) => n > 0), `Ben ran to his ball and swung: Ada saw ${sw[0]} swinging frames (${swOn[0]} on screen), Cy saw ${sw[1]} (${swOn[1]} on screen)`);
    await shot(A, '07-ben-swing-A');
  });
  async function aimAndAddressLook(p, targetYaw) { await turnTo(p, targetYaw, () => window.game.play.cam.yaw, 0.0032, 0.03); }

  await step('same', async () => {
    await Promise.all(tabs.map((p) => until(p, () => Object.values(window.game.play.balls()).every((b) => true) && window.game.play.myBall().atRest, null, 30000)));
    await A.waitForTimeout(2500);
    const s = await Promise.all(tabs.map(st));
    let worst = 0; const lines = [];
    for (const n of NAMES) {
      const ps = s.map((x) => x.balls[ids[n]]);
      const w = Math.max(...ps.flatMap((p) => ps.map((q) => dist3(p, q))));
      worst = Math.max(worst, w); lines.push(`${n} ${ps.map((p) => `${f2(p.x)},${f2(p.z)}`).join(' | ')} (spread ${(w * 100).toFixed(1)} cm)`);
    }
    if (worst >= 0.05) for (let i = 0; i < 3; i++) console.log(`     diag ${'ABC'[i]}: ` + JSON.stringify(await tabs[i].evaluate(() => { const g = window.game.play; return { sim: g.myBall(), drawn: g.balls()[g.me], offset: g.offset, shotId: g.S.shotId, srv: g.S.serverShotId, steps: g.S.steps, flowStatus: g.flow.status, corr: g.S.corrections.slice(-8), log: g.S.log.filter((e) => e.id === g.me || e.type === 'reject' || e.type === 'myShot').map((e) => e.type + (e.reason ? ':' + e.reason : '') + (e.club ? ':' + e.club : '')) }; })));
    check('same', worst < 0.05, `at rest, every ball is drawn in the same place on the 0 / 50 / 150 ms tabs (worst ${(worst * 100).toFixed(1)} cm): ${lines.join(' ; ')}`);
    const vis = s.every((x) => Object.values(x.balls).filter((b) => b.visible).length === 3);
    check('same', vis, `all 3 balls visible on every tab (${s.map((x) => Object.values(x.balls).filter((b) => b.visible).length).join('/')})`);
    const strokes = s.map((x) => NAMES.map((n) => x.balls[ids[n]].strokes).join(','));
    check('same', strokes.every((v) => v === strokes[0]), `stroke counts agree on every tab (${strokes.join(' / ')})`);
  });

  // ------------- B leaves mid-hole and comes back (same tab = same token)
  await step('hold', async () => {
    const before = await st(A);
    const bBall = before.balls[ids.Ben], bStrokes = bBall.strokes;
    savedTagsB = ((await rec(B)) || {}).tags || {};
    await B.goto('about:blank');
    const seen = await Promise.all([A, C].map((p) => until(p, (id) => { const q = window.game.play.S.players.get(id); return q && q.away && document.querySelector('#mp-mini').innerText.includes('(away)'); }, ids.Ben, 8000)));
    const tag = await A.evaluate((id) => { const t = document.querySelector(`.mp-tag[data-id="${id}"]`); return t ? t.textContent : null; }, ids.Ben);
    check('hold', seen.every(Boolean), `Ben closed the game page: Ada and Cy show him away (mini board "(away)"; tag "${tag}")`);
    await shot(A, '08-ben-away-A');
    // game continues for the others: Ada walks, snapshots keep coming, Cy can shoot
    const t1 = await A.evaluate(() => window.game.play.S.lastSnapAt);
    const g0 = (await st(A)).golfers[ids.Ada];
    await A.keyboard.down('d'); await A.waitForTimeout(900); await A.keyboard.up('d');
    const g1 = (await st(A)).golfers[ids.Ada];
    const seenOnC = await C.evaluate((id) => window.game.play.golfers()[id], ids.Ada);
    await A.waitForTimeout(500);
    const t2 = await A.evaluate(() => window.game.play.S.lastSnapAt);
    check('continue', t2 > t1 && dist2(g0, g1) > 0.5, `with Ben gone Ada keeps getting snapshots and moves ${f2(dist2(g0, g1))} m; Cy sees her at ${f2(seenOnC.x)},${f2(seenOnC.z)}`);
    await B.waitForTimeout(5000);
    await B.goto(`${BASE}?island=play`);
    await B.waitForFunction(() => window.game && window.game.play && window.game.play.me && window.game.play.flow, null, { timeout: 30000 });
    await B.waitForTimeout(2000);
    const b2 = await st(B);
    const back = await A.evaluate((id) => window.game.play.S.log.some((e) => e.type === 'back' && e.id === id), ids.Ben);
    check('hold', b2.me === ids.Ben && b2.strokes === bStrokes && dist3(b2.my, bBall) < 0.05 && back,
      `Ben reopened ?island=play in the same tab: same player (${b2.me}), strokes ${b2.strokes} (was ${bStrokes}), ball ${f2(dist3(b2.my, bBall))} m from where it was held, Ada saw 'back': ${back}`);
    await shot(B, '09-ben-back-B');
    await installRecorder(B);
    await B.mouse.click(VW / 2, VH / 2);
  });

  // ------------- a late-joining bot finishes: the 45 s timer, penalties, the scoreboard on every screen
  await step('scoring', async () => {
    const L = createBot({ url: WS, name: 'Late', root: ROOT, play: true });
    await L.ready;
    const j = await L.joinParty(partyId).catch(() => null);
    const w = await L.waitFor((m) => m.t === 'g_welcome', 8000).catch(() => null);
    const inTabs = await Promise.all(tabs.map((p) => until(p, () => [...window.game.play.S.players.values()].some((q) => q.name === 'Late'), null, 5000)));
    console.log(`     late join: ${w && !w.error ? 'joined the running game' : 'FAILED'}; seen on tabs ${inTabs.map((v) => (v ? 'y' : 'n')).join('')}`);
    const sunk = await L.waitFor((m) => m.t === 'g_event' && m.type === 'sunk', 150000).catch(() => null);
    if (!sunk) { check('scoring', false, 'the late bot never finished hole 1'); return; }
    await A.waitForTimeout(1500);
    const timers = await Promise.all(tabs.map((p) => p.evaluate(() => ({ text: document.getElementById('mp-timer').textContent, end: window.game.play.S.timerEnd }))));
    check('scoring', timers.every((t) => t.end === sunk.timerEnd) && sunk.timerEnd - sunk.st === 45000 && timers.every((t) => /^4[0-5] s to finish the hole$/.test(t.text)),
      `first player in: timer ends +${sunk.timerEnd - sunk.st} ms; every tab shows ${timers.map((t) => `"${t.text}"`).join(' ')}`);
    await shot(A, '10-timer-A');
    const ends = await Promise.all(tabs.map((p) => until(p, () => window.game.play.phase === 'scores', null, 60000)));
    const tEnd = L.events.find((e) => e.type === 'holeEnd');
    // wait until every tab has drawn the same board (each tab draws it when its own snapshot arrives), up to 10 s
    const boardText = () => { const t = document.getElementById('mp-board-table'); return t ? t.innerText.replace(/\(you\)/g, '').replace(/\s+/g, ' ') : null; };
    for (let i = 0; i < 50; i++) { const tx = await Promise.all(tabs.map((p) => p.evaluate(boardText))); if (tx[0] && tx.every((x) => x === tx[0])) break; await A.waitForTimeout(200); }
    const boards = await Promise.all(tabs.map((p) => p.evaluate(() => { const t = document.getElementById('mp-board-table'); const b = document.getElementById('mp-board'); return { text: t ? t.innerText.replace(/\(you\)/g, '').replace(/\s+/g, ' ') : null, shown: b && getComputedStyle(b).display !== 'none' }; })));
    for (let i = 0; i < 3; i++) await shot(tabs[i], `11-hole1-board-${'ABC'[i]}`);
    // the server ends the hole on its first tick after the timer runs out: never early, and under load a tick can be a
    // few hundred ms late (once 180 ms, 2026-12-01), so allow up to 1 s late
    const lateMs = tEnd ? tEnd.st - sunk.timerEnd : null;
    check('scoring', ends.every(Boolean) && tEnd && lateMs >= 0 && lateMs < 1000, `hole 1 ended ${tEnd ? tEnd.st - sunk.st : '?'} ms after the first finish (the others never finished; ${lateMs} ms after the timer, limit 0-1000)`);
    check('scoring', boards.every((b) => b.shown && b.text && b.text === boards[0].text), `scoreboard between holes shown and identical on all 3 tabs (ignoring "(you)"): ${JSON.stringify(boards[0].text)}`);
    if (tEnd) {
      const res = tEnd.result, par = course[0].par;
      const pen = NAMES.map((n) => res[ids[n]]);
      check('scoring', pen.every((r) => r && r.penalty && r.orderPts === 0 && r.strokes === Math.max(par + 3, r.strokes) && r.strokes >= par + 3),
        `Ada/Ben/Cy unfinished: ${pen.map((r) => r && `${r.strokes} (penalty ${r.penalty}, order ${r.orderPts}, ${r.pts} pts)`).join(' · ')}`);
      const lr = res[w.you];
      check('scoring', lr && lr.place === 1 && lr.pts === 5 + parPoints(sunk.strokes, par), `Late finished 1st in ${sunk.strokes} on par ${par}: ${lr && lr.pts} pts (5 + ${parPoints(sunk.strokes, par)})`);
    }
    // hole 2 and the final board
    await Promise.all(tabs.map((p) => until(p, () => window.game.play.phase === 'playing' && window.game.play.holeIndex === 1, null, 20000)));
    await A.waitForTimeout(1500);
    const h2 = await Promise.all(tabs.map(st));
    check('start', h2.every((x) => x.hole === 1), `after the scoreboard every tab moved on to hole 2 together (${h2.map((x) => x.hole + 1).join('/')})`);
    await shot(A, '12-hole2-A');
    const fin = await Promise.all(tabs.map((p) => until(p, () => window.game.play.phase === 'final', null, 300000)));
    console.log(`     final reached on tabs: ${fin.map((v) => (v ? 'y' : 'n')).join('')}; Late events ${L.events.filter((e) => e.id === w.you).map((e) => e.type).join(',')}`);
    await A.waitForTimeout(1000);
    const fb = await Promise.all(tabs.map((p) => p.evaluate(() => ({ phase: window.game.play.phase, hole: window.game.play.holeIndex, timer: document.getElementById('mp-timer').textContent, shown: getComputedStyle(document.getElementById('mp-board')).display !== 'none', text: (document.getElementById('mp-board-table') || {}).innerText, title: (document.getElementById('mp-board-title') || {}).textContent, lobby: !!document.getElementById('mp-lobby') }))));
    const finalBots = finalOf(L);
    for (let i = 0; i < 3; i++) await shot(tabs[i], `13-final-${'ABC'[i]}`);
    const norm = (t) => (t || '').replace(/\(you\)/g, '').replace(/\s+/g, ' ');
    check('scoring', fin.every(Boolean) && fb.every((b) => b.shown && norm(b.text) === norm(fb[0].text) && b.title === fb[0].title && b.lobby),
      `server sent 'final' (${!!finalOf(L)}); tabs phase ${fb.map((b) => `${b.phase}/hole ${b.hole + 1}/timer "${b.timer}"/board shown ${b.shown}`).join(', ')}; final scoreboard identical on all 3 tabs, title "${fb[0].title}", Back-to-lobby button on each: ${JSON.stringify(norm(fb[0].text))}`);
    if (finalBots) {
      const rows = finalBots.board.rows;
      check('scoring', rows.every((r) => r.total === r.holes.reduce((s, h) => s + (h ? h.pts : 0), 0)) && rows[0].name === 'Late', `final: totals add up (${rows.map((r) => `${r.name} ${r.total}`).join(', ')}), winner ${rows[0].name}`);
    }
    // name tags: judged now, while every tab is still on the play page (Ada leaves for the lobby next)
    tagsBeforeLobby = await Promise.all(tabs.map(rec));
    // back to the lobby with a real click; the URL is polled (waitForURL's load wait was unreliable here)
    if (!fb[0].lobby) { check('scoring', false, 'no "Back to the lobby" button on the final screen'); L.close(); return; }
    await clickSel(A, '#mp-lobby');
    const okUrl = await waitUntil(() => /island=party/.test(A.url()), 10000, 100);
    const okUi = okUrl && await until(A, () => window.game && window.game.party && window.game.party.state.connected, null, 30000);
    if (!okUi) { const diag = await Promise.race([A.evaluate(() => ({ rs: document.readyState, url: location.href, game: window.game ? Object.keys(window.game) : null, conn: window.game && window.game.party ? window.game.party.state.connected : null })).catch((e) => 'eval threw: ' + e.message.split('\n')[0]), sleep(4000).then(() => 'evaluate hung 4 s')]); console.log('     lobby diag: ' + JSON.stringify(diag)); }
    check('scoring', !!okUrl && okUi, `"Back to the lobby" click takes Ada to ?island=party (url ${A.url().replace(BASE, '/')}, lobby UI ready: ${okUi})`);
    await shot(A, '14-lobby-after-A');
    L.close();
  });
  { const r = tagsBeforeLobby || await Promise.all(tabs.map(rec)); r[1] = { ...r[1], tags: { ...savedTagsB, ...((r[1] && r[1].tags) || {}) } }; const ok = r.every((x, i) => NAMES.every((n, j) => (j === i ? !(x && x.tags && x.tags[n]) : x && x.tags && x.tags[n]))); check('golfers', ok, `name tags over the OTHER players on every tab, never over your own (owner 2026-12-01): ${r.map((x) => Object.keys((x && x.tags) || {}).join('|')).join(' ; ')}`); }
  console.log(`     shot timing A ${JSON.stringify(timingA)} C ${JSON.stringify(timingC)}; corrections on A ${JSON.stringify(bumpInfo.corrections)}`);
  if (errors.length) console.log('     console errors:\n       ' + errors.slice(0, 15).join('\n       '));
  check('start', errors.filter((e) => /pageerror/.test(e)).length === 0, `no page errors in any tab (${errors.length} console errors)`);
  await browser.close();
}

// =============================================================== Part D: earlier tests
if (!has('--skip-old')) {
  for (const f of ['01-ball-and-putt', '02-terrain-and-surfaces', '03-hole-flow', '04-golfer', '05-clubs', '05b-golfer-with-clubs', '07a-party-lobby']) {
    // with --skip-old each test marks its own "earlier tests still pass" line as failed: that is not a real failure here
    // (every earlier test is run here anyway); backlog lines are not checklist items either.
    // 07a: its test expects Start to load ?island=hole; feature 07's spec moves Start to ?island=play (checked in Part C),
    // so only those two destination lines (and the checklist summary line they fail) are ignored for 07a.
    const ignore07a = /hole island loaded|clients reached the hole island|goes to the hole island/;
    const runOld = () => {
      const r = spawnSync('node', [path.join(ROOT, 'features', f, 'test.mjs'), String(port), '--skip-old'], { encoding: 'utf8', timeout: 900000 });
      const fails = (r.stdout || '').split('\n').map((l) => l.trim()).filter((l) => /FAIL/.test(l) && !/skipped \(--skip-old\)|still pass|earlier features' tests|\(backlog/.test(l) && !(f === '07a-party-lobby' && ignore07a.test(l)));
      // a test that exits 0 passes by its own judgement (its "[FAIL] (...)" lines are its backlog notes)
      return { r, fails: r.status === 0 ? [] : r.status === null ? ['timed out'] : fails, notes: fails };
    };
    let { r, fails, notes } = runOld(), note = '';
    // a timing check can trip when the machine is busy: one rerun, and a pass on the rerun is reported as flaky
    if (fails.length) { const first = fails.slice(0, 2).join(' / '); ({ r, fails, notes } = runOld()); note = fails.length ? ' (failed twice)' : ` (flaky: failed once then passed on a rerun; first run: ${first})`; }
    check('old', !fails.length, `${f} test exit ${r.status}${fails.length ? ': ' + fails.slice(0, 4).join(' / ') : notes.length ? ' (its own backlog / --skip-old' + (f === '07a-party-lobby' ? ' / old ?island=hole destination' : '') + ' lines only)' : ''}${note}`);
  }
}

// ---------------------------------------------------------------- summary
console.log('\n==== feature 07 checklist');
for (const [k, label] of Object.entries(ITEMS)) {
  const r = results[k];
  console.log(`${!r ? 'SKIP' : r.pass ? 'PASS' : 'FAIL'}  ${label}`);
}
console.log('SKIP  owner played it with at least one friend and approved (owner only)');
fs.writeFileSync(path.join(SHOTS, 'qa-mp-results.json'), JSON.stringify(results, null, 2));
process.exit(Object.values(results).every((r) => r.pass) ? 0 : 1);
