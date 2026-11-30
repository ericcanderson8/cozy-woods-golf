# Feature 05b: Golfer with clubs — status for the owner

**Status I would set in FEATURES.md:** ⏳ needs sign-off
**Tests:** 7/7 passed +6 minor in backlog (backlog #26–#31)

(FEATURES.md is not edited here because other features are being built at the same time. The owner's assistant copies this line across.)

## How to start it

```sh
cd /Users/ericanderson/Documents/workspace/golf-game-wt/05b-golfer-with-clubs
node server.js --port 8093
```

Then open **http://localhost:8093/?island=golfer**. It opens on the 95 m hole. Press **N** to switch to the new **160 m clubs hole**, or open it directly with **http://localhost:8093/?island=golfer&hole=2**.

The 160 m hole: tee, a drive over a chasm (a land bridge lets you walk across), then a chip up to a raised green on a 4 m plateau (a ramp lets you walk up), then putts. The cup is 3 m above the tee.

Controls: WASD walks, **Shift** sprints, **Space** jumps, the mouse looks around. **E** at your ball steps up and picks the club that fits the distance (tagged SUGGESTED). **1 / 2 / 3** = putter / chipper / driver, **scroll** = next or previous club, **Shift+scroll** = zoom. Hold the left button and **pull the mouse back** for power, release to hit. Right-click while pulling cancels. **V** = fly-over, **R** = restart the hole, **N** = next hole.

## What to try

1. On the 160 m hole, press E at the tee: the **driver** should be pre-selected. Pull back and watch the landing ring, the flight arc and the side-view panel ("lands ~N m"), then carry the chasm.
2. Run after the ball, cross the land bridge, press E below the plateau: the **chipper** should be picked. Chip onto the raised green.
3. Walk up the ramp, press E on the green: the **putter** is picked. Hole out. A full hole should take about 3 strokes.
4. Press 1/2/3 and scroll at the ball and check the club card is easy to read. Try switching club in the middle of a pull: the pull is cancelled (see question 1).
5. Try to run or jump up the plateau bank or the rock bank on the 95 m hole: you should no longer be able to climb them (backlog #10 fixed). Normal hills and the ramp still walk fine.

## Checklist ("Done when")

| Item | Result | Evidence |
|---|---|---|
| Stepping up pre-selects the suggested club; 1/2/3 and scroll switch; the club is shown | PASS | Browser, real input. 95 m tee: E picks the driver (= `suggestClub(95.2, fairway, rise)`), card highlighted and tagged SUGGESTED. Keys 1/2/3/1 → putter/chipper/driver/putter; scroll down×3, up×2 cycles correctly; Shift+scroll zooms (5.40 → 6.70) and keeps the club. Switching mid-pull cancels (power 0, no stroke on release). On the long hole every step-up picked the expected club (driver at 160 m, chipper at 35.7 m with the cup 3.6 m up, putter on the green). Screenshots: `playtest/shots/qa-gc-02-pull-chipper.png`, `qa-gc-10-pull-driver.png`, `qa-gc-11-pull-chipper.png` |
| Driver, chipper and putter shots all work from the golfer's controls, with the landing preview for air shots | PASS | Every shot came from a real mouse pull and release; impact logged with the right club. Driver at 69%: arc, ring and side view shown, "lands ~102 m"; preview landing = Node `predictShot` = real first landing (0.000 m apart). Chipper at 43%: preview on the green = real landing (0.000 m). Putter at 31%: no air preview, holed. Fly-over after the drive shows the ball marker (`qa-gc-20-flyover-after-drive.png`) |
| A full 160 m hole can be played on foot with all three clubs | PASS | N loads "Long hole" (160.0 m, cup 3 m up). Driver 124.5 m over the chasm, walk across the bridge, chip onto the green, walk up the ramp, putt in: sunk in 3 (driver → chipper → putter), scorecard shown, no console errors. `qa-gc-03-long-tee.png`, `qa-gc-1*-*.png`, `qa-gc-30-long-end.png` |
| The landing rule lives in feature 02's physics; 05's distances and test results are unchanged | PASS | `terrain-physics.js` exports `AIR_LANDING` and `sim.launch()`; `clubs.step()` is now just `shooter.step()`. A bare 02 sim applies the rule itself. Differential against the pre-05b code (git 6f7a95a): 630 shots on 5 terrains, 180 air landings on every surface, 252 out of bounds: 0 differ at any step, also when stepping `flow.step()` directly as a server would. Flat distances identical (chipper 73.8 carry / 80.0 total, driver 143.3 / 178.4, putter 18.8); `predictShot` identical 40/40. 05's test gives identical per-item results on new and old code |
| The golfer can't climb slopes steeper than maxGrade (cliffs, the rock bank); normal hills still walkable | PASS | Node walls of grade 1.3, 1.5, 3 and 6, 12.5 s each of run, walk, creep, diagonal/sideways slide and hops: highest feet 0.30 m (1.12 m with a hop from the foot), golfer ends at the bottom. The same probe on the old code climbs 35–42 m. Grades 0.3–1.2 walk up to the 8 m top. Long hole: 26 approaches to the plateau, 0 got on top; the ramp walks to 3.96 m; the bridge crosses. 02 island: 10 steep banks, none climbed. Browser: Shift+W plus jumps into the plateau bank for 4 s, feet never above 1.54 m (`qa-gc-09-bank-blocks.png`) |
| Deterministic and runs in Node | PASS | 6000 random-input golfer steps plus 3 club shots on the long hole: two runs identical, and a fresh Node process gives the same state string. No clock, randomness or browser API in 02 physics, 05 clubs or 04 golfer physics. The 3 browser shots replayed in Node through `clubs.shoot` end in exactly the same spots (0.0 m), same strokes and status (3, sunk) |
| Tests for 01, 02, 03, 04 and 05 still pass | PASS | See "Regression" below. The only failure is 01's flaky camera-follow check under machine load (backlog #26). It passes on rerun, and 05b doesn't change 01 |
| Owner played a full hole with clubs on foot and approved | waiting for you | |

## Regression (integrator run on this branch, port 8903)

| Feature | Result on this branch | Notes |
|---|---|---|
| 01 Ball and putt | PASS 10/10 (standalone) | Run 4 times standalone: 3 × 10/10, 1 × 9/10. The failing item was the camera-follow smoothness check (478 of 480 frames rendered, load average about 7 from parallel builds). 01's code is unchanged by 05b. Backlog #26 |
| 02 Terrain and surfaces | PASS 9/9 own items | Its "feature 01 tests still pass" item failed once in this run (9/10 inside it) because of the same flaky 01 camera check; 01 passed standalone before and after |
| 03 Hole flow | PASS 6/6 own items | Run with `--skip-old` (01 and 02 run separately above) |
| 04 Golfer | PASS 9/9 own items | Run with `--skip-old`. Its test only changed where the API path changed (picks the putter with 1 before its putts; replays through `clubs.shoot`) |
| 05 Clubs | PASS 7/7 checklist items, exit 0 | Run with `--skip-old`. Only its two known backlog keys fail (grid #20, reachStrict #17–#18), the same as before 05b |
| 07a Party lobby | not run | Not merged into this branch yet (no test.mjs here; 05b branched before 07a's merge). 05b doesn't touch server.js, core/net.js or 07a |

05b's own test (`node features/05b-golfer-with-clubs/test.mjs <port>`) passed its 7 items in QA (commit aac1f07).

## What changed outside this folder

- `features/02-terrain-and-surfaces/terrain-physics.js`: the air-shot first-landing rule ("pitch mark" grip) is now an opt-in the sim applies itself (`sim.launch()`, `AIR_LANDING`). Results are bit-identical to before.
- `features/05-clubs/clubs.js`: `clubs.step()` is now a thin wrapper around the sim's step.
- `features/04-golfer/`: the golfer island uses the clubs (E picks the club, 1/2/3/scroll, previews), adds the 160 m hole (N or `&hole=2`), and `golfer-physics.js` stops walking up slopes steeper than maxGrade (backlog #10). `features/04-golfer/test.mjs` only changed where the API path changed (it now picks the putter for its putt and replays through `clubs.shoot`); no checks were weakened.

## Known issues (all in BACKLOG.md, status open)

- **#26** Flaky test (not caused by 05b): feature 01's camera-follow smoothness check fails when the browser drops a couple of frames under machine load (jerk 0.143 m against a 0.06 m limit; normally 0.016 m). Seen in 3 runs on this branch, passes on rerun. 01's code, island and core are unchanged by 05b.
- **#27** `features/05-clubs/API.md` still says to use `clubs.step()` instead of `sim.step()` for the landing rule. Out of date now that the sim applies it.
- **#28** Chipping from below the plateau, the 3D landing ring is hidden above the bank and the "lands N m" label can sit near the top HUD chips; the side view still shows the landing (see question 3).
- **#29** Driver preview at about 100 m: the 3D landing ring is tiny from the address camera; the label and side view make it readable.
- **#30** The fly-over on the long hole doesn't show the "You" marker while you're still at the tee (off-screen behind the camera).
- **#31** Standing against the plateau bank, the HUD says "Standing on rock" while the feet are on the bank's foot. Cosmetic.
- Still open from before: 05's known backlog items #17–#20 (suggested club can fall short in a few edge cases, grid-line shots) are unchanged by 05b.

## Questions for the owner

1. Switching clubs in the middle of a pull-back cancels the pull (power back to 0, then pull again with the new club). The spec allowed either cancelling or applying the new club on release, and I picked cancel. Is that the feel you want?
2. The golfer island still opens on the 95 m hole, with N to switch to the 160 m clubs hole (and `&hole=2` to open it directly). Should the 160 m hole become the default?
3. On a chip up to a raised green, the address camera sits low behind the ball, so the landing ring is hidden above the bank. The side-view panel still shows where the ball lands. Should the address camera rise for air clubs? That would change the camera's behaviour, so I didn't do it.
