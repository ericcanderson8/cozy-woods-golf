// Lobby mock-up stage (design round, art/look-dev/ui/lobby): a transparent three.js canvas over a still render of
// hole 1, with the REAL golfers (core/art/characters.js createCharacter -> G1..G4.glb, tinted by the player colour the
// same way the game does: the #FF00FE sentinel shades) standing in their idle pose on round pads.
// Used by A.html. Each option passes its own slot layout, camera and pad style.
//
//   const stage = await createStage({ canvas, slots: [{x,z,s}...], camera: {...}, pad: 'stump' | 'turf' });
//   stage.setPlayers([{ character, color, you, empty } | null, ...])   index = slot (0 = you, centre front)
//   stage.onFrame((anchors) => ...)   anchors[i] = { head:{x,y}, pad:{x,y}, scale, visible }  in CSS px, for DOM labels
import * as THREE from 'three';
import { createCharacter } from '/core/art/characters.js';

export async function createStage({ canvas, slots, camera: cam, pad = 'stump', teeMarkers = false }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(cam.fov || 30, 16 / 9, 0.1, 100);
  camera.position.set(...cam.pos); camera.lookAt(new THREE.Vector3(...cam.look));

  // warm late-afternoon light to sit on the Blender renders
  scene.add(new THREE.HemisphereLight(0xfff1dc, 0x5d7a3a, 1.35));
  const sun = new THREE.DirectionalLight(0xfff0d8, 2.1);
  sun.position.set(-4, 9, 6); sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, near: 1, far: 30 });
  sun.shadow.bias = -0.0005; sun.shadow.radius = 4;
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0xc9dcff, 0.5); fill.position.set(5, 3, 4); scene.add(fill);

  // shadow catcher on the "ground" of the render
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.ShadowMaterial({ opacity: 0.28 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);

  // ---- pads
  const ringsTex = (() => { // a log slice: growth rings, drawn once
    const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
    g.fillStyle = '#c9965e'; g.fillRect(0, 0, 256, 256);
    for (let r = 124; r > 4; r -= 7 + Math.random() * 6) { g.beginPath(); g.arc(128 + Math.random() * 3, 128 + Math.random() * 3, r, 0, 7); g.strokeStyle = `rgba(110,62,28,${0.25 + Math.random() * 0.25})`; g.lineWidth = 1.5 + Math.random() * 2; g.stroke(); }
    g.beginPath(); g.arc(128, 128, 124, 0, 7); g.strokeStyle = '#6b3f1d'; g.lineWidth = 8; g.stroke();
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const turfTex = (() => { // a mown tee box: stripes + a chalk edge
    const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
    for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#7fcf4e' : '#6cbd3f'; g.fillRect(i * 32, 0, 32, 256); }
    g.beginPath(); g.arc(128, 128, 120, 0, 7); g.strokeStyle = 'rgba(255,250,230,.9)'; g.lineWidth = 7; g.stroke();
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const glowTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
    const gr = g.createRadialGradient(64, 64, 20, 64, 64, 64); gr.addColorStop(0, 'rgba(255,236,170,.0)'); gr.addColorStop(0.55, 'rgba(255,226,140,.85)'); gr.addColorStop(1, 'rgba(255,210,120,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c);
  })();
  function makePad(isYou, s) {
    const grp = new THREE.Group();
    const r = 0.62, h = pad === 'turf' ? 0.07 : 0.16;
    const top = new THREE.MeshLambertMaterial({ map: pad === 'turf' ? turfTex : ringsTex });
    const side = new THREE.MeshLambertMaterial({ color: pad === 'turf' ? 0x5b3b22 : 0x6a4426 });
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.04, h, 40), [side, top, side]);
    m.position.y = h / 2; m.castShadow = false; m.receiveShadow = true; grp.add(m);
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(r * 3.0, r * 3.0), new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xffd88a }));
    glow.rotation.x = -Math.PI / 2; glow.position.y = h + 0.005; glow.visible = isYou; grp.add(glow);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r * 0.97, 0.025, 8, 64), new THREE.MeshBasicMaterial({ color: 0xfff0b8 }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = h + 0.01; ring.visible = isYou; grp.add(ring);
    grp.userData = { h, glow, ring, top, side };
    grp.scale.setScalar(s);
    return grp;
  }

  const S = slots.map((sl, i) => {
    const p = makePad(i === 0, sl.s || 1); p.position.set(sl.x, 0, sl.z); scene.add(p);
    return { ...sl, pad: p, golfer: null, key: '', holder: new THREE.Group() };
  });
  S.forEach((s) => { s.holder.position.set(s.x, s.pad.userData.h * (s.s || 1), s.z); s.holder.scale.setScalar(s.s || 1); s.holder.rotation.y = s.yaw || 0; scene.add(s.holder); });

  if (teeMarkers) { // two chunky log tee markers either side of your tee, as on the hole 1 tee
    for (const sx of [-1, 1]) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.11, 0.22, 9), [new THREE.MeshLambertMaterial({ color: 0xb87a45, flatShading: true }), new THREE.MeshLambertMaterial({ map: ringsTex }), new THREE.MeshLambertMaterial({ color: 0xb87a45 })]);
      m.position.set(slots[0].x + sx * 0.95, 0.11, slots[0].z + 0.3); m.castShadow = true; scene.add(m);
    }
  }
  // ---- players
  const G = { state: 'standing', speed: 0, grounded: true, facing: -Math.PI }; // facing -PI -> yaw 0 -> model nose (+z) at the camera
  const ZERO = new THREE.Vector3();
  async function place(slot, pl) {
    const key = pl && !pl.empty ? pl.character : '';
    slot.pad.visible = !!pl;
    slot.pad.userData.top.opacity = 1;
    if (pl && pl.empty) { slot.pad.userData.top.transparent = true; slot.pad.userData.top.opacity = 0.7; slot.pad.userData.side.transparent = true; slot.pad.userData.side.opacity = 0.7; }
    else { slot.pad.userData.top.transparent = false; slot.pad.userData.side.transparent = false; slot.pad.userData.side.opacity = 1; }
    if (slot.key !== key) {
      if (slot.golfer) { slot.holder.remove(slot.golfer.root); slot.golfer = null; }
      slot.key = key;
      if (key) {
        const g = await createCharacter(key, pl.color);
        if (slot.key !== key) return; // changed while loading
        g.setClub('putter');
        g.update(G, ZERO, 1, 'putter');
        slot.holder.add(g.root); slot.golfer = g;
      }
    }
    if (slot.golfer && pl) slot.golfer.setColor(pl.color);
  }
  async function setPlayers(list) {
    await Promise.all(S.map((s, i) => place(s, list[i] || null)));
  }

  // ---- loop + DOM anchors
  const v = new THREE.Vector3();
  let frameCbs = [], w = 0, h = 0, t0 = performance.now();
  function resize() {
    const r = canvas.getBoundingClientRect(); if (r.width === w && r.height === h) return;
    w = r.width; h = r.height; renderer.setSize(w, h, false); camera.aspect = w / h;
    // keep the 16:9 framing on other aspects: widen the vertical fov on tall screens
    const base = cam.fov || 30; camera.fov = camera.aspect < 16 / 9 ? THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(base / 2)) * (16 / 9) / camera.aspect)) : base;
    camera.updateProjectionMatrix();
  }
  const toScreen = (x, y, z) => { v.set(x, y, z).project(camera); return { x: (v.x * 0.5 + 0.5) * w, y: (-v.y * 0.5 + 0.5) * h }; };
  function frame() {
    resize();
    const t = (performance.now() - t0) / 1000;
    S.forEach((s, i) => { // a gentle idle: a slow breath and a little weight shift, phase-shifted per slot
      if (!s.golfer) return;
      s.golfer.root.position.y = Math.sin(t * 1.6 + i) * 0.006;
      s.golfer.root.rotation.z = Math.sin(t * 0.7 + i * 1.3) * 0.012;
      const glow = s.pad.userData.glow; if (glow.visible) glow.material.opacity = 0.75 + Math.sin(t * 2) * 0.2;
    });
    renderer.render(scene, camera);
    const anchors = S.map((s) => {
      const sc = s.s || 1, top = s.pad.userData.h * sc;
      return { head: toScreen(s.x, top + 1.86 * sc, s.z), pad: toScreen(s.x, top, s.z), front: toScreen(s.x, top, s.z + 0.62 * sc), visible: s.pad.visible, scale: sc, depth: s.z };
    });
    frameCbs.forEach((f) => f(anchors));
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  return { setPlayers, onFrame: (f) => frameCbs.push(f), scene, camera, slots: S, ready: () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))) };
}

// ---- shared mock data for the three states the owner asked to see
export const COLORS = ['#e6194b', '#3c78d8', '#f2c12e', '#8e44ad', '#f58231', '#16a085', '#ec6fb5', '#1d2329']; // server.js COLORS
export const CHARS = [['rambler', 'The Rambler'], ['puddle', 'Puddle'], ['pro', 'The Pro'], ['brock', 'Brock']]; // core/art/characters.js
export const PORTRAIT = (k) => `/features/07a-party-lobby/portraits/${k}.png`;

export function mockState(n) {
  const me = { id: 'me', name: 'Golfer-687', character: 'rambler', color: '#3c78d8', you: true, ready: false, ping: 24 };
  const others = [
    { id: 'p2', name: 'Mia', character: 'puddle', color: '#e6194b', ready: true, ping: 41, host: true },
    { id: 'p3', name: 'Sam', character: 'brock', color: '#f2c12e', ready: false, ping: 63 },
    { id: 'p4', name: 'Fairway_Fernando', character: 'pro', color: '#16a085', ready: true, ping: 112 },
    { id: 'p5', name: 'Juno', character: 'rambler', color: '#f58231', ready: true, ping: 35 },
    { id: 'p6', name: 'Theo', character: 'pro', color: '#8e44ad', ready: false, ping: 88 },
    { id: 'p7', name: 'Pip', character: 'puddle', color: '#ec6fb5', ready: true, ping: 19 },
    { id: 'p8', name: 'Ozzie', character: 'brock', color: '#1d2329', ready: true, ping: 152 },
  ];
  const parties = [
    { id: 'a', name: "Mia's party", host: 'Mia', players: 2, max: 8, state: 'lobby' },
    { id: 'b', name: 'Sunday Swingers', host: 'Theo', players: 5, max: 8, state: 'lobby' },
    { id: 'c', name: 'Back nine', host: 'Juno', players: 8, max: 8, state: 'lobby' },
    { id: 'd', name: 'Bogey Club', host: 'Pip', players: 3, max: 8, state: 'playing' },
  ];
  if (n === 1) return { me, party: null, parties, connected: true, rtt: 24, note: null, err: 'Could not join Back nine (full).' };
  if (n === 2) {
    // I am the host of a party of 3
    me.host = true; me.ready = false;
    const members = [me, { ...others[0], host: false }, others[1]];
    return { me, party: { name: "Golfer-687's party", hostId: 'me', max: 8, members }, parties, connected: true, rtt: 24, note: 'Sam joined the party.', err: null };
  }
  // full party of 8, Mia hosts; I am ready
  me.ready = true;
  const members = [me, ...others];
  return { me, party: { name: "Mia's party", hostId: 'p2', max: 8, members }, parties, connected: true, rtt: 24, note: null, err: null };
}

// Places the DOM name tags / "+" markers on the anchors every frame. Front-row tags sit just above the heads; a
// back-row tag that would collide with a front-row one is lifted above it (Fortnite-like stacked tags), and an
// empty-slot marker that falls under a panel (e.g. the open party board) is hidden.
const hit = (a, b, pad = 4) => a.left < b.right + pad && a.right > b.left - pad && a.top < b.bottom + pad && a.bottom > b.top - pad;
export function placeLabels(root, A, { avoid = '', plusLift = 0.5, gap = 10 } = {}) {
  const panels = avoid ? [...root.querySelectorAll(avoid)].map((p) => p.getBoundingClientRect()) : [];
  const fronts = [], backs = [];
  root.querySelectorAll('[data-slot]').forEach((el) => {
    const i = +el.dataset.slot, a = A[i]; if (!a) return;
    if (el.classList.contains('plus')) {
      const x = a.pad.x, y = a.pad.y - (a.pad.y - a.head.y) * plusLift;
      el.style.left = x + 'px'; el.style.top = y + 'px';
      const w = el.offsetWidth, h = el.offsetHeight, r = { left: x - w / 2, right: x + w / 2, top: y - h / 2, bottom: y + h / 2 };
      el.style.visibility = panels.some((p) => hit(r, p, 0)) ? 'hidden' : '';
      return;
    }
    (i >= 4 ? backs : fronts).push({ el, a });
  });
  const rects = [];
  const nudge = (x, y, w, h) => { // slide a tag sideways out from under a panel
    for (const p of panels) {
      const r = { left: x - w / 2, right: x + w / 2, top: y - h, bottom: y };
      if (hit(r, p, 6)) x = x > (p.left + p.right) / 2 ? p.right + 8 + w / 2 : p.left - 8 - w / 2;
    }
    return x;
  };
  const lift = (x, y, w, h) => { // lift above any tag already placed
    for (let k = 0; k < 4; k++) {
      const r = { left: x - w / 2, right: x + w / 2, top: y - h, bottom: y };
      const c = rects.find((q) => hit(r, q)); if (!c) break;
      y = c.top - 4;
    }
    return y;
  };
  for (const { el, a } of fronts) {
    const w = el.offsetWidth, h = el.offsetHeight;
    let y = a.head.y - gap, x = nudge(a.head.x, y, w, h);
    y = lift(x, y, w, h);
    el.style.left = x + 'px'; el.style.top = y + 'px';
    rects.push({ left: x - w / 2, right: x + w / 2, top: y - h, bottom: y });
  }
  for (const { el, a } of backs) {
    const w = el.offsetWidth, h = el.offsetHeight, x = nudge(a.head.x, a.head.y, w, h);
    const y = lift(x, a.head.y - gap * 0.6, w, h);
    el.style.left = x + 'px'; el.style.top = y + 'px';
    rects.push({ left: x - w / 2, right: x + w / 2, top: y - h, bottom: y });
  }
}
