// Feature A3: the lobby stage (owner-approved mock-up A "Clubhouse lawn", art/look-dev/ui/lobby/A.html + lobby-stage.js).
// A transparent three.js canvas over a still render of hole 1 (lobby-bg.jpg, with the mock-up's warm vignette), with
// the REAL golfers (core/art/characters.js createCharacter, tinted by the player colour) idling on log-slice pads.
//
//   const stage = createStage({ THREE, art })      art=false (?art=0): plain coloured capsules instead of the models
//   stage.setPlayers(seats)                        seats[i] = { character, color, you } | { empty: true } | null; i = slot
//   stage.onFrame((anchors) => ...)                anchors[i] = { head, pad, visible, scale } in CSS px, for DOM labels
//   stage.dispose()                                stops the loop and frees the WebGL context, models and textures
//   seatList(state)                                which member stands on which slot (you always centre front)
//   placeLabels(root, anchors, opts)               puts the name tags / "+" markers on the anchors (no overlaps)
import * as THREE from 'three';

// slots: 0 = you (centre front), 1-3 the rest of the front row (one left, two right), 4-7 the smaller back row
export const SLOTS = [
  { x: 0, z: 1.2 }, { x: -1.7, z: -0.6 }, { x: 1.7, z: -0.6 }, { x: 3.2, z: -1.6 },
  { x: -2.3, z: -3.6, s: 0.92 }, { x: -0.75, z: -4.0, s: 0.92 }, { x: 0.8, z: -4.0, s: 0.92 }, { x: 2.35, z: -3.6, s: 0.92 },
];
// top of the tallest golfer (the hat), in model units over the pad: where the name tags start
const HEAD_Y = 1.66;
const CAM = { pos: [0.2, 2.1, 9.6], look: [0.35, 0.72, -1], fov: 30 };
export const BG_URL = new URL('./lobby-bg.jpg', import.meta.url).href;

const BG_CSS = `
#a3-bg { position: fixed; inset: 0; background: #2b3a1e url("${BG_URL}") center 30% / cover no-repeat; }
#a3-bg::after { content: ""; position: absolute; inset: 0; background:
  radial-gradient(ellipse 60% 55% at 50% 62%, rgba(255,230,170,.10), transparent 70%),
  linear-gradient(180deg, rgba(30,18,8,.35), transparent 16%, transparent 66%, rgba(30,18,8,.45)); }
#a3-stage { position: fixed; inset: 0; width: 100vw; height: 100vh; display: block; }`;

/** You centre front, then the others in join order: 4 front slots (empties get a "+"), the back row once there are more than 4. */
export function seatList(S) {
  const p = S.party;
  const meM = p ? p.members.find((m) => m.id === S.id) : null;
  const me = { ...(meM || { id: S.id, name: S.name, color: S.color, character: S.character }), you: true };
  me.character = me.character || S.character || (S.characters && S.characters[0]) || 'rambler';
  me.color = me.color || S.color || '#3c78d8';
  const others = p ? p.members.filter((m) => m.id !== S.id) : [];
  const total = others.length + 1 > 4 ? 8 : 4;
  const list = [me];
  for (let i = 1; i < total; i++) list.push(others[i - 1] ? { ...others[i - 1], character: others[i - 1].character || 'rambler' } : i < 4 ? { empty: true } : null);
  return list;
}

export function createStage({ art = true } = {}) {
  const style = document.createElement('style'); style.textContent = BG_CSS; document.head.appendChild(style);
  const bg = document.createElement('div'); bg.id = 'a3-bg';
  const canvas = document.createElement('canvas'); canvas.id = 'a3-stage';
  const hud = document.getElementById('hud');
  document.body.insertBefore(bg, hud); document.body.insertBefore(canvas, hud);

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(CAM.fov, 16 / 9, 0.1, 100);
  camera.position.set(...CAM.pos); camera.lookAt(new THREE.Vector3(...CAM.look));

  // warm late-afternoon light to sit on the Blender render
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

  // ---- pads: log slices (growth rings drawn once); yours glows
  const ringsTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
    g.fillStyle = '#c9965e'; g.fillRect(0, 0, 256, 256);
    let k = 1; const rnd = () => { k = (k * 16807) % 2147483647; return k / 2147483647; }; // fixed rings
    for (let r = 124; r > 4; r -= 7 + rnd() * 6) { g.beginPath(); g.arc(128 + rnd() * 3, 128 + rnd() * 3, r, 0, 7); g.strokeStyle = `rgba(110,62,28,${0.25 + rnd() * 0.25})`; g.lineWidth = 1.5 + rnd() * 2; g.stroke(); }
    g.beginPath(); g.arc(128, 128, 124, 0, 7); g.strokeStyle = '#6b3f1d'; g.lineWidth = 8; g.stroke();
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const glowTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
    const gr = g.createRadialGradient(64, 64, 20, 64, 64, 64); gr.addColorStop(0, 'rgba(255,236,170,.0)'); gr.addColorStop(0.55, 'rgba(255,226,140,.85)'); gr.addColorStop(1, 'rgba(255,210,120,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c);
  })();
  const PAD_H = 0.16, PAD_R = 0.62;
  const padGeo = new THREE.CylinderGeometry(PAD_R, PAD_R * 1.04, PAD_H, 40);
  function makePad(isYou, s) {
    const grp = new THREE.Group();
    const top = new THREE.MeshLambertMaterial({ map: ringsTex, transparent: true });
    const side = new THREE.MeshLambertMaterial({ color: 0x6a4426, transparent: true });
    const m = new THREE.Mesh(padGeo, [side, top, side]);
    m.position.y = PAD_H / 2; m.receiveShadow = true; grp.add(m);
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(PAD_R * 3, PAD_R * 3), new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xffd88a }));
    glow.rotation.x = -Math.PI / 2; glow.position.y = PAD_H + 0.005; glow.visible = isYou; grp.add(glow);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(PAD_R * 0.97, 0.025, 8, 64), new THREE.MeshBasicMaterial({ color: 0xfff0b8 }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = PAD_H + 0.01; ring.visible = isYou; grp.add(ring);
    grp.userData = { glow, top, side };
    grp.scale.setScalar(s);
    return grp;
  }
  const S = SLOTS.map((sl, i) => {
    const s = sl.s || 1;
    const pad = makePad(i === 0, s); pad.position.set(sl.x, 0, sl.z); pad.visible = false; scene.add(pad);
    const holder = new THREE.Group(); holder.position.set(sl.x, PAD_H * s, sl.z); holder.scale.setScalar(s); scene.add(holder);
    return { ...sl, s, pad, holder, golfer: null, key: '', color: null };
  });

  // ---- golfers: the real models in the stand pose, or a plain capsule with ?art=0 (or if a model fails to load)
  const G = { state: 'standing', speed: 0, grounded: true, facing: -Math.PI }; // facing -PI: the model faces the camera
  const ZERO = new THREE.Vector3();
  let charMod = null;
  const loadChars = () => (charMod ||= import('../../core/art/characters.js'));
  function capsule(color) {
    const mat = new THREE.MeshLambertMaterial({ color });
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 0.9, 6, 16), mat);
    body.position.y = 0.73; body.castShadow = true;
    const root = new THREE.Group(); root.add(body);
    return { root, setColor: (c) => mat.color.set(c), capsule: true };
  }
  async function makeGolfer(key, color) {
    if (!art) return capsule(color);
    try {
      const { createCharacter } = await loadChars();
      const g = await createCharacter(key, color);
      g.setClub('putter'); g.update(G, ZERO, 1, 'putter');
      return g;
    } catch (err) { console.warn('lobby stage: model failed, using a capsule', err); return capsule(color); }
  }
  function freeObject(o) {
    o.traverse((n) => {
      if (n.geometry && n.geometry !== padGeo) n.geometry.dispose();
      const ms = n.material ? (Array.isArray(n.material) ? n.material : [n.material]) : [];
      for (const m of ms) m.dispose(); // textures of the shared glTF stay with the loader cache (the page is about to go)
    });
  }
  async function place(slot, pl) {
    const key = pl && !pl.empty ? pl.character : '';
    slot.pad.visible = !!pl;
    const faded = !!(pl && pl.empty);
    slot.pad.userData.top.opacity = slot.pad.userData.side.opacity = faded ? 0.7 : 1;
    if (slot.key !== key) {
      if (slot.golfer) { slot.holder.remove(slot.golfer.root); if (slot.golfer.capsule) freeObject(slot.golfer.root); slot.golfer = null; }
      slot.key = key;
      if (key) {
        const g = await makeGolfer(key, pl.color);
        if (slot.key !== key || disposed) return; // changed while loading
        slot.holder.add(g.root); slot.golfer = g; slot.color = pl.color;
      }
    }
    if (slot.golfer && pl && slot.color !== pl.color) { slot.golfer.setColor(pl.color); slot.color = pl.color; }
  }
  let lastSeats = [];
  function setPlayers(list) { lastSeats = list; return Promise.all(S.map((s, i) => place(s, list[i] || null))); }

  // ---- loop + DOM anchors
  const v = new THREE.Vector3();
  const frameCbs = [];
  let w = 0, h = 0, raf = 0, disposed = false, fps = 0, nF = 0, tF = performance.now();
  const t0 = performance.now();
  function resize() {
    const r = canvas.getBoundingClientRect(); if (r.width === w && r.height === h) return;
    w = r.width; h = r.height; renderer.setSize(w, h, false); camera.aspect = w / h;
    // keep the 16:9 framing on other aspects: widen the vertical fov on tall screens
    camera.fov = camera.aspect < 16 / 9 ? THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(CAM.fov / 2)) * (16 / 9) / camera.aspect)) : CAM.fov;
    camera.updateProjectionMatrix();
  }
  const toScreen = (x, y, z) => { v.set(x, y, z).project(camera); return { x: (v.x * 0.5 + 0.5) * w, y: (-v.y * 0.5 + 0.5) * h }; };
  let anchors = [];
  function frame(now) {
    if (disposed) return;
    resize();
    const t = (now - t0) / 1000;
    S.forEach((s, i) => { // a gentle idle: a slow breath and a little weight shift, phase-shifted per slot
      if (s.golfer) { s.golfer.root.position.y = Math.sin(t * 1.6 + i) * 0.006; s.golfer.root.rotation.z = Math.sin(t * 0.7 + i * 1.3) * 0.012; }
      const glow = s.pad.userData.glow; if (glow.visible) glow.material.opacity = 0.75 + Math.sin(t * 2) * 0.2;
    });
    renderer.render(scene, camera);
    nF++; if (now - tF >= 500) { fps = (nF * 1000) / (now - tF); nF = 0; tF = now; }
    anchors = S.map((s) => {
      const top = PAD_H * s.s;
      return { head: toScreen(s.x, top + HEAD_Y * s.s, s.z), pad: toScreen(s.x, top, s.z), visible: s.pad.visible, scale: s.s };
    });
    for (const f of frameCbs) f(anchors);
    raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);

  function dispose() {
    if (disposed) return;
    disposed = true; cancelAnimationFrame(raf);
    for (const s of S) { if (s.golfer) s.holder.remove(s.golfer.root), freeObject(s.golfer.root); s.golfer = null; }
    freeObject(scene); padGeo.dispose(); ringsTex.dispose(); glowTex.dispose();
    renderer.dispose(); renderer.forceContextLoss();
    canvas.remove(); bg.remove(); style.remove();
  }
  return {
    setPlayers, onFrame: (f) => frameCbs.push(f), dispose, scene, camera, renderer, slots: S,
    get anchors() { return anchors; }, get fps() { return fps; }, get disposed() { return disposed; }, get seats() { return lastSeats; },
    golfers: () => S.map((s) => (s.golfer ? { key: s.key, color: s.color, model: !s.golfer.capsule } : null)),
  };
}

// Places the DOM name tags / "+" markers on the anchors every frame. Every name tag always spans its own golfer's head
// (so nobody reads the wrong name over a golfer): each tag looks for the lowest free spot above its golfer's head,
// sliding sideways only as far as it still covers that head, then stepping up a level. Front-row tags go first (you
// first), then the back row, which then stacks over or between the front tags. A tag with no free spot is hidden if
// its golfer is under a panel or the `overlay` panel (the party board) is open; an empty-slot marker under a panel too.
const hit = (a, b, pad = 4) => a.left < b.right + pad && a.right > b.left - pad && a.top < b.bottom + pad && a.bottom > b.top - pad;
const inside = (pt, r) => pt.x >= r.left && pt.x <= r.right && pt.y >= r.top && pt.y <= r.bottom;
const DX = [0, -0.12, 0.12, -0.24, 0.24, -0.36, 0.36, -0.46, 0.46];
export function placeLabels(root, A, { avoid = '', overlay = '', plusLift = 0.32, gap = 10, minTop = 0 } = {}) {
  if (!A || !A.length) return;
  const panels = avoid ? [...root.querySelectorAll(avoid)].filter((p) => p.offsetParent !== null).map((p) => p.getBoundingClientRect()) : [];
  const overlayOpen = !!overlay && [...root.querySelectorAll(overlay)].some((p) => p.offsetParent !== null);
  const tags = [];
  root.querySelectorAll('[data-slot]').forEach((el) => {
    const i = +el.dataset.slot, a = A[i]; if (!a) return;
    if (el.classList.contains('plus')) {
      const x = a.pad.x, y = a.pad.y - (a.pad.y - a.head.y) * plusLift;
      el.style.left = x + 'px'; el.style.top = y + 'px';
      const w = el.offsetWidth, h = el.offsetHeight, r = { left: x - w / 2, right: x + w / 2, top: y - h / 2, bottom: y + h / 2 };
      el.style.visibility = panels.some((p) => hit(r, p, 0)) ? 'hidden' : '';
      return;
    }
    tags.push({ el, a, i });
  });
  tags.sort((p, q) => (p.i >= 4) - (q.i >= 4) || p.i - q.i); // front row first, you first
  const rects = [];
  const box = (x, y, w, h) => ({ left: x - w / 2, right: x + w / 2, top: y - h, bottom: y });
  const free = (x, y, w, h) => {
    const r = box(x, y, w, h);
    return r.left >= 4 && r.right <= innerWidth - 4 && r.top >= minTop && !rects.some((q) => hit(r, q)) && !panels.some((p) => hit(r, p, 6));
  };
  const put = (el, x, y, w, h) => { el.style.left = x + 'px'; el.style.top = y + 'px'; el.style.visibility = ''; rects.push(box(x, y, w, h)); };
  for (const { el, a, i } of tags) {
    const w = el.offsetWidth, h = el.offsetHeight, hx = a.head.x;
    const y0 = Math.max(minTop + h, a.head.y - (i >= 4 ? gap * 0.6 : gap));
    const step = Math.max(3, h / 6);
    let best = null;
    for (let y = y0; !best && y - h >= minTop - 0.5; y -= step) {
      for (const d of DX) {
        // keep the head inside the tag: slide at most to within a few px of the tag's edge (and stay on screen)
        const x = Math.max(w / 2 + 4, Math.min(innerWidth - w / 2 - 4, hx + d * w));
        if (Math.abs(x - hx) > w / 2 - 4) continue;
        if (free(x, y, w, h)) { best = [x, y]; break; }
      }
    }
    if (best) { put(el, best[0], best[1], w, h); continue; }
    // no free spot over its golfer: if the golfer is under a panel, or a passing overlay (the party board) has taken
    // the room, the tag hides until there is room again rather than sit on another golfer's tag
    if (panels.some((p) => inside(a.head, p)) || overlayOpen) { el.style.visibility = 'hidden'; el.style.left = '-999px'; continue; }
    put(el, Math.max(w / 2 + 4, Math.min(innerWidth - w / 2 - 4, hx)), y0, w, h); // last resort: over its head
  }
}
