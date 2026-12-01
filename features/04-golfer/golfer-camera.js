// Third-person camera and mouse look (feature 04).
//   createMouseLook(canvas): the mouse always looks around, no button held (pointer lock). Click the game to
//     capture the mouse; Esc frees the cursor. If the browser refuses pointer lock, the same look works
//     from plain mouse moves until Esc ("soft lock").
//   createGolferCamera(camera, heightAt): three modes, blended smoothly
//     follow   behind the golfer at (yaw, pitch); pulled in so it never goes inside a hill
//     address  behind the ball, looking down the aim line
//     flyover  high over the whole hole
//     ball     after a shot: chases the ball along the shot direction (owner decision, 2026-11-30)
import * as THREE from 'three';

export const CAMERA_TUNING = {
  lookSens: 0.0032,  // rad per pixel
  dist: 4.0,         // m behind the golfer (closer, owner 2026-11-30; the wheel zooms 2.5-14 m and is remembered)
  headY: 1.55,       // looks at this height above the feet when the island doesn't set rig.headY from the character's height
  headOfHeight: 0.92, // islands aim at the character's height x this (owner 2026-12-01: the camera sat too high)
  shoulder: 0.45, shoulderFrom: 5, // zoomed in closer than shoulderFrom m, the camera slides right up to this far (over the right shoulder)
  minPitch: -0.35, maxPitch: 1.2,
  clearance: 0.45,   // m the camera keeps above the ground along its line of sight
  follow: 12,        // 1/s target follow
  blend: 6,          // 1/s blend between modes
  ballBack: 6.5, ballUp: 3.0, ballAhead: 3, // shot camera: behind and above the ball, looking a little ahead of it
  addressBack: 3.6, addressUp: 1.9, addressSide: 0.75, addressAhead: 7, // behind the ball, a little to the right (the golfer stands on the left)
};

export function createMouseLook(canvas) {
  const st = { locked: false, soft: false, dx: 0, dy: 0, buttons: 0, lastX: null, lastY: null, listeners: {} };
  const emit = (t, e) => (st.listeners[t] || []).forEach((f) => f(e));
  const active = () => st.locked || st.soft;
  canvas.addEventListener('click', () => {
    if (active()) return;
    st.soft = false;
    try {
      const r = canvas.requestPointerLock?.();
      if (r && r.catch) r.catch(() => { st.soft = true; emit('change'); });
      else if (!canvas.requestPointerLock) st.soft = true;
    } catch { st.soft = true; }
    // headless or embedded browsers may never answer: fall back after a moment
    setTimeout(() => { if (!st.locked && !st.soft && st.pending) { st.soft = true; st.pending = false; emit('change'); } }, 300);
    st.pending = true;
    st.justCaptured = true;
    setTimeout(() => { st.justCaptured = false; }, 0);
    emit('change');
  });
  document.addEventListener('pointerlockchange', () => {
    const was = active();
    st.locked = document.pointerLockElement === canvas;
    st.pending = false;
    if (st.locked) st.soft = false;
    if (was && !active()) emit('release');
    emit('change');
  });
  document.addEventListener('pointerlockerror', () => { st.pending = false; st.soft = true; emit('change'); });
  window.addEventListener('mousemove', (e) => {
    let dx, dy;
    if (st.locked) { dx = e.movementX || 0; dy = e.movementY || 0; }
    else { dx = st.lastX === null ? 0 : e.clientX - st.lastX; dy = st.lastY === null ? 0 : e.clientY - st.lastY; }
    st.lastX = e.clientX; st.lastY = e.clientY;
    if (!active()) return;
    st.dx += dx; st.dy += dy;
  });
  canvas.addEventListener('mousedown', (e) => {
    if (!active() || st.justCaptured) return;
    st.buttons = e.buttons;
    emit('down', e);
  });
  window.addEventListener('mouseup', (e) => { st.buttons = e.buttons; if (active()) emit('up', e); });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && st.soft) { st.soft = false; emit('release'); emit('change'); }
  });
  canvas.style.cursor = 'default';
  return {
    st,
    get active() { return active(); },
    get locked() { return st.locked; },
    take() { const d = { x: st.dx, y: st.dy }; st.dx = 0; st.dy = 0; return d; },
    free() { if (st.locked) document.exitPointerLock(); if (st.soft) { st.soft = false; emit('release'); emit('change'); } },
    on(t, fn) { (st.listeners[t] ||= []).push(fn); },
  };
}

export function createGolferCamera(camera, heightAt, opts = {}) {
  const T = { ...CAMERA_TUNING, ...(opts.tuning || {}) };
  try { const z = Number(localStorage.getItem('golf.camDist')); if (z >= 2.5 && z <= 14) T.dist = z; } catch {} // the player's zoom
  const rig = {
    yaw: opts.yaw ?? 0, pitch: 0.2, mode: 'follow', headY: null,
    target: new THREE.Vector3(), dist: T.dist, tuning: T,
    flyover: opts.flyover || null, // { center: Vector3, height, back }
  };
  const pos = new THREE.Vector3(), look = new THREE.Vector3();
  const wantPos = new THREE.Vector3(), wantLook = new THREE.Vector3();
  const tmp = new THREE.Vector3();
  let first = true, transT = 0, lastMode = rig.mode;
  const off = new THREE.Vector3(), offLook = new THREE.Vector3(); // ball mode: camera kept relative to the moving ball

  rig.look = (dx, dy) => {
    rig.yaw -= dx * T.lookSens;
    rig.pitch = Math.min(T.maxPitch, Math.max(T.minPitch, rig.pitch + dy * T.lookSens));
  };

  // longest distance (up to `want`) from `from` along `dir` that keeps clear of the ground
  function clearDist(from, dir, want) {
    const n = 24;
    for (let i = 1; i <= n; i++) {
      const d = (want * i) / n;
      const x = from.x + dir.x * d, y = from.y + dir.y * d, z = from.z + dir.z * d;
      const h = heightAt(x, z);
      if (h !== null && y < h + T.clearance) return Math.max(0.6, (want * (i - 1)) / n);
    }
    return want;
  }

  // golferPos: feet (render position); ball: {x,y,z}; aimYaw while addressing; liveBall: the moving ball (ball mode)
  rig.update = (dt, golferPos, ball, aimYaw, liveBall) => {
    if (rig.mode === 'ball' && liveBall) {
      const fx = -Math.sin(rig.shotYaw ?? aimYaw), fz = -Math.cos(rig.shotYaw ?? aimYaw);
      wantLook.set(liveBall.x + fx * T.ballAhead, liveBall.y + 0.3, liveBall.z + fz * T.ballAhead);
      const from = tmp.set(liveBall.x, liveBall.y + 0.5, liveBall.z);
      const dir = new THREE.Vector3(-fx * T.ballBack, T.ballUp - 0.5, -fz * T.ballBack);
      const len = dir.length(); dir.divideScalar(len);
      wantPos.copy(from).addScaledVector(dir, clearDist(from, dir, len));
    } else if (rig.mode === 'flyover' && rig.flyover) {
      const f = rig.flyover;
      wantLook.copy(f.center);
      const fy = f.yaw ?? 0;
      wantPos.set(f.center.x + Math.sin(fy) * f.back, f.center.y + f.height, f.center.z + Math.cos(fy) * f.back);
    } else if (rig.mode === 'address' && ball) {
      const ax = -Math.sin(aimYaw), az = -Math.cos(aimYaw);
      wantLook.set(ball.x + ax * T.addressAhead - az * 0.3, ball.y + 0.2, ball.z + az * T.addressAhead + ax * 0.3);
      const rx = -az, rz = ax; // camera right
      const from = tmp.set(ball.x, ball.y + 0.6, ball.z);
      const dir = new THREE.Vector3(-ax * T.addressBack + rx * T.addressSide, T.addressUp - 0.6, -az * T.addressBack + rz * T.addressSide);
      const len = dir.length(); dir.divideScalar(len);
      const d = clearDist(from, dir, len);
      wantPos.copy(from).addScaledVector(dir, d);
    } else {
      // follow: behind the golfer's head at (yaw, pitch)
      const k = 1 - Math.exp(-T.follow * dt);
      const head = tmp.set(golferPos.x, golferPos.y + (rig.headY ?? T.headY), golferPos.z);
      if (first) rig.target.copy(head); else rig.target.lerp(head, k);
      const cp = Math.cos(rig.pitch);
      const dir = new THREE.Vector3(Math.sin(rig.yaw) * cp, Math.sin(rig.pitch), Math.cos(rig.yaw) * cp);
      const d = clearDist(rig.target, dir, T.dist);
      // pull in fast, ease back out slowly
      rig.dist = d < rig.dist ? d : rig.dist + (d - rig.dist) * (1 - Math.exp(-3 * dt));
      wantPos.copy(rig.target).addScaledVector(dir, rig.dist);
      wantLook.copy(rig.target);
      // over the right shoulder when zoomed in: slide camera and aim right together (golfer sits a little left)
      const side = T.shoulder * Math.min(1, Math.max(0, (T.shoulderFrom - rig.dist) / (T.shoulderFrom - 2.5)));
      if (side > 0) { const rx = Math.cos(rig.yaw), rz = -Math.sin(rig.yaw); wantPos.x += rx * side; wantPos.z += rz * side; wantLook.x += rx * side; wantLook.z += rz * side; }
    }
    const enteredBall = rig.mode === 'ball' && lastMode !== 'ball';
    if (rig.mode !== lastMode) { lastMode = rig.mode; transT = 0.9; }
    transT = Math.max(0, transT - dt);
    // a change of mode glides over, then tracking tightens SMOOTHLY (a sudden 6 -> 30 switch made the camera lurch)
    const fast = rig.mode === 'follow' || rig.mode === 'ball' ? 30 : T.blend;
    const rate = T.blend + (fast - T.blend) * (1 - transT / 0.9) ** 2;
    const b = 1 - Math.exp(-rate * dt);
    if (first) { pos.copy(wantPos); look.copy(wantLook); first = false; }
    else if (rig.mode === 'ball' && liveBall) {
      // blend the camera's OFFSET from the ball, not its world position, so a fast drive can't outrun it
      if (enteredBall) { off.copy(pos).sub(liveBall); offLook.copy(look).sub(liveBall); }
      off.lerp(tmp.copy(wantPos).sub(liveBall), b); offLook.lerp(tmp.copy(wantLook).sub(liveBall), b);
      pos.copy(liveBall).add(off); look.copy(liveBall).add(offLook);
    } else { pos.lerp(wantPos, b); look.lerp(wantLook, b); }
    // never inside a hill, whatever the blend did
    const gh = heightAt(pos.x, pos.z);
    if (gh !== null && pos.y < gh + T.clearance) pos.y = gh + T.clearance;
    camera.position.copy(pos);
    camera.lookAt(look);
  };
  rig.snap = () => { first = true; };
  return rig;
}
