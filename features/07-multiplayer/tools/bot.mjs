// Scripted players for feature 07 (Node). A bot speaks the same WebSocket protocol as the browser: hello, party,
// ready, then the game channel (g_join, g_golfer, g_shot). It never sends a ball position (the server owns balls).
// It runs to its ball, picks the club that fits (05's suggestClub) and the power whose predicted stop is nearest
// the cup (05's predictShot on a spare sim: the same physics files), with a little aim error so balls meet.
//
//   const bot = createBot({ url: 'ws://localhost:9001/ws', name: 'Bot 1', root })
//   await bot.ready  ->  bot.createParty() / bot.joinFirstParty() / bot.setReady() / bot.start()
//   bot.snap / bot.board / bot.events / bot.close()
import fs from 'node:fs';
import path from 'node:path';
import WebSocket from 'ws';
import { createTerrainSim } from '../../02-terrain-and-surfaces/terrain-physics.js';
import { holeStart } from '../../03-hole-flow/hole-flow.js';
import { clubById, suggestClub, predictShot } from '../../05-clubs/clubs.js';
import { COURSE, holeForSlot } from '../rules.js';

export function loadCourse(root) {
  return COURSE.map((url) => {
    const def = JSON.parse(fs.readFileSync(path.join(root, url), 'utf8'));
    return { ...def, terrain: def.terrain || JSON.parse(fs.readFileSync(path.join(root, def.terrainUrl), 'utf8')) };
  });
}

let seed = 12345;
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };

export function createBot({ url, name, root, aimError = 0.03, play = true, lagMs = 0, token: tok = null }) {
  const course = loadCourse(root);
  const ws = new WebSocket(url);
  const token = tok || 'bot' + Math.random().toString(36).slice(2) + Date.now().toString(36);
  const bot = { name, token, id: null, me: null, snap: null, board: null, events: [], party: null, parties: [], shots: 0, rejects: [], gameStart: null, closed: false, welcome: null };
  const waiters = [];
  const send = (o) => { const d = JSON.stringify(o); const go = () => { if (ws.readyState === 1) ws.send(d); }; lagMs ? setTimeout(go, lagMs) : go(); };
  bot.send = send;
  let readyRes; bot.ready = new Promise((r) => { readyRes = r; });
  ws.on('open', () => send({ t: 'hello', name, token }));
  ws.on('close', () => { bot.closed = true; });
  ws.on('error', () => {});
  ws.on('message', (raw) => {
    const handle = () => {
      const m = JSON.parse(raw.toString());
      if (m.t === 'welcome') { bot.id = m.id; readyRes(); }
      if (m.t === 'party') bot.party = m.party || null;
      if (m.t === 'party_list') bot.parties = m.parties || [];
      if (m.t === 'gameStart') { bot.gameStart = m; send({ t: 'g_join' }); }
      if (m.t === 'g_welcome') { bot.welcome = m; bot.me = m.you; }
      if (m.t === 'g_event') bot.events.push(m);
      if (m.t === 'g_shotReject') { bot.rejects.push(m); pending = false; shotId = Math.max(shotId, m.sh); }
      if (m.t === 'g_snap') { bot.snap = m; bot.board = m.board; if (play) think(m); }
      for (let i = waiters.length - 1; i >= 0; i--) if (waiters[i].test(m)) { waiters[i].res(m); waiters.splice(i, 1); }
    };
    lagMs ? setTimeout(handle, lagMs) : handle();
  });
  bot.waitFor = (test, ms = 10000) => new Promise((res, rej) => { const w = { test, res }; waiters.push(w); setTimeout(() => { const i = waiters.indexOf(w); if (i >= 0) { waiters.splice(i, 1); rej(new Error(`${name}: timeout`)); } }, ms); });
  bot.createParty = () => { send({ t: 'create', name: `${name}'s party`, playerName: name }); return bot.waitFor((m) => m.t === 'party' && m.party); };
  bot.joinParty = (id) => { send({ t: 'join', id, playerName: name }); return bot.waitFor((m) => m.t === 'party'); };
  bot.setReady = () => send({ t: 'ready', ready: true });
  bot.start = () => send({ t: 'start' });
  bot.close = () => { try { ws.close(); } catch { /* gone */ } };
  bot.terminate = () => { try { ws.terminate(); } catch { /* gone */ } };

  // ---- playing
  let shotId = 0, pending = false, holeIdx = -1, sim = null, gpos = null, lastSend = 0, waitUntil = 0;
  function think(m) {
    if (m.phase !== 'playing') return;
    const b = m.balls.find((x) => x.id === bot.me);
    if (!b) return;
    if (m.hole !== holeIdx) {
      holeIdx = m.hole; const slotP = m.players.find((p) => p.id === bot.me);
      const hole = holeForSlot(course[holeIdx], slotP ? slotP.slot : 0);
      sim = createTerrainSim({ ...hole.terrain, start: holeStart(hole) });
      gpos = { x: hole.tee[0], z: hole.tee[1] };
      bot.hole = hole;
    }
    if (b.sh >= shotId) { shotId = b.sh; pending = false; }
    const now = Date.now();
    // run toward my ball (7 m/s), stand 0.8 m from it
    const dx = b.p[0] - gpos.x, dz = b.p[2] - gpos.z, d = Math.hypot(dx, dz);
    const stepLen = Math.min(Math.max(0, d - 0.8), 7 * 0.05);
    if (d > 1e-6) { gpos.x += dx / d * stepLen; gpos.z += dz / d * stepLen; }
    const gy = sim.heightAt(gpos.x, gpos.z) ?? b.p[1];
    if (now - lastSend > 45) { lastSend = now; send({ t: 'g_golfer', p: [gpos.x, gy, gpos.z], f: Math.atan2(-dx, -dz), st: stepLen > 0.01 ? 'running' : 'walking', sp: stepLen / 0.05, gr: true, sa: 0 }); }
    if (!play || pending || !b.r || b.stat !== 'playing' || d > 1.5 || now < waitUntil) return;
    // aim at the cup with the club that fits, best power by prediction
    const cup = bot.hole.cup, cupY = sim.heightAt(cup[0], cup[1]);
    const ddx = cup[0] - b.p[0], ddz = cup[1] - b.p[2], dist = Math.hypot(ddx, ddz);
    const surf = sim.surfaceAt(b.p[0], b.p[2]);
    const club = clubById(suggestClub(dist, surf, cupY - b.p[1]));
    const ang = Math.atan2(ddz, ddx) + (rnd() - 0.5) * 2 * aimError;
    const dir = { x: Math.cos(ang), z: Math.sin(ang) };
    let best = null;
    for (let i = 1; i <= 24; i++) {
      const pw = i / 24;
      const r = predictShot(sim, b.p, dir, pw, club, { maxSteps: 120 * 25 });
      if (!r || r.outOfBounds || !r.rest) continue;
      const e = Math.hypot(r.rest.x - cup[0], r.rest.z - cup[1]);
      if (!best || e < best.e) best = { pw, e };
    }
    const power = best ? best.pw : 0.5;
    shotId++; pending = true; bot.shots++;
    waitUntil = now + 300;
    send({ t: 'g_shot', shotId, dir, power, club: club.id, gx: gpos.x, gz: gpos.z });
  }
  return bot;
}
