// Feature 05b: the golfer (04) plays with clubs (05). Browser-only glue for ?island=golfer:
// club cards with the "suggested" tag, 1/2/3 to switch (the wheel zooms the camera, owner 2026-11-30), the air-shot preview
// (flight arc, landing ring, post, label and a side view) while pulling back, and a trail behind long shots.
// The shot itself is clubs.shoot() at the swing's impact; the game rules stay in shared code (02, 03, 05).
//
//   const gc = createGolferClubs(app, { canSwitch, onSwitch, zoom })
//     canSwitch()      -> false while the club can't change (mid-swing)
//     onSwitch(club, reason)  called after the club changed (the island cancels a pull in progress)
//     zoom(deltaY)     mouse wheel / trackpad scroll
//     avoid()          (feature 11) -> a screen rectangle {left,top,right,bottom} (canvas px) the landing sign must not
//                      cover (the swing trace card), or null; the sign is moved out of it, never hidden
//   gc.setHole(flow, hole)   a new hole (or the first): fresh clubs on that flow, fresh preview sim
//   gc.stepUp()              stepping up to the ball: pre-select the club that fits; returns its id
//   gc.shoot(dir, power, curve?)  the impact: hit with the current club (false if the ball is moving); curve = feature 11's hook/slice
//   gc.step()                one fixed step of the ball (clubs.step: the sim applies the landing rule itself)
//   gc.update(aim)           every frame; aim = { pulling, power, aimYaw, ball: {x,y,z} } or null
//   gc.trail(pos, moving)    every frame with the ball's render position
//   gc.clubs, gc.suggested, gc.preview()
import * as THREE from 'three';
import { createTerrainSim } from '../02-terrain-and-surfaces/terrain-physics.js';
import { SURFACE_COLORS } from '../02-terrain-and-surfaces/terrain-view.js';
import { screenLabel } from '../03-hole-flow/hole-view.js';
import { GREY } from '../01-ball-and-putt/view.js';
import { createClubs, predictShot, speedShare } from '../05-clubs/clubs.js';
import { useTrail } from '../../core/ui/trail.js';

export const LONG_HOLE_URL = '/features/05b-golfer-with-clubs/long-hole.json';

// feature A2: the club sign from the D1 "trail signs" look (core/ui/trail.js): a plank with the club's name and its
// 1/2/3 keys (each key is one .gc-club; the lit key is the club in hand, a little leaf marks the suggested one),
// and the side view framed in wood
const CSS = `
  .gc-clubs .keys { position:absolute; left:calc(26 * var(--tu)); bottom:calc(18 * var(--tu)); display:flex; gap:calc(8 * var(--tu)); }
  .gc-club { width:calc(36 * var(--tu)); height:calc(36 * var(--tu)); border-radius:calc(7 * var(--tu)); background:rgba(0,0,0,.4); box-shadow:inset 0 calc(2 * var(--tu)) calc(3 * var(--tu)) rgba(0,0,0,.6);
    text-align:center; line-height:calc(36 * var(--tu)); font-size:calc(18 * var(--tu)); color:rgba(246,234,208,.55); text-shadow:none; position:relative; transition:transform .12s; }
  .gc-club .n, .gc-club .d { display:none; }
  .gc-club.on { background:var(--tr-cream); color:var(--tr-ink); box-shadow:0 calc(2 * var(--tu)) 0 #8a7650; }
  /* the suggested club is the one lit when you step up; the sign itself shows only CLUB, the name and the keys (owner) */
  .gc-club .sug { display:none; }
  .gc-side { position:absolute; right:2.4em; bottom:13em; border-radius:.7em; padding:.6em; transition:opacity .1s;
    background:var(--tr-wood-bg); box-shadow:var(--tr-bevel), var(--tr-lift); }
  .gc-side canvas { display:block; width:min(320px, 24em); height:auto; aspect-ratio:640/260; border-radius:.35em; box-shadow:inset 0 0 0 2px rgba(0,0,0,.5); }
`;
const hex = (n) => '#' + n.toString(16).padStart(6, '0');

export function createGolferClubs(app, opts = {}) {
  const canSwitch = opts.canSwitch || (() => true);
  let flow = null, hole = null, clubs = null, previewSim = null, suggested = null;

  // ---- HUD: the three clubs
  const style = document.createElement('style'); style.textContent = CSS; document.head.appendChild(style);
  const bar = document.createElement('div'); bar.className = 'gc-clubs'; bar.id = 'gc-clubs';
  const side = document.createElement('div'); side.className = 'gc-side'; side.id = 'gc-side'; side.style.opacity = '0';
  side.innerHTML = '<canvas width="640" height="260"></canvas>';
  const sideCv = side.firstChild, sg = sideCv.getContext('2d');
  function mountHud() {
    app.hud.appendChild(bar); app.hud.appendChild(side);
    useTrail(app.hud);
    bar.className = 'gc-clubs tr-plank tr-club';
    bar.innerHTML = `<div class="label tr-small">Club</div><div class="name" id="gc-name"></div><div class="keys">${clubs.list.map((c) => `
      <div class="gc-club" id="gc-club-${c.id}" data-club="${c.id}" title="${c.name}: ${c.use}"><span class="sug" title="suggested"></span><span class="k">${c.key}</span>
        <div class="n">${c.name}</div><div class="d">${c.use}</div></div>`).join('')}</div>`;
    drawClubs();
  }
  function drawClubs() {
    if (!clubs) return;
    for (const c of clubs.list) {
      const el = document.getElementById(`gc-club-${c.id}`);
      if (!el) continue;
      el.classList.toggle('on', c === clubs.current);
      el.classList.toggle('sugg', c.id === suggested);
    }
    const nm = document.getElementById('gc-name'); if (nm && nm.textContent !== clubs.current.name) nm.textContent = clubs.current.name;
  }

  const RING_TILT = 25 * Math.PI / 180;
  function tiltCap(n, max) {
    const len = Math.hypot(n.x, n.y, n.z) || 1, ny = n.y / len, ang = Math.acos(Math.min(1, Math.max(-1, ny)));
    if (ang <= max) return { x: n.x / len, y: ny, z: n.z / len };
    const h = Math.hypot(n.x, n.z) || 1, s = Math.sin(max);
    return { x: (n.x / h) * s, y: Math.cos(max), z: (n.z / h) * s };
  }
  // ---- 3D preview: flight arc, landing ring + post + label (yellow = interactive), like feature 05
  const ARC_N = 400;
  const arcGeo = new THREE.BufferGeometry();
  arcGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ARC_N * 3), 3));
  const arc = new THREE.Line(arcGeo, new THREE.LineDashedMaterial({ color: GREY.yellow, dashSize: 0.9, gapSize: 0.6, depthTest: false, transparent: true, opacity: 0.9 }));
  arc.renderOrder = 8; arc.frustumCulled = false; arc.visible = false;
  const landing = new THREE.Group();
  // owner 2026-12-01: the ring was drawn over everything, so on the rock bank it sat in front of the grass that is in
  // front of it. Now each piece is drawn twice: SOLID with depth (terrain, grass and rock in front hide it) and a faint
  // GHOST without depth, so a landing spot behind a hill is still easy to find (backlog #28).
  const OFFSET = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 };
  const mk = (geo, color, opacity, solid) => new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, depthTest: solid, ...(solid ? OFFSET : {}) }));
  const fillGeo = new THREE.CircleGeometry(1, 40), ringGeo = new THREE.RingGeometry(0.9, 1, 48), dotGeo = new THREE.CircleGeometry(0.12, 16);
  const landFill = mk(fillGeo, GREY.yellow, 0.28, true), landRing = mk(ringGeo, GREY.yellow, 0.95, true), landDot = mk(dotGeo, 0x1d2329, 1, true);
  const ghostFill = mk(fillGeo, GREY.yellow, 0.07, false), ghostRing = mk(ringGeo, GREY.yellow, 0.3, false);
  for (const m of [ghostFill, ghostRing]) { m.renderOrder = 8; landing.add(m); }
  for (const m of [landFill, landRing, landDot]) { m.renderOrder = 9; landing.add(m); }
  const postGeo = new THREE.CylinderGeometry(0.12, 0.12, 3, 8);
  const landPost = new THREE.Mesh(postGeo, new THREE.MeshBasicMaterial({ color: GREY.yellow, transparent: true, opacity: 0.85, depthTest: true }));
  const ghostPost = new THREE.Mesh(postGeo, new THREE.MeshBasicMaterial({ color: GREY.yellow, transparent: true, opacity: 0.25, depthTest: false, depthWrite: false }));
  ghostPost.renderOrder = 8; landPost.add(ghostPost);
  landPost.renderOrder = 9; landPost.frustumCulled = false;
  const landLabel = screenLabel('', 22);
  landing.visible = false; landPost.visible = false; landLabel.visible = false;
  app.scene.add(arc, landing, landPost, landLabel);
  let preview = null, pvKey = '', pvFrom = null, pvDir = null;

  function hidePreview() {
    arc.visible = false; landing.visible = false; landPost.visible = false; landLabel.visible = false;
    preview = null; pvKey = ''; side.style.opacity = '0'; signBase = null;
  }
  function updatePreview(aim) {
    const c = clubs.current;
    if (!aim || !aim.pulling || aim.power <= 0 || !c.air || !flow.ball.atRest || flow.status !== 'playing') { hidePreview(); return; }
    const dir = { x: -Math.sin(aim.aimYaw), z: -Math.cos(aim.aimYaw) };
    const key = `${c.id}|${aim.power.toFixed(3)}|${aim.aimYaw.toFixed(4)}`;
    if (key !== pvKey) {
      pvKey = key;
      const p = flow.ball.position;
      pvFrom = { x: p.x, y: p.y, z: p.z }; pvDir = dir;
      preview = predictShot(previewSim, [p.x, p.y, p.z], dir, aim.power, c, { stopAtLanding: true });
      if (preview) {
        const a = arcGeo.attributes.position.array, n = Math.min(ARC_N, preview.path.length / 3);
        for (let i = 0; i < n * 3; i++) a[i] = preview.path[i];
        arcGeo.setDrawRange(0, n);
        arcGeo.attributes.position.needsUpdate = true;
        arc.computeLineDistances();
        const L = preview.landing;
        if (L) {
          signBase = { x: L.x, z: L.z };
          const carry = Math.hypot(L.x - p.x, L.z - p.z);
          const rad = Math.max(1.2, carry * 0.05); // the landing AREA: about 5% of the carry (as in 05)
          landFill.scale.setScalar(rad); landRing.scale.setScalar(rad); ghostFill.scale.setScalar(rad); ghostRing.scale.setScalar(rad);
          const n0 = flow.sim.heightfield.normalAt(L.x, L.z) || { x: 0, y: 1, z: 0 };
          // tilt with the ground, but at most RING_TILT: on a rock face it used to stand upright like a sign on the
          // wall (owner 2026-12-01); now it lies nearly flat and the rock hides the part that is inside it
          const n2 = tiltCap(n0, RING_TILT);
          landing.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(n2.x, n2.y, n2.z));
          const gh = flow.sim.heightAt(L.x, L.z);
          // lifted out of the surface along its normal (straight up left half the ring inside a steep rock face)
          landing.position.set(L.x + n2.x * 0.06, (gh ?? L.y) + n2.y * 0.06, L.z + n2.z * 0.06);
          preview.carry = carry; preview.radius = rad;
          landPost.position.set(L.x, (gh ?? L.y) + 1.5, L.z);
          landLabel.position.set(L.x, (gh ?? L.y) + 3.6, L.z);
          signBase.y = (gh ?? L.y) + 3.6;
          const bad = L.surface === 'water' || L.surface === 'chasm' || L.surface === 'offIsland';
          landLabel.setText(bad ? `${Math.round(carry)} m: ${L.surface === 'offIsland' ? 'out!' : L.surface + '!'}` : `lands ${Math.round(carry)} m`);
        }
      }
      drawSide();
    }
    arc.visible = !!preview;
    landing.visible = landPost.visible = landLabel.visible = !!(preview && preview.landing);
    if (landLabel.visible && signBase) placeSign();
  }

  // feature 11 (owner fix): the landing sign never covers the swing trace card. Project the sign, and if its
  // rectangle overlaps the card's, slide it the shortest way out (staying on screen) at the same depth.
  let signBase = null, signMoved = false;
  const pv3 = new THREE.Vector3();
  function signRect() {
    const cam = app.camera, W = app.canvas.clientWidth, H = app.canvas.clientHeight;
    pv3.copy(landLabel.position).project(cam);
    const sh = landLabel.scale.y * cam.projectionMatrix.elements[5] * H / 2; // sizeAttenuation off: view units at 1 m
    const cx = (pv3.x + 1) / 2 * W, cy = (1 - pv3.y) / 2 * H, hw = sh * 2 * 0.9, hh = sh * 0.45; // the plank inside the sprite
    return { cx, cy, hw, hh, z: pv3.z, W, H };
  }
  function placeSign() {
    landLabel.position.set(signBase.x, signBase.y, signBase.z);
    signMoved = false;
    const box = opts.avoid?.();
    if (!box) return;
    app.camera.updateMatrixWorld();
    const r = signRect();
    if (r.z > 1 || r.z < -1) return;
    // keep it on screen (a long drive's sign can sit above the top edge), then out of the trace card
    let cx = Math.min(Math.max(r.cx, r.hw + 4), r.W - r.hw - 4), cy = Math.min(Math.max(r.cy, r.hh + 4), r.H - r.hh - 4);
    const m = 10, L = box.left - m, R = box.right + m, T = box.top - m, B = box.bottom + m;
    if (!(cx + r.hw <= L || cx - r.hw >= R || cy + r.hh <= T || cy - r.hh >= B)) {
      const outs = [{ cx: R + r.hw, cy }, { cx: L - r.hw, cy }, { cx, cy: T - r.hh }, { cx, cy: B + r.hh }]
        .filter((o) => o.cx - r.hw >= 0 && o.cx + r.hw <= r.W && o.cy - r.hh >= 0 && o.cy + r.hh <= r.H);
      outs.sort((a, b) => Math.hypot(a.cx - cx, a.cy - cy) - Math.hypot(b.cx - cx, b.cy - cy));
      if (outs.length) ({ cx, cy } = outs[0]);
    }
    if (Math.abs(cx - r.cx) < 0.5 && Math.abs(cy - r.cy) < 0.5) return;
    pv3.set(cx / r.W * 2 - 1, 1 - cy / r.H * 2, r.z).unproject(app.camera);
    landLabel.position.copy(pv3);
    signMoved = true;
  }
  function signScreen() {
    if (!landLabel.visible) return null;
    app.camera.updateMatrixWorld();
    const r = signRect();
    return { left: r.cx - r.hw, right: r.cx + r.hw, top: r.cy - r.hh, bottom: r.cy + r.hh, moved: signMoved, text: landLabel.text };
  }

  // side view along the aim line: ground (surface colours), the flight, the landing (always visible, even
  // when the 3D ring is hidden behind a plateau edge)
  function drawSide() {
    if (!preview || !preview.landing) { side.style.opacity = '0'; return; }
    side.style.opacity = '1';
    const sim = flow.sim, W = sideCv.width, H = sideCv.height, pad = 16;
    const p = pvFrom, d = pvDir;
    const along = (x, z) => (x - p.x) * d.x + (z - p.z) * d.z;
    const span = Math.max(30, preview.carry * 1.18);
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
    const sx = (W - pad * 2) / span, sy = Math.min(sx * 4, (H - pad * 2) / (ymax - ymin));
    const X = (t) => pad + t * sx, Y = (y) => H - pad - (y - ymin) * sy;
    sg.clearRect(0, 0, W, H);
    for (let k = 0; k < N; k++) {
      const [t0, h0, s0] = ground[k], [t1, h1] = ground[k + 1];
      if (h0 === null || h1 === null) continue;
      sg.fillStyle = hex(SURFACE_COLORS[s0] ?? 0x9a9fa5);
      sg.beginPath(); sg.moveTo(X(t0), Y(h0)); sg.lineTo(X(t1), Y(h1)); sg.lineTo(X(t1), H); sg.lineTo(X(t0), H); sg.closePath(); sg.fill();
    }
    const cup = flow.cup, ct = along(cup.x, cup.z), off = Math.abs((cup.x - p.x) * d.z - (cup.z - p.z) * d.x);
    if (ct > 0 && ct < span && off < 6) {
      sg.strokeStyle = '#fff'; sg.lineWidth = 3;
      sg.beginPath(); sg.moveTo(X(ct), Y(cup.y)); sg.lineTo(X(ct), Y(cup.y) - 34); sg.stroke();
      sg.fillStyle = '#fff'; sg.beginPath(); sg.moveTo(X(ct), Y(cup.y) - 34); sg.lineTo(X(ct) + 20, Y(cup.y) - 27); sg.lineTo(X(ct), Y(cup.y) - 20); sg.fill();
    }
    sg.strokeStyle = '#ffd21f'; sg.lineWidth = 4; sg.setLineDash([12, 8]);
    sg.beginPath();
    for (let i = 0; i < preview.path.length; i += 3) {
      const t = along(preview.path[i], preview.path[i + 2]), y = preview.path[i + 1];
      if (i === 0) sg.moveTo(X(t), Y(y)); else sg.lineTo(X(t), Y(y));
    }
    sg.stroke(); sg.setLineDash([]);
    sg.fillStyle = '#fff'; sg.beginPath(); sg.arc(X(0), Y(p.y), 6, 0, Math.PI * 2); sg.fill();
    const L = preview.landing, lt = along(L.x, L.z), r = preview.radius || 1.2;
    sg.fillStyle = 'rgba(255,210,31,0.45)'; sg.fillRect(X(lt - r), Y(L.y) - 6, Math.max(6, r * 2 * sx), 12);
    sg.strokeStyle = '#ffd21f'; sg.lineWidth = 3; sg.strokeRect(X(lt - r), Y(L.y) - 6, Math.max(6, r * 2 * sx), 12);
    sg.fillStyle = '#fff'; sg.font = 'bold 24px system-ui, sans-serif'; sg.textAlign = lt / span > 0.75 ? 'right' : 'left';
    const bad = L.surface === 'water' || L.surface === 'chasm' || L.surface === 'offIsland';
    sg.fillText(`${bad ? (L.surface === 'offIsland' ? 'out! ' : L.surface + '! ') : ''}lands ${Math.round(preview.carry)} m${bad ? '' : ' on ' + L.surface}`, X(lt) + (sg.textAlign === 'right' ? -8 : 8), 28);
  }

  // ---- ball trail (long shots must be findable, DESIGN "Scale")
  const TRAIL_N = 240;
  const trailGeo = new THREE.BufferGeometry();
  trailGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL_N * 3), 3));
  const trailLine = new THREE.Line(trailGeo, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85 }));
  trailLine.frustumCulled = false;
  app.scene.add(trailLine);
  let trailCount = 0, wasMoving = false;
  function trailReset() { trailCount = 0; trailGeo.setDrawRange(0, 0); }
  function trail(p, moving) {
    if (moving && !wasMoving) trailReset();
    wasMoving = moving;
    if (!moving) return;
    const a = trailGeo.attributes.position.array;
    if (trailCount >= TRAIL_N) { a.copyWithin(0, 3); trailCount = TRAIL_N - 1; }
    a[trailCount * 3] = p.x; a[trailCount * 3 + 1] = p.y; a[trailCount * 3 + 2] = p.z;
    trailCount++;
    trailGeo.setDrawRange(0, trailCount);
    trailGeo.attributes.position.needsUpdate = true;
  }

  // ---- switching: 1/2/3 (decision 5, revised 2026-11-30: the wheel now zooms the camera instead of switching clubs)
  function switched(reason) { drawClubs(); hidePreview(); opts.onSwitch?.(clubs.current, reason); }
  window.addEventListener('keydown', (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || !clubs) return;
    if (e.key === '1' || e.key === '2' || e.key === '3') {
      if (!canSwitch()) return;
      if (clubs.current.key !== Number(e.key)) { clubs.select(Number(e.key), 'key'); switched('key'); }
    }
  });
  // the wheel / trackpad zooms (deltaX too: macOS turns Shift+wheel into a sideways scroll)
  window.addEventListener('wheel', (e) => {
    if (!clubs) return;
    e.preventDefault();
    opts.zoom?.(e.deltaY || e.deltaX);
  }, { passive: false });

  const api = {
    setHole(f, h) {
      flow = f; hole = h;
      const keep = clubs ? clubs.current.id : 'putter';
      clubs = createClubs(flow, { club: keep });
      previewSim = createTerrainSim({ ...hole.terrain, start: flow.start });
      suggested = null;
      hidePreview(); trailReset(); wasMoving = false;
      if (!bar.parentNode) mountHud(); else drawClubs();
    },
    // stepping up to the ball (decision 5): pre-select the club that fits the distance, the lie and the rise
    stepUp() {
      const p = flow.ball.position;
      suggested = clubs.autoSelect(flow.distanceToCup(), flow.sim.surface, flow.cup.y - p.y);
      drawClubs(); hidePreview();
      return suggested;
    },
    shoot(dir, power, curve = 0) { return flow.status === 'playing' && clubs.shoot(dir, power, undefined, curve); },
    step() { clubs.step(); },
    update(aim) { updatePreview(aim); trailLine.visible = !aim; }, // the last shot's trail hides while you address
    trail,
    // what this pull would give, for the power bar
    estimate(power, kept) {
      const c = clubs.current;
      if (preview && preview.carry) return `lands ~${Math.round(preview.carry)} m`;
      return `~${Math.round(c.maxDistance * (c.air ? speedShare(c, power * kept) ** 2 : power * kept))} m`;
    },
    get clubs() { return clubs; },
    get current() { return clubs ? clubs.current : null; },
    get suggested() { return suggested; },
    get landing() { return clubs ? clubs.landing : null; },
    get inFlight() { return clubs ? clubs.inFlight : false; },
    signScreen, // feature 11: the landing sign's screen rectangle (and whether it was moved off the trace card)
    preview: () => (preview ? { landing: preview.landing, carry: preview.carry, radius: preview.radius, visible: landing.visible, arc: arc.visible, path: preview.path.length / 3, ringTiltDeg: Math.acos(Math.min(1, new THREE.Vector3(0, 0, 1).applyQuaternion(landing.quaternion).y)) * 180 / Math.PI, ringDepth: { solid: [landFill, landRing, landDot, landPost].map((m) => m.material.depthTest), ghost: [ghostFill, ghostRing, ghostPost].map((m) => [m.material.depthTest, m.material.opacity]) } } : null),
  };
  return api;
}
