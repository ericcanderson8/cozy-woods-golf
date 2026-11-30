# Feature 04: Golfer

## What it is
You play as a person on foot (DESIGN.md decision 17). Walk and run across the terrain to your ball, step up to address it, then take the same pull-back-and-release shot from behind your golfer.

## Player experience
After every shot you chase the ball down the fairway, over hills and down into valleys. Arriving at the ball and lining up feels quick and natural.

## Contract
- needs: `ball`, `shoot` (01), `terrain` and surfaces (02), `hole` (03)
- gives:
  - `golfer`: position, facing, state (walking, running, addressing, swinging, knocked down)
  - movement on the heightfield: walk, run (sprint key), jump; slower going uphill and in sand, can't walk into water or chasms
  - address: press a key (E) near your own ball to lock in behind it; the camera moves behind the ball; **moving the mouse turns the aim; hold left button, pull the mouse back for power, release to hit** (decision 3, replaces 01's screen drag; the physics shot from 01 is unchanged); walk away or Esc to leave
  - third-person camera: follows behind the golfer; **the mouse always looks around with no button held** (pointer lock; Esc frees the cursor, click to recapture); the fly-over key from decision 10
  - a simple grey capsule-and-box golfer with a club, and a swing animation the shot waits on
  - hooks for later features: `knockDown(golfer, impulse)` (feature 08), `enterCart`/`exitCart` (feature 06)
- must also work if: the ball stops on a steep slope, in a bunker, or next to a tree; the golfer stands on a slope while addressing

## Island (`?island=golfer`)
The feature 02 terrain test landscape with a tee and a cup (from 03): play a full hole on foot.

## Done when
- [ ] WASD walks, a sprint key runs, Space jumps; the golfer follows hills and never falls through the ground
- [ ] slower uphill and in sand; cannot enter water or chasms
- [ ] mouse looks around without holding any button; Esc frees the cursor
- [ ] E near your ball addresses it; mouse turns the aim; hold + pull the mouse back sets power with a clear power bar; release hits; Esc or walking away cancels
- [ ] the swing animation plays and the ball leaves at the moment the club hits it
- [ ] third-person camera follows smoothly and never goes inside hills; the fly-over key shows the whole hole
- [ ] running 100 m on flat ground takes about 12–15 s (tunable)
- [ ] a marker shows where your ball is when it's out of sight
- [ ] deterministic movement code that runs in Node (needed for multiplayer)
- [ ] earlier features' tests still pass
- [ ] owner played a full hole on foot and approved the feel

## Out of scope
Carts (06), knock-downs (08), multiplayer (07), clubs (05), art.
