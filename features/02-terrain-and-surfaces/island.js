// ?island=terrain : the grey test landscape for feature 02 (terrain and surfaces). Solo, no scoring.
// Reuses feature 01's orbit camera and pull-back shot (feature 04 replaces those controls later).
import * as THREE from 'three';
import { createTerrainSim, FIXED_DT } from './terrain-physics.js';
import { buildTerrainScene, SURFACE_COLORS } from './terrain-view.js';
import { buildBall } from '../01-ball-and-putt/view.js';
import { createOrbitCamera, createShotInput } from '../01-ball-and-putt/controls.js';

export const TERRAIN_URL = '/features/02-terrain-and-surfaces/terrain-island.json';

const HUD_CSS = `
  .tr-help { position:absolute; left:12px; top:12px; background:rgba(255,255,255,.88); padding:8px 12px; border-radius:6px; font-size:13px; line-height:1.5; max-width:330px; }
  .tr-help b { font-weight:600; }
  .tr-status { position:absolute; left:50%; top:12px; transform:translateX(-50%); background:rgba(29,35,41,.85); color:#fff; padding:6px 14px; border-radius:16px; font-size:14px; font-weight:600; white-space:nowrap; }
  .tr-fps { position:absolute; right:12px; top:12px; font:12px ui-monospace, monospace; background:rgba(255,255,255,.7); padding:3px 7px; border-radius:4px; }
  .tr-surf { position:absolute; right:12px; bottom:24px; background:rgba(29,35,41,.85); color:#fff; padding:10px 14px; border-radius:8px; font-size:13px; line-height:1.45; min-width:210px; }
  .tr-surf .name { font-size:20px; font-weight:700; display:flex; align-items:center; gap:8px; }
  .tr-surf .sw { width:18px; height:18px; border-radius:4px; border:2px solid #fff; display:inline-block; }
  .tr-surf .kv { opacity:.85; }
  .tr-toast { position:absolute; left:50%; top:56px; transform:translateX(-50%); background:#c0392b; color:#fff; padding:8px 16px; border-radius:8px; font-size:16px; font-weight:700; opacity:0; transition:opacity .25s; }
  .tr-power { position:absolute; left:50%; bottom:28px; transform:translateX(-50%); width:300px; text-align:center; transition:opacity .1s; }
  .tr-power .bar { height:16px; background:rgba(29,35,41,.75); border:2px solid #fff; border-radius:9px; overflow:hidden; position:relative; }
  .tr-power .fill { height:100%; width:0%; background:#ffd21f; }
  .tr-power .cap { position:absolute; top:0; bottom:0; border-left:3px solid #c0392b; }
  .tr-power .label { margin-top:4px; font-size:15px; font-weight:700; color:#1d2329; text-shadow:0 1px 0 #fff; }
`;

const DESCRIBE = {
  green: 'fastest, smooth roll',
  fairway: 'normal roll',
  rough: 'slow roll, grabs the ball',
  sand: 'very slow, ball sinks in',
  rock: 'hard, bouncy',
  water: 'out of bounds',
  chasm: 'out of bounds',
};
const hex = (n) => '#' + n.toString(16).padStart(6, '0');

export default async function mount(app) {
  const terrain = await (await fetch(TERRAIN_URL)).json();
  const sim = createTerrainSim(terrain);
  app.scene.add(buildTerrainScene(terrain, sim.heightAt));
  app.scene.background = new THREE.Color(0xc9d6df);
  app.camera.far = 600; app.camera.updateProjectionMatrix();

  const ballMesh = buildBall();
  app.scene.add(ballMesh);

  const prev = new THREE.Vector3(), cur = new THREE.Vector3(), render = new THREE.Vector3();
  const copyBall = (v) => v.set(sim.ball.position.x, sim.ball.position.y, sim.ball.position.z);
  copyBall(prev); copyBall(cur); render.copy(cur);
  let acc = 0;

  // camera: behind the ball looking down the hole (+x); zooms out far enough to see the whole island
  const rig = createOrbitCamera(app.camera, { yaw: -Math.PI / 2, pitch: 0.32, dist: 7 });
  rig.maxDist = 110;
  rig.snap(render);
  const input = createShotInput({ app, sim, rig, getBallRenderPos: () => render });

  // shadows follow the ball
  app.scene.add(app.sun.target);

  // HUD
  const style = document.createElement('style'); style.textContent = HUD_CSS; document.head.appendChild(style);
  app.hud.innerHTML = `
    <div class="tr-help"><b>Terrain island</b> (feature 02, greybox)<br>
      Press on the ball and <b>drag back</b>, release to shoot<br>
      Drag elsewhere to <b>orbit</b>, scroll to <b>zoom</b> (far out to see it all)<br>
      <b>R</b> back to start &nbsp; <b>B</b> drop the ball from 6 m (bounce test)<br>
      Posts show metres from the start. Water and the chasm send you back.</div>
    <div class="tr-status" id="tr-status">Ready</div>
    <div class="tr-toast" id="tr-toast"></div>
    <div class="tr-fps" id="tr-fps">-- fps</div>
    <div class="tr-surf" id="tr-surf"></div>
    <div class="tr-power" id="tr-power" style="opacity:0"><div class="bar"><div class="fill" id="tr-fill"></div><div class="cap" id="tr-cap"></div></div><div class="label" id="tr-label">Power 0%</div></div>`;
  const $ = (id) => document.getElementById(id);
  const elStatus = $('tr-status'), elFps = $('tr-fps'), elSurf = $('tr-surf'), elToast = $('tr-toast');
  const elPower = $('tr-power'), elFill = $('tr-fill'), elLabel = $('tr-label'), elCap = $('tr-cap');

  const oobLog = [];
  let toastT = 0;
  sim.on('outOfBounds', (e) => {
    oobLog.push(e);
    elToast.textContent = `${e.cause === 'water' ? 'Splash! Water' : e.cause === 'chasm' ? 'Into the chasm' : 'Off the island'}: back to your last spot`;
    elToast.style.opacity = '1';
    toastT = 2.2;
  });

  function resetTo(p) { sim.place(p); copyBall(prev); copyBall(cur); render.copy(cur); }
  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    const k = e.key.toLowerCase();
    if (k === 'r') resetTo(terrain.start);
    if (k === 'b') {
      const p = sim.ball.position;
      if (sim.ball.atRest) resetTo([p.x, p.y + 6, p.z]);
    }
  });

  let lastSurf = '', hudT = 0;
  app.onFrame((dt) => {
    acc += dt;
    let n = 0;
    while (acc >= FIXED_DT && n < 12) {
      prev.copy(cur);
      sim.step();
      copyBall(cur);
      if (sim.events.length) prev.copy(cur); // teleported (out of bounds): don't draw a streak
      acc -= FIXED_DT; n++;
    }
    if (n >= 12) acc = 0;
    if (sim.ball.atRest) { prev.copy(cur); render.copy(cur); }
    else render.lerpVectors(prev, cur, acc / FIXED_DT);
    // the ball sits down into soft surfaces (drawn only)
    const sset = sim.surfaceSettings;
    const sink = sim.grounded && sset ? sset.sink : 0;
    ballMesh.position.set(render.x, render.y - sink, render.z);

    rig.follow(render, dt);
    // keep the camera above the ground
    const cp = app.camera.position, gh = sim.heightAt(cp.x, cp.z);
    if (gh !== null && cp.y < gh + 0.6) { cp.y = gh + 0.6; app.camera.lookAt(rig.target); }
    app.sun.position.set(render.x - 12, render.y + 30, render.z + 14);
    app.sun.target.position.copy(render);
    input.update();

    // HUD: power
    const s = input.state;
    const kept = sset ? sset.powerKept : 1;
    if (s.mode === 'aim') {
      elPower.style.opacity = '1';
      elFill.style.width = `${Math.round(s.power * kept * 100)}%`;
      elFill.style.background = s.power > 0.85 ? '#ff7a1f' : '#ffd21f';
      elCap.style.left = `${kept * 100}%`; elCap.style.display = kept < 1 ? 'block' : 'none';
      elLabel.textContent = s.cancel ? 'Cancel (release here)'
        : kept < 1 ? `Power ${Math.round(s.power * kept * 100)}% (${sset.label.toLowerCase()} keeps ${Math.round(kept * 100)}%)` : `Power ${Math.round(s.power * 100)}%`;
    } else elPower.style.opacity = '0';
    const v = sim.ball.velocity;
    elStatus.textContent = s.hint ? s.hint
      : s.mode === 'aim' ? (s.cancel ? 'Drag back from the ball' : 'Release to shoot')
      : sim.ball.atRest ? 'Ready' : `${sim.grounded ? 'Rolling' : 'In the air'} ${Math.hypot(v.x, v.y, v.z).toFixed(1)} m/s`;

    // HUD: surface under the ball
    const name = sim.surface || 'none';
    if (name !== lastSurf && sset) {
      lastSurf = name;
      elSurf.innerHTML = `<div class="name"><span class="sw" style="background:${hex(SURFACE_COLORS[name] ?? 0xff00ff)}"></span>${sset.label}</div>
        <div class="kv">${DESCRIBE[name] || ''}</div>
        ${sset.outOfBounds ? '' : `<div class="kv">Rolling resistance ${sset.rollFriction.toFixed(2)} · bounce ${Math.round(sset.bounce * 100)}%</div>
        <div class="kv">Shot power kept <b>${Math.round(sset.powerKept * 100)}%</b></div>`}`;
    }
    if (toastT > 0) { toastT -= dt; if (toastT <= 0) elToast.style.opacity = '0'; }
    hudT += dt;
    if (hudT > 0.25) { hudT = 0; elFps.textContent = `${Math.round(app.fps)} fps`; }
  });

  // test / debug handle: window.game.terrain (same shape as feature 01's window.game.putt, plus terrain bits)
  app.expose('terrain', {
    sim, ball: sim.ball, terrain, rig, input, oobLog,
    surface: () => sim.surface,
    shoot: (dir, power) => sim.shoot(dir, power),
    ballScreen: () => input.ballScreen(),
    maxDragPx: () => input.maxDragPx(),
    renderPos: () => ({ x: render.x, y: render.y, z: render.z }),
    place: (p) => resetTo(p),
    heightAt: (x, z) => sim.heightAt(x, z),
  });
}
