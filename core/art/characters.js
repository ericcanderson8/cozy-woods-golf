// The four golfers (DESIGN.md decision 23) in the game (feature A1).
// Models: core/art/assets/golfers/G1..G4.glb, exported by art/golfers/scripts/export_game.py. Every body part
// is its own node (origin at its joint); one animation 'poses' holds, per club, address / top / impact / finish,
// then stand and the walk and run loops. The swing is not played as a clip: it is sampled from the golfer's
// state, so the backswing follows the power you pull and the club meets the ball on the frame the ball leaves.
//
// Anchoring: while addressing and swinging the model is placed so its impact club face sits on the real ball
// (the stance distance is per character and club, from the Blender pose solver), so the club head is on the
// ball at impact for every character and club. Elsewhere it stands on the golfer's physics position.
import * as THREE from 'three';
import { loadGLB, GOLFER_URL } from './kit.js';

export const CHARACTERS = {
  rambler: { file: 'G1', name: 'The Rambler' },
  puddle: { file: 'G2', name: 'Puddle' },
  pro: { file: 'G3', name: 'The Pro' },
  brock: { file: 'G4', name: 'Brock' },
};
export const CHARACTER_IDS = Object.keys(CHARACTERS);
export const DEFAULT_CHARACTER = 'rambler';
export const DEFAULT_COLOR = '#3c78d8';
export const BALL_R = 0.05;
const BACKSWING_MAX_FALLBACK = 2.5; // rad, golfer-physics.js tuning.backswingMax (the swing angle at full power)
const THROUGH_FALLBACK = 2.2;

const infoCache = new Map();
export function loadCharacter(id) {
  const c = CHARACTERS[id] || CHARACTERS[DEFAULT_CHARACTER];
  if (!infoCache.has(c.file)) {
    infoCache.set(c.file, Promise.all([
      loadGLB(`${GOLFER_URL}${c.file}.glb`),
      fetch(`${GOLFER_URL}${c.file}.json`).then((r) => r.json()),
    ]).then(([gltf, info]) => ({ gltf, info })));
  }
  return infoCache.get(c.file);
}

// ---- player colour: parts were built with the sentinel #FF00FE; its shades are re-tinted to the player colour
const SENT = [255, 0, 254];
function tintFor(name, player) {
  const m = /^g_([0-9A-Fa-f]{6})_/.exec(name || '');
  if (!m) return null;
  const h = parseInt(m[1], 16), r = (h >> 16) & 255, g = (h >> 8) & 255, b = h & 255;
  if (!(Math.abs(r - b) <= 4 && g < r * 0.5 && r > 20)) return null;
  // read the player colour's sRGB components (new THREE.Color(hex) stores LINEAR values; using those as sRGB
  // below converted twice and drew every colour too dark, backlog #37)
  const p = new THREE.Color(player).getRGB({ r: 0, g: 0, b: 0 }, THREE.SRGBColorSpace);
  const ps = [p.r, p.g, p.b];
  let out;
  if (r < 254) { const f = r / SENT[0]; out = ps.map((v) => v * f); }
  else { const f = g / 255; out = ps.map((v) => v + (1 - v) * f); }
  return new THREE.Color().setRGB(out[0], out[1], out[2], THREE.SRGBColorSpace);
}

// ---- pose sampling
function buildSampler(clip) {
  const parts = new Map(); // name -> { pos, quat }
  for (const tr of clip.tracks) {
    const i = tr.name.lastIndexOf('.');
    const node = tr.name.slice(0, i), prop = tr.name.slice(i + 1);
    if (!parts.has(node)) parts.set(node, {});
    const it = tr.createInterpolant();
    parts.get(node)[prop === 'quaternion' ? 'quat' : prop === 'position' ? 'pos' : prop] = it;
  }
  return parts;
}
function samplePose(sampler, t, out) {
  for (const [name, s] of sampler) {
    const o = out[name] || (out[name] = { p: new THREE.Vector3(), q: new THREE.Quaternion() });
    if (s.pos) o.p.fromArray(s.pos.evaluate(t));
    if (s.quat) o.q.fromArray(s.quat.evaluate(t)).normalize();
  }
  return out;
}
function blendPose(a, b, w, out) {
  for (const name in a) {
    const o = out[name] || (out[name] = { p: new THREE.Vector3(), q: new THREE.Quaternion() });
    o.p.lerpVectors(a[name].p, b[name].p, w);
    o.q.slerpQuaternions(a[name].q, b[name].q, w);
  }
  return out;
}
function copyPose(a, out) {
  for (const name in a) {
    const o = out[name] || (out[name] = { p: new THREE.Vector3(), q: new THREE.Quaternion() });
    o.p.copy(a[name].p); o.q.copy(a[name].q);
  }
  return out;
}
const ease = (u) => u * u * (3 - 2 * u);

// One golfer model. update(g, pos, dt, club) draws it from the golfer state (golfer-physics.js).
export async function createCharacter(id, color = DEFAULT_COLOR) {
  const { gltf, info } = await loadCharacter(id);
  const model = gltf.scene.clone(true);
  const root = new THREE.Group();
  root.name = `golfer-art-${id}`;
  root.add(model);
  // materials: clone per golfer, tint the player colour, flat shading per the style guide
  const tinted = [];
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true; o.receiveShadow = true;
    // matte, flat-shaded Lambert like the kit (metal club parts keep a little shine with Phong)
    const src = o.material;
    o.material = src.metalness > 0.3
      ? new THREE.MeshPhongMaterial({ color: src.color, flatShading: true, shininess: 50, specular: 0x555555, name: src.name })
      : new THREE.MeshLambertMaterial({ color: src.color, flatShading: true, name: src.name });
    if (tintFor(o.material.name, color)) tinted.push(o.material);
  });
  const nodes = {};
  model.traverse((o) => { if (o.name) nodes[o.name] = o; });
  // clubs: the animated 'club' node carries the driver; borrow the putter/chipper meshes onto it
  const clubNode = nodes.club;
  const clubSets = { driver: [...clubNode.children] };
  if (clubNode.isMesh) clubSets.driver = [clubNode];
  for (const c of ['putter', 'chipper']) {
    const n = nodes[`club_${c}`]; if (!n) continue;
    const kids = n.isMesh ? [n.clone()] : n.children.map((k) => k.clone());
    for (const k of kids) { k.position.set(0, 0, 0); clubNode.add(k); }
    clubSets[c] = kids; n.visible = false;
  }
  if (clubNode.isMesh) { // a single-material club: keep its own mesh as the driver, hide by material swap
    clubSets.driver = [clubNode];
  }
  let currentClub = 'driver';
  function setClub(c) {
    if (!clubSets[c]) c = 'driver';
    if (c === currentClub && root.userData.clubSet) return;
    currentClub = c; root.userData.clubSet = true;
    for (const [k, list] of Object.entries(clubSets)) for (const m of list) {
      if (m === clubNode) { m.material.visible = k === c; continue; }
      m.visible = k === c;
    }
  }
  setClub('driver');
  function setColor(hex) {
    color = hex;
    for (const m of tinted) m.color.copy(tintFor(m.name, hex));
  }
  setColor(color);

  const sampler = buildSampler(gltf.animations[0]);
  const C = info.clubs, clips = info.clips;
  const A = {}, B = {}, cur = {}, from = {};
  let mode = 'stand', fadeT = 0, phase = 0, lastPhase = null, impacts = [];
  const FADE = 0.22;
  const faceLocal = (c) => new THREE.Vector3().fromArray(C[c].faceLocal);
  const tmpQ = new THREE.Quaternion(), yAxis = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3();

  function apply(pose) {
    for (const name in pose) {
      const n = nodes[name]; if (!n) continue;
      n.position.copy(pose[name].p); n.quaternion.copy(pose[name].q);
    }
  }
  // the model-space pose for this golfer state
  function poseFor(g, club, dtNow) {
    const cc = C[club] || C.driver;
    const s = g.swing || {};
    if (g.state === 'addressing') {
      const u = Math.min(1, Math.max(0, -(s.angle || 0) / ((g.tuning && g.tuning.backswingMax) || BACKSWING_MAX_FALLBACK)));
      return { mode: 'swing', pose: samplePose(sampler, cc.address + (cc.top - cc.address) * ease(u), A) };
    }
    if (g.state === 'swinging') {
      if (s.phase === 'down') {
        const p = Math.max(0.01, s.power || 0.01);
        const topT = cc.address + (cc.top - cc.address) * ease(p);
        const k = s.from ? Math.min(1, Math.max(0, s.angle / s.from)) : 0;
        samplePose(sampler, topT, A); samplePose(sampler, cc.impact, B);
        return { mode: 'swing', pose: blendPose(A, B, 1 - k, cur) };
      }
      if (s.phase === 'through') {
        const u = Math.min(1, Math.max(0, (s.angle || 0) / ((g.tuning && g.tuning.throughAngle) || THROUGH_FALLBACK)));
        return { mode: 'swing', pose: samplePose(sampler, cc.impact + (cc.finish - cc.impact) * u, A) };
      }
      return { mode: 'swing', pose: samplePose(sampler, cc.impact, A) };
    }
    const moving = (g.state === 'walking' || g.state === 'running') && g.speed > 0.25 && g.grounded;
    if (!moving) return { mode: 'stand', pose: samplePose(sampler, clips.stand, A) };
    const run = g.state === 'running' || g.speed > 4.2;
    const [t0, t1] = run ? clips.run : clips.walk;
    phase = (phase + dtNow * g.speed * (run ? 0.21 : 0.33)) % 1; // stride cycles per metre
    return { mode: run ? 'run' : 'walk', pose: samplePose(sampler, t0 + (t1 - t0) * phase, A) };
  }

  const out = {};
  const ballLocal = new THREE.Vector3();
  function update(g, pos, dt, club = currentClub) {
    setClub(club);
    // the impact frame: the ball has just been launched by the physics (phase went down -> through);
    // draw the impact pose this frame and record where the club face is against the ball
    const s = g.swing || {};
    const impactNow = g.state === 'swinging' && s.phase === 'through' && lastPhase === 'down';
    lastPhase = g.state === 'swinging' ? s.phase : null;
    let res = impactNow ? { mode: 'swing', pose: samplePose(sampler, (C[club] || C.driver).impact, A) } : poseFor(g, club, dt);
    if (res.mode !== mode) { copyPose(Object.keys(out).length ? out : res.pose, from); fadeT = FADE; mode = res.mode; }
    if (fadeT > 0 && !impactNow) { fadeT = Math.max(0, fadeT - dt); blendPose(from, res.pose, 1 - fadeT / FADE, out); }
    else copyPose(res.pose, out);
    apply(out);
    // place the model
    const yaw = g.facing + Math.PI;
    root.rotation.set(0, yaw, 0);
    if ((g.state === 'addressing' || g.state === 'swinging') && g.ball) {
      ballLocal.fromArray((C[club] || C.driver).ball).applyAxisAngle(yAxis, yaw);
      root.position.set(g.ball.x - ballLocal.x, g.ball.y - ballLocal.y, g.ball.z - ballLocal.z);
    } else root.position.copy(pos);
    if (g.state === 'knocked down') { root.rotation.x = -Math.PI / 2 * 0.9; root.position.y += 0.25; }
    if (mode === 'run' || mode === 'walk') root.position.y += Math.abs(Math.sin(phase * Math.PI * 2)) * (mode === 'run' ? 0.05 : 0.02);
    if (impactNow && g.ball) {
      root.updateMatrixWorld(true);
      const f = clubNode.localToWorld(faceLocal(club));
      const d = f.distanceTo(v.set(g.ball.x, g.ball.y, g.ball.z));
      impacts.push({ character: id, club, faceToBallCentre: d, gap: Math.max(0, d - BALL_R), face: f.toArray(), ball: [g.ball.x, g.ball.y, g.ball.z] });
      if (impacts.length > 50) impacts.shift();
    }
  }
  // world position of the club face (for tests)
  function clubFace() { root.updateMatrixWorld(true); return clubNode.localToWorld(faceLocal(currentClub)); }
  // pose the model at impact for club c over a ball at `ball` (world) facing `facing`, and measure (for tests)
  function impactCheck(c, ball = { x: 0, y: BALL_R, z: 0 }, facing = 0) {
    const g = { state: 'swinging', swing: { phase: 'impact' }, ball, facing, speed: 0, grounded: true };
    const savedFade = fadeT; fadeT = 0; mode = 'swing'; lastPhase = null;
    update(g, new THREE.Vector3(), 0, c);
    fadeT = savedFade;
    const f = clubFace();
    const d = f.distanceTo(v.set(ball.x, ball.y, ball.z));
    return { character: id, club: c, faceToBallCentre: d, gap: Math.max(0, d - BALL_R) };
  }
  return { root, update, setClub, setColor, clubFace, impactCheck, impacts, info, id, get club() { return currentClub; }, get mode() { return mode; } };
}
