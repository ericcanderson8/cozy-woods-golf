// ?island=play : feature 07, the multiplayer game. Everyone in the party plays the same holes at once, on foot
// with clubs (05b). The server runs the real physics for every ball (decision 9):
//   - your own shot starts at once on your screen (the same physics files run here: prediction), and the server's
//     result wins: when a snapshot disagrees with what this screen predicted for that step, the ball is put where
//     the server has it, re-run up to now, and the difference glides away (no snapping)
//   - other balls and golfers are drawn slightly behind (interpolated between server snapshots)
//   - your golfer moves at once (it runs here); the others are interpolated
//   - scoring (decisions 24, 25), the 45 s timer, the shared scoreboard, and the 1-minute hold on a drop (22)
// Arrive from the party lobby (?island=party): Start sends everyone here. ?lag=150 adds fake lag to this tab.
import * as THREE from 'three';
import { getNet } from '../../core/net.js';
import { createHoleFlow, scoreName, FIXED_DT } from '../03-hole-flow/hole-flow.js';
import { buildHoleScene } from '../03-hole-flow/hole-view.js';
import { buildBall } from '../01-ball-and-putt/view.js';
import { createGolfer, golferWorld } from '../04-golfer/golfer-physics.js';
import * as GolferView from '../04-golfer/golfer-view.js';
import { createGolferCamera, createMouseLook } from '../04-golfer/golfer-camera.js';
import { createGolferClubs } from '../05b-golfer-with-clubs/golfer-clubs.js';
import { COURSE, holeForSlot, startSpot, yawToCup } from './rules.js';
import { mountPlayHud } from './play-hud.js';
import { SWING, createSwing, shotFromSwing, landingWords } from '../11-swing-tempo/swing.js';
import { createSwingHud } from '../11-swing-tempo/swing-hud.js';
import { createSwingFeed } from '../11-swing-tempo/swing-input.js';
import { mountMenu } from '../../core/ui/menu.js';
import { trackLog, logEvent } from '../../core/ui/eventlog.js';
import { golfInfo } from '../B1-bug-reports/report-info.js';
import { windAt, windAccel, windNote } from '../12-wind/wind.js';
import { createWindSign, cameraYaw } from '../12-wind/wind-sign.js';

export const PULL_PX = SWING.pullPx; // pulling the mouse back this many pixels = full power (feature 11's swing, as on the golfer island)
export const INTERP_MS = 150; // others are drawn this far behind the server clock
const CORRECT_EPS = 0.02;     // m: a predicted step further than this from the server's is corrected
const HISTORY = 1500;         // predicted steps kept (12.5 s)

async function fetchHole(url) {
  const def = await (await fetch(url)).json();
  const terrain = def.terrain || await (await fetch(def.terrainUrl)).json();
  return { ...def, terrain };
}
const wrapA = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

/** buildGolfer as a player's chosen character (A1) in their colour; the greybox (?art=0) is tinted by hand. */
function golferIn(color, character) {
  const mesh = GolferView.buildGolfer(undefined, { character, color });
  if (mesh.userData.setCharacter) return mesh;
  const body = GolferView.GOLFER_COLORS ? GolferView.GOLFER_COLORS.body : null;
  mesh.traverse((o) => {
    if (!o.isMesh || !o.material || !o.material.color) return;
    if (body === null || o.material.color.getHex() === body) { o.material = o.material.clone(); o.material.color.set(color); }
  });
  return mesh;
}
function ballIn(color) {
  const m = buildBall();
  m.material = m.material.clone();
  m.material.color.set(color); m.material.emissive = new THREE.Color(color).multiplyScalar(0.25);
  return m;
}

export default async function mount(app) {
  const { scene, camera } = app;
  const params = app.params || new URLSearchParams(location.search);
  const net = getNet();
  if (params.has('lag') || params.has('jitter')) net.setFakeLag(+params.get('lag') || 0, +params.get('jitter') || 0);
  const holes = await Promise.all(COURSE.map(fetchHole));
  camera.far = 600; camera.updateProjectionMatrix();
  scene.add(app.sun.target);

  // ---- state
  const S = {
    me: null, slot: 0, partyId: null, phase: 'joining', holeIndex: -1, timerEnd: 0, phaseEnd: 0, board: null, error: null,
    players: new Map(),  // id -> { id, name, color, character, slot, away, awayUntil, ball, golfer, bufB, bufG, sunk, strokes }
    shotId: 0, steps: 0, serverShotId: 0, serverStrokes: 0, serverStatus: 'playing', lastSnapAt: 0,
    corrections: [], log: [],
    wind: null, // feature 12: the server's wind state (windAt(S.wind, serverTime) is the wind now)
  };
  let hole = null, flow = null, view = null, golfer = null, teeYaw = 0;
  const history = new Map(); // step since my last shot -> {x,y,z,r}
  const offset = new THREE.Vector3(); // visual correction still gliding away
  const keys = new Set();
  let jumpQueued = false, pulling = false, flyover = false, ballCam = false, ballRestT = 0, acc = 0, sendT = 0;
  const bPrev = new THREE.Vector3(), bCur = new THREE.Vector3(), bRender = new THREE.Vector3();
  const gPrev = new THREE.Vector3(), gCur = new THREE.Vector3(), gRender = new THREE.Vector3();
  const copyBall = (v) => v.set(flow.ball.position.x, flow.ball.position.y, flow.ball.position.z);
  const copyGolfer = (v) => v.set(golfer.position.x, golfer.position.y, golfer.position.z);

  // ---- camera, mouse, clubs (the solo modules)
  const cam = createGolferCamera(camera, (x, z) => (flow ? flow.sim.heightAt(x, z) : 0), { yaw: 0 });
  const look = createMouseLook(app.canvas);
  const swingFeed = createSwingFeed(look); // feature 11: the swing reads every mouse move, not the frame's sum
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const gc = createGolferClubs(app, {
    canSwitch: () => golfer && golfer.state !== 'swinging',
    onSwitch: () => { if (pulling) cancelSwing(); },
    avoid: () => swingHud && swingHud.traceRect(), // feature 11: the landing sign never covers the swing trace
    zoom: (dy) => { cam.tuning.dist = clamp(cam.tuning.dist * (1 + dy * 0.0012), 2.5, 14); try { localStorage.setItem('golf.camDist', cam.tuning.dist.toFixed(2)); } catch {} },
  });
  const AIM_N = 24;
  const aimGeo = new THREE.BufferGeometry().setFromPoints(Array.from({ length: AIM_N }, () => new THREE.Vector3()));
  const aimLine = new THREE.Line(aimGeo, new THREE.LineDashedMaterial({ color: 0xffd21f, dashSize: 0.25, gapSize: 0.15, depthTest: false, transparent: true }));
  aimLine.renderOrder = 10; aimLine.frustumCulled = false; aimLine.visible = false;
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.1, 0.14, 32), new THREE.MeshBasicMaterial({ color: 0xffd21f, transparent: true, opacity: 0.9, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2; ring.renderOrder = 5;
  scene.add(aimLine, ring);

  const backToLobby = () => {
    const go = () => { location.href = location.pathname + '?island=party&t=' + encodeURIComponent(net.token); };
    if (S.phase === 'final') { // the match is over: back to the same party, which is a lobby again
      try { if (S.partyId) sessionStorage.setItem('golf.partyId', S.partyId); } catch { /* blocked */ }
      go(); return;
    }
    // mid-game (Esc menu): really leave the game and the party, so the lobby doesn't put you straight back in as a
    // duplicate (owner bug 2026-12-01); go once the server has answered (or after 1 s)
    try { sessionStorage.removeItem('golf.partyId'); } catch { /* blocked */ }
    let done = false; const once = () => { if (!done) { done = true; go(); } };
    net.on('party', (m) => { if (m.party === null) once(); });
    net.sendServer('leaveGame');
    setTimeout(once, 1000);
  };
  const hud = mountPlayHud(app, S, { backToLobby });
  // B1: the Esc settings menu + bug reports; S.log and the banner messages feed the report's last 30 s
  trackLog(S.log); { const t = hud.toast; hud.toast = (...a) => { logEvent('message', `${a[0]}${a[1] ? ' · ' + a[1] : ''}`); return t(...a); }; }
  mountMenu(app, { page: 'play', help: hud.help, net, backToLobby,
    info: () => golfInfo({ hole, holeNo: S.holeIndex + 1, flow, golfer, club: gc.current && gc.current.id, strokes: S.serverStrokes + (S.shotId > S.serverShotId ? 1 : 0), ball: bRender, golferPos: gRender, players: [...S.players.values()].map((p) => ({ name: p.name, color: p.color, strokes: p.strokes, away: p.away })) }) });
  // feature 11: the swing (this screen judges it: it owns the mouse) and its trace card / result plank / tip
  const swing = createSwing();
  const swingHud = createSwingHud(app.hud);
  const windSign = createWindSign(app.hud, { below: () => [document.getElementById('mp-mini')] }); // feature 12
  const windNow = () => windAt(S.wind, net.serverTime());
  let pending = null, flight = null;
  function cancelSwing() { swing.cancel(); pulling = false; pending = null; if (golfer && golfer.state === 'addressing') golfer.setPower(0); }
  function hitSwing(res) {
    pulling = false;
    const pv = gc.preview();
    pending = { res, ideal: pv && pv.landing ? { x: pv.landing.x, z: pv.landing.z } : null };
    golfer.setPower(res.power);
    if (!golfer.release()) { pending = null; golfer.setPower(0); return; }
    swingHud.hit(res);
    S.log.push({ type: 'swing', tempo: res.tempo, ms: res.ms, miss: res.miss, title: res.title });
  }
  function landedAt(p) {
    const fl = flight; flight = null;
    let sub = landingWords({ aimYaw: fl.aimYaw, ideal: fl.ideal, start: fl.start, at: p, putt: fl.putt });
    const wn = fl.putt ? '' : windNote(gc.clubs.windDrift, fl.aimYaw); // feature 12
    if (wn) sub = `${sub} · ${wn}`;
    S.log.push({ type: 'swingResult', title: fl.title, sub, at: { x: p.x, z: p.z }, ideal: fl.ideal, curve: fl.curve, wind: fl.wind, windNote: wn });
    swingHud.result(fl.title, sub, fl.perfect ? 'good' : 'bad');
  }

  // ---- players
  function player(id) {
    let p = S.players.get(id);
    if (p) return p;
    p = { id, name: '?', color: '#888888', slot: 0, away: false, awayUntil: 0, bufB: [], bufG: [], ball: null, golfer: null, strokes: 0, stat: 'playing', g: { facing: 0, state: 'walking', speed: 0, grounded: true, swing: { angle: 0 } } };
    S.players.set(id, p);
    return p;
  }
  function setInfo(i) {
    const p = player(i.id);
    const recolor = p.color !== i.color || p.character !== i.character;
    Object.assign(p, { name: i.name, color: i.color || '#888888', character: i.character, slot: i.slot ?? p.slot });
    if (i.away !== undefined) { p.away = i.away; p.awayUntil = i.awayUntil || 0; }
    if (!p.ball || recolor) {
      if (p.ball) scene.remove(p.ball);
      if (p.golfer) scene.remove(p.golfer);
      p.ball = ballIn(p.color); scene.add(p.ball);
      p.golfer = golferIn(p.color, p.character); scene.add(p.golfer);
      hud.tagFor(p);
    }
  }
  function removePlayer(id) {
    const p = S.players.get(id); if (!p) return;
    scene.remove(p.ball); scene.remove(p.golfer); hud.untag(p); S.players.delete(id);
  }

  // ---- holes
  function loadHole(i) {
    S.holeIndex = i; hole = holes[i];
    const mine = holeForSlot(hole, S.slot);
    if (view) scene.remove(view.group);
    flow = createHoleFlow(mine);
    view = buildHoleScene(hole, flow);
    scene.add(view.group);
    teeYaw = yawToCup(hole);
    golfer = createGolfer(golferWorld(flow.sim), startSpot(hole, S.slot), { yaw: teeYaw });
    gc.setHole(flow, mine);
    flow.on('outOfBounds', (e) => { hud.toast(`${e.cause === 'water' ? 'Splash! In the water' : e.cause === 'chasm' ? 'Into the chasm' : 'Out of bounds'}: +1 stroke`, 'Back to your last spot', '#c0392b'); copyBall(bPrev); copyBall(bCur); });
    const [x0, z0] = hole.terrain.origin;
    const cx = (hole.tee[0] + hole.cup[0]) / 2, cz = (hole.tee[1] + hole.cup[1]) / 2, len = Math.hypot(hole.cup[0] - hole.tee[0], hole.cup[1] - hole.tee[1]);
    cam.flyover = { center: new THREE.Vector3(cx || x0, 0, cz || z0), height: len * 0.6, back: len * 0.6, yaw: Math.atan2(hole.tee[0] - hole.cup[0], hole.tee[1] - hole.cup[1]) };
    cam.yaw = teeYaw; cam.pitch = 0.28; cam.mode = 'follow'; cam.snap();
    S.steps = 0; history.clear(); offset.set(0, 0, 0);
    pulling = false; flyover = false; ballCam = false;
    for (const p of S.players.values()) { p.bufB.length = 0; p.bufG.length = 0; }
    copyBall(bPrev); copyBall(bCur); bRender.copy(bCur); copyGolfer(gPrev); copyGolfer(gCur); gRender.copy(gCur);
    hud.toast(`${hole.name}: par ${hole.par}`, `${Math.round(flow.distanceToCup())} m · everyone plays at once`, 'rgba(29,35,41,.88)', 2.6);
    S.log.push({ type: 'hole', index: i });
  }

  // ---- network
  const join = () => net.sendServer('g_join');
  net.on('connected', join);
  if (net.state.connected) join();
  net.on('g_welcome', (m) => {
    if (m.error) { S.error = m.text || m.error; S.phase = 'nogame'; return; }
    S.error = null; S.me = m.you; S.partyId = m.partyId;
    for (const i of m.players) setInfo(i);
    S.slot = player(m.you).slot;
    if (S.holeIndex !== m.hole || !flow) loadHole(m.hole);
    S.phase = m.phase;
    if (m.wind) S.wind = m.wind;
    S.log.push({ type: 'welcome', you: m.you, hole: m.hole });
  });
  net.on('g_event', (e) => {
    S.log.push(e);
    // feature 12: the server's wind for my shot wins (a shot hit right as the wind shifts): the flight re-locks to it
    // and the snapshots' correction glides the small difference away
    if (e.type === 'shot' && e.id === S.me && e.shotId === S.shotId && gc.clubs) {
      const mine = gc.clubs.wind, w = e.wind;
      const same = (!mine && !w) || (mine && w && mine.x === w.x && mine.z === w.z);
      if (!same) { gc.clubs.relockWind(w); S.log.push({ type: 'windRelock', mine, server: w }); }
    }
    const p = S.players.get(e.id);
    const nm = p ? p.name : e.name || '?';
    if (e.type === 'sunk' && e.place === 1) hud.firstIn(e.id === S.me ? 'You' : nm);
    if (e.type === 'bump' && (e.a === S.me || e.b === S.me)) { const o = S.players.get(e.a === S.me ? e.b : e.a); hud.toast('Bump!', o ? `Your ball hit ${o.name}'s` : '', '#8a5a00', 1.4); }
    else if (e.type === 'sunk') { // "Cy is in! #4"; the first one in starts the hole timer
      const secs = e.timerEnd ? Math.max(0, Math.round((e.timerEnd - net.serverTime()) / 1000)) : 45;
      hud.toast(e.id === S.me ? `You're in! #${e.place}` : `${nm} is in! #${e.place}`, e.place === 1 ? (e.id === S.me ? `${secs} s for the others to finish the hole` : `${secs} s to finish the hole`) : '', '#1f7a34', 2.4, e.id === S.me ? null : nm);
    }
    else if (e.type === 'away') hud.toast(`${nm} dropped out`, 'Their place is held for 1 minute', '#8a5a00', 2.4);
    else if (e.type === 'back') hud.toast(`${nm} is back`, '', '#1f7a34', 1.6);
    else if (e.type === 'released') { hud.toast(`${nm} left the game`, '', '#8a5a00', 2); removePlayer(e.id); }
    else if (e.type === 'join') hud.toast(`${nm} joined`, '', '#1f7a34', 1.6);
    else if (e.type === 'holeEnd' || e.type === 'final') {
      S.board = e.board;
      S.phase = e.type === 'final' ? 'final' : 'scores';
      if (e.phaseEnd !== undefined) S.phaseEnd = e.phaseEnd;
    }
  });
  net.on('g_shotReject', (m) => {
    S.log.push({ type: 'reject', ...m });
    hud.toast('Shot not counted', m.reason === 'moving' ? 'Your ball was still moving' : m.reason === 'far' ? 'Too far from your ball' : m.reason, '#c0392b', 2);
    S.shotId = m.sh; adopt(m);
  });
  net.on('g_snap', (m) => {
    S.lastSnapAt = performance.now();
    S.phase = m.phase; S.timerEnd = m.timerEnd; S.phaseEnd = m.phaseEnd; S.board = m.board;
    if (m.wind) S.wind = m.wind; // feature 12
    const ids = new Set();
    for (const i of m.players) { setInfo(i); ids.add(i.id); }
    for (const id of [...S.players.keys()]) if (!ids.has(id)) removePlayer(id);
    if (m.hole !== S.holeIndex) loadHole(m.hole);
    for (const b of m.balls) {
      const p = player(b.id);
      p.strokes = b.s; p.stat = b.stat;
      if (b.id === S.me) { reconcile(b, m.st); continue; }
      p.bufB.push({ t: m.st, x: b.p[0], y: b.p[1], z: b.p[2] });
      if (p.bufB.length > 40) p.bufB.shift();
    }
    for (const g of m.golfers) {
      if (g.id === S.me) continue;
      const p = player(g.id);
      p.bufG.push({ t: m.st, x: g.p[0], y: g.p[1], z: g.p[2], f: g.f, st: g.st, sp: g.sp, gr: g.gr, sa: g.sa, cl: g.cl });
      if (p.bufG.length > 40) p.bufG.shift();
    }
  });

  // ---- prediction and correction (decision 9)
  function setBall(b) {
    const ball = flow.ball;
    ball.position.x = b.p[0]; ball.position.y = b.p[1]; ball.position.z = b.p[2];
    ball.velocity.x = b.v[0]; ball.velocity.y = b.v[1]; ball.velocity.z = b.v[2];
    ball.atRest = !!b.r;
  }
  function glideFrom(before) { // the drawn ball stays where it was; the gap glides away
    copyBall(bCur); bPrev.copy(bCur); bRender.copy(bCur);
    // before already includes the old offset: the new offset is the whole gap (adding to it doubled it on every
    // correction, so a ball at rest that the server kept nudging drifted further away instead of settling)
    offset.copy(before).sub(bCur);
    if (offset.length() > 12) offset.set(0, 0, 0); // a long way off (out of bounds, a new hole): just go there
  }
  function adopt(b, st) {
    if (!flow) return;
    const before = bRender.clone().add(offset);
    S.steps = b.q; history.clear();
    setBall(b);
    history.set(S.steps, { x: b.p[0], y: b.p[1], z: b.p[2], r: !!b.r });
    // the snapshot is already (one-way lag) old: run ahead to now, so the next snapshots find their step in the
    // history instead of being ahead of this screen (which re-adopted on every snapshot)
    const ahead = st ? Math.max(0, Math.min(60, Math.round((net.serverTime() - st) / 1000 / FIXED_DT))) : 0;
    for (let k = 0; k < ahead && S.phase === 'playing'; k++) { gc.step(); S.steps++; const p = flow.ball.position; history.set(S.steps, { x: p.x, y: p.y, z: p.z, r: flow.ball.atRest }); }
    glideFrom(before);
  }
  function reconcile(b, st) {
    S.serverShotId = b.sh; S.serverStrokes = b.s; S.serverStatus = b.stat;
    if (!flow || S.phase !== 'playing') return;
    if (b.sh < S.shotId) return;           // my newest shot hasn't reached the server yet: keep predicting
    if (b.sh > S.shotId) { S.shotId = b.sh; adopt(b, st); return; } // (after a reconnect) the server knows better
    if (b.stat !== 'playing') return;      // in the cup on the server: the HUD shows that; nothing to steer
    const h = history.get(b.q);
    if (h) {
      const err = Math.hypot(h.x - b.p[0], h.y - b.p[1], h.z - b.p[2]);
      const restDiff = h.r !== !!b.r;
      if (err > CORRECT_EPS || (restDiff && err > 0.005) || (flow.status !== 'playing' && b.q >= S.steps)) correct(b, err);
    } else if (b.q > S.steps || (b.r && flow.ball.atRest)) {
      const c = flow.ball.position;
      if (Math.hypot(c.x - b.p[0], c.y - b.p[1], c.z - b.p[2]) > CORRECT_EPS || (b.q > S.steps && !(b.r && flow.ball.atRest))) adopt(b, st);
      else if (b.q > S.steps) S.steps = b.q; // same spot, both at rest: only the step count was behind
    }
  }
  function correct(b, err) {
    const before = bRender.clone().add(offset);
    if (flow.status !== 'playing') { // this screen sank it but the server didn't (a bump): a fresh flow at the server's spot
      const keepClub = gc.current.id;
      flow = createHoleFlow(holeForSlot(hole, S.slot));
      gc.setHole(flow, holeForSlot(hole, S.slot)); gc.clubs.select(keepClub);
    }
    setBall(b);
    history.clear();
    history.set(b.q, { x: b.p[0], y: b.p[1], z: b.p[2], r: !!b.r });
    for (let k = b.q + 1; k <= S.steps; k++) { gc.step(); const p = flow.ball.position; history.set(k, { x: p.x, y: p.y, z: p.z, r: flow.ball.atRest }); }
    glideFrom(before);
    S.corrections.push({ at: b.q, err: Math.round(err * 1000) / 1000, ahead: S.steps - b.q });
    if (S.corrections.length > 50) S.corrections.shift();
  }

  // ---- addressing and shooting
  const ballPos = () => ({ x: flow.ball.position.x, y: flow.ball.position.y, z: flow.ball.position.z });
  const myTurnOk = () => S.phase === 'playing' && S.serverStatus === 'playing' && flow.status === 'playing' && flow.ball.atRest && S.shotId <= S.serverShotId;
  const canAddressNow = () => !!flow && myTurnOk() && golfer.canAddress(ballPos());
  function tryAddress() {
    if (!canAddressNow() || !golfer.address(ballPos(), cam.yaw)) return false;
    cam.mode = 'address'; flyover = false; cancelSwing();
    swingHud.address(); // the first time ever: the "How to swing" tip
    gc.stepUp();
    return true;
  }
  function leaveAddress() {
    if (golfer.state !== 'addressing') return;
    cancelSwing(); golfer.cancel(); cam.mode = 'follow'; cam.yaw = golfer.aimYaw;
  }
  function shoot(ev) {
    const pend = pending; pending = null;
    if (!myTurnOk()) return false;
    // feature 11: the judged swing bends the start line, costs power and (air clubs) curves the flight; the server
    // gets the already-bent direction and power plus the curve, and runs the same shared physics
    const putt = !gc.current.air, shot = shotFromSwing(pend && pend.res, ev.aimYaw, ev.power, putt);
    if (pend && putt) pend.res.title = pend.res.title.replace(/ · (hook|slice)$/, ''); // putts never curve
    // feature 12: the wind at impact (server time) is this shot's wind; the server takes its own wind at that time
    const wt = Math.round(net.serverTime()), wacc = putt ? null : windAccel(windAt(S.wind, wt));
    if (!(flow.status === 'playing' && gc.clubs.shoot(shot.dir, shot.power, undefined, shot.curve, wacc))) return false;
    if (pend) {
      flight = { putt, aimYaw: ev.aimYaw, ideal: pend.ideal, start: { ...flow.ball.position }, title: pend.res.title, perfect: pend.res.perfect, curve: shot.curve, wind: wacc };
      swingHud.result(pend.res.title, putt ? 'putting: misses are smaller' : 'in the air…', pend.res.perfect ? 'good' : 'bad');
    }
    S.shotId++; S.steps = 0; history.clear();
    const p = flow.ball.position;
    history.set(0, { x: p.x, y: p.y, z: p.z, r: false });
    net.sendServer('g_shot', { shotId: S.shotId, dir: { x: shot.dir.x, z: shot.dir.z }, power: shot.power, club: gc.current.id, gx: golfer.position.x, gz: golfer.position.z, curve: shot.curve, wt });
    S.log.push({ type: 'myShot', shotId: S.shotId, club: gc.current.id, power: shot.power, curve: shot.curve, wt, wind: wacc, at: performance.now() });
    ballCam = true; ballRestT = 0; cam.shotYaw = ev.aimYaw;
    return true;
  }
  const endBallCam = () => { if (!ballCam) return; ballCam = false; const b = flow.ball.position; cam.yaw = Math.atan2(gCur.x - b.x, gCur.z - b.z); };

  // ---- input (same controls as the golfer island; no restart / next hole in a party game)
  const MOVE = { w: 1, a: 1, s: 1, d: 1, arrowup: 1, arrowdown: 1, arrowleft: 1, arrowright: 1 };
  window.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if (k === 'tab') { e.preventDefault(); hud.showBoard(true); return; }
    if (MOVE[k] || k === 'e' || k === 'v') endBallCam();
    if (k === ' ' || k.startsWith('arrow')) e.preventDefault();
    keys.add(k === ' ' ? 'space' : k);
    if (e.repeat || !golfer) return;
    if (k === ' ') jumpQueued = true;
    if (k === 'escape') leaveAddress();
    if (k === 'e') { if (golfer.state === 'addressing') leaveAddress(); else tryAddress(); }
    if (k === 'v') { flyover = !flyover; if (flyover) leaveAddress(); }
    if (MOVE[k]) { if (golfer.state === 'addressing' && !pulling) leaveAddress(); flyover = false; }
  });
  window.addEventListener('keyup', (e) => { const k = e.key.toLowerCase(); if (k === 'tab') hud.showBoard(false); keys.delete(k === ' ' ? 'space' : k); });
  window.addEventListener('blur', () => { keys.clear(); hud.showBoard(false); });
  look.on('release', () => leaveAddress());
  look.on('down', (e) => {
    if (!golfer || golfer.state !== 'addressing') return;
    // feature 11: hold, pull back (power), push forward (the hit); right-click / Esc cancel; letting go early is no swing
    if (e.button === 0) { swing.start(); swingFeed.clear(); swingHud.start(); pulling = true; golfer.setPower(0); }
    else if (e.button === 2 && swing.swinging) { cancelSwing(); swingHud.result('Swing cancelled', '', '', 1.5); }
  });
  look.on('up', (e) => {
    if (e.button !== 0 || !swing.swinging) return;
    // the push may have completed in moves this frame hasn't played yet (slow frame): play them before judging
    if (golfer.state === 'addressing' && !flyover) { const res = swingFeed.drain(swing); golfer.setPower(swing.power); if (res) { hitSwing(res); return; } if (!swing.swinging) return; }
    cancelSwing(); swingHud.result('No swing', 'keep holding: pull back, then push forward to hit', '', 3);
  });
  function readInput() {
    const has = (...ks) => ks.some((k) => keys.has(k));
    return { z: (has('w', 'arrowup') ? 1 : 0) - (has('s', 'arrowdown') ? 1 : 0), x: (has('d', 'arrowright') ? 1 : 0) - (has('a', 'arrowleft') ? 1 : 0), sprint: keys.has('shift'), jump: keys.has('space') || jumpQueued, yaw: cam.yaw };
  }

  // a hidden tab gets no animation frames, so keep telling the server where my golfer stands (1 per second)
  setInterval(() => {
    if (!document.hidden || !S.me || !flow) return;
    const g = golfer;
    net.sendServer('g_golfer', { p: [g.position.x, g.position.y, g.position.z], f: g.facing, st: g.state, sp: g.speed, gr: g.grounded, sa: g.swing ? g.swing.angle : 0, cl: gc.current && gc.current.id });
  }, 1000);

  // ---- others: drawn INTERP_MS behind the server clock
  function sample(buf, t) {
    if (!buf.length) return null;
    if (t <= buf[0].t) return buf[0];
    for (let i = buf.length - 1; i > 0; i--) {
      const a = buf[i - 1], b = buf[i];
      if (t >= a.t && t <= b.t) { const k = (t - a.t) / Math.max(1, b.t - a.t); return { a, b, k }; }
    }
    return buf[buf.length - 1];
  }
  const lerp = (a, b, k) => a + (b - a) * k;
  function drawOthers(dt) {
    const t = net.serverTime() - INTERP_MS;
    for (const p of S.players.values()) {
      if (p.id === S.me || !p.ball) continue;
      const sb = sample(p.bufB, t);
      if (sb) {
        if (sb.a) p.ball.position.set(lerp(sb.a.x, sb.b.x, sb.k), lerp(sb.a.y, sb.b.y, sb.k), lerp(sb.a.z, sb.b.z, sb.k));
        else p.ball.position.set(sb.x, sb.y, sb.z);
      }
      p.ball.visible = !!sb && p.stat === 'playing';
      const sg = sample(p.bufG, t);
      if (sg) {
        const a = sg.a || sg, b = sg.b || sg, k = sg.a ? sg.k : 0;
        const pos = new THREE.Vector3(lerp(a.x, b.x, k), lerp(a.y, b.y, k), lerp(a.z, b.z, k));
        const g = p.g;
        g.facing = a.f + wrapA(b.f - a.f) * k; g.state = k < 0.5 ? a.st : b.st; g.speed = lerp(a.sp, b.sp, k); g.grounded = b.gr;
        g.swing = { angle: lerp(a.sa, b.sa, k) };
        if (b.cl) p.golfer.userData.club = b.cl;
        // golfers don't block each other yet (feature 08): one standing right in front of your camera is hidden
        p.golfer.visible = pos.distanceTo(camera.position) > 1.8;
        p.golfer.userData.update(g, pos, dt);
        p.golferPos = pos;
      } else p.golfer.visible = false;
    }
  }

  // ---- frame
  app.onFrame((dt) => {
    if (!flow) { hud.update(dt, null); return; }
    // the match is over: give the mouse back so the final board's "Back to the lobby" button can be clicked
    if (S.phase === 'final' && (look.active || golfer.state === 'addressing')) { leaveAddress(); look.free(); }
    const m = look.take();
    if (golfer.state === 'addressing' && !flyover) {
      if (swing.swinging) { // feature 11: the aim holds still while you swing
        const res = swingFeed.drain(swing);
        golfer.setPower(swing.power);
        if (res) hitSwing(res);
      } else golfer.setAim(golfer.aimYaw - m.x * cam.tuning.lookSens * 0.6);
      cam.yaw = golfer.aimYaw;
    } else if (golfer.state !== 'swinging' && !flyover) cam.look(m.x, m.y);

    acc += dt;
    let n = 0;
    const input = readInput();
    while (acc >= FIXED_DT && n < 12) {
      bPrev.copy(bCur); gPrev.copy(gCur);
      golfer.step(flyover ? { yaw: cam.yaw } : input);
      if (jumpQueued) { jumpQueued = false; input.jump = keys.has('space'); }
      for (const ev of golfer.events) {
        if (ev.type === 'impact') shoot(ev);
        else if (ev.type === 'swingEnd') { cam.mode = 'follow'; cam.yaw = golfer.aimYaw; cam.pitch = Math.max(cam.pitch, 0.22); }
      }
      if (S.phase === 'playing') {
        gc.step(); S.steps++;
        const p = flow.ball.position;
        history.set(S.steps, { x: p.x, y: p.y, z: p.z, r: flow.ball.atRest });
        history.delete(S.steps - HISTORY);
        if (flight) { // feature 11: the result plank says where it came down (air) or how it rolled (putts)
          const air = flow.sim.airShot;
          if (!flight.putt && air && air.landed && air.landing) landedAt(air.landing);
          else if (flow.ball.atRest || flow.status !== 'playing') landedAt(flow.ball.position);
        }
      }
      copyBall(bCur); copyGolfer(gCur);
      if (flow.sim.events.length) bPrev.copy(bCur);
      acc -= FIXED_DT; n++;
    }
    if (n >= 12) acc = 0;
    const k = acc / FIXED_DT;
    if (flow.ball.atRest) { bPrev.copy(bCur); bRender.copy(bCur); } else bRender.lerpVectors(bPrev, bCur, k);
    gRender.lerpVectors(gPrev, gCur, k);
    offset.multiplyScalar(Math.exp(-dt * 8)); if (offset.lengthSq() < 1e-8) offset.set(0, 0, 0);

    const me = S.players.get(S.me);
    if (me && me.ball) {
      const sset = flow.sim.surfaceSettings;
      const sink = flow.sim.grounded && sset ? sset.sink : 0;
      me.ball.position.set(bRender.x + offset.x, bRender.y + offset.y - sink - (flow.overCup ? flow.drop : 0), bRender.z + offset.z);
      me.ball.visible = S.serverStatus === 'playing' && flow.status === 'playing';
      me.golfer.visible = true;
      if (gc.current) me.golfer.userData.club = gc.current.id; // A1: the character holds the picked club
      me.golfer.userData.update(golfer, gRender, dt);
      me.golferPos = gRender;
    }
    drawOthers(dt);

    // my golfer to the server, 20 per second
    sendT += dt;
    if (sendT >= 0.05 && S.me) {
      sendT = 0;
      const g = golfer;
      net.sendServer('g_golfer', { p: [g.position.x, g.position.y, g.position.z], f: g.facing, st: g.state, sp: g.speed, gr: g.grounded, sa: g.swing ? g.swing.angle : 0, cl: gc.current && gc.current.id });
    }

    // aim line, address ring, club preview, trail
    const near = canAddressNow();
    ring.visible = near && golfer.state !== 'addressing' && golfer.state !== 'swinging';
    ring.position.set(bRender.x, (flow.sim.heightAt(bRender.x, bRender.z) ?? bRender.y) + 0.01, bRender.z);
    aimLine.visible = golfer.state === 'addressing';
    if (aimLine.visible) {
      const a = golfer.aimYaw, ax = -Math.sin(a), az = -Math.cos(a), len = 2 + golfer.power * 8, arr = aimGeo.attributes.position.array, b = golfer.ball;
      for (let i = 0; i < AIM_N; i++) { const t = (i / (AIM_N - 1)) * len, x = b.x + ax * t, z = b.z + az * t; arr[i * 3] = x; arr[i * 3 + 1] = (flow.sim.heightAt(x, z) ?? b.y) + 0.04; arr[i * 3 + 2] = z; }
      aimGeo.attributes.position.needsUpdate = true; aimLine.computeLineDistances();
    }
    gc.trail(bRender, !flow.ball.atRest && flow.status === 'playing');

    if (ballCam) {
      if (flow.status !== 'playing') endBallCam();
      else if (flow.ball.atRest) { ballRestT += dt; if (ballRestT > 0.8) endBallCam(); } else ballRestT = 0;
    }
    const swingCam = golfer.state === 'addressing' || (golfer.state === 'swinging' && !ballCam);
    cam.mode = flyover ? 'flyover' : swingCam ? 'address' : ballCam ? 'ball' : 'follow';
    cam.headY = me && me.golfer && me.golfer.userData.height ? me.golfer.userData.height * cam.tuning.headOfHeight : null; // aim at this character's head
    cam.update(dt, gRender, golfer.ball, golfer.aimYaw, bRender);
    // after the camera (feature 11): the landing sign is placed on screen clear of the swing trace
    swingHud.update(dt, { addressing: (golfer.state === 'addressing' || golfer.state === 'swinging') && !flyover && S.phase === 'playing', swing, power: golfer.power });
    gc.update(golfer.state === 'addressing' && !flyover ? { pulling, power: golfer.power, aimYaw: golfer.aimYaw } : null);
    app.sun.position.set(gRender.x - 12, gRender.y + 30, gRender.z + 14);
    app.sun.target.position.copy(gRender);
    view.label.setText(S.serverStatus === 'sunk' ? 'In!' : `${Math.round(flow.distanceToCup())} m`);

    // feature 12: the wind sign (hidden on the scores / final boards)
    if (S.phase === 'playing' && S.wind) windSign.update(windNow(), cameraYaw(camera, THREE)); else windSign.hide();
    hud.update(dt, { flow, golfer, gc, look, pulling, swingPhase: swing.phase, flyover, near, bRender, gRender, cupLabel: view.label, view, strokes: S.serverStrokes + (S.shotId > S.serverShotId ? 1 : 0) });
  });

  // ---- test / debug handle: window.game.play (read it; drive the game with real input)
  const screenOf = (p) => { const v = new THREE.Vector3(p.x, p.y, p.z).project(camera); return { x: (v.x + 1) / 2 * app.canvas.clientWidth, y: (1 - v.y) / 2 * app.canvas.clientHeight, behind: v.z > 1 }; };
  app.expose('play', {
    S, net, cam, look, history,
    get me() { return S.me; },
    get phase() { return S.phase; },
    get helpOpen() { return hud.help.open; },
    get holeIndex() { return S.holeIndex; },
    get board() { return S.board; },
    get flow() { return flow; },
    get golfer() { return golfer; },
    get club() { return gc.current && gc.current.id; },
    get strokes() { return S.serverStrokes + (S.shotId > S.serverShotId ? 1 : 0); },
    get pulling() { return pulling; },
    // feature 11
    SWING, get swing() { return { phase: swing.phase, power: swing.power }; }, get swingResult() { return swingHud.resultText; },
    traceRect: () => swingHud.traceRect(), signScreen: () => gc.signScreen(),
    get offset() { return offset.length(); },
    // feature 12
    wind: () => windNow(), get windState() { return S.wind && { ...S.wind }; },
    windSign: () => ({ rect: windSign.rect(), arrowDeg: windSign.arrowDeg, shifting: windSign.shifting }),
    get windDrift() { return gc.clubs && gc.clubs.windDrift; }, get shotWind() { return gc.clubs && gc.clubs.wind; },
    /** every ball as this screen draws it: id -> {x,y,z,visible} */
    balls() { const o = {}; for (const p of S.players.values()) if (p.ball) o[p.id] = { x: p.ball.position.x, y: p.ball.position.y, z: p.ball.position.z, visible: p.ball.visible, stat: p.stat, strokes: p.strokes }; return o; },
    golfers() { const o = {}; for (const p of S.players.values()) if (p.golfer) { const gp = p.golferPos || p.golfer.position; o[p.id] = { x: gp.x, y: gp.y, z: gp.z, visible: p.golfer.visible, state: p.id === S.me ? golfer.state : p.g.state, color: p.color, name: p.name, away: p.away, character: p.golfer.userData.characterId || null, club: p.golfer.userData.club || null }; } return o; },
    myBall: () => ({ ...flow.ball.position, atRest: flow.ball.atRest }),
    canAddress: () => canAddressNow(),
    ballScreen: () => screenOf(bRender),
    screenOf,
    distanceToCup: () => flow.distanceToCup(),
    cup: () => ({ ...flow.cup }),
  });
}
