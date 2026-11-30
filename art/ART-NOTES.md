# Art notes (owner direction for the art track)

Style: **Cozy Woods** (DESIGN.md decision 13), made in Blender, dressing locked greybox holes. Physics always uses the grey shapes.

## Owner notes, 2026-11-30
- **Island greens:** raised plateau greens should sit on an island with water around the sides (a level-design note for real holes; the water is a real hazard, so this is placed when holes are designed, not just painted on).
- **Real cup:** the cup is a real hole cut into the green with a rim and liner, not a flat disc. (backlog #7)
- **Curved edges:** greens, fairways and bunkers have smooth, curved outlines, no right angles. Visual smoothing over the physics grid is fine. (backlog #1)
- **UI overlay:** owner picked **D1 trail signs & paper scorecard** (DESIGN.md decision 21). (backlog #8)
- **Grass detail:** grass shouldn't be one or two flat colours.
  - **Rough (the thicker grass):** small grass tufts/blades sticking up (instanced low-poly tufts, so it stays fast with 8 players).
  - **Fairway and green:** subtle colour variation everywhere, e.g. gentle light/dark patches, mowing stripes on the fairway, a slightly different fringe ring around the green.
  - Visual only: grass never affects the ball beyond the surface rules already in the physics.
- These are look-and-feel changes; overall gameplay is approved as is.

## Owner notes, 2026-11-30 (after the look-dev board)
- **Grass performance plan (owner idea, agreed):**
  - Only grass in the player's view is drawn: grass is split into tiles (about 10 × 10 m), each one instanced mesh, so tiles outside the camera's view are skipped automatically.
  - Grass thins out with distance: full density near the player, fewer tufts farther out, none beyond about 40–60 m (the ground colour map already shows the grass colour there, so it still reads as grass).
  - Tufts fade or shrink at the edge of the range so nothing pops in.
  - The hole looks dense from where you stand, at a fraction of the 27k tufts.
- **Look-dev board feedback:**
  - UI → **D1**.
  - **B3 green close-up / real cup: approved** ("looks good").
  - **C1–C2 island green with moat: approved** ("looks amazing"). Use it as a signature hole type when courses are designed: plateau green on a rocky island, water all round, reeds, lily pads, wooden footbridge for golfers to walk across (the ball must carry the water).
  - **Everything else approved** (B1, B2, B4, the kit K1–K16, palette E1, ~20% autumn trees). The look-dev board is the locked Cozy Woods reference for the art pass.

## Golfer characters, 2026-11-30
- Owner: "the people and the clubs all look very good", **keep all four** (G1 The Rambler, G2 Puddle, G3 The Pro, G4 Brock): `art/golfers/board.html`.
- Fix requested: at the top of the backswing the arm goes through the body. Being fixed now: torso turn, real elbows, and an automatic arm/body intersection check in the pose script.
