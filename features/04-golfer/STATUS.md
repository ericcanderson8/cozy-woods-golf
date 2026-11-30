# Feature 04: Golfer (on foot): status

**Status: ⏳ needs sign-off** · **Tests: 9/9 passed +6 minor in backlog** (the 10th item, "owner played a full hole on foot and approved the feel", is yours)

(I don't edit `FEATURES.md` because the parallel builds would conflict on it. This is the row your assistant should set for 04.)

All 9 automated checklist items pass. Regression on this branch, port 8603: feature 01 passed 10/10, 02 passed 10/10 and 03 passed 6/6 of its own items. Its 7th item is the 01/02 rerun, which I ran directly instead of letting 03 repeat it. Log: `playtest/shots/integrator-golfer-regression.log`.

## How to start it

From the `golf-game-wt/04-golfer` folder (or from `golf-game` once this branch is merged):

```
node server.js --port 8080
```

(`npm start` does the same.) Then open:

**http://localhost:8080/?island=golfer**

Click the page once to capture the mouse. Esc frees it, and another click captures it again.

**Controls:** WASD to walk, **Shift** to sprint, **Space** to jump, and the mouse looks around with no button held. **E** near your ball steps up to address it, and pressing E again leaves. While addressing, the mouse turns the aim; **hold the left button and pull the mouse back** for power, then release to hit. A right-click while pulling cancels the shot. **V** toggles the fly-over, and **R** restarts the hole.

The island is the feature 02 terrain landscape with a 95 m hole on it. It is putter-only until clubs (05) arrive, so expect about 8-12 putts.

## What to try

1. **Run around.** Walk, sprint and jump over the hills. Check that running feels quick, that you slow down going uphill and in the bunker, and that you can't get into the pond or the chasm.
2. **Look without clicking.** After the first click, just move the mouse. Press Esc, then click to get back in.
3. **Step up and hit.** Run to the ball, press E, turn the aim with the mouse, hold the left button and pull back (watch the power bar), and release. The ball should leave the moment the club reaches it.
4. **Cancel.** While addressing, press Esc, press E again, or walk away. While pulling, right-click.
5. **Lose sight of the ball.** Walk away from it or turn your back to it, and check that the "Ball N m" marker points you to it.
6. **Fly-over.** Press V to see the whole hole, then V again to come back.
7. **Play the full hole on foot** and tell us how the feel is. This is the one checklist item only you can tick.

## Checklist

| Done when | Result | Evidence |
|---|---|---|
| WASD walks, a sprint key runs, Space jumps; follows hills, never falls through | ✅ pass | Real keys in the browser: W/A/S/D each moved about 2.2 m in the right direction for the view. Walk 3.60 m/s, Shift+W 7.60 m/s, Space lifts 0.82 m and lands. Node: 60 random 20 s runs (144,000 steps) never put the feet below the ground, and grounded feet were within 2 cm on every step. Up and down the north hill, the feet stayed on the slope. |
| Slower uphill and in sand; can't enter water or chasms | ✅ pass | 0.3 grade uphill: 4.94 against 7.60 m/s flat. Sand: walk 1.98 against 3.60, run 4.18 against 7.60. In the browser, 1.76 m/s in the bunker. Sprint-and-jump runs at the pond and chasm (24 each in Node, plus the browser runs) never got inside. |
| Mouse looks without a button; Esc frees the cursor | ✅ pass | 250 px of movement turned the view by 0.80 rad with no button held. After Esc, 300 px changed nothing and "Click to play" showed. A click recaptured. Headless Chrome only allows the soft-lock fallback, so real pointer lock was checked by reading the code (backlog #15). |
| E addresses; mouse aims; hold and pull back for power with a clear bar; release hits; Esc or walking away cancels | ✅ pass | E did nothing 13.9 m away and worked near the ball. 150 px turned the aim 0.29 rad. A 100 px pull gave power 0.38, with the bar 38% full and the label "Power 38%". Release hit the ball 18.1 m along the aim line, the same as the Node replay with 01-03 physics. Esc, E and walking away each cancelled, and so did a right-click while pulling. |
| Swing animation plays; ball leaves at the moment of impact | ✅ pass | Impact comes 0.20 s after release, with the club exactly at the ball. The ball stays still through every downswing frame and first moves on the impact step. |
| Camera follows smoothly, never inside hills; fly-over shows the whole hole | ✅ pass | Worst change between frames while running was 0.15 m. Over 2,752 frames, the camera never went inside the ground (lowest point 0.46 m above it). V shows tee, cup, ball and golfer from 74 m up (`playtest/shots/qa-g11-flyover.png`). |
| 100 m on flat ground in about 12-15 s | ✅ pass | 13.3 s from a standstill (27.8 s walking). |
| Marker shows the ball when out of sight | ✅ pass | "Ball 28 m" over a far ball. When the ball is behind you, an arrow is pinned to the screen edge. The marker is hidden when the ball is in plain view (`qa-g09`, `qa-g10`). |
| Deterministic movement that runs in Node | ✅ pass | `golfer-physics.js` runs in plain Node. Two golfers fed the same 9,000 inputs matched on every step, and a fresh process ended in a byte-identical state. It uses no randomness or clocks and has a fixed 1/120 s step. |
| Earlier features' tests still pass | ✅ pass | Integrator run on port 8603: 01 passed 10/10, 02 passed 10/10, and 03 passed 6/6 of its own items with `--skip-old`, since 01/02 had just been run directly. QA's earlier run of 03's full test (which runs 02 and 01 inside it) passed 7/7. |
| Owner played a full hole on foot and approved the feel | ⏳ yours | The QA run played the hole with real input and holed it in 11 putts, with 0 console errors. |

The full QA test is `features/04-golfer/test.mjs`. Run it with `node features/04-golfer/test.mjs <port>` while the server is running on that port.

## Known issues (minor, in `BACKLOG.md` #10-#15)

- **#10 Cliffs can be walked up.** Holding W into a very steep wall climbs it, and the island's west rock bank can be climbed this way. This matters for later holes with raised greens on cliffs.
- **#11** Sprinting up a steep slope shows the state as "walking" instead of "running".
- **#12** When the camera is pulled in hard (hill behind you, looking low), the golfer's body fills the middle of the screen.
- **#13** The address camera shows the golfer large on the left, and the club is hard to see during the swing.
- **#14** Parts of the HUD overlap: the bottom prompt sits over the golfer's legs, the edge ball marker collides with the prompt, and "You" and "Ball" overlap in the fly-over. These can go into the UI redo (#8).
- **#15** Real pointer lock could only be checked by reading the code, because the test runs headless. Please confirm it in your browser (click, look around, Esc, click again).

Clubs (05) are being built at the same time. `island.js` has a marked spot where the golfer will call `clubs.suggest` when you step up, `clubs.select` for 1/2/3 or scroll, and `clubs.launch` at impact. For now every shot is feature 01's putt.

## Questions for you

1. **Keys:** Shift = sprint, Space = jump, E = address (pressing E again also leaves), V = fly-over toggle, R = restart hole, right-click while pulling = cancel the shot. Are these OK, or do you want different keys (for example a hold-to-fly-over key)?
2. **Starting aim:** When you press E, the aim starts where the camera is looking ("your view is your aim"), not at the flag. Should it snap toward the cup or the fairway instead?
3. **Stance:** The golfer is right-handed and stands beside the ball, with the camera behind the ball and slightly to the right. Do you want a left-handed option, or the golfer standing directly behind the ball?
4. **Putter-only island:** Until clubs (05) exist, a full-power putt goes about 27 m, so the 95 m test hole takes about 8-12 putts. Is that fine for judging the on-foot feel, or should the island get a shorter hole?
5. **Speeds:** walk 3.6 m/s, run 7.6 m/s (about 13 s per 100 m), sand x0.55, rough x0.85, uphill slowdown 1/(1+1.8*grade), jump about 0.8 m. Do these feel right?
