// ?island=golfer : play a full hole ON FOOT (feature 04) with clubs (feature 05, joined in feature 05b). Solo.
// Two holes (N switches): feature 02's test landscape with a tee and a cup (golfer-hole.json, 95 m), and
// feature 05b's 160 m hole (drive over a chasm, chip up to a raised green, putt).
// Walk / run / jump to your ball, press E to address it (the club that fits is pre-selected; 1/2/3
// switch), the mouse turns the aim; feature 11's swing: hold the left button, pull the mouse back for power, then push
// it forward smoothly and straight to swing (tempo and straightness decide the shot); the ball leaves when the club meets it.
import * as THREE from 'three';
import { createHoleFlow, scoreName, FIXED_DT } from '../03-hole-flow/hole-flow.js';
import { buildHoleScene } from '../03-hole-flow/hole-view.js';
import { SURFACE_COLORS } from '../02-terrain-and-surfaces/terrain-view.js';
import { buildBall } from '../01-ball-and-putt/view.js';
import { createGolfer, golferWorld, knockDown, enterCart, exitCart } from './golfer-physics.js';
import { buildGolfer } from './golfer-view.js';
import { createGolferCamera, createMouseLook } from './golfer-camera.js';
import { useTrail, esc, holeSign, strokeSign, banner, pinSign, powerRod, helpBoard, helpToggle, kbd, inkSigns, refreshInk, flagTop, estTag, rodWidth } from '../../core/ui/trail.js';
import { createGolferClubs, LONG_HOLE_URL } from '../05b-golfer-with-clubs/golfer-clubs.js';
import { SWING, createSwing, shotFromSwing, landingWords } from '../11-swing-tempo/swing.js';
import { createSwingHud, HELP_LINE as SWING_HELP } from '../11-swing-tempo/swing-hud.js';
import { createSwingFeed } from '../11-swing-tempo/swing-input.js';
import { mountMenu } from '../../core/ui/menu.js';
import { trackLog, logEvent } from '../../core/ui/eventlog.js';
import { golfInfo } from '../B1-bug-reports/report-info.js';
import { newHoleWind, stepWind, windAt, windAccel, windNote, parseWindParam, HELP_TEXT as WIND_HELP } from '../12-wind/wind.js';
import { createWindSign, cameraYaw } from '../12-wind/wind-sign.js';

export const HOLE_URL = '/features/04-golfer/golfer-hole.json';
export const HOLE_URLS = [HOLE_URL, LONG_HOLE_URL]; // N cycles through these
export const PULL_PX = SWING.pullPx; // pulling the mouse back this many pixels = full power (feature 11's swing)

// HUD in the owner-approved A2 "trail signs" look (feature A2): the shared signs come from core/ui/trail.js; only island extras here
const CSS = `
  .gf-fps { position:absolute; right:.8em; top:.6em; font:11px ui-monospace, monospace; color:rgba(251,242,220,.85); background:rgba(60,30,10,.45); padding:2px 6px; border-radius:4px; }
  .gf-surf { right:calc(34 * var(--tu)); top:calc(30 * var(--tu)); font-size:1.25em; padding:.4em 1.6em; display:flex; align-items:center; gap:.5em; }
  .gf-surf:empty { display:none; }
  .gf-surf .sw { width:.9em; height:.9em; border-radius:.2em; border:2px solid var(--tr-cream); display:inline-block; }
  .gf-cross { position:absolute; left:50%; top:50%; width:6px; height:6px; margin:-3px 0 0 -3px; border-radius:50%; background:rgba(251,242,220,.9); box-shadow:0 0 0 1px rgba(60,30,10,.7); }
  .gf-marker { position:absolute; left:0; top:0; transform:translate(-50%,-100%); display:none; flex-direction:column; align-items:center; pointer-events:none; }
  .gf-marker .tag { position:relative; font-size:1.15em; padding:.15em .9em; border-radius:.5em; }
  .gf-marker .pin { width:.35em; height:1.2em; background:#6e4a2a; border-radius:2px; }
  .gf-marker.edge .pin { display:none; }
  .gf-marker .arrow { display:none; width:0; height:0; border-top:.65em solid transparent; border-bottom:.65em solid transparent; border-left:1em solid #6e4a2a; margin-bottom:3px; }
  .gf-marker.edge .arrow { display:block; }
  .gf-card { position:absolute; inset:0; display:none; align-items:center; justify-content:center; background:rgba(40,22,8,.3); }
  .gf-card .tr-card { min-width:24em; text-align:center; transform:rotate(-1deg); font-size:1.1em; }
  .gf-card .result { font-size:3.4em; line-height:1.2; }
  .gf-card .result .tr-circle { min-width:1.3em; height:1.3em; line-height:1.15em; border-width:3px; margin-right:.2em; }
  .gf-card .line { font-size:1.4em; margin:.2em 0; }
  .gf-card .foot { text-align:center; }
  .tr-hud.gf-carded > :not(#gf-card):not(.gf-fps) { visibility:hidden; }
`;
const hex = (n) => '#' + n.toString(16).padStart(6, '0');
const fmtM = (d) => `${d < 10 ? d.toFixed(1) : Math.round(d)} m`;

async function fetchHole(url) {
  const def = await (await fetch(url)).json();
  const terrain = def.terrain || await (await fetch(def.terrainUrl)).json();
  return { ...def, terrain };
}

export default async function mount(app) {
  const holes = await Promise.all(HOLE_URLS.map(fetchHole));
  const startHole = holes[Number(app.params?.get('hole')) - 1] ? Number(app.params.get('hole')) - 1 : 0;
  app.camera.far = 600; app.camera.near = 0.05; app.camera.updateProjectionMatrix();
  app.scene.add(app.sun.target);

  // the current hole: N switches (loadHole below)
  let holeIndex = startHole, hole = null, terrain = null, flow = null, view = null, world = null, golfer = null, teeYaw = 0;
  const ballMesh = buildBall();
  app.scene.add(ballMesh);
  // the golfer starts just behind the tee, facing the cup
  const startXZ = () => [hole.tee[0] + Math.sin(teeYaw) * 1.6, hole.tee[1] + Math.cos(teeYaw) * 1.6];
  // feature A1: the character from ?character= (the lobby's pick in multiplayer), C cycles them for testing
  const golferMesh = buildGolfer(undefined, { character: app.params?.get('character'), color: app.params?.get('color') });
  app.scene.add(golferMesh);

  // aim line on the ground while addressing (yellow = interactive)
  const AIM_N = 24;
  const aimGeo = new THREE.BufferGeometry().setFromPoints(Array.from({ length: AIM_N }, () => new THREE.Vector3()));
  const aimLine = new THREE.Line(aimGeo, new THREE.LineDashedMaterial({ color: 0xffd21f, dashSize: 0.25, gapSize: 0.15, depthTest: false, transparent: true }));
  aimLine.renderOrder = 10; aimLine.frustumCulled = false; aimLine.visible = false;
  // "you can address" ring under the ball
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.1, 0.14, 32), new THREE.MeshBasicMaterial({ color: 0xffd21f, transparent: true, opacity: 0.9, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2; ring.renderOrder = 5;

  // ---- camera + mouse
  const cam = createGolferCamera(app.camera, (x, z) => flow.sim.heightAt(x, z), { yaw: 0 });
  // fly-over framing for the current hole: over the middle of the tee-to-cup line, seen from the side
  function flyoverFor() {
    const [x0, z0] = terrain.origin, w = terrain.size[0] * terrain.spacing, d = terrain.size[1] * terrain.spacing;
    if (w <= 130) return { center: new THREE.Vector3(x0 + w / 2, 0, z0 + d / 2), height: Math.max(w, d) * 0.62, back: d * 0.95, yaw: 0 };
    // a long, narrow hole: look down it from high behind the tee
    const cx = (hole.tee[0] + hole.cup[0]) / 2, cz = (hole.tee[1] + hole.cup[1]) / 2;
    const len = Math.hypot(hole.cup[0] - hole.tee[0], hole.cup[1] - hole.tee[1]);
    return { center: new THREE.Vector3(cx, 0, cz), height: len * 0.55, back: len * 0.55, yaw: Math.atan2(hole.tee[0] - hole.cup[0], hole.tee[1] - hole.cup[1]) };
  }
  const look = createMouseLook(app.canvas);
  const swingFeed = createSwingFeed(look); // feature 11: the swing reads every mouse move, not the frame's sum

  // ---- clubs (feature 05, joined in 05b): the club is picked when you step up; 1/2/3 switch it (the wheel zooms);
  // the shot is clubs.shoot() at the moment the club meets the ball (impact); air shots preview their landing.
  // Switching clubs mid-pull CANCELS the pull (power back to 0; pull again with the new club).
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const gc = createGolferClubs(app, {
    canSwitch: () => golfer && golfer.state !== 'swinging',
    onSwitch: (club, reason) => {
      log.push({ type: 'club', club: club.id, reason, cancelledPull: pulling });
      if (pulling) cancelSwing();
    },
    avoid: () => swingHud && swingHud.traceRect(), // feature 11: the landing sign never covers the swing trace
    zoom: (dy) => { cam.tuning.dist = clamp(cam.tuning.dist * (1 + dy * 0.0012), 2.5, 14); try { localStorage.setItem('golf.camDist', cam.tuning.dist.toFixed(2)); } catch {} },
  });
  const clubs = gc;
  app.scene.add(aimLine, ring); // after the clubs' preview lines (keeps the aim line the scene's last dashed line)

  // ---- HUD
  const style = document.createElement('style'); style.textContent = CSS; document.head.appendChild(style);
  useTrail(app.hud);
  app.hud.innerHTML = `
    ${holeSign({ num: 'gf-holeno', par: 'gf-hole', len: 'gf-len' })}
    ${strokeSign({ sign: 'gf-strokesign', n: 'gf-strokes' })}
    ${banner('gf-toast', '<span class="msg" id="gf-msg"></span><span class="sub" id="gf-sub"></span>')}
    ${pinSign('gf-pin', 'gf-dist')}
    <div class="gf-fps" id="gf-fps">-- fps</div>
    <div class="tr-plank nails gf-surf" id="gf-surf"></div>
    <div class="gf-cross" id="gf-cross"></div>
    <div class="gf-marker" id="gf-marker"><div class="arrow" id="gf-marker-arrow"></div><div class="tr-plank tag" id="gf-marker-tag">Ball</div><div class="pin"></div></div>
    <div class="gf-marker" id="gf-you"><div class="tr-plank tag">You</div><div class="pin"></div></div>
    <div class="tr-plank nails tr-prompt" id="gf-prompt"></div>
    ${powerRod({ rod: 'gf-power', hint: 'gf-hint', fill: 'gf-fill', cap: 'gf-cap', tag: 'gf-est', label: 'gf-label' })}
    <div class="tr-plank tr-capture" id="gf-capture"><b>Click to play</b><small>the mouse looks around · Esc for settings</small></div>
    <div class="gf-card" id="gf-card"><div class="tr-card" id="gf-card-box"></div></div>
    ${helpBoard('gf-help', [
      [kbd('Click'), 'capture the mouse to look around'],
      [kbd('W', 'A', 'S', 'D'), `walk · ${kbd('Shift')} run · ${kbd('Space')} jump`],
      [kbd('E'), 'by your ball: address it (the right club is picked)'],
      [kbd('1', '2', '3'), 'putter, chipper, driver · scroll zooms'],
      SWING_HELP,
      [kbd('Wind'), WIND_HELP], // feature 12
      [kbd('V', 'R', 'N'), 'fly over the hole · restart · next hole'],
      [kbd('Esc'), 'settings &amp; report a bug']])}`; // B1: the Esc menu
  const $ = (id) => document.getElementById(id);
  const el = {
    hole: $('gf-hole'), holeNo: $('gf-holeno'), len: $('gf-len'), strokes: $('gf-strokes'), dist: $('gf-dist'), pin: $('gf-pin'),
    msg: $('gf-msg'), sub: $('gf-sub'), est: $('gf-est'), hint: $('gf-hint'), help: $('gf-help'), toast: $('gf-toast'), fps: $('gf-fps'), surf: $('gf-surf'),
    prompt: $('gf-prompt'), power: $('gf-power'), fill: $('gf-fill'), cap: $('gf-cap'), label: $('gf-label'), capture: $('gf-capture'),
    cross: $('gf-cross'), you: $('gf-you'), marker: $('gf-marker'), markerTag: $('gf-marker-tag'), markerArrow: $('gf-marker-arrow'), card: $('gf-card'), box: $('gf-card-box'),
  };
  const help = helpToggle(app.hud); // shown once when the island loads; H toggles it; a click to play closes it
  inkSigns(app.hud);
  // feature 11: the swing (judged here, the mouse is ours) and its trace card / result plank / first-time tip
  const swing = createSwing();
  const swingHud = createSwingHud(app.hud);
  // feature 12: the same wind model as the server, run locally (page clock); ?wind=0 off, ?wind=15 or 15@90 fixes it,
  // ?windEvery=s shifts every s seconds (testing)
  const windOpts = parseWindParam(app.params?.get('wind'));
  if (Number(app.params?.get('windEvery')) > 0) windOpts.everySec = Number(app.params.get('windEvery'));
  const windClock = () => performance.now();
  let windState = null;
  const windSign = createWindSign(app.hud, { below: () => [el.surf] });
  let pending = null, flight = null;
  function cancelSwing(why) {
    const was = swing.swinging;
    swing.cancel(); pulling = false; pending = null;
    if (golfer && golfer.state === 'addressing') golfer.setPower(0);
    if (was && why) log.push({ type: 'swingCancel', why });
  }
  const topOfFlag = flagTop(THREE);
  const bannerPlank = el.toast.querySelector('.tr-banner');
  let toastT = 0, strokesShown = -1;
  function toast(text, sub, color, secs = 2.4) {
    el.msg.textContent = text; el.sub.textContent = sub || '';
    bannerPlank.classList.toggle('bad', /c0392b|b23a2b/i.test(color || ''));
    el.toast.style.opacity = '1'; toastT = secs;
  }

  // ---- state
  const log = [];
  const keys = new Set();
  let jumpQueued = false, pulling = false, endT = -1, cardShown = false, flyover = false;
  const bPrev = new THREE.Vector3(), bCur = new THREE.Vector3(), bRender = new THREE.Vector3();
  const gPrev = new THREE.Vector3(), gCur = new THREE.Vector3(), gRender = new THREE.Vector3();
  const copyBall = (v) => v.set(flow.ball.position.x, flow.ball.position.y, flow.ball.position.z);
  const copyGolfer = (v) => v.set(golfer.position.x, golfer.position.y, golfer.position.z);
  const syncAll = () => { copyBall(bPrev); copyBall(bCur); bRender.copy(bCur); copyGolfer(gPrev); copyGolfer(gCur); gRender.copy(gCur); };
  let acc = 0;

  // B1: the Esc settings menu + bug reports (the island's log feeds the report's last 30 s)
  trackLog(log); { const t = toast; toast = (...a) => { logEvent('message', `${a[0]}${a[1] ? ' · ' + a[1] : ''}`); return t(...a); }; }
  mountMenu(app, { page: 'golfer', help, info: () => golfInfo({ hole, holeNo: holeIndex + 1, flow, golfer, club: gc.current && gc.current.id, ball: bRender, golferPos: gRender }) });

  // build (or switch to) hole i: its flow, scene, golfer and clubs
  function loadHole(i) {
    holeIndex = (i + holes.length) % holes.length;
    hole = holes[holeIndex]; terrain = hole.terrain;
    if (view) app.scene.remove(view.group);
    flow = createHoleFlow(hole);
    view = buildHoleScene(hole, flow);
    app.scene.add(view.group);
    world = golferWorld(flow.sim);
    teeYaw = view.yawToCup;
    golfer = createGolfer(world, startXZ(), { yaw: teeYaw });
    cam.flyover = flyoverFor();
    gc.setHole(flow, hole);
    flow.on('stroke', (e) => log.push(e));
    flow.on('lipOut', (e) => { log.push(e); toast('Lipped out!', 'Too fast to drop', '#8a5a00', 1.6); });
    flow.on('outOfBounds', (e) => {
      log.push(e);
      if (flight) { flight.oob = e.cause; landedAt({ x: e.at[0], z: e.at[2] }); }
      const what = e.cause === 'water' ? 'Splash! In the water' : e.cause === 'chasm' ? 'Into the chasm' : 'Out of bounds';
      toast(`${what}: +1 stroke`, 'Back to your last spot: run back to it', '#c0392b', 2.6);
      copyBall(bPrev); copyBall(bCur); bRender.copy(bCur);
    });
    flow.on('sunk', (e) => { log.push(e); toast('In the hole!', scoreName(e.strokes, e.par), '#1f7a34', 1.6); });
    flow.on('holeEnd', (e) => { log.push(e); endT = 1.4; });
    log.push({ type: 'hole', index: holeIndex, name: hole.name });
    restart();
  }

  function restart() {
    flow.reset();
    windState = newHoleWind(Math.random, windClock(), windOpts); // feature 12: new wind each hole (and each replay)
    golfer.place(startXZ(), teeYaw);
    cam.yaw = teeYaw; cam.pitch = 0.28; cam.mode = 'follow'; cam.snap();
    cancelSwing(); flight = null; endT = -1; flyover = false;
    el.card.style.display = 'none'; cardShown = false; app.hud.classList.remove('gf-carded');
    syncAll();
    toast(`${hole.name}: par ${hole.par}`, `${hole.subtitle || ''} · ${Math.round(flow.distanceToCup())} m`, 'rgba(29,35,41,.88)', 2.4);
  }

  const ballPos = () => ({ x: flow.ball.position.x, y: flow.ball.position.y, z: flow.ball.position.z });
  const canAddressNow = () => flow.status === 'playing' && flow.ball.atRest && golfer.canAddress(ballPos());

  function tryAddress() {
    if (!canAddressNow()) return false;
    // your view is your aim (decision 3): start aiming where the camera looks
    if (!golfer.address(ballPos(), cam.yaw)) return false;
    cam.mode = 'address'; flyover = false; cancelSwing();
    swingHud.address(); // the first time ever: the "How to swing" tip
    // stepping up picks the club that fits the distance, the lie and the rise to the cup (decision 5)
    const club = gc.stepUp();
    log.push({ type: 'address', club, distance: flow.distanceToCup(), surface: flow.sim.surface });
    return true;
  }
  function leaveAddress(why) {
    if (golfer.state !== 'addressing') return;
    cancelSwing(why); golfer.cancel();
    cam.mode = 'follow'; cam.yaw = golfer.aimYaw;
    log.push({ type: 'leaveAddress', why });
  }

  // ---- input
  const MOVE = { w: 1, a: 1, s: 1, d: 1, arrowup: 1, arrowdown: 1, arrowleft: 1, arrowright: 1 };
  // shot camera (owner decision 2026-11-30): after a shot the camera follows the ball until it stops,
  // then glides back behind the golfer, facing the ball. Any movement key (or E, V, R, N) returns at once.
  let ballCam = false, ballRestT = 0;
  const endBallCam = () => {
    if (!ballCam) return;
    ballCam = false;
    const b = flow.ball.position;
    cam.yaw = Math.atan2(gCur.x - b.x, gCur.z - b.z); // behind the golfer, looking toward the ball
  };
  window.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if (MOVE[k] || k === 'e' || k === 'v' || k === 'r' || k === 'n') endBallCam();
    if (k === ' ' || k.startsWith('arrow')) e.preventDefault();
    keys.add(k === ' ' ? 'space' : k);
    if (e.repeat) return;
    if (k === ' ') jumpQueued = true; // a tap shorter than a frame still jumps
    if (k === 'escape') leaveAddress('esc');
    if (k === 'e') { if (golfer.state === 'addressing') leaveAddress('e'); else tryAddress(); }
    if (k === 'v') { flyover = !flyover; if (flyover && golfer.state === 'addressing') leaveAddress('flyover'); }
    if (k === 'r') restart();
    if (k === 'n') loadHole(holeIndex + 1);
    if (k === 'c' && golferMesh.userData.setCharacter) { // feature A1: cycle the four characters (testing)
      const ids = ['rambler', 'puddle', 'pro', 'brock'];
      golferMesh.userData.setCharacter(ids[(ids.indexOf(golferMesh.userData.characterId) + 1) % ids.length]);
    }
    if (MOVE[k]) { if (golfer.state === 'addressing' && !pulling) leaveAddress('walked'); if (flyover) flyover = false; }
  });
  window.addEventListener('keyup', (e) => { const k = e.key.toLowerCase(); keys.delete(k === ' ' ? 'space' : k); });
  window.addEventListener('blur', () => keys.clear());
  look.on('release', () => leaveAddress('esc'));
  // feature 11: hold the left button, pull back (power), push forward (the hit); right-click / Esc cancel;
  // letting go before the push is no swing
  look.on('down', (e) => {
    if (golfer.state !== 'addressing') return;
    if (e.button === 0) { swing.start(); swingFeed.clear(); swingHud.start(); pulling = true; golfer.setPower(0); }
    else if (e.button === 2 && swing.swinging) { cancelSwing('right'); swingHud.result('Swing cancelled', '', '', 1.5); }
  });
  look.on('up', (e) => {
    if (e.button !== 0 || !swing.swinging) return;
    // the push may have completed in moves this frame hasn't played yet (slow frame): play them before judging
    if (golfer.state === 'addressing' && !flyover) { const res = swingFeed.drain(swing); golfer.setPower(swing.power); if (res) { hitSwing(res); return; } if (!swing.swinging) return; }
    cancelSwing('let go');
    swingHud.result('No swing', 'keep holding: pull back, then push forward to hit', '', 3);
  });
  function hitSwing(res) {
    pulling = false;
    const pv = gc.preview();
    pending = { res, ideal: pv && pv.landing ? { x: pv.landing.x, z: pv.landing.z } : null };
    golfer.setPower(res.power);
    if (!golfer.release()) { pending = null; golfer.setPower(0); return; }
    swingHud.hit(res);
    log.push({ type: 'swing', power: golfer.swing.power, aimYaw: golfer.aimYaw, tempo: res.tempo, ms: res.ms, miss: res.miss, drift: res.drift, title: res.title });
  }
  function landedAt(p) {
    const fl = flight; flight = null;
    let sub = landingWords({ aimYaw: fl.aimYaw, ideal: fl.ideal, start: fl.start, at: p, putt: fl.putt });
    const wn = fl.putt ? '' : windNote(gc.clubs.windDrift, fl.aimYaw); // feature 12
    if (wn) sub = `${sub} · ${wn}`;
    if (fl.oob) sub = `${fl.oob === 'water' ? 'in the water' : fl.oob === 'chasm' ? 'into the chasm' : 'out of bounds'} · ${sub}`;
    log.push({ type: 'swingResult', title: fl.title, sub, miss: fl.miss, at: { x: p.x, z: p.z }, ideal: fl.ideal, start: fl.start, power: fl.power, curve: fl.curve, putt: fl.putt, wind: fl.wind, windDrift: gc.clubs.windDrift, windNote: wn });
    swingHud.result(fl.title, sub, fl.perfect ? 'good' : 'bad');
  }

  function readInput() {
    const has = (...ks) => ks.some((k) => keys.has(k));
    return {
      z: (has('w', 'arrowup') ? 1 : 0) - (has('s', 'arrowdown') ? 1 : 0),
      x: (has('d', 'arrowright') ? 1 : 0) - (has('a', 'arrowleft') ? 1 : 0),
      sprint: keys.has('shift'), jump: keys.has('space') || jumpQueued, yaw: cam.yaw,
    };
  }

  // ---- ball marker (always findable when out of sight)
  const v3 = new THREE.Vector3();
  function ballOccluded() {
    const c = app.camera.position, b = bRender;
    for (let i = 1; i < 30; i++) {
      const t = i / 30, x = c.x + (b.x - c.x) * t, y = c.y + (b.y - c.y) * t, z = c.z + (b.z - c.z) * t;
      const h = flow.sim.heightAt(x, z);
      if (h !== null && y < h - 0.02) return true;
    }
    return false;
  }
  const markerInfo = { shown: false, edge: false, x: 0, y: 0 };
  function updateMarker() {
    const W = app.canvas.clientWidth, H = app.canvas.clientHeight;
    const dist = Math.hypot(bRender.x - gRender.x, bRender.z - gRender.z);
    v3.set(bRender.x, bRender.y + 0.15, bRender.z).project(app.camera);
    const behind = v3.z > 1;
    let sx = (v3.x + 1) / 2 * W, sy = (1 - v3.y) / 2 * H;
    const off = behind || sx < 0 || sx > W || sy < 0 || sy > H;
    const show = flow.status === 'playing' && golfer.state !== 'addressing' && golfer.state !== 'swinging'
      && (flyover || off || dist > 18 || ballOccluded());
    // fly-over: also mark where you are
    if (flyover) {
      v3.set(gRender.x, gRender.y + 2, gRender.z).project(app.camera);
      el.you.style.display = 'flex';
      el.you.style.left = `${(v3.x + 1) / 2 * W}px`; el.you.style.top = `${(1 - v3.y) / 2 * H}px`;
    } else el.you.style.display = 'none';
    markerInfo.shown = show; markerInfo.edge = off;
    if (!show) { el.marker.style.display = 'none'; return; }
    el.marker.style.display = 'flex';
    el.marker.classList.toggle('edge', off);
    el.markerTag.textContent = `Ball ${fmtM(dist)}`;
    if (off) {
      // pin it to the screen edge in the ball's direction
      let dx = sx - W / 2, dy = sy - H / 2;
      if (behind) { dx = -dx; dy = -dy; }
      if (Math.abs(dx) < 1e-3 && Math.abs(dy) < 1e-3) dy = 1;
      const m = 48, k = Math.min((W / 2 - m) / Math.abs(dx || 1e-6), (H / 2 - m) / Math.abs(dy || 1e-6));
      sx = W / 2 + dx * k; sy = H / 2 + dy * k;
      el.markerArrow.style.transform = `rotate(${Math.atan2(dy, dx)}rad)`;
      el.marker.style.transform = 'translate(-50%,-50%)';
    } else el.marker.style.transform = 'translate(-50%,-100%)';
    markerInfo.x = sx; markerInfo.y = sy;
    el.marker.style.left = `${sx}px`; el.marker.style.top = `${sy}px`;
  }

  function updateAimLine() {
    const show = golfer.state === 'addressing';
    aimLine.visible = show;
    if (!show) return;
    const a = golfer.aimYaw, ax = -Math.sin(a), az = -Math.cos(a);
    const len = 2 + golfer.power * 8;
    const arr = aimGeo.attributes.position.array, b = golfer.ball;
    for (let i = 0; i < AIM_N; i++) {
      const t = (i / (AIM_N - 1)) * len, x = b.x + ax * t, z = b.z + az * t;
      arr[i * 3] = x; arr[i * 3 + 1] = (flow.sim.heightAt(x, z) ?? b.y) + 0.04; arr[i * 3 + 2] = z;
    }
    aimGeo.attributes.position.needsUpdate = true;
    aimLine.computeLineDistances();
  }

  function showCard() {
    const n = flow.strokes, par = hole.par, dd = n - par, pen = flow.penalties || 0;
    el.box.innerHTML = `<h3><span>${esc(hole.name)}</span><span>Par ${par}</span></h3>
      <div class="result" style="color:${dd < 0 ? '#2f7a2a' : dd === 0 ? '#3a2616' : '#b23a2b'}"><span class="tr-circle">${n}</span> ${scoreName(n, par)}!</div>
      <div class="line">${n} stroke${n === 1 ? '' : 's'} on a par ${par}${pen ? ` (incl. ${pen} ${pen === 1 ? 'penalty' : 'penalties'})` : ''}</div>
      <div class="foot">Press <b>R</b> to play the hole again · <b>N</b> next hole</div>`;
    el.card.style.display = 'flex'; cardShown = true; app.hud.classList.add('gf-carded');
  }

  loadHole(holeIndex);

  let lastSurf = '', hudT = 0;
  app.onFrame((dt) => {
    // mouse: look around, or (addressing) turn the aim and pull back for power
    const m = look.take();
    if (golfer.state === 'addressing' && !flyover) {
      if (swing.swinging) { // feature 11: the aim holds still while you swing
        const res = swingFeed.drain(swing);
        golfer.setPower(swing.power);
        if (res) hitSwing(res);
      } else golfer.setAim(golfer.aimYaw - m.x * cam.tuning.lookSens * 0.6);
      cam.yaw = golfer.aimYaw;
    } else if (golfer.state !== 'swinging' && !flyover) cam.look(m.x, m.y);

    // fixed steps: golfer, then the ball (the shot is launched inside the golfer's step, at impact)
    acc += dt;
    let n = 0;
    const input = readInput();
    while (acc >= FIXED_DT && n < 12) {
      bPrev.copy(bCur); gPrev.copy(gCur);
      golfer.step(flyover ? { yaw: cam.yaw } : input);
      if (jumpQueued) { jumpQueued = false; input.jump = keys.has('space'); }
      for (const ev of golfer.events) {
        if (ev.type === 'impact') {
          // feature 11: the judged swing bends the start line, costs power and (air clubs) curves the flight
          const pend = pending; pending = null;
          const putt = !gc.current.air, shot = shotFromSwing(pend && pend.res, ev.aimYaw, ev.power, putt);
          if (pend && putt) pend.res.title = pend.res.title.replace(/ · (hook|slice)$/, ''); // putts never curve
          // feature 12: the wind at impact is the shot's wind for its whole flight (air clubs only)
          const wacc = putt ? null : windAccel(windAt(windState, windClock()));
          const ok = flow.status === 'playing' && gc.clubs.shoot(shot.dir, shot.power, undefined, shot.curve, wacc);
          if (ok) { ballCam = true; ballRestT = 0; cam.shotYaw = ev.aimYaw; }
          if (ok && pend) {
            flight = { putt, aimYaw: ev.aimYaw, ideal: pend.ideal, start: { ...flow.ball.position }, title: pend.res.title, perfect: pend.res.perfect, miss: shot.miss, power: shot.power, curve: shot.curve, wind: wacc, wasAir: false };
            swingHud.result(pend.res.title, putt ? 'putting: misses are smaller' : 'in the air…', pend.res.perfect ? 'good' : 'bad');
          }
          log.push({ type: 'impact', power: ev.power, shotPower: shot.power, curve: shot.curve, wind: wacc, aimYaw: ev.aimYaw, shotYaw: shot.aimYaw, club: gc.current.id, launched: ok, ballMoving: !flow.ball.atRest });
        } else if (ev.type === 'swingEnd') {
          cam.mode = 'follow'; cam.yaw = golfer.aimYaw; cam.pitch = Math.max(cam.pitch, 0.22);
        }
      }
      gc.step(); // the hole flow's step; air shots' first landing is applied inside the shared physics
      if (flight) { // feature 11: the result plank says where it came down (air) or how it rolled (putts)
        const air = flow.sim.airShot;
        if (!flight.putt && air && air.landed && air.landing) landedAt(air.landing);
        else if (flow.ball.atRest || flow.status !== 'playing') landedAt(flow.ball.position);
      }
      copyBall(bCur); copyGolfer(gCur);
      if (flow.sim.events.length) bPrev.copy(bCur);
      acc -= FIXED_DT; n++;
    }
    if (n >= 12) acc = 0;
    const k = acc / FIXED_DT;
    if (flow.ball.atRest) { bPrev.copy(bCur); bRender.copy(bCur); } else bRender.lerpVectors(bPrev, bCur, k);
    gRender.lerpVectors(gPrev, gCur, k);

    const sset = flow.sim.surfaceSettings;
    const sink = flow.status === 'playing' && flow.sim.grounded && sset ? sset.sink : 0;
    ballMesh.position.set(bRender.x, bRender.y - sink - (flow.overCup ? flow.drop : 0), bRender.z);
    ballMesh.visible = flow.status === 'playing' || endT > 1.0;
    golferMesh.userData.club = gc.current.id; // feature A1: which club the character holds
    golferMesh.userData.update(golfer, gRender, dt);

    const near = canAddressNow();
    ring.visible = near && golfer.state !== 'addressing' && golfer.state !== 'swinging';
    ring.position.set(bRender.x, (flow.sim.heightAt(bRender.x, bRender.z) ?? bRender.y) + 0.01, bRender.z);
    updateAimLine();
    gc.trail(bRender, !flow.ball.atRest && flow.status === 'playing');

    if (ballCam) {
      if (flow.status !== 'playing' && flow.status !== 'sunk') endBallCam();
      else if (flow.ball.atRest) { ballRestT += dt; if (ballRestT > 0.8) endBallCam(); } // hold a moment, then return
      else ballRestT = 0;
    }
    const swingCam = golfer.state === 'addressing' || (golfer.state === 'swinging' && !ballCam);
    cam.mode = flyover ? 'flyover' : swingCam ? 'address' : ballCam ? 'ball' : 'follow';
    cam.headY = golferMesh.userData.height ? golferMesh.userData.height * cam.tuning.headOfHeight : null; // aim at this character's head
    cam.update(dt, gRender, golfer.ball, golfer.aimYaw, bRender);
    // after the camera (feature 11): the landing sign is placed on screen clear of the swing trace
    swingHud.update(dt, { addressing: (golfer.state === 'addressing' || golfer.state === 'swinging') && !flyover && !cardShown, swing, power: golfer.power });
    gc.update(golfer.state === 'addressing' && !flyover ? { pulling, power: golfer.power, aimYaw: golfer.aimYaw } : null);
    app.sun.position.set(gRender.x - 12, gRender.y + 30, gRender.z + 14);
    app.sun.target.position.copy(gRender);

    const dc = flow.distanceToCup();
    view.label.setText(flow.status === 'sunk' ? 'In!' : fmtM(dc));
    // feature A2: the distance shows on an arrow-shaped pin sign floating just above the flag (DOM) instead of the 3D
    // sprite; its tip sits on the projected top of the flagstick; hidden when the flag is off-screen or behind the camera
    view.label.visible = false;
    {
      const W = app.canvas.clientWidth, H = app.canvas.clientHeight;
      app.camera.updateMatrixWorld();
      v3.set(view.label.position.x, topOfFlag(view), view.label.position.z).project(app.camera);
      const on = v3.z < 1 && v3.z > -1 && Math.abs(v3.x) < 1 && Math.abs(v3.y) < 1 && !flyover;
      el.pin.style.display = on ? 'block' : 'none';
      const t = flow.status === 'sunk' ? 'In!' : fmtM(dc); if (el.dist.textContent !== t) el.dist.textContent = t;
      if (on) { el.pin.style.left = `${((v3.x + 1) / 2 * W).toFixed(1)}px`; el.pin.style.top = `${((1 - v3.y) / 2 * H - 4).toFixed(1)}px`; }
    }
    if (endT > 0) { endT -= dt; if (endT <= 0) showCard(); }
    updateMarker();
    // feature 12: the wind shifts now and then; the sign's arrow turns with the camera
    if (stepWind(windState, windClock(), Math.random, windOpts)) log.push({ type: 'windShift', to: { kmh: windState.tk, deg: windState.td } });
    if (cardShown) windSign.hide(); else windSign.update(windAt(windState, windClock()), cameraYaw(app.camera, THREE));

    // HUD
    if (el.hole.dataset.h !== String(holeIndex)) {
      el.hole.dataset.h = String(holeIndex);
      el.holeNo.textContent = String(holeIndex + 1); el.hole.textContent = `Par ${hole.par}`;
      el.len.textContent = `${Math.round(Math.hypot(hole.cup[0] - hole.tee[0], hole.cup[1] - hole.tee[1]))} m`;
      refreshInk();
    }
    if (flow.strokes !== strokesShown) { strokesShown = flow.strokes; el.strokes.textContent = String(flow.strokes); refreshInk(); }
    el.capture.style.display = look.active || cardShown ? 'none' : 'block';
    el.cross.style.display = look.active && golfer.state !== 'addressing' && !flyover ? 'block' : 'none';
    const kept = sset ? sset.powerKept : 1;
    if (golfer.state === 'addressing' || golfer.state === 'swinging') {
      const p = golfer.state === 'swinging' ? golfer.swing.power : golfer.power;
      el.power.style.opacity = '1';
      el.fill.style.width = rodWidth(p * kept);
      el.fill.classList.toggle('hot', p > 0.85);
      el.cap.style.left = `${kept * 100}%`; el.cap.style.display = kept < 1 ? 'block' : 'none';
      const cl = gc.current, est = p > 0 ? ` · ${gc.estimate(p, kept)}` : '';
      el.est.textContent = p > 0 ? estTag(gc.estimate(p, kept)) : '';
      const hint = golfer.state === 'swinging' ? '' : !look.active ? 'Click to capture the mouse, then aim'
        : swing.phase === 'back' ? 'Pull back… then push forward' : swing.phase === 'fwd' ? 'Push!'
        : kept < 1 ? `${sset.label} keeps ${Math.round(kept * 100)}% power` : 'Hold the left button, pull back, push forward';
      if (el.hint.textContent !== hint) el.hint.textContent = hint;
      el.label.textContent = (kept < 1 ? `Power ${Math.round(p * kept * 100)}% (${sset.label.toLowerCase()} keeps ${Math.round(kept * 100)}%)` : `Power ${Math.round(p * 100)}%`) + ` · ${cl.name}${est}`;
    } else el.power.style.opacity = '0';
    let prompt = '';
    if (flow.status === 'sunk' || flyover) prompt = flyover ? 'Fly-over: <kbd>V</kbd> or move to go back' : '';
    else if (golfer.state === 'addressing' || golfer.state === 'swinging') prompt = ''; // the power rod's hint says it
    // owner 2026-12-01: no "ball in the air / rolling" sign; only "Ball moving…" when you are within E range of it
    else if (!flow.ball.atRest) prompt = Math.hypot(flow.ball.position.x - golfer.position.x, flow.ball.position.z - golfer.position.z) <= golfer.tuning.addressReach ? 'Ball moving…' : '';
    else if (near) prompt = 'Press <kbd>E</kbd> to address the ball';
    if (el.prompt.innerHTML !== prompt) el.prompt.innerHTML = prompt;
    const name = flow.status === 'sunk' ? 'cup' : golfer.surface || 'none';
    if (name !== lastSurf) {
      lastSurf = name;
      const s = flow.sim.surfaces[name];
      el.surf.innerHTML = name === 'cup' ? 'In the cup' : s ? `<span class="sw" style="background:${hex(SURFACE_COLORS[name] ?? 0xff00ff)}"></span>Standing on ${s.label.toLowerCase()}` : '';
    }
    if (toastT > 0) { toastT -= dt; if (toastT <= 0) el.toast.style.opacity = '0'; }
    hudT += dt;
    if (hudT > 0.25) { hudT = 0; el.fps.textContent = `${Math.round(app.fps)} fps`; }
  });

  const screenOf = (p) => {
    const v = new THREE.Vector3(p.x, p.y, p.z).project(app.camera);
    return { x: (v.x + 1) / 2 * app.canvas.clientWidth, y: (1 - v.y) / 2 * app.canvas.clientHeight, behind: v.z > 1 };
  };
  // test / debug handle: window.game.golfer (read it; drive the game with real input)
  app.expose('golfer', {
    cam, look, clubs, log, holes,
    get golfer() { return golfer; },
    get flow() { return flow; },
    get hole() { return hole; },
    get holeIndex() { return holeIndex; },
    get club() { return gc.current.id; },
    get suggested() { return gc.suggested; },
    preview: () => gc.preview(),
    landing: () => gc.landing,
    loadHole: (i) => loadHole(i),
    get state() { return golfer.state; },
    get pos() { return { ...golfer.position }; },
    get ball() { return { ...flow.ball.position, atRest: flow.ball.atRest }; },
    get strokes() { return flow.strokes; },
    get status() { return flow.status; },
    get pulling() { return pulling; },
    // feature 11
    SWING, get swing() { return { phase: swing.phase, power: swing.power, last: swing.last && { ...swing.last, backPts: undefined, fwdPts: undefined } }; },
    get swingTip() { return swingHud.tipShown; }, get swingResult() { return swingHud.resultText; },
    traceRect: () => swingHud.traceRect(), signScreen: () => gc.signScreen(),
    get flyover() { return flyover; },
    get cardShown() { return cardShown; },
    get helpOpen() { return help.open; },
    get marker() { return { ...markerInfo }; },
    camera: () => ({ x: app.camera.position.x, y: app.camera.position.y, z: app.camera.position.z, yaw: cam.yaw, pitch: cam.pitch, mode: cam.mode, ground: flow.sim.heightAt(app.camera.position.x, app.camera.position.z) }),
    canAddress: () => canAddressNow(),
    ballScreen: () => screenOf(bRender),
    golferScreen: () => screenOf({ x: gRender.x, y: gRender.y + 1, z: gRender.z }),
    heightAt: (x, z) => flow.sim.heightAt(x, z),
    surfaceAt: (x, z) => flow.sim.surfaceAt(x, z),
    distanceToCup: () => flow.distanceToCup(),
    knockDown: (impulse) => knockDown(golfer, impulse),
    enterCart: (cart) => enterCart(golfer, cart),
    exitCart: (xz) => exitCart(golfer, xz),
    restart,
    // feature 12
    wind: () => windAt(windState, windClock()), get windState() { return windState && { ...windState }; }, windClock,
    windSign: () => ({ rect: windSign.rect(), arrowDeg: windSign.arrowDeg, shifting: windSign.shifting }),
    get windDrift() { return gc.clubs.windDrift; },
  });
}
