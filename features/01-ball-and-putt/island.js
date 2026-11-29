// ?island=putt : the grey test island for feature 01 (ball and putt). Solo, no scoring.
import * as THREE from 'three';
import { createSim, FIXED_DT } from './physics.js';
import { COURSE_PUTT } from './course-putt.js';
import { buildCourseMeshes, buildBall } from './view.js';
import { createOrbitCamera, createShotInput } from './controls.js';

const HUD_CSS = `
  .pt-help { position:absolute; left:12px; top:12px; background:rgba(255,255,255,.85); padding:8px 12px; border-radius:6px; font-size:13px; line-height:1.5; }
  .pt-help b { font-weight:600; }
  .pt-status { position:absolute; left:50%; top:12px; transform:translateX(-50%); background:rgba(29,35,41,.85); color:#fff; padding:6px 14px; border-radius:16px; font-size:14px; font-weight:600; }
  .pt-fps { position:absolute; right:12px; top:12px; font:12px ui-monospace, monospace; background:rgba(255,255,255,.7); padding:3px 7px; border-radius:4px; }
  .pt-power { position:absolute; left:50%; bottom:28px; transform:translateX(-50%); width:300px; text-align:center; transition:opacity .1s; }
  .pt-power .bar { height:16px; background:rgba(29,35,41,.75); border:2px solid #fff; border-radius:9px; overflow:hidden; }
  .pt-power .fill { height:100%; width:0%; background:#ffd21f; }
  .pt-power .label { margin-top:4px; font-size:15px; font-weight:700; color:#1d2329; text-shadow:0 1px 0 #fff; }
`;

export default async function mount(app) {
  const sim = createSim(COURSE_PUTT);
  app.scene.add(buildCourseMeshes(COURSE_PUTT));
  const ballMesh = buildBall();
  app.scene.add(ballMesh);

  // fixed-step simulation, drawn interpolated between the last two steps
  const prev = new THREE.Vector3(), cur = new THREE.Vector3(), render = new THREE.Vector3();
  const copyBall = (v) => v.set(sim.ball.position.x, sim.ball.position.y, sim.ball.position.z);
  copyBall(prev); copyBall(cur); render.copy(cur);
  let acc = 0;

  const rig = createOrbitCamera(app.camera, { yaw: Math.PI / 2, pitch: 0.42, dist: 4.5 });
  rig.snap(render);
  const input = createShotInput({ app, sim, rig, getBallRenderPos: () => render });

  // HUD
  const style = document.createElement('style'); style.textContent = HUD_CSS; document.head.appendChild(style);
  app.hud.innerHTML = `
    <div class="pt-help"><b>Putt island</b> (feature 01, greybox)<br>
      Press on the ball and <b>drag back</b>, release to shoot<br>
      Drag back to the ball (or Esc) to cancel<br>
      Drag elsewhere to <b>orbit</b>, scroll to <b>zoom</b></div>
    <div class="pt-status" id="pt-status">Ready</div>
    <div class="pt-fps" id="pt-fps">-- fps</div>
    <div class="pt-power" id="pt-power" style="opacity:0"><div class="bar"><div class="fill" id="pt-fill"></div></div><div class="label" id="pt-label">Power 0%</div></div>`;
  const $ = (id) => document.getElementById(id);
  const elStatus = $('pt-status'), elFps = $('pt-fps'), elPower = $('pt-power'), elFill = $('pt-fill'), elLabel = $('pt-label');

  let hudT = 0;
  app.onFrame((dt) => {
    acc += dt;
    let n = 0;
    while (acc >= FIXED_DT && n < 12) {
      prev.copy(cur);
      sim.step();
      copyBall(cur);
      acc -= FIXED_DT; n++;
    }
    if (n >= 12) acc = 0;
    if (sim.ball.atRest) { prev.copy(cur); render.copy(cur); }
    else render.lerpVectors(prev, cur, acc / FIXED_DT);
    ballMesh.position.copy(render);

    rig.follow(render, dt);
    input.update();

    // HUD
    const s = input.state;
    if (s.mode === 'aim') {
      elPower.style.opacity = '1';
      elFill.style.width = `${Math.round(s.power * 100)}%`;
      elFill.style.background = s.power > 0.85 ? '#ff7a1f' : '#ffd21f';
      elLabel.textContent = s.cancel ? 'Cancel (release here)' : `Power ${Math.round(s.power * 100)}%`;
    } else elPower.style.opacity = '0';
    const v = sim.ball.velocity;
    elStatus.textContent = s.hint ? s.hint
      : s.mode === 'aim' ? (s.cancel ? 'Drag back from the ball' : 'Release to shoot')
      : sim.ball.atRest ? 'Ready' : `Rolling ${Math.hypot(v.x, v.y, v.z).toFixed(1)} m/s`;
    hudT += dt;
    if (hudT > 0.25) { hudT = 0; elFps.textContent = `${Math.round(app.fps)} fps`; }
  });

  // test / debug handle: window.game.putt
  app.expose('putt', {
    sim, ball: sim.ball, course: COURSE_PUTT, rig, input,
    shoot: (dir, power) => sim.shoot(dir, power),
    ballScreen: () => input.ballScreen(),
    maxDragPx: () => input.maxDragPx(),
    renderPos: () => ({ x: render.x, y: render.y, z: render.z }),
    place: (p) => { sim.place(p); copyBall(prev); copyBall(cur); render.copy(cur); },
  });
}
