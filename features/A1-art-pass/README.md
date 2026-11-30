# Feature A1: Art pass (Cozy Woods in the playable game)

## What it is
Dress the playable game in the approved Cozy Woods look (DESIGN.md decision 13, `art/look-dev/board.html`, `art/look-dev/STYLE-GUIDE.md`, `art/ART-NOTES.md`) and replace the grey golfer with the four approved characters (`art/golfers/board.html`, decision 23). Physics never changes: art only covers the grey shapes.

## Contract
- needs: the merged solo game (01–05b), the look-dev kit (`art/look-dev/kit/*.glb`) and golfer models (`art/golfers/glb/*.glb`, scripts in `art/golfers/scripts/`)
- gives (a shared `core/art/` layer any island can switch on, plus `?art=0` to see the greybox):
  - **terrain look:** colour map with curved outlines for green / fairway / bunker (backlog #1; drawn edge within ~20 cm of the physics edge), fairway mowing stripes and colour patches, a fringe ring around greens (#9); warm sky and sun per the style guide
  - **grass tufts on rough** (#9): instanced, in tiles (~10 × 10 m) so off-screen tiles are skipped, thinning with distance and gone by ~40–60 m, fading so nothing pops; must hold 60 fps on the golfer island
  - **the real cup** (#7): a hole cut in the green with rim and liner, flagstick and flag from the kit
  - **scenery** from the kit: trees, bushes, rocks around the edges of the golfer island holes (placed by a seeded script from the hole data, never on playable surfaces)
  - **the four characters** (decision 23), chosen from the lobby's `character` (default The Rambler on solo islands; a key to cycle for testing): built in Blender with a simple rig or per-part pivots, exported as .glb with **walk, run, address, backswing (driven by power), downswing, follow-through** animations; player colour applied (vest/cap, body, polo/visor, cap/scarf)
  - **the club visibly hits the ball** (#25): the ball launches on the impact frame, stance distance per character and club, and a test that the club head is within 3 cm of the ball at impact for every character and club; no arm through the body (reuse `art/golfers/scripts` intersection check)
  - golfer and swing no longer "awful" (#16); club clearly visible during the swing (#13)
- must also work if: the camera is close to the golfer, the golfer stands on a slope, or the player picks any of the four characters

## Island
Every existing island gets the art when `core/art` is on; judge it on `?island=golfer&hole=2` (the 160 m hole) and `?island=hole`.

## Done when
- [ ] curved surface edges, stripes, patches and fringe visible; no right angles on greens
- [ ] grass tufts on the rough, only in view, thinning with distance; 60 fps on the golfer island
- [ ] the real cup and flag at every cup
- [ ] trees, bushes and rocks frame the holes without blocking play
- [ ] all four characters playable with smooth walk, run and swing; player colour visible
- [ ] club head within 3 cm of the ball at impact for every character and club (automated)
- [ ] `?art=0` still shows the greybox; physics and all feature tests unchanged
- [ ] owner played it and approved the look

## Out of scope
The D1 UI and lobby redesign (#8, #24), carts, multiplayer.
