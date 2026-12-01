// Greybox golfer (three.js): a capsule body, a box head with a nose (which way it faces), two box legs,
// and arms holding a club that swings. No art: plain shapes.
// Feature A1: with the art layer on (no ?art=0) buildGolfer(_, { character, color }) draws one of the four
// characters instead (core/art/characters.js); the greybox shows until the model has loaded.
import * as THREE from 'three';
import { art } from '../../core/art/registry.js';
import { createCharacter, CHARACTER_IDS, DEFAULT_CHARACTER, DEFAULT_COLOR } from '../../core/art/characters.js';

export const GOLFER_COLORS = { body: 0x5b6f86, head: 0xd9dde2, legs: 0x3c4a59, shaft: 0xb9bec4, clubHead: 0x2a3036 };

function buildGreyGolfer() {
  const root = new THREE.Group();
  root.name = 'golfer';
  const mat = (c) => new THREE.MeshLambertMaterial({ color: c });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 0.55, 4, 12), mat(GOLFER_COLORS.body));
  body.position.y = 1.05;
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.28, 0.28), mat(GOLFER_COLORS.head));
  head.position.y = 1.6;
  const nose = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.12), mat(GOLFER_COLORS.legs));
  nose.position.set(0, 1.6, 0.17);
  const legGeo = new THREE.BoxGeometry(0.14, 0.62, 0.16);
  const legs = [-0.11, 0.11].map((x) => {
    const pivot = new THREE.Group(); pivot.position.set(x, 0.62, 0);
    const leg = new THREE.Mesh(legGeo, mat(GOLFER_COLORS.legs)); leg.position.y = -0.31;
    pivot.add(leg); return pivot;
  });
  // arms + club: one pivot at the shoulders; turning it about the body's forward axis swings the club
  const arms = new THREE.Group();
  arms.position.set(0, 1.32, 0.08);
  const armGeo = new THREE.BoxGeometry(0.1, 0.55, 0.1);
  for (const x of [-0.07, 0.07]) {
    const a = new THREE.Mesh(armGeo, mat(GOLFER_COLORS.body));
    a.position.set(x, -0.25, 0.12); a.rotation.x = 0.45;
    arms.add(a);
  }
  // club from the hands down to the ball spot (ball is ~0.62 m in front of the feet)
  const hands = new THREE.Vector3(0, -0.5, 0.25);
  const tip = new THREE.Vector3(0, -1.3, 0.54); // + the arms' 0.08 m offset = stanceDist 0.62: the club head sits on the ball
  const shaftLen = hands.distanceTo(tip);
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, shaftLen, 6), mat(GOLFER_COLORS.shaft));
  shaft.position.copy(hands).add(tip).multiplyScalar(0.5);
  shaft.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), hands.clone().sub(tip).normalize());
  const clubHead = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.05, 0.06), mat(GOLFER_COLORS.clubHead));
  clubHead.position.copy(tip);
  arms.add(shaft, clubHead);
  arms.userData.tip = tip;

  root.add(body, head, nose, arms, ...legs);
  root.traverse((o) => { if (o.isMesh) { o.castShadow = true; } });

  let phase = 0;
  // g = the golfer state (golfer-physics.js); pos = where to draw it (interpolated)
  root.userData.update = (g, pos, dt) => {
    root.position.copy(pos);
    // g.facing is a heading in the game's yaw convention (forward = (-sin, -cos)); the model's nose points +z,
    // so turn it half a turn or the golfer walks and stands backwards (owner noticed, 2026-11-30)
    root.rotation.set(0, g.facing + Math.PI, 0);
    const moving = (g.state === 'walking' || g.state === 'running') && g.speed > 0.2 && g.grounded;
    phase += dt * (moving ? g.speed * 2.4 : 0);
    const swingLegs = moving ? Math.sin(phase) * Math.min(0.7, g.speed * 0.11) : 0;
    legs[0].rotation.x = swingLegs; legs[1].rotation.x = -swingLegs;
    body.position.y = 1.05 + (moving ? Math.abs(Math.cos(phase)) * 0.04 : 0);
    // club: hangs to the ball while addressing / swinging, carried upright otherwise
    if (g.state === 'addressing' || g.state === 'swinging') {
      arms.rotation.set(0, 0, g.swing.angle);
    } else if (g.state === 'knocked down') {
      arms.rotation.set(-0.8, 0, 0);
    } else {
      arms.rotation.set(0.3 - swingLegs * 0.25, 0, 0); // club held hanging down in front
    }
    // knocked down: lie flat for a moment
    root.rotation.x = g.state === 'knocked down' ? -Math.PI / 2 * 0.9 : 0;
  };
  return root;
}

// buildGolfer() -> the greybox golfer (with ?art=0). buildGolfer(_, { character, color }) -> one of the four
// characters ('rambler' | 'puddle' | 'pro' | 'brock'; default The Rambler) in the player colour.
// root.userData: update(g, pos, dt), club ('putter' | 'chipper' | 'driver', set by the island each frame),
// setCharacter(id), setColor(hex), character (the loaded model, for tests), characterId.
export function buildGolfer(_opts, { character, color } = {}) {
  if (!art.on) return buildGreyGolfer();
  const grey = buildGreyGolfer();
  const root = new THREE.Group();
  root.name = 'golfer';
  root.add(grey);
  let model = null, wanted = CHARACTER_IDS.includes(character) ? character : DEFAULT_CHARACTER, col = color || DEFAULT_COLOR, loadId = 0;
  function setCharacter(id) {
    wanted = CHARACTER_IDS.includes(id) ? id : DEFAULT_CHARACTER;
    root.userData.characterId = wanted;
    const my = ++loadId;
    return createCharacter(wanted, col).then((m) => {
      if (my !== loadId) return;
      if (model) root.remove(model.root);
      model = m; root.userData.character = m;
      root.userData.height = (m.info && m.info.height) || 1.8; // the camera aims and name tags sit by this (owner 2026-12-01)
      root.add(m.root); grey.visible = false;
    }).catch((e) => console.error('golfer art failed to load; keeping the greybox', e));
  }
  root.userData.setCharacter = setCharacter;
  root.userData.setColor = (hex) => { col = hex; if (model) model.setColor(hex); };
  root.userData.club = 'driver';
  root.userData.ready = setCharacter(wanted);
  root.userData.update = (g, pos, dt) => {
    // the hidden grey golfer keeps posing too (cheap): older tests read its arms as the swing's drawn state
    grey.userData.update(g, pos, dt);
    if (model) model.update(g, pos, dt, root.userData.club);
  };
  return root;
}
