// Greybox view of a terrain data file (three.js). Colours follow DESIGN.md's greybox palette:
// light green = green, mid green = fairway, dark green = rough, tan = sand, blue = water,
// black = chasm, grey = rock and cliffs, white = markers.
import * as THREE from 'three';

export const SURFACE_COLORS = {
  green: 0x9be38b,
  fairway: 0x58b05c,
  rough: 0x2f7a35,
  sand: 0xe0c48a,
  water: 0x3a7bd5,
  chasm: 0x141414,
  rock: 0x9a9fa5,
};
const WATER = 0x3a7bd5, WHITE = 0xffffff;

export function buildTerrainMesh(t) {
  const [nx, nz] = t.size, s = t.spacing, [x0, z0] = t.origin, vx = nx + 1;
  const pos = new Float32Array(vx * (nz + 1) * 3), uv = new Float32Array(vx * (nz + 1) * 2);
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const k = j * vx + i;
    pos[k * 3] = x0 + i * s; pos[k * 3 + 1] = t.heights[k]; pos[k * 3 + 2] = z0 + j * s;
    uv[k * 2] = i / nx; uv[k * 2 + 1] = j / nz;
  }
  // same split as the physics: each cell along its (i,j)-(i+1,j+1) diagonal
  const idx = new Uint32Array(nx * nz * 6);
  let n = 0;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const a = j * vx + i, b = a + 1, c = a + vx, d = c + 1;
    idx[n++] = a; idx[n++] = d; idx[n++] = b;
    idx[n++] = a; idx[n++] = c; idx[n++] = d;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeVertexNormals();

  // surface map -> one texel per cell, drawn crisp
  const data = new Uint8Array(nx * nz * 4);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const name = t.legend[t.surfaces[j * nx + i]];
    const hx = SURFACE_COLORS[name] ?? 0xff00ff; // raw sRGB bytes (the texture is tagged sRGB)
    // a faint 10 m checker so distances and slopes read at a glance
    const x = x0 + (i + 0.5) * s, z = z0 + (j + 0.5) * s;
    const check = (Math.floor(x / 10) + Math.floor(z / 10)) & 1;
    const f = name === 'chasm' || name === 'water' ? 1 : check ? 0.93 : 1;
    const k = (j * nx + i) * 4;
    data[k] = Math.round(((hx >> 16) & 255) * f); data[k + 1] = Math.round(((hx >> 8) & 255) * f); data[k + 2] = Math.round((hx & 255) * f); data[k + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, nx, nz, THREE.RGBAFormat);
  tex.magFilter = THREE.NearestFilter; tex.minFilter = THREE.NearestFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: tex }));
  mesh.receiveShadow = true;
  mesh.name = 'terrain';
  return mesh;
}

function label(text, size = 1.4) {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(29,35,41,0.8)';
  g.beginPath(); g.roundRect(4, 8, 120, 48, 10); g.fill();
  g.fillStyle = '#fff'; g.font = 'bold 34px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 64, 33);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  // drawn on top of everything (trees, hills): a distance label hidden behind a crown is no use
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false, depthTest: false }));
  sp.renderOrder = 20;
  sp.scale.set(size * 2, size, 1);
  return sp;
}

export function buildTerrainScene(t, heightAt) {
  const group = new THREE.Group();
  group.name = 'terrain-island';
  group.add(buildTerrainMesh(t));

  // water: a flat blue sheet over each water zone
  for (const z of t.zones || []) {
    if (z.type !== 'water') continue;
    const shape = new THREE.Shape(z.poly.map(([x, zz]) => new THREE.Vector2(x, -zz)));
    const geo = new THREE.ShapeGeometry(shape);
    geo.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: WATER, transparent: true, opacity: 0.85 }));
    m.position.y = z.y;
    m.name = z.id;
    group.add(m);
  }

  // box pieces (rocks, cliffs, bridges)
  for (const p of t.pieces || []) {
    const geo = new THREE.BoxGeometry(p.size[0], p.size[1], p.size[2]);
    const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: SURFACE_COLORS[p.surface] ?? SURFACE_COLORS.rock }));
    m.position.set(p.pos[0], p.pos[1], p.pos[2]);
    m.rotation.set((p.tilt || 0) * Math.PI / 180, (p.yaw || 0) * Math.PI / 180, 0, 'YXZ');
    m.castShadow = true; m.receiveShadow = true; m.name = p.id;
    m.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: 0x3a3f44 })));
    group.add(m);
  }

  // distance markers every N metres (not solid): white posts with the distance from the start
  const mk = t.markers;
  if (mk) {
    const postGeo = new THREE.BoxGeometry(0.25, 1.6, 0.25);
    const postMat = new THREE.MeshLambertMaterial({ color: WHITE });
    const minX = t.origin[0], maxX = t.origin[0] + t.size[0] * t.spacing;
    const first = mk.zeroX + Math.ceil((minX + 1 - mk.zeroX) / mk.every) * mk.every;
    for (let x = first; x < maxX - 0.5; x += mk.every) {
      for (const zr of mk.rows) {
        const y = heightAt(x, zr) ?? 0;
        const post = new THREE.Mesh(postGeo, postMat);
        post.position.set(x, y + 0.8, zr);
        post.castShadow = true;
        const l = label(`${Math.round(x - mk.zeroX)} m`);
        l.position.set(x, y + 2.4, zr);
        group.add(post, l);
      }
    }
  }
  return group;
}
