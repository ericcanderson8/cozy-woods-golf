// Greybox view of a hole: feature 02's terrain plus the tee and the cup (DESIGN.md: white = cup and tee).
import * as THREE from 'three';
import { buildTerrainScene } from '../02-terrain-and-surfaces/terrain-view.js';
import { art } from '../../core/art/registry.js';

const WHITE = 0xffffff, CUP_DARK = 0x1d2329;

// A label that keeps its size on screen however far away it is (so the flag can always be found).
export function screenLabel(text, px = 26) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, depthWrite: false, sizeAttenuation: false }));
  sp.renderOrder = 20;
  sp.material.map.colorSpace = THREE.SRGBColorSpace;
  sp.setText = (t) => {
    if (sp.text === t) return;
    sp.text = t;
    g.clearRect(0, 0, 256, 64);
    g.font = 'bold 34px system-ui, sans-serif';
    const w = Math.min(248, g.measureText(t).width + 28);
    g.fillStyle = 'rgba(29,35,41,0.85)';
    g.beginPath(); g.roundRect(128 - w / 2, 6, w, 52, 14); g.fill();
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(t, 128, 33);
    sp.material.map.needsUpdate = true;
  };
  sp.setPx = (h) => { const k = 0.045 * h / 26; sp.scale.set(k * 4, k, 1); }; // view-space size at 1 m: about h px tall at 720p
  sp.setPx(px);
  sp.setText(text);
  return sp;
}

export function buildHoleScene(hole, flow) {
  const group = new THREE.Group();
  group.name = 'hole';
  const t = hole.terrain;
  group.add(buildTerrainScene(t, flow.sim.heightAt));
  const hf = flow.sim.heightfield;

  // ---- cup: a dark hole with a white rim, lying on the green
  const cup = flow.cup, R = flow.tuning.cupRadius;
  const n = hf.normalAt(cup.x, cup.z) || { x: 0, y: 1, z: 0 };
  const up = new THREE.Vector3(n.x, n.y, n.z);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), up);
  const flat = (m, lift) => { m.quaternion.copy(q); m.position.set(cup.x + n.x * lift, cup.y + n.y * lift, cup.z + n.z * lift); m.renderOrder = 2; return m; };
  const offset = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 };
  const hole3d = flat(new THREE.Mesh(new THREE.CircleGeometry(R, 40), new THREE.MeshBasicMaterial({ color: CUP_DARK, ...offset })), 0.003);
  const rim = flat(new THREE.Mesh(new THREE.RingGeometry(R, R + 0.035, 40), new THREE.MeshBasicMaterial({ color: WHITE, ...offset })), 0.003);
  hole3d.name = 'cup'; rim.name = 'cup-rim';
  // flagstick (drawn only, not solid) and a flag, so the cup reads from the tee
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 2.6, 8), new THREE.MeshLambertMaterial({ color: WHITE, emissive: 0x444444 }));
  pole.position.set(cup.x, cup.y + 1.3, cup.z);
  pole.castShadow = true; pole.name = 'flagstick';
  const flagGeo = new THREE.BufferGeometry();
  flagGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 0, -0.45, 0, 0.75, -0.22, 0]), 3));
  flagGeo.computeVertexNormals();
  const flag = new THREE.Mesh(flagGeo, new THREE.MeshLambertMaterial({ color: WHITE, emissive: 0x555555, side: THREE.DoubleSide }));
  flag.position.set(cup.x, cup.y + 2.58, cup.z);
  flag.castShadow = true; flag.name = 'flag';
  const label = screenLabel('');
  label.position.set(cup.x, cup.y + 3.2, cup.z);
  label.name = 'cup-label';
  group.add(hole3d, rim, pole, flag, label);

  // ---- tee: a white outline box on the ground with two tee markers either side
  const [tx, tz] = hole.tee;
  const dx = cup.x - tx, dz = cup.z - tz, dl = Math.hypot(dx, dz) || 1;
  const fx = dx / dl, fz = dz / dl, sx = -fz, sz = fx; // forward and side on the ground
  const th = (x, z) => (flow.sim.heightAt(x, z) ?? 0) + 0.02;
  const corners = [[-1.2, -1.5], [-1.2, 1.5], [1.2, 1.5], [1.2, -1.5], [-1.2, -1.5]].map(([f, s]) => {
    const x = tx + fx * f + sx * s, z = tz + fz * f + sz * s;
    return new THREE.Vector3(x, th(x, z), z);
  });
  const outline = new THREE.Line(new THREE.BufferGeometry().setFromPoints(corners), new THREE.LineBasicMaterial({ color: WHITE }));
  outline.name = 'tee-box';
  group.add(outline);
  const markGeo = new THREE.BoxGeometry(0.22, 0.22, 0.22), markMat = new THREE.MeshLambertMaterial({ color: WHITE });
  for (const s of [-1.5, 1.5]) {
    const x = tx + sx * s, z = tz + sz * s;
    const m = new THREE.Mesh(markGeo, markMat);
    m.position.set(x, th(x, z) + 0.09, z); m.castShadow = true; m.name = 'tee-marker';
    group.add(m);
  }
  art.dressHole(group, hole, flow); // feature A1: the art layer covers the grey shapes (nothing with ?art=0)
  return { group, label, pole, flag, yawToCup: Math.atan2(-fx, -fz) };
}
