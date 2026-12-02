// Feature 07: the server side of a multiplayer game (Node ESM). It runs the SAME physics files as the browser
// (02 terrain physics via 03's hole flow, 05's clubs) for every player's ball, at the same fixed step.
//
//   const host = createGameHost({ root, send, clients, parties })
//   host.start(party, members)      the lobby's Start: make a game for this party (members = client objects)
//   host.lateJoin(party, c)         a player joins a party that is already playing (true if added)
//   host.handle(c, msg)             messages whose t starts with 'g_' (returns true if handled)
//   host.drop(c)                    a socket went away: hold their place for RULES.holdMs (decision 22)
//   host.has(partyId)               a game is running for this party (keep the party alive)
//
// Messages (client -> server)
//   g_join   {}                                       this tab (by its hello token) enters its game
//   g_shot   { shotId, dir:{x,z}, power, club, gx, gz, curve?, wt? } (wt: feature 12, the server time (ms) this screen
//                                                     believed it was at impact; the server takes its OWN wind at that time,
//                                                     clamped to the last WIND_LAG_MS, so a shot hit as the wind shifts matches) (curve: feature 11's hook/slice, m/s², |curve| <= MAX_CURVE, 0 for putts) a shot from the golfer at gx,gz. NO ball position is ever
//                                                     taken from a client: the ball is wherever the server has it
//   g_golfer { p:[x,y,z], f, st, sp, gr, sa }          your golfer (feet, facing, state, speed, grounded, swing angle)
// Messages (server -> client)
//   g_welcome { you, partyId, players, course, hole, phase, wind }
//   g_snap    { st, hole, phase, timerEnd, phaseEnd, balls:[...], golfers:[...], board, wind }   20 per second
//             wind: feature 12's state object (features/12-wind/wind.js): the hole's wind, the shift easing now and
//             when the next one starts; every screen draws windAt(wind, serverTime)
//   g_event   { type: 'shot'|'sunk'|'oob'|'bump'|'holeEnd'|'final'|'join'|'away'|'back'|'released', ... }
//   g_shotReject { shotId, reason }
//
// Golf carts (06) are not built yet (decision 27): a cart list would be stepped and snapshotted next to the golfers
// (see CARTS below); nothing else here needs to change for them.
import fs from 'node:fs';
import path from 'node:path';
import { createHoleFlow, FIXED_DT } from '../03-hole-flow/hole-flow.js';
import { createClubs, clubById } from '../05-clubs/clubs.js';
import { MAX_CURVE } from '../11-swing-tempo/swing.js';
import { GOLFER_TUNING } from '../04-golfer/golfer-physics.js';
import { newHoleWind, stepWind, windAt, windAccel, parseWindParam } from '../12-wind/wind.js';
import { COURSE, RULES, scoreHole, collideBalls, holeForSlot } from './rules.js';

const SNAP_EVERY = 6; // steps (120 Hz physics -> 20 snapshots per second)
const r3 = (v) => Math.round(v * 1000) / 1000;
const fin = (v) => typeof v === 'number' && isFinite(v);
const WIND_LAG_MS = 600; // feature 12: how far back a shot's impact time may be (lag); older is clamped to this
// feature 12: GOLF_WIND=0 turns the wind off (tests), GOLF_WIND=15 or 15@90 fixes it; GOLF_WIND_EVERY=s shifts every s
function windOptsFromEnv() {
  const env = (typeof process !== 'undefined' && process.env) || {};
  const o = parseWindParam(env.GOLF_WIND);
  if (env.GOLF_WIND_EVERY && Number(env.GOLF_WIND_EVERY) > 0) o.everySec = Number(env.GOLF_WIND_EVERY);
  return o;
}

function loadCourse(root) {
  return COURSE.map((url) => {
    const def = JSON.parse(fs.readFileSync(path.join(root, url), 'utf8'));
    const terrain = def.terrain || JSON.parse(fs.readFileSync(path.join(root, def.terrainUrl), 'utf8'));
    return { ...def, terrain, url };
  });
}

export function createGameHost({ root, send, clients, parties, now = () => Date.now(), wind: windOpts = windOptsFromEnv(), rand = Math.random }) {
  const course = loadCourse(root);
  const games = new Map(); // partyId -> game

  function makePlayer(game, c, slot) {
    return {
      id: c.id, token: c.token || null, name: c.name, color: c.color, character: c.character, slot,
      conn: null, away: false, awayUntil: 0, released: false, joinedHole: game.holeIndex,
      flow: null, clubs: null, shotId: 0, seq: 0, golfer: null, golferAt: 0, holes: course.map(() => null), total: 0,
    };
  }
  function setupHole(game, p) {
    const hole = course[game.holeIndex];
    p.flow = createHoleFlow(holeForSlot(hole, p.slot));
    p.clubs = createClubs(p.flow);
    p.seq = 0;
    // every golfer exists from the start of the hole, standing behind their ball facing the cup, so other players
    // see them even before their own screen sends a position (a background browser tab sends none: owner, 2026-11-30)
    { const b = p.flow.ball.position, c = p.flow.cup || b, dx = c.x - b.x, dz = c.z - b.z, L = Math.hypot(dx, dz) || 1;
      p.golfer = { p: [r3(b.x - dx / L * 1.2), r3(b.y), r3(b.z - dz / L * 1.2)], f: r3(Math.atan2(-dx, -dz)), st: 'walking', sp: 0, gr: true, sa: 0, def: true }; }
    p.flow.on('outOfBounds', (e) => event(game, { type: 'oob', id: p.id, cause: e.cause, strokes: e.strokes }));
    p.flow.on('sunk', (e) => {
      game.finishers.push({ id: p.id, strokes: e.strokes });
      if (game.finishers.length === 1) game.timerEnd = now() + RULES.holeTimerMs;
      event(game, { type: 'sunk', id: p.id, strokes: e.strokes, place: game.finishers.length, timerEnd: game.timerEnd });
    });
  }
  const live = (game) => game.players.filter((p) => !p.released);

  function start(party, members) {
    stop(party.id);
    const game = { id: party.id, party, holeIndex: 0, phase: 'playing', timerEnd: 0, phaseEnd: 0, finishers: [], players: [], step: 0, acc: 0, last: now(), boardKey: '', board: null, wind: newHoleWind(rand, now(), windOpts) };
    members.forEach((c, i) => game.players.push(makePlayer(game, c, i)));
    for (const p of game.players) setupHole(game, p);
    game.board = board(game);
    game.timer = setInterval(() => tick(game), 4);
    games.set(party.id, game);
    console.log(`[game] started ${party.id}: ${game.players.map((q) => `${q.name}:${String(q.token).slice(0, 6)}`).join(', ')}`);
    return game;
  }
  function stop(id) { const g = games.get(id); if (g) { clearInterval(g.timer); games.delete(id); } }

  function freeSlot(game) { const used = new Set(live(game).map((p) => p.slot)); for (let s = 0; s < RULES.maxPlayers; s++) if (!used.has(s)) return s; return -1; }
  function lateJoin(party, c) {
    const game = games.get(party.id);
    if (!game) return false;
    // this tab is already in the game (held while away): it comes back as the same player, never a second one
    const mine = findByToken(c.token);
    if (mine && mine.game === game) return true;
    if (game.phase === 'final' || live(game).length >= RULES.maxPlayers) return false;
    const slot = freeSlot(game);
    if (slot < 0) return false;
    const p = makePlayer(game, c, slot);
    game.players.push(p);
    setupHole(game, p);
    event(game, { type: 'join', id: p.id, name: p.name });
    return true;
  }

  function findByToken(token) {
    if (!token) return null;
    for (const game of games.values()) for (const p of game.players) if (!p.released && p.token === token) return { game, p };
    return null;
  }
  function findByConn(c) {
    for (const game of games.values()) for (const p of game.players) if (p.conn === c) return { game, p };
    return null;
  }

  function welcome(game, p) {
    return { t: 'g_welcome', you: p.id, partyId: game.id, partyName: game.party.name, course: COURSE, hole: game.holeIndex, phase: game.phase, players: game.players.filter((q) => !q.released).map(info), rules: { holeTimerMs: RULES.holeTimerMs, holdMs: RULES.holdMs }, wind: game.wind };
  }
  const info = (q) => ({ id: q.id, name: q.name, color: q.color, character: q.character, slot: q.slot });

  function handle(c, msg) {
    switch (msg.t) {
      case 'g_join': {
        const f = findByToken(c.token);
        if (!f) {
          console.log(`[game] no_game for client ${c.id} token ${String(c.token).slice(0, 6)}; games: ${[...games.values()].map((g) => g.players.map((q) => `${q.name}:${String(q.token).slice(0, 6)}${q.released ? '(released)' : ''}`).join(',')).join(' | ') || 'none'}`);
          send(c, { t: 'g_welcome', error: 'no_game', text: 'No game to rejoin: back to the lobby.' }); return true;
        }
        const { game, p } = f;
        const wasAway = p.away;
        p.conn = c; p.away = false; p.awayUntil = 0;
        // keep the party alive with this connection in it (late joins find it in the list)
        const party = parties.get(game.id);
        if (party) { c.partyId = party.id; if (!party.players.includes(c.id)) party.players.push(c.id); if ((c.token && c.token === party.hostToken) || !party.players.includes(party.hostId)) party.hostId = c.id; }
        c.name = p.name; c.color = p.color; c.character = p.character;
        send(c, welcome(game, p));
        if (wasAway) event(game, { type: 'back', id: p.id, name: p.name });
        return true;
      }
      case 'g_shot': {
        const f = findByConn(c); if (!f) return true;
        const { game, p } = f;
        const reject = (reason) => send(c, { t: 'g_shotReject', shotId: msg.shotId, reason, ...ballOf(p) });
        if (game.phase !== 'playing') return reject('not_playing'), true;
        if (p.flow.status !== 'playing') return reject('sunk'), true;
        if (!p.flow.ball.atRest) return reject('moving'), true;
        const d = msg.dir || {}, club = clubById(msg.club);
        if (!fin(d.x) || !fin(d.z) || !fin(msg.power) || msg.power <= 0 || msg.power > 1 || !club || !Number.isInteger(msg.shotId) || msg.shotId <= p.shotId) return reject('bad'), true;
        // the golfer must be standing by the ball (where the server has the ball, not where the client says)
        const b = p.flow.ball.position, reach = GOLFER_TUNING.addressReach + 1.5;
        if (!fin(msg.gx) || !fin(msg.gz) || Math.hypot(msg.gx - b.x, msg.gz - b.z) > reach) return reject('far'), true;
        if (p.golfer && !p.golfer.def && Math.hypot(p.golfer.p[0] - b.x, p.golfer.p[2] - b.z) > reach + 8) return reject('far'), true;
        // feature 11: the swing's curve (the client judged the swing; the server checks the range and runs it)
        const curve = msg.curve === undefined ? 0 : msg.curve;
        if (!fin(curve) || Math.abs(curve) > MAX_CURVE + 1e-9 || (!club.air && curve !== 0)) return reject('bad'), true;
        // feature 12: the server's own wind at the moment of impact (the client's impact time, never older than
        // WIND_LAG_MS and never in the future); putts are never pushed
        const t = now(), wt = fin(msg.wt) ? Math.min(t, Math.max(t - WIND_LAG_MS, msg.wt)) : t;
        const wacc = club.air ? windAccel(windAt(game.wind, wt)) : null;
        if (!p.clubs.shoot({ x: d.x, z: d.z }, msg.power, club, curve, wacc)) return reject('bad'), true;
        p.shotId = msg.shotId; p.seq = 0;
        event(game, { type: 'shot', id: p.id, shotId: p.shotId, club: club.id, strokes: p.flow.strokes, wt, wind: wacc });
        return true;
      }
      case 'g_golfer': {
        const f = findByConn(c); if (!f) return true;
        const { p } = f, a = msg.p;
        if (!Array.isArray(a) || a.length !== 3 || !a.every(fin)) return true;
        p.golfer = { p: a.map(r3), f: fin(msg.f) ? r3(msg.f) : 0, st: String(msg.st || 'walking').slice(0, 16), sp: fin(msg.sp) ? r3(msg.sp) : 0, gr: !!msg.gr, sa: fin(msg.sa) ? r3(msg.sa) : 0, cl: ['putter', 'chipper', 'driver'].includes(msg.cl) ? msg.cl : undefined };
        p.golferAt = now();
        return true;
      }
      default: return false;
    }
  }

  /** The player chose to leave mid-game (Esc menu > Back to the lobby): gone at once, no place held (owner bug
   *  2026-12-01: they used to come straight back as a duplicate). True if this connection was in a game. */
  function release(c) {
    const f = findByConn(c);
    if (!f) return false;
    const { game, p } = f;
    p.conn = null; p.away = false; p.released = true;
    event(game, { type: 'released', id: p.id, name: p.name });
    game.board = board(game);
    return true;
  }
  function drop(c) {
    const f = findByConn(c);
    if (!f) return;
    const { game, p } = f;
    p.conn = null; p.away = true; p.awayUntil = now() + RULES.holdMs;
    event(game, { type: 'away', id: p.id, name: p.name, until: p.awayUntil });
  }

  function event(game, ev) {
    ev.st = now();
    for (const p of game.players) if (p.conn) send(p.conn, { t: 'g_event', ...ev });
  }
  function ballOf(p) {
    const b = p.flow.ball;
    return { id: p.id, p: [r3(b.position.x), r3(b.position.y), r3(b.position.z)], v: [r3(b.velocity.x), r3(b.velocity.y), r3(b.velocity.z)], r: b.atRest ? 1 : 0, sh: p.shotId, q: p.seq, s: p.flow.strokes, stat: p.flow.status };
  }

  function board(game) {
    return {
      holes: course.map((h) => ({ name: h.name, par: h.par })),
      rows: live(game).map((p) => ({ id: p.id, name: p.name, color: p.color, holes: p.holes, total: p.total, away: p.away }))
        .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name)),
    };
  }

  function endHole(game) {
    const hole = course[game.holeIndex];
    const players = live(game);
    const done = new Set(game.finishers.map((f) => f.id));
    const finishers = game.finishers.filter((f) => players.some((p) => p.id === f.id));
    const unfinished = players.filter((p) => !done.has(p.id)).map((p) => ({ id: p.id, strokes: p.flow.strokes }));
    const res = scoreHole(hole.par, finishers, unfinished);
    for (const p of players) { p.holes[game.holeIndex] = res[p.id]; p.total = p.holes.reduce((s, h) => s + (h ? h.pts : 0), 0); }
    game.board = board(game);
    const last = game.holeIndex >= course.length - 1;
    game.phase = last ? 'final' : 'scores';
    game.phaseEnd = last ? 0 : now() + RULES.scoresMs;
    event(game, { type: last ? 'final' : 'holeEnd', hole: game.holeIndex, phase: game.phase, phaseEnd: game.phaseEnd, result: res, board: game.board });
    snapshot(game); // the new phase reaches every screen now, not at the next snapshot step
    if (last) {
      // back to the lobby: the party is a lobby again (players come back to it from the final scoreboard)
      const party = parties.get(game.id);
      if (party) party.state = 'lobby';
    }
  }
  function nextHole(game) {
    game.holeIndex++; game.phase = 'playing'; game.timerEnd = 0; game.phaseEnd = 0; game.finishers = [];
    game.wind = newHoleWind(rand, now(), windOpts); // feature 12: new wind each hole
    for (const p of live(game)) setupHole(game, p);
    game.board = board(game);
  }

  function tick(game) {
    const t = now();
    // released players: place held for RULES.holdMs, then gone (they rejoin from the lobby)
    for (const p of game.players) if (p.away && !p.released && t > p.awayUntil) {
      p.released = true; event(game, { type: 'released', id: p.id, name: p.name });
      game.board = board(game);
    }
    if (!game.players.some((p) => !p.released)) { stop(game.id); const party = parties.get(game.id); if (party && !party.players.length) parties.delete(game.id); return; }
    if (game.phase === 'final') {
      if (!game.players.some((p) => p.conn)) { if (!game.finalT) game.finalT = t; if (t - game.finalT > 30000) stop(game.id); } else game.finalT = 0;
      // no physics any more, but keep telling every screen the match is over (4 per second): a tab that missed the
      // 'final' event, or reconnects now, still gets phase 'final' and the final board
      if (!game.finalSnapAt || t - game.finalSnapAt >= 250) { game.finalSnapAt = t; snapshot(game); }
      game.last = t; return;
    }
    if (game.phase === 'playing') stepWind(game.wind, t, rand, windOpts); // feature 12: the wind shifts now and then
    game.acc += Math.min(250, t - game.last); game.last = t;
    const stepMs = FIXED_DT * 1000;
    while (game.acc >= stepMs) {
      game.acc -= stepMs;
      stepOnce(game);
      game.step++;
      if (game.step % SNAP_EVERY === 0) snapshot(game);
    }
  }
  const CARTS = []; // feature 06: carts would be stepped here and added to the snapshot
  function stepOnce(game) {
    const players = live(game);
    if (game.phase === 'playing') {
      for (const p of players) { p.clubs.step(); p.seq++; }
      const inPlay = players.filter((p) => p.flow.status === 'playing');
      const hits = collideBalls(inPlay.map((p) => p.flow));
      for (const [i, j] of hits) event(game, { type: 'bump', a: inPlay[i].id, b: inPlay[j].id });
      const t = now();
      const allDone = players.length && players.every((p) => p.flow.status !== 'playing');
      if (allDone || (game.timerEnd && t >= game.timerEnd)) endHole(game);
    } else if (game.phase === 'scores' && now() >= game.phaseEnd) nextHole(game);
  }
  function snapshot(game) {
    const players = live(game);
    const key = JSON.stringify(game.board);
    const msg = {
      t: 'g_snap', st: now(), step: game.step, hole: game.holeIndex, phase: game.phase, timerEnd: game.timerEnd, phaseEnd: game.phaseEnd,
      balls: players.map(ballOf),
      golfers: players.filter((p) => p.golfer).map((p) => ({ id: p.id, ...p.golfer, away: p.away })),
      players: players.map((p) => ({ ...info(p), away: p.away, awayUntil: p.awayUntil })),
      carts: CARTS,
      board: game.board,
      wind: game.wind,
    };
    game.boardKey = key;
    for (const p of players) if (p.conn) send(p.conn, msg);
  }

  return {
    start, lateJoin, handle, drop, release, stop,
    has: (id) => games.has(id),
    get games() { return games; },
    course,
  };
}
