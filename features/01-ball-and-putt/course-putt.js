// The putt test island as data (no code paths, no three.js): used by the browser view AND by
// the physics in Node. Pieces are boxes: { id, kind, pos:[x,y,z] centre, size:[w,h,d], yaw, tilt }.
//   kind: 'ground' (green), 'wall' (grey), 'target' (white marker, solid:false)
//   rotation = Ry(yaw) * Rx(tilt), degrees. tilt > 0 makes the top face rise toward the piece's -z.
import { pieceAxes, BALL_RADIUS } from './physics.js';

const W = 32, D = 26;          // play area (x: -16..16, z: -13..13), ground top at y = 0
const WALL_H = 1.4, WALL_T = 0.3; // fence stays well above the plateaus

// A tilted slab whose top face starts at ground point `from` [x, y, z] and rises along the
// direction given by yaw (yaw 0 rises toward -z, yaw 90 toward -x).
function slope(id, from, yaw, angleDeg, length, width, thick = 1) {
  const t = Math.tan((angleDeg * Math.PI) / 180);
  const rise = length * t;
  const ys = (yaw * Math.PI) / 180;
  const hx = -Math.sin(ys), hz = -Math.cos(ys); // horizontal uphill direction
  const top = [from[0] + hx * length / 2, from[1] + rise / 2, from[2] + hz * length / 2];
  const { uy } = pieceAxes(yaw, angleDeg);
  const slant = length / Math.cos((angleDeg * Math.PI) / 180);
  return {
    piece: {
      id, kind: 'ground', yaw, tilt: angleDeg,
      pos: [top[0] - uy[0] * thick / 2, top[1] - uy[1] * thick / 2, top[2] - uy[2] * thick / 2],
      size: [width, thick, slant],
    },
    rise,
    end: [from[0] + hx * length, from[1] + rise, from[2] + hz * length],
  };
}

// An axis-aligned block whose top is at `top`, from x0..x1, z0..z1, going down to y = -0.5.
function block(id, x0, x1, z0, z1, top, kind = 'ground') {
  const bottom = -0.5;
  return { id, kind, pos: [(x0 + x1) / 2, (top + bottom) / 2, (z0 + z1) / 2], size: [x1 - x0, top - bottom, z1 - z0] };
}

function wall(id, x, z, length, yaw, h = 0.4, t = 0.2) {
  return { id, kind: 'wall', pos: [x, h / 2, z], size: [length, h, t], yaw };
}

const pieces = [];

// ground slab and the perimeter fence
pieces.push({ id: 'ground', kind: 'ground', pos: [0, -0.5, 0], size: [W, 1, D] });
pieces.push({ id: 'fence-n', kind: 'wall', pos: [0, WALL_H / 2, -D / 2 - WALL_T / 2], size: [W + 2 * WALL_T, WALL_H, WALL_T] });
pieces.push({ id: 'fence-s', kind: 'wall', pos: [0, WALL_H / 2, D / 2 + WALL_T / 2], size: [W + 2 * WALL_T, WALL_H, WALL_T] });
pieces.push({ id: 'fence-w', kind: 'wall', pos: [-W / 2 - WALL_T / 2, WALL_H / 2, 0], size: [WALL_T, WALL_H, D] });
pieces.push({ id: 'fence-e', kind: 'wall', pos: [W / 2 + WALL_T / 2, WALL_H / 2, 0], size: [WALL_T, WALL_H, D] });

// gentle slope (6 degrees) up to a plateau against the north fence
{
  const s = slope('slope-gentle', [-12.4, 0, -4], 0, 6, 5, 7);
  pieces.push(s.piece);
  pieces.push(block('plateau-gentle', -15.9, -8.9, -D / 2, s.end[2], s.rise));
}
// steep slope (18 degrees) up to a plateau against the north fence
{
  const s = slope('slope-steep', [-4.5, 0, -6], 0, 18, 2.5, 7);
  pieces.push(s.piece);
  pieces.push(block('plateau-steep', -8, -1, -D / 2, s.end[2], s.rise));
}
// ramp (14 degrees, 2.5 m long) rising toward -x and ending in a drop: the ball flies off it
{
  const s = slope('ramp', [5, 0, 3], 90, 14, 2.5, 1.4);
  pieces.push(s.piece);
}

// walls at different angles (east side)
// (the lane z = 1.5..4.5 east of the ramp is kept clear so the ramp can be shot from the start)
pieces.push(wall('wall-0', 10, -8, 3, 0));
pieces.push(wall('wall-30', 13, -3, 3, 30));
pieces.push(wall('wall-60', 8.5, -3, 3, 60));
pieces.push(wall('wall-120', 11.5, 9, 3, 120));

// a corner: two walls meeting at 60 degrees (a V opening toward +x), south-west
{
  const cx = -13, cz = 8, L = 3, half = 30; // apex at (cx, cz)
  for (const [id, sgn] of [['corner-a', 1], ['corner-b', -1]]) {
    const a = (sgn * half * Math.PI) / 180;
    // wall runs from the apex along direction (cos a, -sin a) in xz
    const dx = Math.cos(a), dz = -Math.sin(a);
    pieces.push(wall(id, cx + dx * L / 2, cz + dz * L / 2, L, sgn * half));
  }
}

// target circle (not solid): somewhere to aim at
pieces.push({ id: 'target', kind: 'target', solid: false, pos: [-5, 0, 5], radius: 0.75 });

export const COURSE_PUTT = {
  name: 'putt',
  pieces,
  start: [11, BALL_RADIUS, 3], // lined up with the ramp, which is straight ahead (-x)
};
