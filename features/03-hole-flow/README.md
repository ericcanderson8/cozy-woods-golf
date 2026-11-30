# Feature 03: Hole flow

## What it is
A complete single hole: start at the tee, count strokes, sink the ball in the cup, handle water and out of bounds, then show a scorecard.

## Player experience
It's always clear where the hole is and how you're doing. Sinking the ball feels rewarding; falling in water is a small, clear setback, not a confusing reset.

## Contract
- needs: `ball`, `shoot` (feature 01), `terrain`, surfaces and `outOfBounds` (feature 02). Use feature 02's terrain physics (`createTerrainSim`), not feature 01's original physics.js
- gives:
  - `hole` data format: a terrain (feature 02) plus tee position, cup position and par
  - events: `stroke`, `sunk`, `outOfBounds`, `holeEnd`
  - `strokes` per player, scorecard
- must also work if: the ball rolls over the cup fast (should lip out, not drop in), or stops right on the edge

## Island (`?island=hole`)
Two grey test holes on terrain, **playable with the putt only** (clubs come in 05; a full putt rolls about 21 m on fairway): a 40 m hole to a raised green with a bunker, and an 80 m hole with a valley, a pond, and a chasm crossed by a narrow land bridge. Par values are placeholders until clubs exist.

## Rules (from DESIGN.md decisions 6 and 11)
- Each shot = 1 stroke.
- Ball in water or out of bounds: back to your last spot, +1 stroke.
- Ball drops into the cup only if slow enough; too fast lips out.
- Hole ends when the ball is in (solo). The multiplayer timer and points scoring come in feature 07.

## Done when
- [ ] ball starts on the tee; stroke counter goes up by 1 per shot
- [ ] slow ball over the cup drops in; fast ball lips out
- [ ] water and out of bounds: ball returns to last spot, +1 stroke, with a clear message
- [ ] hole end shows strokes vs par (birdie, par, bogey…) and a scorecard
- [ ] next hole / retry works
- [ ] holes are pure data (adding a hole = adding a data file)
- [ ] features 01 and 02 tests still pass
- [ ] owner played it and approved

## Out of scope
Clubs, multiplayer, timer, power-ups, special surfaces.
