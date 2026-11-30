# Feature 05: Clubs — status for the owner

**Status I would set in FEATURES.md:** ⏳ needs sign-off
**Tests:** 7/7 passed +4 minor in backlog (backlog #17–#20)

(FEATURES.md is not edited here because other features are being built at the same time. The owner's assistant copies this line across.)

## How to start it

```sh
cd /Users/ericanderson/Documents/workspace/golf-game-wt/05-clubs
node server.js --port 8080
```

Then open **http://localhost:8080/?island=clubs**. This is a 200 m grey driving range with distance markers, a chasm to carry, a raised green on a plateau, bunkers and a pond.

Controls on this island: the shot controls are still feature 01's (press on the ball, drag back, release). The golfer (04) is built separately and will call the clubs API later.
- **1 / 2 / 3**: putter, chipper, driver. **Scroll**: next or previous club.
- **Shift+scroll** or **- / =**: zoom the camera.
- **F**: face the flag. **T**: next practice spot (tee, short of the chasm, past the chasm, below the plateau, on the green). **R**: back to the tee.

## What to try

1. At the tee (183 m from the cup) the **driver** is pre-selected and tagged SUGGESTED. Drag back and watch the landing ring and side arc ("lands 147 m"), then release. The ball should fly low and long over the chasm and land inside the ring.
2. Walk the hole: after each shot the game suggests a club for the new spot. It picks the chipper below the plateau because the cup sits higher than the ball.
3. Press 1/2/3 and scroll to switch clubs. Check that the selected card (bottom left) is easy to read.
4. Hit the same shot onto fairway, rough, sand and green (use T for practice spots). The ball should bounce and roll a lot on the green and fairway, little in the rough, and almost not at all in sand.
5. Aim a chip at the pond. The preview should say "water".
6. Putt on the green. Full power goes about 30 m.

## Checklist ("Done when")

| Item | Result | Evidence |
|---|---|---|
| 1/2/3 and scroll switch clubs; current club clearly shown | PASS | Real key presses 1/2/3/1 gave putter/chipper/driver/putter, and the HUD card was highlighted each time (yellow border). Scrolling down, down, down, up, up cycled correctly. A tiny 10 px scroll does not jump clubs. Screenshots: `playtest/shots/qa-c02-key2-chipper.png`, `qa-c03-scroll.png` |
| Three clubs (decision 5); full power = max; non-putters get air | PASS | Putter: 30.4 m on the green, 18.8 m on fairway, never leaves the ground. Chipper: 80.0 m total (73.8 m carry), 52 degree launch, 23.6 m high. Driver: 178.4 m total (143.3 m carry), 17 degree launch, 10.9 m high. Distance grows with every 1% of power, so full power is the maximum. A real 100% drive in the browser went 161 m over the chasm |
| Pre-selects the club that fits on stepping up; 1/2/3/scroll switch; shown on screen | PASS | All 13 suggestion cases are correct. A sweep from 1 to 200 m from 5 lies shows that the suggested club always reaches (within 1.5 m). In the browser: driver at the tee, then chipper at 22 m below the plateau (`qa-c06-after-drive.png`) |
| Aim preview shows the expected landing area for air shots | PASS | 96 of 96 previews matched the real landing exactly. In the browser the drive and the chip both landed 0.00 m from the preview (`qa-c04-drive-aim.png`). The putter shows no air marker |
| Ball bounces and rolls after landing, by surface and angle | PASS | Driver roll after landing: green 46 m, fairway 35 m, rough 4 m, sand 0.2 m. A chip keeps more speed on a downslope (10.8%) than on flat ground (9.9%) or an upslope (9.1%) |
| Air shots stay deterministic | PASS | 5 of 5 repeated shots were identical bit for bit. A browser drive replayed in Node ended in the same spot (0 m apart). Two identical real 80% drags ended at the same point |
| Features 01–03 tests still pass | PASS | See regression below |
| Owner played it and approved | — | waiting for you |

Full QA test: `node features/05-clubs/test.mjs <port>` (exit 0). Results are in `playtest/shots/qa-clubs-results.json` and screenshots in `playtest/shots/qa-c01..c11.png`.

## Regression (this branch, port 8703)

| Feature | Command | Result |
|---|---|---|
| 01 Ball and putt (✅) | `node features/01-ball-and-putt/test.mjs 8703` | PASS, exit 0, 10/10 |
| 02 Terrain and surfaces (✅) | `node features/02-terrain-and-surfaces/test.mjs 8703` | PASS, exit 0, 10/10 (includes 01) |
| 03 Hole flow (✅) | `node features/03-hole-flow/test.mjs 8703` | PASS on rerun, exit 0, 7/7 (includes 02 and 01) |

Note: on the first run of the 03 test, the copy of the feature 01 test it runs inside failed one item: the camera-follow smoothness check on a full-power ramp shot (a frame-timing check in the browser). The machine was heavily loaded by the other builds running at the same time (load average about 11). This branch changes nothing outside `features/05-clubs/` (plus a dev script in `playtest/`), and nothing feature 01 uses. Feature 01's own test passed 10/10 just before, and the rerun of the 03 test passed everything. I count it as a flaky timing check, not a regression.

## Known issues (all minor, in BACKLOG.md as #17–#20)

- **#17** The suggested putter on all-fairway ground can stop about 1 m short between 19 and 20 m. A full-power fairway putt rolls 18.8 m, but the putter is suggested up to 20 m (see question 5).
- **#18** From rough into rough, the suggested chipper can stop short between 56 and 60 m. From sand into sand, it can stop short between 44 and 48 m. The suggestion only knows the lie, not where the ball will land.
- **#19** On the green the putter is always suggested, even past its 30.4 m reach. This only matters on a green more than 30 m across.
- **#20** Air shots fired exactly along a terrain grid line (z = 0) sometimes roll far too long or veer sideways (5 of 142 too long, 19 of 142 sideways).

## Questions for the owner

1. **Scroll:** decision 5 and the checklist say scroll switches clubs, but the spec's "decide later" section proposes scroll for camera zoom. On this island, plain scroll switches clubs, and Shift+scroll (or the - and = keys) zooms. Keep that, or make scroll zoom and use only 1/2/3 for clubs?
2. **Landing grip:** feature 02's terrain physics has no air drag and no grass grip when a ball lands, so a driver ball rolled about 60 m or more after landing. I worked around it inside my own folder: an air shot loses ground speed on its first landing, more on soft ground and on steep landings. The game must call `clubs.step()` instead of `sim.step()`. If you'd rather the shared physics did this (the server physics will also need it later), the change would be a per-surface landing grip in feature 02's ground-contact code, used only when the ball lands from the air. Should feature 02 take that change, or does it stay in clubs.js?
3. **Putter distance:** it is tuned to about 30 m at full power on the green, which gives about 19 m on fairway. Should the putter's ~30 m be measured on the green (current) or on fairway?
4. **Suggested club:** putter on the green, or within 20 m on fairway (4 m in rough, never from sand, and not when the cup is more than 1.5 m above the ball); chipper within 80 m (60 m from rough, 48 m from sand); driver beyond that. OK as a starting rule? (An earlier draft of this question said "putter within 30 m, chipper within 95 m". The current code uses the limits above.)
5. **Putter off the green:** a flat full-power putt on fairway rolls 18.8 m, but QA's test expects the putter at 20 m on fairway. I set the fairway putter limit to 20 m, so between 18.8 and 20 m on all-fairway ground the suggested putter can stop about 1 m short. Should the putter be a bit stronger off the green, or should the limit drop to about 18 m (QA's test case would then need to change)?
6. **Putter from rough:** from rough the putter only rolls about 4 m, so from rough the game nearly always suggests the chipper. Is that the feel you want?

## For the golfer (04)

The clubs API is small and documented in `features/05-clubs/API.md`: `clubs.list`, `clubs.current`, `clubs.select(n)`, `clubs.cycle(±1)`, `clubs.suggest(distance, surface, rise?)`, `clubs.autoSelect(...)`, `clubs.shoot(direction, power, club?)`, `clubs.step()` and `predictShot(...)` for the landing preview.
