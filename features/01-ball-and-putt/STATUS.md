# Feature 01: Ball and putt — status

**Status: ⏳ needs sign-off.** All 10 automated checklist items pass. The last item, "owner played it and approved the feel", is yours.

## How to start it

From the `golf-game` folder:

```
node server.js --port 8080
```

(or `npm start`, which does the same). Then open:

**http://localhost:8080/?island=putt**

## What to try

1. Press on the ball, drag back, and let go. The yellow arrow shows where it will go and the bar shows the power. Try a small tap and a full pull.
2. While you're aiming, drag back onto the ball ("Cancel (release here)") or press Esc to cancel.
3. Putt up the gentle slope and the steep slope. Watch the ball slow down, then roll back.
4. Hit the ramp at full power. The ball should leave the lip and land.
5. Play off the angled walls and into the V corner. Check whether the bounce angles and the speed lost feel right.
6. Drag on empty ground to orbit the camera, and scroll to zoom in and out.
7. Try to shoot while the ball is still rolling. It should refuse ("Wait for the ball to stop").

## Checklist

Run the test with `node features/01-ball-and-putt/test.mjs <port>` while the server is running on that port. It exits 0 when everything passes. Screenshots are in `playtest/shots/qa-*.png`.

| Item | Result | Evidence |
|---|---|---|
| Pull back and release shoots in the right direction, with power by drag length (capped) | ✅ pass | Real drags in 4 directions: the ball went exactly opposite the drag (0.00° off) and matched the arrow. Power grows in a straight line up to 216 px, then stays at 100%. Launch speeds came within 1% of expected (60 px → 1.96 m/s, 316 px → 8.96 m/s). |
| Aim line and power indicator are clear; cancel works | ✅ pass | The bar and the "Power N%" label match the power, and the arrow grows from 0.6 m to 4 m. Dragging back to the ball and Esc both cancel with no shot. See `qa-03-aim-mid.png`, `qa-04-aim-full.png` and `qa-05-cancel-hover.png`. |
| Rolls, slows by friction, stops fully | ✅ pass | Speed falls every step, then drops to exactly 0, and the ball doesn't drift over the next 20 s. All 1440 sweep shots came to rest (longest 12.3 s). |
| Follows slopes, goes up and off the ramp | ✅ pass | Balls roll down both slopes and slow going up (extra 0.73 m/s² on the 6° slope, which matches gravity). A full-power ramp shot peaks at 0.72 m, above the 0.62 m lip, in both Node and the browser. |
| Bounces off walls at sensible angles, losing speed | ✅ pass | 45° shots into 6 walls and corners all bounce out cleanly, losing 24% of their speed. Head-on: 2.51 m/s in, 1.49 m/s out. The V corner works too. |
| Never falls through the ground or passes through walls | ✅ pass | 1440 shots at 70% and 100% power from 10 spots: no escapes, no fall-throughs, no overlap with walls. |
| Same shot gives the same result (deterministic) | ✅ pass | A 6-shot chain hashed the same 3 times (once in a fresh process). 4 real browser shots replayed in Node landed on exactly the same spots. |
| Physics runs in Node with no browser code | ✅ pass | `physics.js` has no imports and uses no browser APIs, clock or randomness. The browser loads the same file. |
| Orbit camera: drag, zoom, smooth follow | ✅ pass | Dragging orbits and tilts. Scrolling zooms between 1 m and 30 m. The camera follows the ball smoothly, at most 1.06 m behind, and settles on it. |
| 60 fps on the island | ✅ pass | 60.4–60.5 fps (Metal GPU, Apple M3) in the default view, close-up, overview and while rolling. Worst frame 16.8 ms. |
| Owner played it and approved the feel | ⏳ you | — |

**Regression:** no features are marked ✅ approved or 🔀 merged yet, so there was nothing else to run. I reran this feature's own test on this branch and it passed 10/10.

## Known issues

- **Right-click doesn't cancel a shot.** The code comment says it should, but Chrome reports a right-click during a left-drag in a way the controls never see, so letting go still fires the shot. Right-click isn't in the spec or the on-screen help, and drag-back and Esc both cancel. This depends on your answer to the Esc/right-click question below.
- **The test island has walls.** Decision 1 was revised to real golf with no rails, but this island was specced before that change and includes walls and a fence. They're here to test the physics, not as course pieces.
- **At the maximum 30 m zoom you can't see the whole island.** The fly-over key would fix this (see the first question).
- **Test fix:** while confirming the test I fixed a rounding bug in the test itself. A perfect direction match could come out as "NaN" and fail the check. The game didn't change.

## Questions for you

1. **Camera (decision 10):** your decision includes a key to fly over the whole hole, but the feature 01 spec only lists orbit and zoom, so I left the fly-over out. Should it come in feature 01, or later with hole flow? Which key would you like (I'd suggest F or Space)?
2. **Shot controls (decision 3):** power is set by how far you drag on screen, not how far on the ground, so a full-power pull is the same length whether you're zoomed in or out. Full power is 30% of the shorter screen side, kept between 140 and 320 pixels. Is that the feel you want?
3. **Shot controls:** you start a shot by pressing within about 34 pixels of the ball, because the ball itself is small on screen. Pressing anywhere else orbits the camera. Is that grab area right, or should it be bigger or smaller?
4. **Shot controls:** besides dragging back to the ball, I also let Esc or a right-click cancel a shot mid-drag. Keep those? (Esc works; right-click doesn't yet, see Known issues.)
5. **Tuning to approve by feel:** full power is 9 m/s, which rolls about 50 m on flat green. Rolling friction is 0.5 m/s² plus a small slow-down that grows with speed. Slopes pull at 5/7 of gravity, like a real rolling ball. Walls bounce back 60% of the speed going into them, and landings bounce back 35%. Do you want shorter or longer shots, or springier walls?
6. **Safety rule:** if the ball ever falls below the world (it shouldn't, since the fence is 1.4 m), I put it back where it was last hit, with no penalty. Your out-of-bounds rule (decision 11: back to your last spot, +1 stroke) belongs to hole flow, so I didn't add the penalty here. Is that OK for now?

To sign off, change feature 01's status in `FEATURES.md` to ✅ approved, or to ❌ sent back with a note.
