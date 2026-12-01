// ?island=hole : two grey test holes for feature 03 (hole flow). Solo, putter only.
// Tee -> strokes -> cup -> scorecard -> next hole / retry. Water and out of bounds: last spot, +1 stroke.
// Reuses feature 01's orbit camera and pull-back shot (feature 04 replaces those controls later) and
// feature 02's terrain physics and view. The holes are data: holes/course.json lists the hole files.
import * as THREE from 'three';
import { createHoleFlow, createScorecard, scoreName, FIXED_DT } from './hole-flow.js';
import { buildHoleScene } from './hole-view.js';
import { SURFACE_COLORS } from '../02-terrain-and-surfaces/terrain-view.js';
import { buildBall } from '../01-ball-and-putt/view.js';
import { createOrbitCamera, createShotInput } from '../01-ball-and-putt/controls.js';

export const HOLES_DIR = '/features/03-hole-flow/holes/';

const CSS = `
  .hf-help { position:absolute; left:12px; top:12px; background:rgba(255,255,255,.88); padding:8px 12px; border-radius:6px; font-size:13px; line-height:1.5; max-width:300px; }
  .hf-top { position:absolute; left:50%; top:12px; transform:translateX(-50%); display:flex; gap:6px; align-items:stretch; }
  .hf-chip { background:rgba(29,35,41,.88); color:#fff; padding:6px 14px; border-radius:16px; font-size:15px; font-weight:600; white-space:nowrap; display:flex; align-items:center; gap:6px; }
  .hf-chip b { font-size:20px; }
  .hf-chip.strokes { background:#fff; color:#1d2329; border:2px solid rgba(29,35,41,.88); }
  .hf-status { position:absolute; left:50%; top:58px; transform:translateX(-50%); font-size:14px; font-weight:600; color:#1d2329; text-shadow:0 1px 0 #fff; white-space:nowrap; }
  .hf-fps { position:absolute; right:12px; top:12px; font:12px ui-monospace, monospace; background:rgba(255,255,255,.7); padding:3px 7px; border-radius:4px; }
  .hf-surf { position:absolute; right:12px; bottom:24px; background:rgba(29,35,41,.85); color:#fff; padding:8px 12px; border-radius:8px; font-size:16px; font-weight:700; display:flex; align-items:center; gap:8px; }
  .hf-surf .sw { width:16px; height:16px; border-radius:4px; border:2px solid #fff; display:inline-block; }
  .hf-toast { position:absolute; left:50%; top:96px; transform:translateX(-50%); padding:10px 20px; border-radius:10px; font-size:20px; font-weight:800; opacity:0; transition:opacity .25s; color:#fff; text-align:center; }
  .hf-toast small { display:block; font-size:14px; font-weight:600; opacity:.9; }
  .hf-power { position:absolute; left:50%; bottom:28px; transform:translateX(-50%); width:300px; text-align:center; }
  .hf-power .bar { height:16px; background:rgba(29,35,41,.75); border:2px solid #fff; border-radius:9px; overflow:hidden; position:relative; }
  .hf-power .fill { height:100%; width:0%; background:#ffd21f; }
  .hf-power .cap { position:absolute; top:0; bottom:0; border-left:3px solid #c0392b; }
  .hf-power .label { margin-top:4px; font-size:15px; font-weight:700; color:#1d2329; text-shadow:0 1px 0 #fff; }
  .hf-card { position:absolute; inset:0; display:none; align-items:center; justify-content:center; background:rgba(29,35,41,.35); pointer-events:auto; }
  .hf-card.peek { background:none; pointer-events:none; }
  .hf-card .box { background:#fff; border-radius:14px; padding:20px 26px; min-width:380px; box-shadow:0 10px 40px rgba(0,0,0,.3); text-align:center; }
  .hf-card .result { font-size:40px; font-weight:900; line-height:1.1; }
  .hf-card .sub { font-size:16px; margin:6px 0 14px; color:#4a535c; }
  .hf-card table { border-collapse:collapse; margin:0 auto 16px; font-size:15px; }
  .hf-card th, .hf-card td { padding:6px 12px; border-bottom:1px solid #dde3e8; }
  .hf-card th { font-size:12px; text-transform:uppercase; letter-spacing:.04em; color:#6b757e; }
  .hf-card td.n { font-weight:700; font-variant-numeric:tabular-nums; }
  .hf-card tr.cur td { background:#fff6cf; }
  .hf-card tr.tot td { font-weight:800; border-bottom:none; }
  .hf-card .under { color:#1f7a34; } .hf-card .over { color:#b23a2b; }
  .hf-card .btns { display:flex; gap:10px; justify-content:center; }
  .hf-card button { font:inherit; font-size:16px; font-weight:700; padding:10px 18px; border-radius:9px; border:2px solid #1d2329; background:#fff; cursor:pointer; }
  .hf-card button.primary { background:#1d2329; color:#fff; }
`;
const hex = (n) => '#' + n.toString(16).padStart(6, '0');
const signed = (d) => (d === 0 ? 'E' : d > 0 ? `+${d}` : `${d}`);
const RESULT_COLOR = (d) => (d < 0 ? '#1f7a34' : d === 0 ? '#1d2329' : '#b23a2b');

export default async function mount(app) {
  const course = await (await fetch(HOLES_DIR + 'course.json')).json();
  const holes = await Promise.all(course.holes.map(async (f) => (await fetch(HOLES_DIR + f)).json()));
  const card = createScorecard(holes);
  app.camera.far = 600; app.camera.updateProjectionMatrix();
  app.scene.add(app.sun.target);

  const ballMesh = buildBall();
  app.scene.add(ballMesh);

  // ---- HUD
  const style = document.createElement('style'); style.textContent = CSS; document.head.appendChild(style);
  app.hud.innerHTML = `
    <div class="hf-help"><b>Hole flow island</b> (feature 03, greybox, putter only)<br>
      Press on the ball and <b>drag back</b>, release to putt<br>
      Drag elsewhere to <b>orbit</b>, scroll to <b>zoom</b><br>
      <b>F</b> face the flag &nbsp; <b>Tab</b> scorecard<br>
      <b>R</b> retry hole &nbsp; <b>N</b> next hole</div>
    <div class="hf-top"><div class="hf-chip" id="hf-hole"></div><div class="hf-chip strokes" id="hf-strokes"></div><div class="hf-chip" id="hf-dist"></div></div>
    <div class="hf-status" id="hf-status"></div>
    <div class="hf-toast" id="hf-toast"></div>
    <div class="hf-fps" id="hf-fps">-- fps</div>
    <div class="hf-surf" id="hf-surf"></div>
    <div class="hf-power" id="hf-power" style="opacity:0"><div class="bar"><div class="fill" id="hf-fill"></div><div class="cap" id="hf-cap"></div></div><div class="label" id="hf-label"></div></div>
    <div class="hf-card" id="hf-card"><div class="box" id="hf-card-box"></div></div>`;
  const $ = (id) => document.getElementById(id);
  const el = {
    hole: $('hf-hole'), strokes: $('hf-strokes'), dist: $('hf-dist'), status: $('hf-status'), toast: $('hf-toast'), fps: $('hf-fps'), surf: $('hf-surf'),
    power: $('hf-power'), fill: $('hf-fill'), cap: $('hf-cap'), label: $('hf-label'), card: $('hf-card'), box: $('hf-card-box'),
  };

  let toastT = 0;
  function toast(text, sub, color, secs = 2.4) {
    el.toast.innerHTML = `${text}${sub ? `<small>${sub}</small>` : ''}`;
    el.toast.style.background = color;
    el.toast.style.opacity = '1';
    toastT = secs;
  }

  // ---- the current hole
  let index = 0, flow = null, view = null, endT = -1, cardMode = 'hidden'; // hidden | end | peek
  const log = []; // every hole event, for tests and debugging: { hole, ...event }
  const prev = new THREE.Vector3(), cur = new THREE.Vector3(), render = new THREE.Vector3();
  const copyBall = (v) => v.set(flow.ball.position.x, flow.ball.position.y, flow.ball.position.z);
  let acc = 0;
  const rig = createOrbitCamera(app.camera, { yaw: -Math.PI / 2, pitch: 0.32, dist: 7 });
  rig.maxDist = 120;

  // feature 01's shot input drives this stand-in, so every shot goes through the hole flow (and counts)
  const shooter = {
    get ball() { return flow.ball; },
    get groundNormal() { return flow.status === 'playing' ? flow.sim.groundNormal : null; },
    shoot: (dir, power) => flow.shoot(dir, power),
  };
  const input = createShotInput({ app, sim: shooter, rig, getBallRenderPos: () => render });

  function load(i) {
    index = (i + holes.length) % holes.length;
    if (view) { app.scene.remove(view.group); view.group.traverse((o) => { o.geometry?.dispose(); o.material?.map?.dispose(); o.material?.dispose(); }); }
    flow = createHoleFlow(holes[index]);
    view = buildHoleScene(holes[index], flow);
    app.scene.add(view.group);
    card.clear('you', index);
    flow.on('stroke', (e) => log.push({ hole: index, ...e }));
    flow.on('lipOut', (e) => { log.push({ hole: index, ...e }); toast('Lipped out!', 'Too fast to drop', '#8a5a00', 1.6); });
    flow.on('outOfBounds', (e) => {
      log.push({ hole: index, ...e });
      const what = e.cause === 'water' ? 'Splash! In the water' : e.cause === 'chasm' ? 'Into the chasm' : 'Out of bounds';
      toast(`${what}: +1 stroke`, 'Back to your last spot', '#c0392b', 2.6);
      copyBall(prev); copyBall(cur); render.copy(cur);
    });
    flow.on('sunk', (e) => { log.push({ hole: index, ...e }); toast('In the hole!', scoreName(e.strokes, e.par), '#1f7a34', 1.6); });
    flow.on('holeEnd', (e) => { log.push({ hole: index, ...e }); card.record('you', index, e.strokes); endT = 1.3; });
    copyBall(prev); copyBall(cur); render.copy(cur); acc = 0;
    rig.yaw = view.yawToCup; rig.pitch = 0.32; rig.dist = 7;
    rig.snap(render);
    hideCard();
    endT = -1;
    toast(`${holes[index].name}: par ${holes[index].par}`, `${holes[index].subtitle || ''} · ${Math.round(flow.distanceToCup())} m`, 'rgba(29,35,41,.88)', 2.4);
  }

  // ---- scorecard
  function renderCard(mode) {
    const h = holes[index], tot = card.total('you'), strokes = card.strokes('you');
    let head = '';
    if (mode === 'end') {
      const n = strokes[index], d = n - h.par;
      head = `<div class="result" style="color:${RESULT_COLOR(d)}">${scoreName(n, h.par)}!</div>
        <div class="sub">${h.name}: ${n} stroke${n === 1 ? '' : 's'} on a par ${h.par}${flow.penalties ? ` (incl. ${flow.penalties} ${flow.penalties === 1 ? 'penalty' : 'penalties'})` : ''}</div>`;
    } else head = `<div class="result" style="font-size:28px">Scorecard</div><div class="sub">${h.name}, stroke ${flow.strokes}</div>`;
    const rows = holes.map((hh, i) => {
      const n = strokes[i], d = n === null ? null : n - hh.par;
      return `<tr class="${i === index ? 'cur' : ''}"><td style="text-align:left">${hh.name}</td><td class="n">${hh.par}</td><td class="n">${n ?? '–'}</td>
        <td class="n ${d === null ? '' : d < 0 ? 'under' : d > 0 ? 'over' : ''}">${d === null ? '' : signed(d)}</td></tr>`;
    }).join('');
    const last = index === holes.length - 1;
    const btns = mode === 'end' ? `<div class="btns"><button id="hf-retry">Retry hole (R)</button>
      <button class="primary" id="hf-next">${last ? 'Play again from hole 1' : 'Next hole'} (N)</button></div>` : '';
    el.box.innerHTML = `${head}<table><tr><th style="text-align:left">Hole</th><th>Par</th><th>Strokes</th><th>+/-</th></tr>${rows}
      <tr class="tot"><td style="text-align:left">Total</td><td class="n">${holes.reduce((s, hh) => s + hh.par, 0)}</td><td class="n">${tot.played ? tot.strokes : '–'}</td>
      <td class="n ${tot.diff < 0 ? 'under' : tot.diff > 0 ? 'over' : ''}">${tot.played ? signed(tot.diff) : ''}</td></tr></table>${btns}`;
    el.card.className = 'hf-card' + (mode === 'peek' ? ' peek' : '');
    el.card.style.display = 'flex';
    cardMode = mode;
    if (mode === 'end') {
      $('hf-retry').onclick = () => retry();
      $('hf-next').onclick = () => next();
    }
  }
  function hideCard() { el.card.style.display = 'none'; cardMode = 'hidden'; }

  function next() {
    if (index === holes.length - 1 && flow.status === 'sunk') { card.reset(); load(0); } else load(index + 1);
  }
  function retry() { load(index); }

  window.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if (k === 'tab') { e.preventDefault(); if (!e.repeat && cardMode === 'hidden') renderCard('peek'); return; }
    if (e.repeat) return;
    if (k === 'r') retry();
    if (k === 'n') next();
    if (k === 'f') rig.yaw = Math.atan2(-(flow.cup.x - render.x), -(flow.cup.z - render.z));
  });
  window.addEventListener('keyup', (e) => { if (e.key === 'Tab' && cardMode === 'peek') hideCard(); });

  load(0);

  let lastSurf = '', hudT = 0;
  app.onFrame((dt) => {
    acc += dt;
    let n = 0;
    while (acc >= FIXED_DT && n < 12) {
      prev.copy(cur);
      flow.step();
      copyBall(cur);
      if (flow.sim.events.length) prev.copy(cur); // teleported (out of bounds): no streak
      acc -= FIXED_DT; n++;
    }
    if (n >= 12) acc = 0;
    if (flow.ball.atRest) { prev.copy(cur); render.copy(cur); }
    else render.lerpVectors(prev, cur, acc / FIXED_DT);
    const sset = flow.sim.surfaceSettings;
    const sink = flow.status === 'playing' && flow.sim.grounded && sset ? sset.sink : 0;
    // over the cup the ball is drawn falling into it
    ballMesh.position.set(render.x, render.y - sink - (flow.overCup ? flow.drop : 0), render.z);
    ballMesh.visible = flow.status === 'playing' || endT > 0.9;

    // camera follows the ball (or stays on the cup once it is in)
    const camTarget = flow.status === 'sunk' ? new THREE.Vector3(flow.cup.x, flow.cup.y, flow.cup.z) : render;
    rig.follow(camTarget, dt);
    const cp = app.camera.position, gh = flow.sim.heightAt(cp.x, cp.z);
    if (gh !== null && cp.y < gh + 0.6) { cp.y = gh + 0.6; app.camera.lookAt(rig.target); }
    app.sun.position.set(render.x - 12, render.y + 30, render.z + 14);
    app.sun.target.position.copy(render);
    input.update();

    // the flag label: distance to the cup
    const d = flow.distanceToCup();
    view.label.setText(flow.status === 'sunk' ? 'In!' : `${d < 10 ? d.toFixed(1) : Math.round(d)} m`);

    if (endT > 0) { endT -= dt; if (endT <= 0) renderCard('end'); }

    // HUD
    const h = holes[index];
    el.hole.innerHTML = `${h.name} <span style="opacity:.75">· Par ${h.par}</span>`;
    el.strokes.innerHTML = `Strokes <b>${flow.strokes}</b>`;
    el.dist.textContent = flow.status === 'sunk' ? 'In the hole' : `${d < 10 ? d.toFixed(1) : Math.round(d)} m to the cup`;
    const s = input.state;
    const kept = sset ? sset.powerKept : 1;
    if (s.mode === 'aim') {
      el.power.style.opacity = '1';
      el.fill.style.width = `${Math.round(s.power * kept * 100)}%`;
      el.fill.style.background = s.power > 0.85 ? '#ff7a1f' : '#ffd21f';
      el.cap.style.left = `${kept * 100}%`; el.cap.style.display = kept < 1 ? 'block' : 'none';
      el.label.textContent = s.cancel ? 'Cancel (release here)'
        : kept < 1 ? `Power ${Math.round(s.power * kept * 100)}% (${sset.label.toLowerCase()} keeps ${Math.round(kept * 100)}%)` : `Power ${Math.round(s.power * 100)}%`;
    } else el.power.style.opacity = '0';
    el.status.textContent = flow.status === 'sunk' ? '' : s.hint ? s.hint
      : s.mode === 'aim' ? (s.cancel ? 'Drag back from the ball' : 'Release to putt')
      : flow.ball.atRest ? `Stroke ${flow.strokes + 1}: drag back from the ball` : 'Rolling…';
    const name = flow.status === 'sunk' ? 'cup' : flow.sim.surface || 'none';
    if (name !== lastSurf) {
      lastSurf = name;
      el.surf.innerHTML = name === 'cup' ? 'In the cup' : sset ? `<span class="sw" style="background:${hex(SURFACE_COLORS[name] ?? 0xff00ff)}"></span>${sset.label}` : '';
    }
    if (toastT > 0) { toastT -= dt; if (toastT <= 0) el.toast.style.opacity = '0'; }
    hudT += dt;
    if (hudT > 0.25) { hudT = 0; el.fps.textContent = `${Math.round(app.fps)} fps`; }
  });

  // test / debug handle: window.game.hole
  app.expose('hole', {
    get flow() { return flow; },
    get sim() { return flow.sim; },
    get ball() { return flow.ball; },
    get index() { return index; },
    get strokes() { return flow.strokes; },
    get status() { return flow.status; },
    get cardMode() { return cardMode; },
    holes, card, log, rig, input,
    cup: () => ({ ...flow.cup }),
    tee: () => [...flow.start],
    distanceToCup: () => flow.distanceToCup(),
    surface: () => flow.sim.surface,
    ballScreen: () => input.ballScreen(),
    maxDragPx: () => input.maxDragPx(),
    renderPos: () => ({ x: render.x, y: render.y, z: render.z }),
    place: (p) => { flow.place(p); copyBall(prev); copyBall(cur); render.copy(cur); },
    heightAt: (x, z) => flow.sim.heightAt(x, z),
    next, retry, load,
  });
}
