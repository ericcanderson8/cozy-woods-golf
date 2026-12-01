# A1 art pass (Cozy Woods + characters): status for the owner

**Status I would set in FEATURES.md:** ⏳ needs sign-off
**Tests:** 5/7 passed +5 minor in backlog (#37-#41). The 8th item, "owner played it and approved the look", is yours.
QA has no blockers. All approved features' tests pass on this branch (see Regression).

## How to start it
```
cd /Users/ericanderson/Documents/workspace/golf-game-wt/A1-art-pass
node server.js --port 8095
```
Then open:
- http://localhost:8095/?island=golfer&hole=2 (the 160 m hole: the main place to judge the look)
- http://localhost:8095/?island=golfer (the 95 m hole)
- http://localhost:8095/?island=hole (the hole-flow island)
- Add `&art=0` to any of them for the old greybox. Add `&character=puddle&color=%232a9be0` to pick a character and colour.

## What to try
- Press **C** to cycle the four characters (Rambler, Puddle, Pro, Brock). Walk, run (Shift) and take shots with 1/2/3 (driver, chipper, putter). The club face should meet the ball on the impact frame.
- Look at the course: curved green and bunker edges, mowing stripes, fringe, grass tufts in the rough, the real cup and flag.
- Run at a tree. Trees near the camera hide so they don't block your view, and you can walk through them (visual only).
- Compare the player colour with the lobby swatch. It is drawn too dark right now (known issue #37).
- Load `?art=0` and check the greybox still looks and plays as before.
- On your GPU, check that it feels like a smooth 60 fps (QA measured 60.0 fps on the M3).

## Checklist (QA loop 2, test committed as 4d4f36e)
| Item | Result | Evidence |
|---|---|---|
| curved surface edges, stripes, patches and fringe visible; no right angles on greens | PASS | All 36 convex green corners show fringe 10-15 cm inside the corner. Drawn green edge is within 3.7 cm of physics. All 28 bunker corners are rounded. Fringe is at least 0.38 m wide. Stripes repeat every 4.4 m. `qa-a1-01-tee.png`, `qa-a1-02-flyover.png` |
| grass tufts on the rough, only in view, thinning with distance; 60 fps on the golfer island | PASS | 6559 of 6576 tufts are on physics rough. 70 of 307 tiles are drawn facing the hole and 16 turned round. Tuft share by distance: 100% at 0-15 m down to 0% from 55 m. **M3 GPU: 60.0 fps** at 1280x720 and 1440x900@2x. |
| the real cup and flag at every cup | PASS | Kit cup and flag sit 0.0 cm from the physics cup on all 5 cups checked (golfer holes 1-2, hole island 1-2, clubs island). |
| trees, bushes and rocks frame the holes without blocking play | PASS | Hole 1 has 54 trees, 20 bushes and 10 rocks. Hole 2 has 58 trees, 27 bushes and 13 rocks. None is within 3 m of a playable surface. A real-key long-hole run (1682 frames) had 0 frames with the camera in a crown, and the nearest trunk was 11.3 m away. `qa-a1-06a-route-ramp.png`, `qa-a1-09c/d/e` |
| all four characters playable with smooth walk, run and swing; player colour visible | FAIL (minor) | Walk, run and swing are smooth for all 4 characters (model within 3 cm of physics). **But the player colour draws darker and more saturated** (e.g. #2a9be0 draws as #0654be) because of a double sRGB conversion in `core/art/characters.js` `tintFor`. Backlog #37. |
| club head within 3 cm of the ball at impact for every character and club (automated) | PASS | 12 of 12 real shots have a 0.4 cm face-to-ball gap, and the ball moves on the impact frame. |
| `?art=0` still shows the greybox; physics and all feature tests unchanged | FAIL (minor) | Physics, server and net files are identical to 16a2cf2, and `?art=0` shows the greybox. In QA, the nested chain 05b > 04 > 03 > 02 > 01 had one feature-01 camera-jerk timing hitch at load ~10. It passed alone. Backlog #41 (same flake as #26/#34). |
| owner played it and approved the look | (you) | |

QA log: `/private/tmp/claude-501/-Users-ericanderson-Documents-workspace/d1098f9c-f0ee-4303-b813-9134063f2357/scratchpad/a1-full.log`. Results: `playtest/shots/qa-a1-results.json`. Screenshots: `playtest/shots/qa-a1-*.png`.

## Regression (integrator, this branch, port 9103, art on by default)
| Feature | Result |
|---|---|
| 01 Ball and putt | PASS 10/10 |
| 02 Terrain and surfaces | PASS 10/10 |
| 03 Hole flow | PASS 7/7 |
| 04 Golfer | PASS 10/10 |
| 05 Clubs | PASS 7/7 checklist. The 2 known backlog-only fails (#17-#20) are unchanged. |
| 05b Golfer with clubs | PASS 7/7 on rerun. The first run failed only "tests for 01-05 still pass": deep in its nested chain, feature 01 scored 9/10 at load ~17 (the #26 timing flake). |
| 07a Party lobby | PASS 8/8 on rerun. The first run, at load ~12, hit a 5 s `waitForSelector` timeout in its parties step, and every later step failed after it. |

Both first-run failures came from machine load (other builds were running) and both passed on a clean rerun. Neither touches A1's code.

## Known issues (all in BACKLOG.md, status open)
- #37 Player colour is drawn too dark and saturated (double sRGB conversion in `tintFor`). This is a small fix.
- #38 Hidden trees and bushes snap to zero scale instead of fading, so they pop.
- #39 The golfer-island HUD still says "(features 04 + 05, greybox)" with the art on.
- #40 Tall rough tufts partly cover the golfer's lower legs in the close camera. Cosmetic.
- #41 Feature 01's camera-jerk check flakes under heavy load in nested test chains (same as #26/#34).
- Also from the developer: Puddle's arms dip 2-5 cm into the body at the top of the swing and at the finish, and feet slide slightly in the downswing (impact poses are shifted 4-10 cm).

## Questions for the owner
1. **Stance distance:** the characters' poses put the ball 0.57-1.02 m in front of the feet, depending on character and club, but the physics puts the feet 0.62 m away. Right now only the drawn model is moved, so it jumps a little when you step up to the ball. Should golfer-physics `stanceDist` become per character and club? That changes a physics file and multiplayer sync.
2. **Scenery collision:** trees, bushes and rocks are only drawn, so golfers walk through them and balls fly through them. Should scenery get collision later, which would be a physics and gameplay change, or stay visual only?
3. **60 fps:** in headless software rendering the art layer runs at roughly 10 fps against about 23 fps for the greybox. (QA measured 60.0 fps on the M3 GPU.) Can you confirm the frame rate on your GPU at `?island=golfer&hole=2`? Or should grass density and shadows be cut further by default?
4. **Trees on walking routes:** trees and bushes have no collision, so golfers still walk through them. I now keep them off the routes people walk and hide any that would trap the camera. Do you want real tree collision later? That would change the golfer physics, which this feature can't touch.
5. **Lite art on computers without a GPU:** on computers without a graphics card (including headless test browsers), the art now switches itself to a lighter version so the game keeps its timing. Is that okay, or would you rather the older feature tests load `?art=0` instead?
6. **Slow motion below 10 fps:** core/app.js caps each frame's time step at 0.1 s, so any machine drawing slower than 10 fps runs the game in slow motion. Should that stay as it is? It's a shared timing decision, so I didn't change it.

## Developer notes (loop 2)

Code: `core/art/` (switched on by `core/app.js` unless `?art=0`), hooks in `features/03-hole-flow/hole-view.js`
(`art.dressHole`), `features/04-golfer/golfer-view.js` (`buildGolfer(_, { character, color })`) and
`features/04-golfer/island.js` (`?character=`, `?color=`, **C** cycles characters, club handed to the view).
Models: `art/golfers/scripts/export_game.py` (Blender 4.4, headless) writes `core/art/assets/golfers/G1..G4.glb/.json`;
kit pieces copied to `core/art/assets/kit/` (the server only serves `/core/` and `/features/`).

- Terrain: baked colour map per hole (blur-and-cut edges, stripes along the line of play, patches, fringe, first cut,
  sand edge + lip), terrain cut out at the cup; warm sky shader with clouds, sun at 27 degrees, haze.
- Grass: 10 m tiles of instanced tufts on the rough, density thins to 0 at 50 m with a per-tuft shrink (no popping);
  tiles count only the still-visible prefix of their instances.
- Real cup + flagstick from the kit; wooden tee markers; water and rock recoloured.
- Scenery: seeded trees / bushes / rocks on rough >= 5-7 m from playable surfaces, >= 10 m off the tee-cup line,
  and (loop 2) off the walking routes: `core/art/routes.js` builds a walking-cost field to the cup (golfer limits:
  water/chasm blocked, grade > 1.25 blocked, uphill and rough slower), traces the cheapest walk from the tee and
  from every 3 m of fairway/green/sand, adds every cell on a walk within 4 % (+3) of the best tee-to-cup walk, and
  keeps trees >= crown radius + 4.5 m and bushes >= radius + 2.5 m from those cells. Long hole: the bridge ->
  ramp -> raised green route (QA's (80,19) -> (106,19) -> (137,17.8) -> (155,8.4)) is clear: nearest trunk 11.3 m
  on a real-key run, 0 frames with the camera in a crown. Tree counts: hole 2 58 trees (was 79), golfer hole 54.
- Camera clearance (loop 2): every frame `scenery.update(camera)` zero-scales any tree/bush the camera is in or
  that stands within its crown radius of the camera's next 7 m of view (the golfer), and restores it after.
  Handles: `scenery.items[].hidden`, `scenery.stats.hidden`. Running straight into a pine on the golfer hole:
  0 crown frames.
- Characters: per-part nodes; one 'poses' animation (address/top/impact/finish per club, stand, walk, run loops),
  sampled from the swing state; anchored so the impact club face sits on the ball (impactCheck: 0.4 cm gap,
  all 4 characters x 3 clubs; the in-game impact frame measured the same). Player colour re-tints the sentinel shades.
- Test handles: `window.game.art` (holes, grass stats, scenery counts); golfer mesh `userData.character`
  (`impacts[]` recorded on the impact frame, `impactCheck(club)`, `clubFace()`); module `/core/art/characters.js`.

- Software renderers (loop 2, `core/art/quality.js`): when WebGL reports SwiftShader / llvmpipe the art goes
  'lite': sky as a screen gradient (no shader dome), terrain map anisotropy 1, grass FAR 26 m / NEAR 8 / density 3,
  no scenery shadows, 1024 shadow map, drawing buffer at 0.6 pixel ratio. Measured render+readPixels per frame,
  golfer hole, headless SwiftShader on a loaded machine: greybox 35-74 ms, full art 174-288 ms, lite 66-110 ms.
  (core/app.js clamps dt at 0.1 s, so any frame over 100 ms slows the game clock: why full art broke the timing
  checks of older tests.) `?artq=full` / `?artq=lite` override; `window.game.art.quality` says which is on.
  GPUs keep the full look.
- The hidden grey golfer keeps running its update() under the character (loop 2), so feature 04's swing check
  reads real arm angles again.
- Older tests, art on (default), loop 2 dev run on a heavily loaded machine (load ~10-12 on 8 cores, other
  builds running): 05b's own items 6/6 PASS incl. the long-hole walk; feature 04 9/10 (swing and move PASS; its
  only fail is the nested 03 -> 02 -> 01 chain, where 01's '60 fps on the island' failed under load). Feature 01
  run alone afterwards: 10/10 PASS.

Known for next loops: Puddle (G2) arms still dip 2-5 cm into the round body at top/finish.
Impact poses are shifted 4-10 cm (driver/chipper) to land the face on the ball, so feet slide slightly in the
downswing. Trees are visual only (golfers walk through them).
