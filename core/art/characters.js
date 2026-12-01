// The four golfers (DESIGN.md decision 23) in the game (feature A1).
// Models: core/art/assets/golfers/G1..G4.glb, exported by art/golfers/scripts/export_game.py. Every body part
// is its own node (origin at its joint); one animation 'poses' holds, per club, address / top / impact / finish
// with every frame of the backswing and the follow-through solved in between (so the arms go round the body),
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
const UNWIND = 0.3, UNWIND_TO = 0.1; // after the shot: s to bring the club down the follow-through to this point
const BACK_EASE = 0.13; // s
const DOWN_BLEND = 0.35; // the last 35% of the downswing turns the (reversed) backswing into the impact pose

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
// Joint-space blend between two poses. Every part is its own node under one root, so blending each node's
// model-space position on its own (blendPose) moves the hands and elbows along straight chords from one pose to
// the other, and those chords cut through the body while it turns. Here the arms, hands, club and head are
// blended in their parent's frame (shoulder -> elbow -> wrist -> club, like a skeleton), so they turn with the
// torso and swing about their joints; both end poses are still hit exactly. Used for the end of the downswing
// and for the fades between standing / walking and the swing.
const FK_PARENT = {
  torso: 'pelvis', head: 'torso',
  upperarm_L: 'torso', forearm_L: 'upperarm_L', hand_L: 'forearm_L',
  upperarm_R: 'torso', forearm_R: 'upperarm_R', hand_R: 'forearm_R',
  club: 'hand_L',
};
const FK_ORDER = ['pelvis', 'torso', 'head', 'upperarm_L', 'forearm_L', 'hand_L', 'upperarm_R', 'forearm_R', 'hand_R', 'club'];
const _qi = new THREE.Quaternion(), _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion();
const _pa = new THREE.Vector3(), _pb = new THREE.Vector3();
function relTo(par, ch, outP, outQ) { // child in its parent's frame
  _qi.copy(par.q).invert();
  outP.copy(ch.p).sub(par.p).applyQuaternion(_qi);
  outQ.copy(_qi).multiply(ch.q);
}
function fkBlend(a, b, w, out, clubIn = 'hand_L') {
  blendPose(a, b, w, out); // legs, feet and anything else: model space
  if (!a.pelvis || !b.pelvis) return out;
  for (const name of FK_ORDER) {
    const par = name === 'club' ? clubIn : FK_PARENT[name];
    if (!par || !a[name] || !b[name]) continue;
    relTo(a[par], a[name], _pa, _qa);
    relTo(b[par], b[name], _pb, _qb);
    const o = out[name];
    o.p.lerpVectors(_pa, _pb, w).applyQuaternion(out[par].q).add(out[par].p);
    o.q.slerpQuaternions(_qa, _qb, w).premultiply(out[par].q);
  }
  return out;
}
// During a fade between standing and the swing the hands travel from beside the body to in front of it (or
// down from the finish): swing both arms forward about the shoulders (the club goes along with the trail hand) by
// up to FADE_FLEX during the fade, so they pass in front of the body instead of through it.
const FADE_FLEX = 0.9, FLEX_SKEW = 1.7; // rad; the most forward a little after the middle of the fade
const _ax = new THREE.Vector3(), _c = new THREE.Vector3(), _rq = new THREE.Quaternion();
const FLEX_PARTS = ['upperarm_L', 'forearm_L', 'hand_L', 'upperarm_R', 'forearm_R', 'hand_R'];
const _h0 = new THREE.Vector3();
function flexArms(pose, ang) {
  if (!pose.torso || !pose.upperarm_L || !pose.upperarm_R || !pose.hand_R || !ang) return pose;
  _ax.set(1, 0, 0).applyQuaternion(pose.torso.q);                 // the body's left-right axis
  _c.addVectors(pose.upperarm_L.p, pose.upperarm_R.p).multiplyScalar(0.5); // through the shoulders
  _rq.setFromAxisAngle(_ax, -ang);                                 // arms forward (+Z is the character's front)
  _h0.copy(pose.hand_R.p);
  for (const n of FLEX_PARTS) {
    const o = pose[n]; if (!o) continue;
    o.p.sub(_c).applyQuaternion(_rq).add(_c);
    o.q.premultiply(_rq);
  }
  // the club moves with the trail hand that carries it but keeps its tilt (tilting it would swing its grip end
  // back into the body)
  if (pose.club) pose.club.p.add(_h0.sub(pose.hand_R.p).negate());
  return pose;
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
  let mode = 'stand', fadeT = 0, fadeLen = 0.22, phase = 0, lastPhase = null, impacts = [];
  let throughU = null, lastThroughU = null, unwind = null, uShown = 0;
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
    // the swing: the clip keys every frame of the backswing (address -> top) and the follow-through
    // (impact -> finish), solved in Blender so the hands go round the body (art/golfers/scripts/export_game.py
    // swing_path); the downswing runs the backswing back down and turns into the impact pose near the bottom
    const backT = (u) => cc.address + (cc.top - cc.address) * ease(u);
    if (g.state === 'addressing') {
      const u = Math.min(1, Math.max(0, -(s.angle || 0) / ((g.tuning && g.tuning.backswingMax) || BACKSWING_MAX_FALLBACK)));
      // the drawn backswing follows the pull with a short ease (BACK_EASE s), so a fast flick of the mouse
      // swings the club round its arc over a few frames instead of jumping
      uShown = dtNow > 0 ? uShown + (u - uShown) * (1 - Math.exp(-dtNow / BACK_EASE)) : u;
      return { mode: 'swing', pose: samplePose(sampler, backT(uShown), A) };
    }
    if (g.state === 'swinging') {
      if (s.phase === 'down') {
        // start the downswing from where the drawn backswing is
        const p = Math.max(0.01, uShown || s.power || 0.01);
        const k = s.from ? Math.min(1, Math.max(0, s.angle / s.from)) : 0;
        samplePose(sampler, cc.address + (backT(p) - cc.address) * k, A); samplePose(sampler, cc.impact, B);
        const w = 1 - Math.min(1, k / DOWN_BLEND);
        return { mode: 'swing', pose: fkBlend(A, B, w * w * (3 - 2 * w), cur) };
      }
      if (s.phase === 'through') {
        const u = Math.min(1, Math.max(0, (s.angle || 0) / ((g.tuning && g.tuning.throughAngle) || THROUGH_FALLBACK)));
        throughU = u;
        return { mode: 'swing', pose: samplePose(sampler, cc.impact + (cc.finish - cc.impact) * u, A) };
      }
      return { mode: 'swing', pose: samplePose(sampler, cc.impact, A) };
    }
    uShown = 0;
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
    if (!(g.state === 'swinging' && s.phase === 'through')) lastThroughU = throughU, throughU = null;
    let res = impactNow ? { mode: 'swing', pose: samplePose(sampler, (C[club] || C.driver).impact, A) } : poseFor(g, club, dt);
    if (res.mode !== mode) {
      copyPose(Object.keys(out).length ? out : res.pose, from);
      // leaving the swing from high in the follow-through: first bring the club back down the follow-through
      // path (in front of the body) to UNWIND_TO, then fade to standing / walking
      unwind = mode === 'swing' && lastThroughU != null && lastThroughU > UNWIND_TO ? { from: lastThroughU, cc: C[club] || C.driver } : null;
      fadeLen = FADE + (unwind ? UNWIND : 0); fadeT = fadeLen; mode = res.mode;
    }
    lastThroughU = null;
    if (fadeT > 0 && !impactNow) {
      fadeT = Math.max(0, fadeT - dt);
      let w = 1 - fadeT / fadeLen;
      if (unwind) {
        const uf = UNWIND / fadeLen, cc = unwind.cc, k = Math.min(1, w / uf);
        samplePose(sampler, cc.impact + (cc.finish - cc.impact) * (unwind.from + (UNWIND_TO - unwind.from) * ease(k)), from);
        w = Math.max(0, (w - uf) / (1 - uf));
      }
      fkBlend(from, res.pose, w, out, 'hand_R'); flexArms(out, Math.sin(Math.PI * Math.pow(w, FLEX_SKEW)) * FADE_FLEX);
    } else copyPose(res.pose, out);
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
