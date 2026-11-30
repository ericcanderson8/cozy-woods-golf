# A1 art pass: status (developer, loop 1)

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
- Scenery: seeded trees / bushes / rocks on rough >= 5-7 m from playable surfaces, >= 10 m off the tee-cup line.
- Characters: per-part nodes; one 'poses' animation (address/top/impact/finish per club, stand, walk, run loops),
  sampled from the swing state; anchored so the impact club face sits on the ball (impactCheck: 0.4 cm gap,
  all 4 characters x 3 clubs; the in-game impact frame measured the same). Player colour re-tints the sentinel shades.
- Test handles: `window.game.art` (holes, grass stats, scenery counts); golfer mesh `userData.character`
  (`impacts[]` recorded on the impact frame, `impactCheck(club)`, `clubFace()`); module `/core/art/characters.js`.

Known for next loops: swiftshader frame time is ~2-3x the greybox (texture sampling + grass + shadows); on a GPU it
should be far lighter but QA should measure. Puddle (G2) arms still dip 2-5 cm into the round body at top/finish.
Impact poses are shifted 4-10 cm (driver/chipper) to land the face on the ball, so feet slide slightly in the
downswing. Trees are visual only (golfers walk through them).
