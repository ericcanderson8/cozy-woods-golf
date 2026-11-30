# Feature 02: Terrain and surfaces — status

**Status: ⏳ needs sign-off.** All 10 automated checklist items pass, and feature 01's regression test still passes (10/10). The last item, "owner played it and approved the feel", is yours.

## How to start it

From the `golf-game` folder:

```
node server.js --port 8080
```

(or `npm start`, which does the same). Then open:

**http://localhost:8080/?island=terrain**

## What to try

1. Putt down the fairway valley from the start. Watch the ball run down the hill sides and settle near the valley floor.
2. Putt up a hill side. The ball should slow down, stop on a gentle slope, and roll back down a steep one.
3. Roll the ball from fairway into rough, and onto the green. The box in the bottom-right corner names the surface under the ball. Rough should kill the ball fast; the green should run far and true.
4. Hit from the rough and from the sand (the pot bunker on the fairway, or the bunker beside the green). The power bar is capped at 75% in the rough and 60% in sand.
5. Press **B** on each surface (while the ball is still) to drop it from 6 m and compare the bounce. Press **R** to send the ball back to the start.
6. Putt into the pond and into the chasm. A message appears and the ball goes back to its last spot.
7. Walk the ball up the approach ramp to the raised green. Note that with putter power you can't carry the chasm yet (see question 1).

## Checklist

Run the test with `node features/02-terrain-and-surfaces/test.mjs <port>` while the server is running on that port. It exits 0 when everything passes, and it runs feature 01's test as part of it. Screenshots are in `playtest/shots/qa-t*.png`.

| Item | Result | Evidence |
|---|---|---|
| Ball rolls down hills, slows going up, and settles at the bottom of a valley | ✅ pass | Balls let go on 6 hill sides roll down and stop near the valley floor (for example (-35,-14) drops 3.6 m and ends 0.04 m above the lowest ground). On a 6° slope the ball slows at 2.51 m/s² going up, 1.83 on flat and 0.95 going down. In the valley test file, balls settle 0.38 to 1.26 m from the bottom line within 11.4 s. Fairway grip can hold a ball up to 1.43 m out. |
| Ball stops on gentle slopes but keeps rolling on steep ones (no sticking) | ✅ pass | Island survey: 4592 of 4593 gentle placements stay put. 4203 of 4254 steep placements start rolling; the other 51 touch a gentler face and are held. None of the 10583 placements got stuck, and every ball came to a full stop (the slowest took 38.7 s). 285 random shots: none stuck. On even slopes the ball is held at 80% of its grip limit and rolls from 110% up, whether it starts inside a cell, on an edge or on a vertex. The four spots that stuck in earlier QA loops now roll. |
| Each surface visibly changes rolling and bounce; the surface under the ball is shown on screen | ✅ pass | The same 70% shot rolls 20.81 m on green, 12.81 m on fairway, 2.66 m on rough and 1.61 m in sand. Bounce from a 6 m drop: green 0.28 m, fairway 0.94 m, rough 0.19 m, sand 0.008 m. The surface reported mid-roll matches the surface map at each crossing. The on-screen surface matched the physics in 1164 of 1164 frames, and showed Sand in the pot bunker (`qa-t09-pot-rest.png`). |
| Hitting from rough and sand loses power | ✅ pass | Launch speed at full power: green and fairway 9.00 m/s (100%), rough 6.75 m/s (75%), sand 5.40 m/s (60%). Real mouse drags in the browser gave the same speeds, and the power bar was capped at 75% and 60% (`qa-t05`, `qa-t11`). |
| Ball never falls through the terrain, even landing at max speed on a slope | ✅ pass | 1400 launches into the ground at up to 60 m/s, 816 of them on slopes steeper than about 32°: the ball's centre never went below the ground (closest 0.050 m). 120 shots into the rock box: never inside it. 112 full-power random shots: always above the ground. |
| Water and chasm trigger out of bounds and return the ball to its last spot | ✅ pass | In Node, 3 shots into the pond and 3 into the chasm all raised the `outOfBounds` event and put the ball back exactly on its last spot. In the browser, real mouse shots into the water and the chasm did the same (0 m off), with a message on screen (`qa-t07`, `qa-t13`). |
| Terrain and surfaces are pure data (a new landscape = a new data file) | ✅ pass | `terrain-island.json` holds the whole landscape; the code holds no landscape coordinates. 4 landscapes written by the test play in Node. A different landscape file served to the browser was drawn, and a real shot into its chasm went out of bounds the same way as in Node (`qa-t16`, `qa-t17`). |
| Stays deterministic (same shot = same result) and runs in Node | ✅ pass | An 8-shot chain gave the same hash (`b7097393d10c4a1d`) in two runs and in a fresh Node process. 9 real mouse shots and 3 drops in the browser, replayed in Node, ended at bit-identical spots. The physics uses no browser, clock or random APIs. |
| 60 fps with the full test landscape | ✅ pass | Default view 60.54 fps, close-up 60.49, overview 60.51, rolling shot 60.58. Worst frame 16.8 ms. |
| Feature 01 tests still pass | ✅ pass | Feature 01's `test.mjs` passed 10/10 inside the QA run, and again 10/10 in the integrator's regression run (port 8503, exit 0). |
| Owner played it and approved the feel | ⬜ yours | |

## Known issues

- **Putter power only.** Full power is feature 01's putt (9 m/s, about 21 m on a flat fairway), so crossing the 120 m island takes many putts and the chasm can't be carried until clubs arrive (feature 05).
- **Out of bounds has no stroke penalty yet.** Water and chasm send the ball back to its last spot; the +1 stroke comes with feature 03 (hole flow).
- **Its own physics module.** Feature 01's `physics.js` can't be extended from outside, so this feature has its own terrain physics (`terrain-physics.js`). It imports feature 01's constants and copies its box-collision code (see question 6).
- **Feature 01 bug, not this feature:** right-clicking while aiming doesn't cancel the shot. Feature 01's test logs this as a non-gating bug. The aim controls get replaced in feature 04 anyway.
- The developer once saw feature 01's camera-smoothness check fail by chance. It didn't happen in the QA run or the regression run.

## Questions for you

1. Shot power is still feature 01's putt: 9 m/s at full power, which rolls about 21 m on a flat fairway. Getting across the 120 m island takes many putts, and you can't carry the chasm (clubs and air shots come in feature 05). Is it fine to keep putt power on this island until clubs arrive?
2. Proposed surface tuning (rolling friction m/s² / drag 1/s / bounce / power kept): green 0.35/0.16/22%/100%, fairway 0.60/0.25/40%/100%, rough 1.6/0.9/18%/75%, sand 2.5/0.8/4%/60% (drawn sitting 3 cm into the sand). Friction also decides how steep a slope the ball can rest on: about 3° on the green, 5° on the fairway, 13° on rough and 21° in sand. Do these feel right?
3. Water and chasm only send the ball back to its last spot, through an `outOfBounds` event. The +1 stroke belongs to feature 03 (hole flow). OK?
4. The approach ramp to the raised green is about 4.5° so a putted ball can stop on it. The plateau is only about 1.3 m above the ramp's foot, but it drops about 10 m into the chasm. Once clubs exist, should the green sit higher with steeper sides?
5. Debug keys on this island: R resets the ball to the start, and B drops it from 6 m so you can compare bounce on each surface. Keep them, or remove them?
6. Feature 01's `physics.js` isn't exported or extensible, so feature 02 has its own terrain physics module. It imports feature 01's constants and copies its box-collision code. Later features should use `createTerrainSim`. Should feature 01's original sim be retired when features are merged?
