// ?island=clubs : the 200 m grey driving range for feature 05 (clubs). Solo.
// Feature 03's hole flow (tee, cup, strokes, out of bounds) on feature 02's terrain, with feature 01's
// orbit camera and pull-back shot. The golfer (04) is built separately and will call the clubs API later.
import * as THREE from 'three';
import { FIXED_DT, createTerrainSim } from '../02-terrain-and-surfaces/terrain-physics.js';
import { SURFACE_COLORS } from '../02-terrain-and-surfaces/terrain-view.js';
import { createHoleFlow } from '../03-hole-flow/hole-flow.js';
import { buildHoleScene, screenLabel } from '../03-hole-flow/hole-view.js';
import { buildBall, GREY } from '../01-ball-and-putt/view.js';
import { createOrbitCamera, createShotInput } from '../01-ball-and-putt/controls.js';
import { createClubs, predictShot, speedShare } from './clubs.js';

export const RANGE_URL = '/features/05-clubs/range.json';

const HUD_CSS = `
  .cl-help { position:absolute; left:12px; top:12px; background:rgba(255,255,255,.88); padding:8px 12px; border-radius:6px; font-size:13px; line-height:1.5; max-width:340px; }
  .cl-status { position:absolute; left:50%; top:12px; transform:translateX(-50%); background:rgba(29,35,41,.85); color:#fff; padding:6px 14px; border-radius:16px; font-size:14px; font-weight:600; white-space:nowrap; }
  .cl-fps { position:absolute; right:12px; top:12px; font:12px ui-monospace, monospace; background:rgba(255,255,255,.7); padding:3px 7px; border-radius:4px; }
  .cl-toast { position:absolute; left:50%; top:56px; transform:translateX(-50%); background:#c0392b; color:#fff; padding:8px 16px; border-radius:8px; font-size:16px; font-weight:700; opacity:0; transition:opacity .25s; white-space:nowrap; }
  .cl-clubs { position:absolute; left:12px; bottom:20px; display:flex; gap:8px; }
  .cl-club { width:112px; background:rgba(29,35,41,.72); color:#fff; border:3px solid transparent; border-radius:10px; padding:7px 9px; font-size:12px; line-height:1.35; position:relative; }
  .cl-club .k { position:absolute; right:7px; top:5px; font:700 12px ui-monospace, monospace; background:rgba(255,255,255,.2); border-radius:4px; padding:0 5px; }
  .cl-club .n { font-size:17px; font-weight:700; }
  .cl-club .d { opacity:.8; }
  .cl-club.on { background:#1d2329; border-color:#ffd21f; transform:translateY(-6px); }
  .cl-club .sug { display:none; position:absolute; left:8px; top:-11px; background:#fff; color:#1d2329; font-size:10px; font-weight:700; border-radius:6px; padding:1px 6px; text-transform:uppercase; letter-spacing:.04em; }
  .cl-club.sugg .sug { display:block; }
  .cl-surf { position:absolute; right:12px; bottom:20px; background:rgba(29,35,41,.85); color:#fff; padding:8px 12px; border-radius:8px; font-size:13px; line-height:1.45; min-width:170px; }
  .cl-surf .name { font-size:17px; font-weight:700; display:flex; align-items:center; gap:8px; }
  .cl-surf .sw { width:16px; height:16px; border-radius:4px; border:2px solid #fff; display:inline-block; }
  .cl-side { position:absolute; right:12px; bottom:92px; background:rgba(29,35,41,.85); border-radius:8px; padding:6px; transition:opacity .1s; }
  .cl-side canvas { display:block; width:320px; height:130px; }
  .cl-power { position:absolute; left:50%; bottom:28px; transform:translateX(-50%); width:300px; text-align:center; transition:opacity .1s; }
  .cl-power .bar { height:16px; background:rgba(29,35,41,.75); border:2px solid #fff; border-radius:9px; overflow:hidden; position:relative; }
  .cl-power .fill { height:100%; width:0%; background:#ffd21f; }
  .cl-power .label { margin-top:4px; font-size:15px; font-weight:700; color:#1d2329; text-shadow:0 1px 0 #fff; }
`;
const hex = (n) => '#' + n.toString(16).padStart(6, '0');

// practice spots (T cycles): the tee, short of the chasm, past the chasm, below the plateau, on the green
const SPOTS = [
  { name: 'Tee', x: 0, z: 0 },
  { name: '90 m, before the chasm', x: 90, z: 2 },
  { name: '125 m, past the chasm', x: 125, z: -3 },
  { name: '160 m, below the plateau', x: 160, z: 3 },
  { name: 'On the green', x: 176, z: -2 },
];

export default async function mount(app) {
  const hole = await (await fetch(RANGE_URL)).json();
  const flow = createHoleFlow(hole);
  const sim = flow.sim;
  const clubs = createClubs(flow);
  const previewSim = createTerrainSim({ ...hole.terrain, start: flow.start });

  const view = buildHoleScene(hole, flow);
  app.scene.add(view.group);
  app.scene.background = new THREE.Color(0xc9d6df);
  app.camera.far = 900; app.camera.updateProjectionMatrix();
  app.scene.add(app.sun.target);

  const ballMesh = buildBall();
  app.scene.add(ballMesh);

  const prev = new THREE.Vector3(), cur = new THREE.Vector3(), render = new THREE.Vector3();
  const copyBall = (v) => v.set(sim.ball.position.x, sim.ball.position.y, sim.ball.position.z);
  copyBall(prev); copyBall(cur); render.copy(cur);
  let acc = 0;

  const rig = createOrbitCamera(app.camera, { yaw: view.yawToCup, pitch: 0.3, dist: 7 });
  rig.maxDist = 160;
  rig.snap(render);

  // feature 01's shot input drives the clubs: the pull-back shot goes through clubs.shoot (current club)
  const shooter = {
    ball: sim.ball,
    shoot: (dir, power) => flow.status === 'playing' && clubs.shoot(dir, power),
    get groundNormal() { return sim.groundNormal; },
  };
  const input = createShotInput({ app, sim: shooter, rig, getBallRenderPos: () => render });

  // ---------------------------------------------------------------- aim preview (air clubs)
  const ARC_N = 400;
  const arcGeo = new THREE.BufferGeometry();
  arcGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ARC_N * 3), 3));
  const arc = new THREE.Line(arcGeo, new THREE.LineDashedMaterial({ color: GREY.yellow, dashSize: 0.9, gapSize: 0.6, depthTest: false, transparent: true, opacity: 0.9 }));
  arc.renderOrder = 8; arc.frustumCulled = false; arc.visible = false;
  const landing = new THREE.Group();
  const landFill = new THREE.Mesh(new THREE.CircleGeometry(1, 40), new THREE.MeshBasicMaterial({ color: GREY.yellow, transparent: true, opacity: 0.28, depthWrite: false, depthTest: false }));
  const landRing = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 48), new THREE.MeshBasicMaterial({ color: GREY.yellow, transparent: true, opacity: 0.95, depthWrite: false, depthTest: false }));
  const landDot = new THREE.Mesh(new THREE.CircleGeometry(0.12, 16), new THREE.MeshBasicMaterial({ color: 0x1d2329, depthTest: false }));
  landDot.scale.setScalar(1);
  for (const m of [landFill, landRing, landDot]) { m.renderOrder = 9; landing.add(m); }
  // a tall yellow post and a label at the landing spot, so it reads from behind the ball 150 m away
  const landPost = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 3, 8), new THREE.MeshBasicMaterial({ color: GREY.yellow, transparent: true, opacity: 0.85, depthTest: false }));
  landPost.renderOrder = 9; landPost.frustumCulled = false;
  const landLabel = screenLabel('', 22);
  landing.visible = false; landPost.visible = false; landLabel.visible = false;
  app.scene.add(arc, landing, landPost, landLabel);
  let preview = null, pvKey = '', pvAge = 99;

  function updatePreview(dtFrames) {
    const s = input.state, c = clubs.current;
    if (s.mode !== 'aim' || s.cancel || s.power <= 0 || !c.air || !sim.ball.atRest) {
      arc.visible = false; landing.visible = false; landPost.visible = false; landLabel.visible = false; preview = null; pvKey = ''; return;
    }
    pvAge += dtFrames;
    const key = `${c.id}|${s.power.toFixed(3)}|${s.dir.x.toFixed(3)}|${s.dir.z.toFixed(3)}`;
    if (key !== pvKey) {
      pvKey = key; pvAge = 0;
      const p = sim.ball.position;
      preview = predictShot(previewSim, [p.x, p.y, p.z], s.dir, s.power, c, { stopAtLanding: true });
      if (preview) {
        const a = arcGeo.attributes.position.array, n = Math.min(ARC_N, preview.path.length / 3);
        for (let i = 0; i < n * 3; i++) a[i] = preview.path[i];
        arcGeo.setDrawRange(0, n);
        arcGeo.attributes.position.needsUpdate = true;
        arc.computeLineDistances();
        const L = preview.landing;
        if (L) {
          const carry = Math.hypot(L.x - p.x, L.z - p.z);
          const rad = Math.max(1.2, carry * 0.05); // the landing AREA: about 5% of the carry
          landFill.scale.setScalar(rad); landRing.scale.setScalar(rad);
          const n2 = sim.heightfield.normalAt(L.x, L.z) || { x: 0, y: 1, z: 0 };
          landing.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(n2.x, n2.y, n2.z));
          const gh = sim.heightAt(L.x, L.z);
          landing.position.set(L.x, (gh ?? L.y) + 0.06, L.z);
          preview.carry = carry;
          landPost.position.set(L.x, (gh ?? L.y) + 1.5, L.z);
          landLabel.position.set(L.x, (gh ?? L.y) + 3.6, L.z);
          landLabel.setText(L.surface === 'water' || L.surface === 'chasm' ? `${Math.round(carry)} m: ${L.surface}!` : `lands ${Math.round(carry)} m`);
          landing.userData = { radius: rad };
        }
      }
    }
    arc.visible = !!preview;
    landing.visible = landPost.visible = landLabel.visible = !!(preview && preview.landing);
  }

  // ---------------------------------------------------------------- ball trail (long shots must be findable)
  const TRAIL_N = 240;
  const trailGeo = new THREE.BufferGeometry();
  trailGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL_N * 3), 3));
  const trail = new THREE.Line(trailGeo, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85 }));
  trail.frustumCulled = false;
  app.scene.add(trail);
  let trailCount = 0;
  function trailReset() { trailCount = 0; trailGeo.setDrawRange(0, 0); }
  function trailPush(p) {
    const a = trailGeo.attributes.position.array;
    if (trailCount >= TRAIL_N) { a.copyWithin(0, 3); trailCount = TRAIL_N - 1; }
    a[trailCount * 3] = p.x; a[trailCount * 3 + 1] = p.y; a[trailCount * 3 + 2] = p.z;
    trailCount++;
    trailGeo.setDrawRange(0, trailCount);
    trailGeo.attributes.position.needsUpdate = true;
  }

  // ---------------------------------------------------------------- HUD
  const style = document.createElement('style'); style.textContent = HUD_CSS; document.head.appendChild(style);
  app.hud.innerHTML = `
    <div class="cl-help"><b>Clubs range</b> (feature 05, greybox)<br>
      <b>1 / 2 / 3</b> or <b>scroll</b>: putter, chipper, driver<br>
      Press on the ball and <b>drag back</b>, release to hit. Air clubs show where they land<br>
      Drag elsewhere to <b>orbit</b>; <b>Shift+scroll</b> or <b>- / =</b> to zoom<br>
      <b>F</b> face the flag &nbsp; <b>T</b> next practice spot &nbsp; <b>R</b> back to the tee</div>
    <div class="cl-status" id="cl-status">Ready</div>
    <div class="cl-toast" id="cl-toast"></div>
    <div class="cl-fps" id="cl-fps">-- fps</div>
    <div class="cl-clubs" id="cl-clubs">${clubs.list.map((c) => `
      <div class="cl-club" id="cl-club-${c.id}" data-club="${c.id}"><span class="sug">suggested</span><span class="k">${c.key}</span>
        <div class="n">${c.name}</div><div class="d">${c.use}</div></div>`).join('')}</div>
    <div class="cl-surf" id="cl-surf"></div>
    <div class="cl-side" id="cl-side" style="opacity:0"><canvas id="cl-side-cv" width="640" height="260"></canvas></div>
    <div class="cl-power" id="cl-power" style="opacity:0"><div class="bar"><div class="fill" id="cl-fill"></div></div><div class="label" id="cl-label">Power 0%</div></div>`;
  const $ = (id) => document.getElementById(id);
  const elStatus = $('cl-status'), elFps = $('cl-fps'), elToast = $('cl-toast'), elSurf = $('cl-surf');
  const elPower = $('cl-power'), elFill = $('cl-fill'), elLabel = $('cl-label');
  let suggested = null;
  const elSide = $('cl-side'), sideCv = $('cl-side-cv'), sg = sideCv.getContext('2d');
  // Side view of the shot along the aim line: the ground (surface colours), the flight and the landing.
  // It always shows the landing, even when the 3D marker is out of the camera's view (up on a plateau).
  function drawSide() {
    if (!preview || !preview.landing) { elSide.style.opacity = '0'; return; }
    elSide.style.opacity = '1';
    const W = sideCv.width, H = sideCv.height, pad = 16;
    const p = sim.ball.position, d = input.state.dir;
    const along = (x, z) => (x - p.x) * d.x + (z - p.z) * d.z;
    const span = Math.max(30, preview.carry * 1.18);
    const pts = [];
    let ymin = p.y, ymax = p.y;
    for (let i = 0; i < preview.path.length; i += 3) ymax = Math.max(ymax, preview.path[i + 1]);
    const N = 160, ground = [];
    for (let k = 0; k <= N; k++) {
      const t = (k / N) * span, x = p.x + d.x * t, z = p.z + d.z * t;
      const h = sim.heightAt(x, z);
      ground.push([t, h, sim.surfaceAt(x, z)]);
      if (h !== null) { ymin = Math.min(ymin, h); ymax = Math.max(ymax, h); }
    }
    ymin -= 1; ymax += 2;
    const sx = (W - pad * 2) / span, sy = Math.min(sx * 4, (H - pad * 2) / (ymax - ymin)); // up to 4x vertical stretch
    const X = (t) => pad + t * sx, Y = (y) => H - pad - (y - ymin) * sy;
    sg.clearRect(0, 0, W, H);
    for (let k = 0; k < N; k++) {
      const [t0, h0, s0] = ground[k], [t1, h1] = ground[k + 1];
      if (h0 === null || h1 === null) continue;
      sg.fillStyle = hex(SURFACE_COLORS[s0] ?? 0x9a9fa5);
      sg.beginPath(); sg.moveTo(X(t0), Y(h0)); sg.lineTo(X(t1), Y(h1)); sg.lineTo(X(t1), H); sg.lineTo(X(t0), H); sg.closePath(); sg.fill();
    }
    // the cup, if it is near the aim line
    const ct = along(flow.cup.x, flow.cup.z), off = Math.abs((flow.cup.x - p.x) * d.z - (flow.cup.z - p.z) * d.x);
    if (ct > 0 && ct < span && off < 6) {
      sg.strokeStyle = '#fff'; sg.lineWidth = 3;
      sg.beginPath(); sg.moveTo(X(ct), Y(flow.cup.y)); sg.lineTo(X(ct), Y(flow.cup.y) - 34); sg.stroke();
      sg.fillStyle = '#fff'; sg.beginPath(); sg.moveTo(X(ct), Y(flow.cup.y) - 34); sg.lineTo(X(ct) + 20, Y(flow.cup.y) - 27); sg.lineTo(X(ct), Y(flow.cup.y) - 20); sg.fill();
    }
    // the flight
    sg.strokeStyle = '#ffd21f'; sg.lineWidth = 4; sg.setLineDash([12, 8]);
    sg.beginPath();
    for (let i = 0; i < preview.path.length; i += 3) {
      const t = along(preview.path[i], preview.path[i + 2]), y = preview.path[i + 1];
      if (i === 0) sg.moveTo(X(t), Y(y)); else sg.lineTo(X(t), Y(y));
    }
    sg.stroke(); sg.setLineDash([]);
    // ball and landing
    sg.fillStyle = '#fff'; sg.beginPath(); sg.arc(X(0), Y(p.y), 6, 0, Math.PI * 2); sg.fill();
    const L = preview.landing, lt = along(L.x, L.z), r = landing.userData.radius || 1.2;
    sg.fillStyle = 'rgba(255,210,31,0.45)'; sg.fillRect(X(lt - r), Y(L.y) - 6, Math.max(6, r * 2 * sx), 12);
    sg.strokeStyle = '#ffd21f'; sg.lineWidth = 3; sg.strokeRect(X(lt - r), Y(L.y) - 6, Math.max(6, r * 2 * sx), 12);
    sg.fillStyle = '#fff'; sg.font = 'bold 24px system-ui, sans-serif'; sg.textAlign = lt / span > 0.75 ? 'right' : 'left';
    const bad = L.surface === 'water' || L.surface === 'chasm';
    sg.fillText(`${bad ? L.surface + '! ' : ''}lands ${Math.round(preview.carry)} m${bad ? '' : ' on ' + L.surface}`, X(lt) + (sg.textAlign === 'right' ? -8 : 8), 28);
  }
  function drawClubs() {
    for (const c of clubs.list) {
      const el = $(`cl-club-${c.id}`);
      el.classList.toggle('on', c === clubs.current);
      el.classList.toggle('sugg', c.id === suggested);
    }
  }
  clubs.on('change', drawClubs);

  let toastT = 0;
  function toast(text, color = '#c0392b', t = 2.2) { elToast.textContent = text; elToast.style.background = color; elToast.style.opacity = '1'; toastT = t; }
  const log = [];
  flow.on('outOfBounds', (e) => { log.push(e); toast(`${e.cause === 'water' ? 'Splash! Water' : e.cause === 'chasm' ? 'Into the chasm' : 'Off the range'}: back to your last spot, +1`); });
  flow.on('sunk', (e) => { log.push(e); toast(`In the cup in ${e.strokes}! Press R to play again`, '#2f7a35', 4); });
  flow.on('stroke', (e) => log.push(e));

  // "stepping up to the ball": pick the club that fits whenever the ball comes to rest somewhere new
  function stepUp() {
    const p = sim.ball.position;
    const rise = flow.cup.y - p.y;
    suggested = clubs.autoSelect(flow.distanceToCup(), sim.surface, rise);
    drawClubs();
  }
  function faceCup() {
    const p = sim.ball.position;
    rig.yaw = Math.atan2(-(flow.cup.x - p.x), -(flow.cup.z - p.z));
  }
  function resetTo(pos) {
    flow.place(pos);
    copyBall(prev); copyBall(cur); render.copy(cur); rig.snap(render);
    trailReset(); stepUp(); faceCup();
  }
  let spot = 0;
  function gotoSpot(i) {
    spot = (i + SPOTS.length) % SPOTS.length;
    const s = SPOTS[spot];
    resetTo([s.x, (sim.heightAt(s.x, s.z) ?? 0) + 0.05, s.z]);
    return s.name;
  }

  window.addEventListener('keydown', (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === '1' || k === '2' || k === '3') { clubs.select(Number(k), 'key'); return; }
    if (k === 'r') { flow.reset(); copyBall(prev); copyBall(cur); render.copy(cur); rig.snap(render); trailReset(); spot = 0; stepUp(); faceCup(); }
    if (k === 'f') faceCup();
    if (k === 't' && sim.ball.atRest) toast(`Practice spot: ${gotoSpot(spot + 1)}`, '#1d2329', 1.6);
    if (k === '-' || k === '_') rig.zoom(250);
    if (k === '=' || k === '+') rig.zoom(-250);
  });
  // scroll switches clubs (decision 5); Shift+scroll zooms. Captured before feature 01's zoom handler.
  let wheelAcc = 0, wheelT = 0;
  window.addEventListener('wheel', (e) => {
    if (e.target !== app.canvas) return;
    e.stopPropagation(); e.preventDefault();
    const d = e.deltaY || e.deltaX;
    if (e.shiftKey) { rig.zoom(d); return; }
    wheelAcc += e.deltaY;
    const now = performance.now();
    if (Math.abs(wheelAcc) >= 40 && now - wheelT > 120) {
      clubs.cycle(wheelAcc > 0 ? 1 : -1, 'scroll');
      wheelAcc = 0; wheelT = now;
    }
  }, { capture: true, passive: false });

  stepUp();

  let wasRest = true, lastSurf = '', hudT = 0;
  app.onFrame((dt) => {
    acc += dt;
    let n = 0;
    while (acc >= FIXED_DT && n < 12) {
      prev.copy(cur);
      clubs.step();
      copyBall(cur);
      if (flow.events.some((e) => e.type === 'outOfBounds')) { prev.copy(cur); trailReset(); }
      acc -= FIXED_DT; n++;
    }
    if (n >= 12) acc = 0;
    if (sim.ball.atRest) { prev.copy(cur); render.copy(cur); }
    else render.lerpVectors(prev, cur, acc / FIXED_DT);
    const sset = sim.surfaceSettings;
    const sink = sim.grounded && sset ? sset.sink : 0;
    ballMesh.position.set(render.x, render.y - sink, render.z);
    if (!sim.ball.atRest && n > 0) trailPush(render);

    // came to rest: step up to the ball, pick the club that fits
    if (sim.ball.atRest && !wasRest && flow.status === 'playing') stepUp();
    if (!sim.ball.atRest && wasRest) trailReset();
    wasRest = sim.ball.atRest;

    rig.follow(render, dt);
    const cp = app.camera.position, gh = sim.heightAt(cp.x, cp.z);
    if (gh !== null && cp.y < gh + 0.6) { cp.y = gh + 0.6; app.camera.lookAt(rig.target); }
    app.sun.position.set(render.x - 12, render.y + 30, render.z + 14);
    app.sun.target.position.copy(render);
    input.update();
    updatePreview(1);
    drawSide();

    // the flag label: distance to the cup
    view.label.setText(flow.status === 'sunk' ? 'In!' : `${Math.round(flow.distanceToCup())} m`);

    // power bar: what this power gives with this club
    const s = input.state, c = clubs.current;
    const kept = sset ? sset.powerKept : 1;
    if (s.mode === 'aim') {
      elPower.style.opacity = '1';
      elFill.style.width = `${Math.round(s.power * kept * 100)}%`;
      elFill.style.background = s.power > 0.85 ? '#ff7a1f' : '#ffd21f';
      const est = preview && preview.carry ? `lands ~${Math.round(preview.carry)} m` : `~${Math.round(c.maxDistance * (c.air ? speedShare(c, s.power * kept) ** 2 : s.power * kept))} m`;
      elLabel.textContent = s.cancel ? 'Cancel (release here)' : `${c.name} · ${Math.round(s.power * 100)}% · ${est}${kept < 1 ? ` (${sset.label.toLowerCase()} keeps ${Math.round(kept * 100)}%)` : ''}`;
    } else elPower.style.opacity = '0';
    const v = sim.ball.velocity;
    elStatus.textContent = flow.status === 'sunk' ? `In the cup in ${flow.strokes}! R to play again`
      : s.hint ? s.hint
      : s.mode === 'aim' ? (s.cancel ? 'Drag back from the ball' : 'Release to hit')
      : sim.ball.atRest ? `${clubs.current.name} · ${Math.round(flow.distanceToCup())} m to the cup · strokes ${flow.strokes}`
      : `${clubs.inFlight ? 'In the air' : sim.grounded ? 'Rolling' : 'Bouncing'} ${Math.hypot(v.x, v.y, v.z).toFixed(1)} m/s`;

    const name = sim.surface || 'none';
    if (name !== lastSurf && sset) {
      lastSurf = name;
      elSurf.innerHTML = `<div class="name"><span class="sw" style="background:${hex(SURFACE_COLORS[name] ?? 0xff00ff)}"></span>${sset.label}</div>
        ${sset.outOfBounds ? '' : `<div>Shot power kept <b>${Math.round(sset.powerKept * 100)}%</b></div>`}`;
    }
    if (toastT > 0) { toastT -= dt; if (toastT <= 0) elToast.style.opacity = '0'; }
    hudT += dt;
    if (hudT > 0.25) { hudT = 0; elFps.textContent = `${Math.round(app.fps)} fps`; }
  });

  // test / debug handle: window.game.clubs
  app.expose('clubs', {
    clubs, flow, sim, ball: sim.ball, hole, rig, input, log, spots: SPOTS,
    current: () => clubs.current.id,
    suggested: () => suggested,
    select: (n) => clubs.select(n, 'api'),
    shoot: (dir, power, club) => clubs.shoot(dir, power, club),
    preview: () => (preview ? { landing: preview.landing, carry: preview.carry, radius: landing.userData.radius, visible: landing.visible } : null),
    landing: () => clubs.landing,
    surface: () => sim.surface,
    distanceToCup: () => flow.distanceToCup(),
    ballScreen: () => input.ballScreen(),
    maxDragPx: () => input.maxDragPx(),
    renderPos: () => ({ x: render.x, y: render.y, z: render.z }),
    place: (p) => resetTo(p),
    spot: (i) => gotoSpot(i),
    faceCup,
    heightAt: (x, z) => sim.heightAt(x, z),
  });
}
