// Orbit camera + pull-back-and-release shot input (feature 01).
//   Press on (or near) the ball and drag BACK: the yellow arrow shows the shot direction (opposite the
//   drag) and the power bar shows strength (drag length, capped). Release to shoot.
//   Drag back to the ball to cancel (or press Esc / right-click while aiming).
//   Press anywhere else and drag to orbit the camera; scroll to zoom. The camera follows the ball.
import * as THREE from 'three';
import { BALL_RADIUS } from './physics.js';
import { GREY } from './view.js';

export const AIM = {
  cancelPx: 16,     // drag shorter than this (back at the ball) = cancel
  pickPx: 34,       // press within this many pixels of the ball to aim (bigger if the ball is drawn bigger)
  maxDragFrac: 0.3, // full power at this share of the smaller screen side...
  maxDragMin: 140, maxDragMax: 320, // ...clamped to these pixels
};

export function createOrbitCamera(camera, initial = {}) {
  const rig = {
    yaw: initial.yaw ?? 0, pitch: initial.pitch ?? 0.42, dist: initial.dist ?? 4.5,
    minDist: 1, maxDist: 30, minPitch: 0.06, maxPitch: 1.45,
    target: new THREE.Vector3(),
  };
  rig.snap = (p) => { rig.target.copy(p); rig.apply(); };
  rig.apply = () => {
    const cp = Math.cos(rig.pitch);
    camera.position.set(
      rig.target.x + Math.sin(rig.yaw) * cp * rig.dist,
      rig.target.y + Math.sin(rig.pitch) * rig.dist,
      rig.target.z + Math.cos(rig.yaw) * cp * rig.dist,
    );
    camera.lookAt(rig.target);
  };
  rig.follow = (p, dt) => {
    const k = 1 - Math.exp(-7 * dt);
    rig.target.lerp(p, k);
    rig.apply();
  };
  rig.orbit = (dxPx, dyPx) => {
    rig.yaw -= dxPx * 0.006;
    rig.pitch = Math.min(rig.maxPitch, Math.max(rig.minPitch, rig.pitch + dyPx * 0.005));
  };
  rig.zoom = (deltaY) => {
    rig.dist = Math.min(rig.maxDist, Math.max(rig.minDist, rig.dist * Math.exp(deltaY * 0.0012)));
  };
  return rig;
}

// The aim arrow: a flat yellow shaft + head lying along +z from the origin, drawn on top.
function buildArrow() {
  const mat = new THREE.MeshBasicMaterial({ color: GREY.yellow, depthTest: false, transparent: true, opacity: 0.95, side: THREE.DoubleSide });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9 * 3), 3));
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 10;
  mesh.frustumCulled = false;
  mesh.setLength = (len) => {
    const w = 0.035, hw = 0.11, hl = Math.min(0.3, len * 0.4), s0 = BALL_RADIUS * 1.6, s1 = Math.max(s0, len - hl);
    const a = geo.attributes.position.array;
    a.set([
      -w, 0, s0, w, 0, s0, w, 0, s1,
      -w, 0, s0, w, 0, s1, -w, 0, s1,
      -hw, 0, s1, hw, 0, s1, 0, 0, len,
    ]);
    geo.attributes.position.needsUpdate = true;
  };
  return mesh;
}

export function createShotInput({ app, sim, rig, getBallRenderPos }) {
  const { canvas, camera, scene } = app;
  const arrow = buildArrow();
  arrow.visible = false;
  const bandGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
  const band = new THREE.Line(bandGeo, new THREE.LineBasicMaterial({ color: 0x30363c, depthTest: false, transparent: true, opacity: 0.8 }));
  band.renderOrder = 9; band.frustumCulled = false; band.visible = false;
  // "ready" ring under the ball (yellow = you can interact)
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(BALL_RADIUS * 1.7, BALL_RADIUS * 2.3, 32),
    new THREE.MeshBasicMaterial({ color: GREY.yellow, transparent: true, opacity: 0.9, depthWrite: false }),
  );
  ring.renderOrder = 5;
  scene.add(arrow, band, ring);

  const state = {
    mode: 'idle', // idle | aim | orbit
    power: 0, dir: { x: 0, z: -1 }, cancel: false, dragPx: 0,
    pointer: { x: 0, y: 0 }, last: { x: 0, y: 0 }, ballScreen: { x: 0, y: 0 },
    shots: 0, hint: '',
  };

  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const plane = new THREE.Plane();
  const hit = new THREE.Vector3();

  function ballScreen() {
    const p = getBallRenderPos().clone().project(camera);
    const r = canvas.getBoundingClientRect();
    return { x: r.left + (p.x + 1) / 2 * r.width, y: r.top + (1 - p.y) / 2 * r.height, behind: p.z > 1 };
  }
  function ballPickRadius() {
    const p = getBallRenderPos();
    const d = camera.position.distanceTo(p);
    const pxPerM = canvas.clientHeight / (2 * Math.tan((camera.fov * Math.PI) / 360) * d);
    return Math.max(AIM.pickPx, BALL_RADIUS * pxPerM * 2.5);
  }
  function maxDragPx() {
    return Math.min(AIM.maxDragMax, Math.max(AIM.maxDragMin, AIM.maxDragFrac * Math.min(canvas.clientWidth, canvas.clientHeight)));
  }

  function updateAim(clientX, clientY) {
    const bs = ballScreen();
    state.ballScreen = bs;
    const dx = clientX - bs.x, dy = clientY - bs.y;
    const len = Math.hypot(dx, dy);
    state.dragPx = len;
    state.cancel = len < AIM.cancelPx;
    state.power = state.cancel ? 0 : Math.min(1, (len - AIM.cancelPx) / (maxDragPx() - AIM.cancelPx));
    // direction: where the pointer lands on the ball's ground plane, mirrored through the ball
    const bp = getBallRenderPos();
    const r = canvas.getBoundingClientRect();
    ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    plane.set(new THREE.Vector3(0, 1, 0), -bp.y);
    let ax, az;
    const got = ray.ray.intersectPlane(plane, hit);
    if (got && hit.distanceTo(bp) < 60) { ax = bp.x - hit.x; az = bp.z - hit.z; }
    else {
      // pointer above the horizon: use the screen drag turned by the camera's heading
      const fx = -Math.sin(rig.yaw), fz = -Math.cos(rig.yaw); // camera forward on the ground
      const rx = -fz, rz = fx;                                // camera right
      ax = -(rx * dx + fx * -dy); az = -(rz * dx + fz * -dy);
    }
    const l = Math.hypot(ax, az);
    if (l > 1e-6) state.dir = { x: ax / l, z: az / l };
    if (got && hit.distanceTo(bp) < 60) band.geometry.setFromPoints([bp.clone(), hit.clone()]);
    band.visible = !state.cancel && !!got;
  }

  function endAim(fire) {
    if (fire && !state.cancel && state.power > 0) {
      if (sim.shoot(state.dir, state.power)) state.shots++;
    }
    state.mode = 'idle';
    state.power = 0;
    arrow.visible = false;
    band.visible = false;
  }

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('pointerdown', (e) => {
    if (state.mode !== 'idle') { if (e.button === 2 && state.mode === 'aim') endAim(false); return; }
    state.pointer = { x: e.clientX, y: e.clientY };
    state.last = { x: e.clientX, y: e.clientY };
    const bs = ballScreen();
    const near = !bs.behind && Math.hypot(e.clientX - bs.x, e.clientY - bs.y) <= ballPickRadius();
    if (near && e.button === 0 && sim.ball.atRest) {
      state.mode = 'aim';
      updateAim(e.clientX, e.clientY);
    } else {
      if (near && !sim.ball.atRest) state.hint = 'Wait for the ball to stop';
      state.mode = 'orbit';
    }
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    state.pointer = { x: e.clientX, y: e.clientY };
    if (state.mode === 'aim') updateAim(e.clientX, e.clientY);
    else if (state.mode === 'orbit') {
      rig.orbit(e.clientX - state.last.x, e.clientY - state.last.y);
      state.last = { x: e.clientX, y: e.clientY };
    }
  });
  const up = (e) => {
    if (state.mode === 'aim') { updateAim(e.clientX, e.clientY); endAim(e.type === 'pointerup'); }
    else state.mode = 'idle';
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); rig.zoom(e.deltaY); }, { passive: false });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && state.mode === 'aim') endAim(false); });

  // per-frame visuals
  function update() {
    const bp = getBallRenderPos();
    ring.visible = sim.ball.atRest && state.mode !== 'aim';
    ring.position.set(bp.x, bp.y - BALL_RADIUS + 0.004, bp.z);
    const n = sim.groundNormal;
    if (n) ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(n.x, n.y, n.z));
    else ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0));
    if (state.mode === 'aim' && !state.cancel) {
      arrow.visible = true;
      arrow.setLength(0.35 + state.power * 3.65);
      arrow.position.copy(bp);
      arrow.rotation.set(0, Math.atan2(state.dir.x, state.dir.z), 0);
    } else arrow.visible = false;
    if (sim.ball.atRest && state.hint) state.hint = '';
  }

  return { state, update, ballScreen, maxDragPx, ballPickRadius };
}
