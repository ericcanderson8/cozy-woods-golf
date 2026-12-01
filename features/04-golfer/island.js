// ?island=golfer : play a full hole ON FOOT (feature 04) with clubs (feature 05, joined in feature 05b). Solo.
// Two holes (N switches): feature 02's test landscape with a tee and a cup (golfer-hole.json, 95 m), and
// feature 05b's 160 m hole (drive over a chasm, chip up to a raised green, putt).
// Walk / run / jump to your ball, press E to address it (the club that fits is pre-selected; 1/2/3
// switch), the mouse turns the aim, hold the left button and pull the mouse back for power, release to swing:
// the ball leaves when the club meets it.
import * as THREE from 'three';
import { createHoleFlow, scoreName, FIXED_DT } from '../03-hole-flow/hole-flow.js';
import { buildHoleScene } from '../03-hole-flow/hole-view.js';
import { SURFACE_COLORS } from '../02-terrain-and-surfaces/terrain-view.js';
import { buildBall } from '../01-ball-and-putt/view.js';
import { createGolfer, golferWorld, knockDown, enterCart, exitCart } from './golfer-physics.js';
import { buildGolfer } from './golfer-view.js';
import { createGolferCamera, createMouseLook } from './golfer-camera.js';
import { createGolferClubs, LONG_HOLE_URL } from '../05b-golfer-with-clubs/golfer-clubs.js';

export const HOLE_URL = '/features/04-golfer/golfer-hole.json';
export const HOLE_URLS = [HOLE_URL, LONG_HOLE_URL]; // N cycles through these
export const PULL_PX = 260; // pulling the mouse back this many pixels = full power

const CSS = `
  .gf-help { position:absolute; left:12px; top:12px; background:rgba(255,255,255,.88); padding:8px 12px; border-radius:6px; font-size:13px; line-height:1.5; max-width:290px; }
  .gf-top { position:absolute; left:50%; top:12px; transform:translateX(-50%); display:flex; gap:6px; }
  .gf-chip { background:rgba(29,35,41,.88); color:#fff; padding:6px 14px; border-radius:16px; font-size:15px; font-weight:600; white-space:nowrap; }
  .gf-chip b { font-size:19px; }
  .gf-chip.strokes { background:#fff; color:#1d2329; border:2px solid rgba(29,35,41,.88); }
  .gf-prompt { position:absolute; left:50%; bottom:96px; transform:translateX(-50%); font-size:17px; font-weight:700; color:#fff; background:rgba(29,35,41,.8); padding:7px 16px; border-radius:10px; white-space:nowrap; }
  .gf-prompt:empty { display:none; }
  .gf-prompt kbd { background:#ffd21f; color:#1d2329; border-radius:5px; padding:1px 8px; font:inherit; }
  .gf-fps { position:absolute; right:12px; top:12px; font:12px ui-monospace, monospace; background:rgba(255,255,255,.7); padding:3px 7px; border-radius:4px; }
  .gf-surf { position:absolute; right:12px; bottom:24px; background:rgba(29,35,41,.85); color:#fff; padding:8px 12px; border-radius:8px; font-size:15px; font-weight:700; display:flex; align-items:center; gap:8px; }
  .gf-surf .sw { width:16px; height:16px; border-radius:4px; border:2px solid #fff; display:inline-block; }
  .gf-toast { position:absolute; left:50%; top:60px; transform:translateX(-50%); padding:10px 20px; border-radius:10px; font-size:20px; font-weight:800; opacity:0; transition:opacity .25s; color:#fff; text-align:center; }
  .gf-toast small { display:block; font-size:14px; font-weight:600; opacity:.9; }
  .gf-power { position:absolute; left:50%; bottom:30px; transform:translateX(-50%); width:340px; text-align:center; transition:opacity .12s; }
  .gf-power .bar { height:20px; background:rgba(29,35,41,.75); border:2px solid #fff; border-radius:11px; overflow:hidden; position:relative; }
  .gf-power .fill { height:100%; width:0%; background:#ffd21f; }
  .gf-power .cap { position:absolute; top:0; bottom:0; border-left:3px solid #c0392b; }
  .gf-power .label { margin-top:4px; font-size:15px; font-weight:700; color:#1d2329; text-shadow:0 1px 0 #fff; }
  .gf-capture { position:absolute; left:50%; top:50%; transform:translate(-50%,-50%); background:rgba(29,35,41,.86); color:#fff; padding:14px 24px; border-radius:12px; font-size:18px; font-weight:700; text-align:center; }
  .gf-capture small { display:block; font-size:13px; font-weight:500; opacity:.85; margin-top:4px; }
  .gf-cross { position:absolute; left:50%; top:50%; width:6px; height:6px; margin:-3px 0 0 -3px; border-radius:50%; background:rgba(255,255,255,.85); box-shadow:0 0 0 1px rgba(29,35,41,.6); }
  .gf-marker { position:absolute; left:0; top:0; transform:translate(-50%,-100%); display:none; flex-direction:column; align-items:center; }
  .gf-marker .tag { background:#fff; color:#1d2329; border:2px solid #1d2329; border-radius:10px; padding:2px 9px; font-size:13px; font-weight:800; white-space:nowrap; }
  .gf-marker .pin { width:0; height:0; border-left:7px solid transparent; border-right:7px solid transparent; border-top:10px solid #1d2329; }
  .gf-marker.edge .pin { display:none; }
  .gf-marker .arrow { display:none; width:0; height:0; border-top:9px solid transparent; border-bottom:9px solid transparent; border-left:14px solid #1d2329; margin-bottom:3px; }
  .gf-marker.edge .arrow { display:block; }
  .gf-card { position:absolute; inset:0; display:none; align-items:center; justify-content:center; background:rgba(29,35,41,.35); }
  .gf-card .box { background:#fff; border-radius:14px; padding:20px 30px; min-width:340px; box-shadow:0 10px 40px rgba(0,0,0,.3); text-align:center; }
  .gf-card .result { font-size:40px; font-weight:900; }
  .gf-card .sub { font-size:16px; margin:6px 0 10px; color:#4a535c; }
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

  // ---- clubs (feature 05, joined in 05b): the club is picked when you step up; 1/2/3 switch it (the wheel zooms);
  // the shot is clubs.shoot() at the moment the club meets the ball (impact); air shots preview their landing.
  // Switching clubs mid-pull CANCELS the pull (power back to 0; pull again with the new club).
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const gc = createGolferClubs(app, {
    canSwitch: () => golfer && golfer.state !== 'swinging',
    onSwitch: (club, reason) => {
      log.push({ type: 'club', club: club.id, reason, cancelledPull: pulling });
      if (pulling) { pulling = false; golfer.setPower(0); }
    },
    zoom: (dy) => { cam.tuning.dist = clamp(cam.tuning.dist * (1 + dy * 0.0012), 2.5, 14); try { localStorage.setItem('golf.camDist', cam.tuning.dist.toFixed(2)); } catch {} },
  });
  const clubs = gc;
  app.scene.add(aimLine, ring); // after the clubs' preview lines (keeps the aim line the scene's last dashed line)

  // ---- HUD
  const style = document.createElement('style'); style.textContent = CSS; document.head.appendChild(style);
  app.hud.innerHTML = `
    <div class="gf-help"><b>Golfer island</b> (features 04 + 05)<br>
      <b>Click</b> to capture the mouse: it looks around · <b>Esc</b> frees it<br>
      <b>WASD</b> walk · <b>Shift</b> run · <b>Space</b> jump<br>
      <b>E</b> by your ball: address it (the club that fits is picked) · mouse turns the aim<br>
      <b>1 / 2 / 3</b>: putter, chipper, driver · <b>scroll</b>: zoom<br>
      <b>Hold left button, pull the mouse back</b>, release to hit<br>
      <b>Esc</b> or walk away: stop addressing<br>
      <b>V</b> fly over · <b>R</b> restart · <b>N</b> next hole</div>
    <div class="gf-top"><div class="gf-chip" id="gf-hole"></div><div class="gf-chip strokes" id="gf-strokes"></div><div class="gf-chip" id="gf-dist"></div></div>
    <div class="gf-toast" id="gf-toast"></div>
    <div class="gf-fps" id="gf-fps">-- fps</div>
    <div class="gf-surf" id="gf-surf"></div>
    <div class="gf-cross" id="gf-cross"></div>
    <div class="gf-marker" id="gf-marker"><div class="arrow" id="gf-marker-arrow"></div><div class="tag" id="gf-marker-tag">Ball</div><div class="pin"></div></div>
    <div class="gf-marker" id="gf-you"><div class="tag" style="background:#1d2329;color:#fff">You</div><div class="pin"></div></div>
    <div class="gf-prompt" id="gf-prompt"></div>
    <div class="gf-power" id="gf-power" style="opacity:0"><div class="bar"><div class="fill" id="gf-fill"></div><div class="cap" id="gf-cap"></div></div><div class="label" id="gf-label"></div></div>
    <div class="gf-capture" id="gf-capture">Click to play<small>the mouse looks around · Esc frees the cursor</small></div>
    <div class="gf-card" id="gf-card"><div class="box" id="gf-card-box"></div></div>`;
  const $ = (id) => document.getElementById(id);
  const el = {
    hole: $('gf-hole'), strokes: $('gf-strokes'), dist: $('gf-dist'), toast: $('gf-toast'), fps: $('gf-fps'), surf: $('gf-surf'),
    prompt: $('gf-prompt'), power: $('gf-power'), fill: $('gf-fill'), cap: $('gf-cap'), label: $('gf-label'), capture: $('gf-capture'),
    cross: $('gf-cross'), you: $('gf-you'), marker: $('gf-marker'), markerTag: $('gf-marker-tag'), markerArrow: $('gf-marker-arrow'), card: $('gf-card'), box: $('gf-card-box'),
  };
  let toastT = 0;
  function toast(text, sub, color, secs = 2.4) {
    el.toast.innerHTML = `${text}${sub ? `<small>${sub}</small>` : ''}`;
    el.toast.style.background = color; el.toast.style.opacity = '1'; toastT = secs;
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
    golfer.place(startXZ(), teeYaw);
    cam.yaw = teeYaw; cam.pitch = 0.28; cam.mode = 'follow'; cam.snap();
    pulling = false; endT = -1; flyover = false;
    el.card.style.display = 'none'; cardShown = false;
    syncAll();
    toast(`${hole.name}: par ${hole.par}`, `${hole.subtitle || ''} · ${Math.round(flow.distanceToCup())} m`, 'rgba(29,35,41,.88)', 2.4);
  }

  const ballPos = () => ({ x: flow.ball.position.x, y: flow.ball.position.y, z: flow.ball.position.z });
  const canAddressNow = () => flow.status === 'playing' && flow.ball.atRest && golfer.canAddress(ballPos());

  function tryAddress() {
    if (!canAddressNow()) return false;
    // your view is your aim (decision 3): start aiming where the camera looks
    if (!golfer.address(ballPos(), cam.yaw)) return false;
    cam.mode = 'address'; flyover = false; pulling = false;
    // stepping up picks the club that fits the distance, the lie and the rise to the cup (decision 5)
    const club = gc.stepUp();
    log.push({ type: 'address', club, distance: flow.distanceToCup(), surface: flow.sim.surface });
    return true;
  }
  function leaveAddress(why) {
    if (golfer.state !== 'addressing') return;
    golfer.cancel(); pulling = false;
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
  look.on('down', (e) => {
    if (golfer.state !== 'addressing') return;
    if (e.button === 0) { pulling = true; golfer.setPower(0); }
    else if (e.button === 2 && pulling) { pulling = false; golfer.setPower(0); }
  });
  look.on('up', (e) => {
    if (e.button !== 0 || !pulling) return;
    pulling = false;
    if (golfer.release()) log.push({ type: 'swing', power: golfer.swing.power, aimYaw: golfer.aimYaw });
  });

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
    const n = flow.strokes, par = hole.par, dd = n - par;
    el.box.innerHTML = `<div class="result" style="color:${dd < 0 ? '#1f7a34' : dd === 0 ? '#1d2329' : '#b23a2b'}">${scoreName(n, par)}!</div>
      <div class="sub">${hole.name}: ${n} stroke${n === 1 ? '' : 's'} on a par ${par}${flow.penalties ? ` (incl. ${flow.penalties} penalty)` : ''}</div>
      <div class="sub">Press <b>R</b> to play the hole again</div>`;
    el.card.style.display = 'flex'; cardShown = true;
  }

  loadHole(holeIndex);

  let lastSurf = '', hudT = 0;
  app.onFrame((dt) => {
    // mouse: look around, or (addressing) turn the aim and pull back for power
    const m = look.take();
    if (golfer.state === 'addressing' && !flyover) {
      golfer.setAim(golfer.aimYaw - m.x * cam.tuning.lookSens * 0.6);
      if (pulling) golfer.setPower(golfer.power + m.y / PULL_PX);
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
          const ok = gc.shoot(ev.dir, ev.power);
          if (ok) { ballCam = true; ballRestT = 0; cam.shotYaw = ev.aimYaw; }
          log.push({ type: 'impact', power: ev.power, aimYaw: ev.aimYaw, club: gc.current.id, launched: ok, ballMoving: !flow.ball.atRest });
        } else if (ev.type === 'swingEnd') {
          cam.mode = 'follow'; cam.yaw = golfer.aimYaw; cam.pitch = Math.max(cam.pitch, 0.22);
        }
      }
      gc.step(); // the hole flow's step; air shots' first landing is applied inside the shared physics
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
    gc.update(golfer.state === 'addressing' && !flyover ? { pulling, power: golfer.power, aimYaw: golfer.aimYaw } : null);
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
    app.sun.position.set(gRender.x - 12, gRender.y + 30, gRender.z + 14);
    app.sun.target.position.copy(gRender);

    const dc = flow.distanceToCup();
    view.label.setText(flow.status === 'sunk' ? 'In!' : fmtM(dc));
    if (endT > 0) { endT -= dt; if (endT <= 0) showCard(); }
    updateMarker();

    // HUD
    el.hole.innerHTML = `${hole.name} <span style="opacity:.75">· Par ${hole.par}</span>`;
    el.strokes.innerHTML = `Strokes <b>${flow.strokes}</b>`;
    el.dist.textContent = flow.status === 'sunk' ? 'In the hole' : `Ball ${fmtM(dc)} from the cup`;
    el.capture.style.display = look.active || cardShown ? 'none' : 'block';
    el.cross.style.display = look.active && golfer.state !== 'addressing' && !flyover ? 'block' : 'none';
    const kept = sset ? sset.powerKept : 1;
    if (golfer.state === 'addressing' || golfer.state === 'swinging') {
      const p = golfer.state === 'swinging' ? golfer.swing.power : golfer.power;
      el.power.style.opacity = '1';
      el.fill.style.width = `${Math.round(p * kept * 100)}%`;
      el.fill.style.background = p > 0.85 ? '#ff7a1f' : '#ffd21f';
      el.cap.style.left = `${kept * 100}%`; el.cap.style.display = kept < 1 ? 'block' : 'none';
      const cl = gc.current, est = p > 0 ? ` · ${gc.estimate(p, kept)}` : '';
      el.label.textContent = (kept < 1 ? `Power ${Math.round(p * kept * 100)}% (${sset.label.toLowerCase()} keeps ${Math.round(kept * 100)}%)` : `Power ${Math.round(p * 100)}%`) + ` · ${cl.name}${est}`;
    } else el.power.style.opacity = '0';
    let prompt = '';
    const gd = Math.hypot(flow.ball.position.x - golfer.position.x, flow.ball.position.z - golfer.position.z);
    if (flow.status === 'sunk' || flyover) prompt = flyover ? 'Fly-over: <kbd>V</kbd> or move to go back' : '';
    else if (golfer.state === 'addressing') prompt = !look.active ? 'Click to capture the mouse, then aim' : pulling ? 'Pull back for power, release to hit (right-click cancels)' : 'Mouse turns the aim · hold left button and pull back';
    else if (golfer.state === 'swinging') prompt = '';
    else if (!flow.ball.atRest) prompt = gc.inFlight ? 'Ball in the air…' : 'Ball rolling…';
    else if (near) prompt = 'Press <kbd>E</kbd> to address the ball';
    else prompt = `Run to your ball: ${fmtM(gd)}`;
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
    get flyover() { return flyover; },
    get cardShown() { return cardShown; },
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
  });
}
