// Greybox view of course pieces and the ball (three.js). Colours follow DESIGN.md:
// green = ground, grey = walls, white = ball / target marker, yellow = interactive (aim line).
import * as THREE from 'three';
import { BALL_RADIUS } from './physics.js';

export const GREY = {
  ground: 0x58b05c,
  groundSlope: 0x6fc46f,
  wall: 0x9a9fa5,
  white: 0xffffff,
  yellow: 0xffd21f,
  edge: 0x2b3a2c,
};

export function buildCourseMeshes(course) {
  const group = new THREE.Group();
  group.name = 'course';
  const edgeMat = new THREE.LineBasicMaterial({ color: GREY.edge, transparent: true, opacity: 0.35 });
  for (const p of course.pieces) {
    if (p.kind === 'target') {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(p.radius - 0.08, p.radius, 48),
        new THREE.MeshBasicMaterial({ color: GREY.white }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(p.pos[0], p.pos[1] + 0.003, p.pos[2]);
      const dot = new THREE.Mesh(new THREE.CircleGeometry(0.08, 24), new THREE.MeshBasicMaterial({ color: GREY.white }));
      dot.rotation.x = -Math.PI / 2;
      dot.position.set(p.pos[0], p.pos[1] + 0.003, p.pos[2]);
      group.add(ring, dot);
      continue;
    }
    const geo = new THREE.BoxGeometry(p.size[0], p.size[1], p.size[2]);
    const sloped = p.kind === 'ground' && (p.tilt || p.pos[1] + p.size[1] / 2 > 0.01);
    const color = p.kind === 'wall' ? GREY.wall : sloped ? GREY.groundSlope : GREY.ground;
    const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color }));
    mesh.position.set(p.pos[0], p.pos[1], p.pos[2]);
    mesh.rotation.set((p.tilt || 0) * Math.PI / 180, (p.yaw || 0) * Math.PI / 180, 0, 'YXZ');
    mesh.receiveShadow = true;
    mesh.castShadow = p.kind === 'wall';
    mesh.name = p.id;
    if (p.id !== 'ground') mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), edgeMat));
    group.add(mesh);
  }
  // a 1 m grid on the flat ground so distance and roll speed read at a glance
  const grid = new THREE.GridHelper(32, 32, 0x3f8a43, 0x3f8a43);
  grid.scale.z = 26 / 32;
  grid.position.y = 0.002;
  grid.material.transparent = true;
  grid.material.opacity = 0.35;
  group.add(grid);
  return group;
}

export function buildBall() {
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(BALL_RADIUS, 24, 16),
    new THREE.MeshLambertMaterial({ color: GREY.white, emissive: 0x333333 }),
  );
  mesh.castShadow = true;
  mesh.name = 'ball';
  return mesh;
}
