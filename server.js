// Golf with friends server: static files + three.js vendor mapping + a WebSocket on ONE port.
// The WebSocket at /ws carries the party lobby (feature 07a, adapted from Linkbreak's server.js).
// Usage: node server.js [--port 8080] [--lag <ms>] [--jitter <ms>] [--heartbeat <ms>]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { createGameHost } from './features/07-multiplayer/game-server.js';
import { handleBugReports } from './features/B1-bug-reports/server-routes.js'; // B1: /api/bug-report(s)

const ROOT = path.dirname(fileURLToPath(import.meta.url));
function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 && process.argv[i + 1] != null ? process.argv[i + 1] : def;
}
const PORT = parseInt(arg('port', process.env.PORT || '8080'), 10);

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8',
};

// URL prefix -> directory on disk. Longest prefix first. Only these folders are served.
const MOUNTS = [
  ['/vendor/three/addons/', path.join(ROOT, 'node_modules/three/examples/jsm')],
  ['/vendor/three/', path.join(ROOT, 'node_modules/three/build')],
  ['/core/', path.join(ROOT, 'core')],
  ['/features/', path.join(ROOT, 'features')],
];

function resolveFile(urlPath) {
  let p;
  try { p = decodeURIComponent(urlPath.split('?')[0]); } catch { return null; }
  if (p === '/' || p === '/index.html') return path.join(ROOT, 'index.html');
  for (const [prefix, dir] of MOUNTS) {
    if (!p.startsWith(prefix)) continue;
    const full = path.normalize(path.join(dir, p.slice(prefix.length)));
    if (!full.startsWith(dir + path.sep)) return null; // path traversal guard
    return full;
  }
  return null;
}

const server = http.createServer((req, res) => {
  if (handleBugReports(req, res, ROOT)) return; // B1: bug reports, saved in bug-reports/ on this Mac
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
  if (req.url === '/favicon.ico') { res.writeHead(204); return res.end(); }
  const file = resolveFile(req.url);
  if (!file) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('not found'); }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('not found'); }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': 'no-cache',
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
});

// ---------------------------------------------------------------- WebSocket: party lobby (feature 07a)
// Adapted from Linkbreak's server.js party system (chained-game/server.js): parties, list, join/leave, ready, start,
// heartbeat, ghost-party sweep, request ids. Changed for golf: up to 8 players, name + colour per player, kick,
// host hand-over, per-player ping, server time in pongs, and a generic party relay channel ('msg') for later features.
// Extra flags: --lag <ms> and --jitter <ms> add fake one-way delay to every WS message in both directions.
const LAG = Math.max(0, parseInt(arg('lag', '0'), 10) || 0);
const JITTER = Math.max(0, parseInt(arg('jitter', '0'), 10) || 0);
const HEARTBEAT = Math.max(200, parseInt(arg('heartbeat', '4000'), 10) || 4000);
const MAX_PLAYERS = 8;
// Player colours: 8 distinct, readable on the grey lobby (player identity, not surface colours).
const COLORS = ['#e6194b', '#3c78d8', '#f2c12e', '#8e44ad', '#f58231', '#16a085', '#ec6fb5', '#1d2329'];

const wss = new WebSocketServer({ server, path: '/ws' });
// Playable characters (DESIGN.md decision 23). Several players may pick the same one; colour tells them apart.
const CHARACTERS = ['rambler', 'puddle', 'pro', 'brock'];
const cleanChar = (v, old) => (CHARACTERS.includes(v) ? v : old || CHARACTERS[0]);
const clients = new Map(); // id -> { id, ws, name, color, partyId, ready, rtt, browsing, alive }
const parties = new Map(); // id -> { id, name, hostId, hostToken, players: [id], state }
let nextId = 1;
// Feature 07: the multiplayer game host (server-authoritative physics + scoring), one game per started party.
const game = createGameHost({ root: ROOT, send: (c, obj) => send(c, obj), clients, parties });

// Lagged delivery that keeps FIFO order even with jitter (each message leaves no earlier than the previous one).
function delayer() {
  let lastAt = 0;
  return (fn) => {
    if (!LAG && !JITTER) return fn();
    const at = Math.max(lastAt, Date.now() + LAG + Math.random() * JITTER);
    lastAt = at;
    setTimeout(fn, at - Date.now());
  };
}
function send(c, obj) {
  const data = JSON.stringify(obj);
  c.outDelay(() => { if (c.ws.readyState === 1) c.ws.send(data); });
}
function withRid(obj, rid) { if (rid != null) obj.rid = rid; return obj; }
const cleanName = (n, def) => (String(n == null ? '' : n).replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16) || def);

function partyView(p) {
  const host = clients.get(p.hostId);
  const members = p.players.map((id) => {
    const c = clients.get(id);
    return c ? { id, name: c.name, color: c.color, character: c.character, ready: !!c.ready, host: id === p.hostId, ping: c.rtt } : null;
  }).filter(Boolean);
  return { id: p.id, name: p.name, host: host ? host.name : '?', hostId: p.hostId, players: p.players.length, max: MAX_PLAYERS, state: p.state, members };
}
function pushParty(p, asker, rid) {
  for (const id of p.players) { const o = clients.get(id); if (o) send(o, withRid({ t: 'party', party: partyView(p), you: id }, o === asker ? rid : undefined)); }
}
/** Drop members whose socket is gone and delete parties left empty (no ghost parties). */
function sweepParties() {
  for (const p of [...parties.values()]) {
    const live = p.players.filter((id) => clients.has(id) && clients.get(id).partyId === p.id);
    if (live.length !== p.players.length) { p.players = live; if (live.length && !live.includes(p.hostId)) handOver(p, live[0]); }
    if (!p.players.length && !game.has(p.id)) parties.delete(p.id); // a party in a running game stays (feature 07)
  }
}
function partyList() { sweepParties(); return [...parties.values()].map(partyView); }
function broadcastList() {
  const list = partyList();
  for (const c of clients.values()) if (c.browsing) send(c, { t: 'party_list', parties: list });
}
/** Two players with the same name in one party: the newcomer gets " 2", " 3"... */
function uniqueName(p, c, want) {
  const taken = new Set(p.players.filter((id) => id !== c.id).map((id) => clients.get(id)?.name.toLowerCase()));
  if (!taken.has(want.toLowerCase())) return want;
  for (let i = 2; ; i++) { const n = want.slice(0, 13) + ' ' + i; if (!taken.has(n.toLowerCase())) return n; }
}
/** First free colour in the party, preferring the one the player asked for. */
function freeColor(p, c, want) {
  const taken = new Set(p.players.filter((id) => id !== c.id).map((id) => clients.get(id)?.color));
  if (COLORS.includes(want) && !taken.has(want)) return want;
  return COLORS.find((k) => !taken.has(k)) || COLORS[0];
}
/** Host hand-over to another member. While a game runs the host is only away (on the play page or back in the lobby
 *  first), so the host's tab token is kept and that tab takes the host back when it returns (owner bug 2026-12-01). */
function handOver(p, id) {
  p.hostId = id;
  if (!game.has(p.id)) p.hostToken = clients.get(id)?.token;
}
/** A connection joining a party: the host's tab (same token) is the host again; a party with no host present gets one. */
function claimHost(p, c) {
  if (c.token && c.token === p.hostToken) p.hostId = c.id;
  else if (!p.players.includes(p.hostId)) { p.hostId = c.id; p.hostToken = c.token; }
}
function enterParty(c, p, msg) {
  c.partyId = p.id; c.ready = false;
  claimHost(p, c);
  c.name = uniqueName(p, c, cleanName(msg.playerName, c.name));
  c.color = freeColor(p, c, msg.color || c.wantColor);
}
function leaveParty(c, why) {
  const p = c.partyId && parties.get(c.partyId);
  c.partyId = null; c.ready = false;
  if (!p) return;
  p.players = p.players.filter((id) => id !== c.id);
  for (const id of p.players) { const o = clients.get(id); if (o) send(o, { t: 'peer_left', id: c.id, name: c.name, why: why || 'left' }); }
  if (p.players.length === 0) { if (!game.has(p.id)) parties.delete(p.id); } // players navigating to the game keep it alive
  else {
    if (p.hostId === c.id) handOver(p, p.players[0]); // host hand-over: longest-standing member
    pushParty(p);
  }
  broadcastList();
}
const myParty = (c) => (c.partyId && parties.get(c.partyId)) || null;

function handle(c, msg) {
  switch (msg.t) {
    case 'ping': if (typeof msg.rtt === 'number' && isFinite(msg.rtt)) c.rtt = Math.round(msg.rtt); send(c, { t: 'pong', c: msg.c, s: Date.now() }); break;
    case 'hello':
      // refresh / reconnect: the same tab token replaces its old connection at once, so the old one can't hold a slot
      if (typeof msg.token === 'string' && msg.token.length >= 8) {
        for (const o of [...clients.values()]) if (o !== c && o.token === msg.token) { dropClient(o); try { o.ws.terminate(); } catch { /* gone */ } }
        c.token = msg.token.slice(0, 64);
      }
      c.name = cleanName(msg.name, c.name); if (COLORS.includes(msg.color)) c.wantColor = msg.color; c.character = cleanChar(msg.character, c.character);
      send(c, withRid({ t: 'welcome', id: c.id, name: c.name, lag: LAG, jitter: JITTER, max: MAX_PLAYERS, colors: COLORS, characters: CHARACTERS, lan: lanAddresses().map((ip) => `http://${ip}:${PORT}`) }, msg.rid));
      break;
    case 'list': c.browsing = true; send(c, withRid({ t: 'party_list', parties: partyList() }, msg.rid)); break;
    case 'create': {
      leaveParty(c);
      const id = 'p' + (nextId++);
      const p = { id, name: cleanName(msg.name, c.name + "'s party").slice(0, 24), hostId: c.id, hostToken: c.token, players: [c.id], state: 'lobby' };
      parties.set(id, p); enterParty(c, p, msg);
      send(c, withRid({ t: 'party', party: partyView(p), you: c.id }, msg.rid));
      broadcastList();
      break;
    }
    case 'join': {
      const p = parties.get(msg.id);
      if (p && p.players.includes(c.id)) { send(c, withRid({ t: 'party', party: partyView(p), you: c.id, already: true }, msg.rid)); break; }
      // feature 07: joining a party that is already playing = a late join straight into the game
      if (p && p.state === 'ingame' && game.has(p.id) && p.players.length < MAX_PLAYERS) {
        leaveParty(c); p.players.push(c.id); enterParty(c, p, msg);
        if (game.lateJoin(p, c)) {
          send(c, withRid({ t: 'party', party: partyView(p), you: c.id }, msg.rid));
          const players = p.players.map((id) => clients.get(id)).filter(Boolean).map((m, i) => ({ id: m.id, name: m.name, color: m.color, character: m.character, host: m.id === p.hostId, slot: i }));
          send(c, { t: 'gameStart', partyId: p.id, partyName: p.name, you: c.id, hostId: p.hostId, players, island: 'play', serverTime: Date.now(), late: true });
          broadcastList();
          break;
        }
        leaveParty(c);
      }
      if (!p || p.players.length >= MAX_PLAYERS || p.state !== 'lobby') {
        const error = !p ? 'not_found' : p.state !== 'lobby' ? 'in_game' : 'full';
        const text = error === 'full' ? `"${p.name}" is full (${MAX_PLAYERS}/${MAX_PLAYERS} players).` : error === 'in_game' ? `"${p.name}" has already started.` : 'That party no longer exists.';
        send(c, withRid({ t: 'party', error, text }, msg.rid));
        break;
      }
      leaveParty(c);
      p.players.push(c.id); enterParty(c, p, msg);
      pushParty(p, c, msg.rid);
      broadcastList();
      break;
    }
    case 'leaveGame': game.release(c); leaveParty(c, 'left'); send(c, withRid({ t: 'party', party: null, you: c.id }, msg.rid)); break; // Esc menu mid-game
    case 'leave': leaveParty(c); send(c, withRid({ t: 'party', party: null, you: c.id }, msg.rid)); break;
    case 'kick': {
      const p = myParty(c);
      if (!p || p.hostId !== c.id || msg.id === c.id || !p.players.includes(msg.id)) break;
      const o = clients.get(msg.id);
      if (o) { leaveParty(o, 'kicked'); send(o, { t: 'kicked', party: p.name }); }
      break;
    }
    case 'ready': { const p = myParty(c); if (p && p.state === 'lobby') { c.ready = !!msg.ready; pushParty(p); broadcastList(); } break; }
    case 'setName': {
      const p = myParty(c); const want = cleanName(msg.name, c.name);
      c.name = p ? uniqueName(p, c, want) : want;
      if (p) { pushParty(p); broadcastList(); } else send(c, { t: 'welcome', id: c.id, name: c.name, lag: LAG, jitter: JITTER, max: MAX_PLAYERS, colors: COLORS, characters: CHARACTERS, lan: lanAddresses().map((ip) => `http://${ip}:${PORT}`) });
      break;
    }
    case 'setCharacter': {
      c.character = cleanChar(msg.character, c.character);
      const p = myParty(c); if (p) pushParty(p);
      break;
    }
    case 'setColor': {
      if (!COLORS.includes(msg.color)) break;
      c.wantColor = msg.color;
      const p = myParty(c);
      if (p && !p.players.some((id) => id !== c.id && clients.get(id)?.color === msg.color)) { c.color = msg.color; pushParty(p); }
      break;
    }
    case 'start': { // host starts when everyone else is ready (the host doesn't need to ready up; owner 2026-11-30)
      const p = myParty(c);
      if (!p || p.hostId !== c.id || p.state !== 'lobby') break;
      const ms = p.players.map((id) => clients.get(id)).filter(Boolean);
      if (!ms.every((m) => m.ready || m.id === c.id)) { send(c, { t: 'start_error', error: 'not_ready', text: 'Everyone else must be ready first.' }); break; }
      if (ms.length !== p.players.length || !ms.every((m) => m.ws.readyState === 1)) { send(c, { t: 'start_error', error: 'member_unreachable', text: 'A player dropped out, try again.' }); break; }
      p.state = 'ingame';
      const players = ms.map((m, i) => ({ id: m.id, name: m.name, color: m.color, character: m.character, host: m.id === p.hostId, slot: i }));
      const at = Date.now();
      game.start(p, ms); // feature 07: the server runs the game (physics for every ball, scoring)
      for (const m of ms) send(m, { t: 'gameStart', partyId: p.id, partyName: p.name, you: m.id, hostId: p.hostId, players, island: 'play', serverTime: at });
      pushParty(p); broadcastList();
      break;
    }
    case 'msg': { // game channel: relay {type, data} to the rest of the party with sender and server time
      const p = myParty(c);
      if (!p || typeof msg.type !== 'string') break;
      const out = { t: 'msg', type: msg.type, data: msg.data, from: c.id, st: Date.now() };
      for (const id of p.players) if (id !== c.id || msg.echo) { const o = clients.get(id); if (o) send(o, out); }
      break;
    }
    default: if (msg.t.startsWith('g_')) game.handle(c, msg); break; // feature 07: the game channel
  }
}

wss.on('connection', (ws) => {
  const id = 'c' + (nextId++);
  const c = { id, ws, name: 'Golfer', color: null, character: CHARACTERS[0], wantColor: null, partyId: null, ready: false, rtt: null, browsing: false, alive: true, outDelay: delayer() };
  const inDelay = delayer();
  clients.set(id, c);
  ws.send(JSON.stringify({ t: 'hello', id })); // greeting kept from the placeholder server
  ws.on('pong', () => { c.alive = true; });
  ws.on('message', (data) => {
    c.alive = true;
    let msg; try { msg = JSON.parse(data.toString()); } catch { return; }
    if (!msg || typeof msg.t !== 'string') return;
    inDelay(() => { if (clients.has(id)) handle(c, msg); });
  });
  ws.on('close', () => dropClient(c));
  ws.on('error', () => {});
});
/** Remove a client for good (closed tab, refresh, lost link): others see 'peer_left', slot freed, list updated. */
function dropClient(c) {
  if (!clients.has(c.id)) return;
  game.drop(c); // feature 07: hold their place in a running game for a minute
  leaveParty(c, 'disconnected'); clients.delete(c.id); broadcastList();
}
// Heartbeat (Linkbreak T46): a socket that answers nothing for one full interval is dropped.
setInterval(() => {
  for (const c of [...clients.values()]) {
    if (!c.alive) { dropClient(c); try { c.ws.terminate(); } catch { /* gone */ } continue; }
    c.alive = false;
    try { c.ws.ping(); } catch { /* closing */ }
  }
}, HEARTBEAT).unref();
// Live pings in the lobby, and a periodic list refresh for browsers.
setInterval(() => { for (const p of parties.values()) if (p.state === 'lobby') pushParty(p); }, 1000).unref();
setInterval(broadcastList, 2000).unref();

function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) if ((a.family === 'IPv4' || a.family === 4) && !a.internal) out.push(a.address);
  return out;
}

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Golf server on http://localhost:${PORT}/  (the game: this address; test islands: /?island=putt, golfer, ...)${LAG || JITTER ? `  fake lag ${LAG} ms + jitter ${JITTER} ms each way` : ''}`);
  for (const ip of lanAddresses()) console.log(`  LAN: http://${ip}:${PORT}/?island=party`);
});
function shutdown() { wss.close(); server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 500).unref(); }
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
