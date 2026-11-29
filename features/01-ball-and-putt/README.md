# Feature 01: Ball and putt

## What it is
A golf ball on a grey 3D surface that you hit by pulling back from it and releasing, with an orbit camera.

## Player experience
Hitting the ball should feel precise and satisfying: you can see exactly where you're aiming and how hard, and the ball rolls, slows, and follows slopes the way you expect. Just knocking the ball around should be fun on its own.

## Contract
- needs: nothing (first feature)
- gives:
  - `ball` with position, velocity, at-rest flag
  - `shoot(direction, power)`: the only way to hit the ball
  - shared physics module (same file runs in the browser and in Node), fixed time step
- must also work if: the ball is on a slope, against a wall, or still moving (you can't shoot until it stops)

## Island (`?island=putt`)
A grey test area: a flat green, a gentle slope, a steep slope, a ramp, a few walls at different angles, a corner, and a target circle. No cup, no scoring yet.

## Controls
- Click and drag **back** from the ball: an aim line shows the direction (opposite the drag) and a power indicator shows strength. Release to shoot. Drag back to the ball to cancel.
- Drag elsewhere to orbit the camera around the ball; scroll to zoom.
- Can't shoot while the ball is moving.

## Done when
- [ ] pull back and release shoots in the right direction with power matching drag length (with a max)
- [ ] aim line and power indicator are clear; cancel works
- [ ] ball rolls, slows down by friction, and stops fully (no endless creeping)
- [ ] ball follows slopes (rolls down, slows going up) and goes up and off the ramp
- [ ] ball bounces off walls at sensible angles, losing some speed
- [ ] ball never falls through the ground or passes through walls, even at max power
- [ ] the same shot from the same spot gives the same result every time (deterministic: needed for multiplayer prediction)
- [ ] the physics module runs in Node with no browser code (test runs it headless)
- [ ] orbit camera: drag to orbit, scroll to zoom, follows the ball smoothly
- [ ] runs at 60 fps on the island
- [ ] owner played it and approved the feel

## Out of scope
Cup, strokes, clubs, air shots, multiplayer, art.

## Open tuning (agents may propose values; owner approves the feel)
Max power, friction, bounce loss, slope strength.
