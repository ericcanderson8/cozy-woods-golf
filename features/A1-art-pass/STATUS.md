# A1 art pass: status (developer, loop 2)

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
