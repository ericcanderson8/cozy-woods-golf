# Feature 02: Terrain and surfaces

## What it is
Real golf ground: rolling hills, valleys and cliffs built from a heightfield, with a surface map saying where the fairway, green, rough and sand are, plus water and chasms that send the ball back (DESIGN.md decisions 14 and 16).

## Player experience
Reading the land is part of the game: the ball runs down hills and dies in the rough, a ball on the green rolls true, sand grabs the ball, and a chasm in front of the green makes you think about whether you can carry it.

## Contract
- needs: `ball`, `shoot`, shared physics module (feature 01)
- gives:
  - `terrain` data format: a heightfield grid (size, spacing, heights) plus a surface map (one surface per cell) plus water and chasm zones
  - physics collision against the heightfield (ball rolls along slopes, bounces on landing), alongside the existing box shapes for cliffs and bridges
  - `surface` under the ball at any time, and per-surface settings: rolling resistance, bounce, how much shot power is kept when hitting from it
  - event `outOfBounds` (water or chasm) with the last spot
- must also work if: the ball crosses from one surface to another mid-roll, rolls into a valley and settles, sits on a steep slope (it should roll, not stick), or lands at speed on a slope

## Island (`?island=terrain`)
A grey 120 × 60 m test landscape:
- a fairway valley between two hills, a raised green on a plateau, rough along the edges
- a sand bunker beside the green and a pot bunker on the fairway
- a pond, and a chasm (a deep cut) between the fairway and the green
- greybox colours from DESIGN.md (light green green, mid green fairway, dark green rough, tan sand, blue water, black chasm)
- markers every 10 m so distances are readable

## Surfaces (starting values; agents propose, owner judges the feel)
| Surface | Rolling | Bounce | Shot power kept |
|---|---|---|---|
| Green | fastest, smooth | low | 100% |
| Fairway | normal | medium | 100% |
| Rough | slow | low | about 75% |
| Sand | very slow, ball sinks in | almost none | about 60% |
| Water, chasm | out of bounds: last spot +1 stroke | – | – |

## Done when
- [ ] ball rolls down hills, slows going up, and settles at the bottom of a valley
- [ ] ball stops on gentle slopes but keeps rolling on steep ones (no sticking)
- [ ] each surface visibly changes rolling and bounce as in the table; the surface under the ball is shown on screen
- [ ] hitting from rough and sand loses power as in the table
- [ ] ball never falls through the terrain, even landing at max speed on a slope
- [ ] water and chasm trigger out of bounds and return the ball to its last spot
- [ ] terrain and surfaces are pure data (a new landscape = a new data file)
- [ ] stays deterministic (same shot = same result) and runs in Node
- [ ] 60 fps with the full test landscape
- [ ] feature 01 tests still pass
- [ ] owner played it and approved the feel

## Out of scope
Scoring, cup, strokes (feature 03), clubs and air shots (feature 04), ice, mud and bounce pads (feature 07), art.
