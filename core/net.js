// Network client (feature 07a), adapted from Linkbreak's public/js/net.js: one WebSocket to the game's own server,
// ping every second (median RTT + jitter), server clock offset, party flow, auto-reconnect, request ids.
//
// The game channel later features use:
//   net.send(type, data)        relay {type, data} to everyone else in your party
//   net.on(type, fn)            fn(data, { from, st }) for relayed game messages of that type,
//                               or fn(msg) for system messages ('party', 'party_list', 'gameStart', 'kicked', ...)
//   net.serverTime()            server clock in ms (Date.now() on the server, estimated)
//   net.state.rttMs / jitterMs  your ping; each party member's ping is in net.state.party.members[i].ping
//   net.sendServer(t, data)     a message for the server itself (feature 07's game: t = 'g_join', 'g_shot', ...)
//   net.setFakeLag(ms, jitter)  latency test: delays every message in BOTH directions on this client (FIFO kept)
//
// getNet() returns one shared instance per page.
const SS = (() => { try { return window.sessionStorage; } catch { return null; } })();
const ssGet = (k) => { try { return SS ? SS.getItem(k) : null; } catch { return null; } };
const ssSet = (k, v) => { try { if (SS) { if (v == null) SS.removeItem(k); else SS.setItem(k, v); } } catch { /* blocked */ } };

export function createNet({ name, color, character } = {}) {
  const net = {
    connected: false, id: null, name: name || ssGet('golf.name') || 'Golfer-' + Math.floor(Math.random() * 900 + 100),
    color: color || ssGet('golf.color') || null, character: character || ssGet('golf.character') || null, characters: [], rttMs: null, jitterMs: null, serverLag: 0, serverJitter: 0,
    parties: [], party: null, partyId: null, lan: [], colors: [], max: 8,
    fakeLag: +(ssGet('golf.fakeLag') || 0), fakeJitter: +(ssGet('golf.fakeJitter') || 0),
    lastError: null, msgsIn: 0, msgsOut: 0,
  };
  ssSet('golf.name', net.name);
  // per-tab token: survives a refresh (sessionStorage), lets the server swap the old connection for the new one
  // the lobby also passes it in the game page's URL (&t=...): some browsers don't keep sessionStorage across the
  // lobby -> game page load, and then every tab arrived as a stranger ("No game to rejoin", owner 2026-11-30)
  const urlT = (() => { try { const v = new URLSearchParams(location.search).get('t'); return v && /^[a-z0-9]{8,64}$/i.test(v) ? v : null; } catch { return null; } })();
  const token = urlT || ssGet('golf.token') || (Math.random().toString(36).slice(2) + Date.now().toString(36));
  ssSet('golf.token', token);
  let ws = null, nextRid = 1, lastHeard = 0, clockOffset = 0, bestRtt = Infinity;
  const waiters = []; // { rid, fn }
  const outbox = []; // messages queued while the socket is connecting
  const samples = [];
  const typed = new Map(); // type -> Set(fn)
  const any = new Set();
  const SILENCE_MS = 8000;

  // Fake lag on this client: each direction keeps its own FIFO clock so jitter never reorders messages.
  function delayer() {
    let lastAt = 0;
    return (fn) => {
      if (!net.fakeLag && !net.fakeJitter) { lastAt = 0; return fn(); }
      const now = performance.now();
      const at = Math.max(lastAt, now + net.fakeLag + Math.random() * net.fakeJitter);
      lastAt = at;
      setTimeout(fn, at - now);
    };
  }
  const outDelay = delayer(), inDelay = delayer();

  function connect() {
    let sock;
    try { sock = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws'); } catch { setTimeout(connect, 2000); return; }
    ws = sock;
    sock.onopen = () => {
      if (ws !== sock) return;
      net.connected = true; lastHeard = performance.now();
      rawSend({ t: 'hello', name: net.name, color: net.color, character: net.character, token });
      ping();
      const now = performance.now();
      for (const q of outbox.splice(0)) if (now - q.at < 5000) rawSend(q.obj);
      emit({ t: 'connected' });
    };
    sock.onclose = () => lost(sock);
    sock.onerror = () => {};
    sock.onmessage = (e) => { if (ws === sock) inDelay(() => { if (ws === sock) receive(e.data); }); };
  }
  function receive(raw) {
    let m; try { m = JSON.parse(raw); } catch { return; }
    net.msgsIn++; lastHeard = performance.now();
    if (m.t === 'pong') {
      const rtt = performance.now() - m.c;
      samples.push(rtt); if (samples.length > 10) samples.shift();
      const sorted = samples.slice().sort((x, y) => x - y);
      const med = sorted.length % 2 ? sorted[sorted.length >> 1] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
      net.rttMs = Math.round(med);
      net.jitterMs = Math.round(sorted.slice(0, Math.max(1, sorted.length - 1)).reduce((a, b) => a + Math.abs(b - med), 0) / Math.max(1, sorted.length - 1));
      // server clock: trust the sample with the smallest round trip (least queueing), decay so it can drift
      bestRtt = Math.min(bestRtt * 1.02, rtt);
      if (rtt <= bestRtt + 1 && typeof m.s === 'number') clockOffset = m.s + rtt / 2 - Date.now();
    } else if (m.t === 'welcome') {
      net.id = m.id; net.name = m.name; net.serverLag = m.lag || 0; net.serverJitter = m.jitter || 0;
      net.lan = m.lan || []; net.colors = m.colors || []; net.characters = m.characters || []; net.max = m.max || 8; ssSet('golf.name', net.name);
      // rejoin after a refresh or a dropped link: go back to the party this tab was in, if it still exists
      const back = ssGet('golf.partyId');
      if (back && !net.partyId) joinParty(back).then((r) => { if (r && r.error) ssSet('golf.partyId', null); });
    } else if (m.t === 'party_list') net.parties = m.parties || [];
    else if (m.t === 'party') {
      if (m.party) { net.party = m.party; net.partyId = m.party.id; ssSet('golf.partyId', m.party.state === 'lobby' ? m.party.id : null); const me = m.party.members.find((x) => x.id === net.id); if (me) { net.name = me.name; net.color = me.color; if (me.character) net.character = me.character; ssSet('golf.name', me.name); ssSet('golf.color', me.color); } }
      else if (m.party === null) { net.party = null; net.partyId = null; ssSet('golf.partyId', null); }
      if (m.error) net.lastError = m.text || m.error;
    } else if (m.t === 'kicked') { net.party = null; net.partyId = null; ssSet('golf.partyId', null); net.lastError = `You were removed from "${m.party}".`; }
    else if (m.t === 'gameStart') { ssSet('golf.gameStart', JSON.stringify(m)); ssSet('golf.partyId', null); }
    else if (m.t === 'start_error') net.lastError = m.text || m.error;
    if (m.rid != null) for (let i = waiters.length - 1; i >= 0; i--) if (waiters[i].rid === m.rid) { const w = waiters[i]; waiters.splice(i, 1); w.fn(m); }
    emit(m);
  }
  function lost(sock) {
    if (ws !== sock) return;
    net.connected = false; ws = null; net.party = null; net.partyId = null; net.rttMs = null; samples.length = 0; bestRtt = Infinity;
    for (const w of waiters.splice(0)) w.fn({ error: 'not_connected' });
    emit({ t: 'disconnected' });
    setTimeout(connect, 1500);
  }
  function emit(m) {
    const call = (fn, ...a) => { try { fn(...a); } catch (err) { console.warn('net listener', err); } };
    for (const fn of any) call(fn, m);
    if (m.t === 'msg') { const set = typed.get(m.type); if (set) for (const fn of set) call(fn, m.data, { from: m.from, st: m.st }); }
    else { const set = typed.get(m.t); if (set) for (const fn of set) call(fn, m); }
  }
  function rawSend(obj) {
    if (!ws || ws.readyState !== 1) return false;
    const sock = ws, data = JSON.stringify(obj);
    net.msgsOut++;
    outDelay(() => { if (sock.readyState === 1) sock.send(data); });
    return true;
  }
  function sendQ(obj) { if (rawSend(obj)) return true; if (ws && ws.readyState === 0) { outbox.push({ obj, at: performance.now() }); return true; } return false; }
  function ping() { rawSend({ t: 'ping', c: performance.now(), rtt: net.rttMs }); }
  function request(obj, timeout = 4000) {
    return new Promise((resolve) => {
      const w = { rid: nextRid++, fn: resolve };
      waiters.push(w);
      if (!sendQ({ ...obj, rid: w.rid })) { waiters.splice(waiters.indexOf(w), 1); resolve({ error: 'not_connected' }); return; }
      setTimeout(() => { const i = waiters.indexOf(w); if (i >= 0) { waiters.splice(i, 1); resolve({ error: 'timeout' }); } }, timeout + 2 * (net.fakeLag + net.fakeJitter));
    });
  }
  function joinParty(id) { return request({ t: 'join', id, playerName: net.name, color: net.color }); }

  connect();
  setInterval(ping, 1000);
  let lastCheck = performance.now();
  setInterval(() => { // silent link: give up on it instead of waiting for TCP (a long main-thread stall is not silence)
    const now = performance.now(); if (now - lastCheck > 2500) lastHeard = now; lastCheck = now;
    if (ws && net.connected && now - lastHeard > SILENCE_MS + 2 * (net.fakeLag + net.fakeJitter)) { const s = ws; try { s.close(); } catch { /* ignore */ } lost(s); }
  }, 1000);

  return {
    state: net,
    // game channel
    send(type, data, { echo = false } = {}) { return sendQ({ t: 'msg', type, data, echo }); },
    /** Feature 07: a message for the server itself (the game channel 'g_*': join, shot, golfer). */
    sendServer(t, data = {}) { return sendQ({ ...data, t }); },
    /** The page's session token (the server finds your held game place by it). */
    get token() { return token; },
    on(type, fn) {
      if (typeof type === 'function') { any.add(type); return () => any.delete(type); }
      if (!typed.has(type)) typed.set(type, new Set());
      typed.get(type).add(fn); return () => typed.get(type).delete(fn);
    },
    serverTime: () => Date.now() + clockOffset,
    setFakeLag(ms = 0, jitter = 0) {
      net.fakeLag = Math.max(0, +ms || 0); net.fakeJitter = Math.max(0, +jitter || 0);
      ssSet('golf.fakeLag', String(net.fakeLag)); ssSet('golf.fakeJitter', String(net.fakeJitter));
      samples.length = 0; bestRtt = Infinity;
    },
    // party flow
    listParties: () => request({ t: 'list' }).then((m) => m.parties || []),
    createParty: (partyName) => request({ t: 'create', name: partyName, playerName: net.name, color: net.color }),
    joinParty,
    leaveParty() { ssSet('golf.partyId', null); net.party = null; net.partyId = null; return request({ t: 'leave' }); },
    kick(id) { sendQ({ t: 'kick', id }); },
    ready(r = true) { sendQ({ t: 'ready', ready: !!r }); },
    setName(n) { net.name = String(n || '').trim().slice(0, 16) || net.name; ssSet('golf.name', net.name); sendQ({ t: 'setName', name: net.name }); },
    setCharacter(ch) { net.character = ch; ssSet('golf.character', ch); sendQ({ t: 'setCharacter', character: ch }); },
    setColor(c) { net.color = c; ssSet('golf.color', c); sendQ({ t: 'setColor', color: c }); },
    startGame() { sendQ({ t: 'start' }); },
    /** Close the socket for good (tests, or leaving the page on purpose). */
    close() { const s = ws; ws = null; net.connected = false; if (s) try { s.close(); } catch { /* ignore */ } },
  };
}

let shared = null;
export function getNet(opts) { return (shared ||= createNet(opts)); }
