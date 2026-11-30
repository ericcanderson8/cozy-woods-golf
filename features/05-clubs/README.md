# Feature 05: Clubs

## What it is
Three clubs: putter (rolls along the ground), wedge (high lob, short), driver (long, low arc). Switch with 1/2/3 or the scroll wheel.

## Player experience
Every hole becomes a decision: drive far down the valley, carry the chasm, chip onto the raised green, then putt. Air shots should be readable: you can see roughly where the ball will land before you shoot.

## Contract
- needs: `ball`, `shoot` (01), `terrain` and surfaces (02), `hole` (03). Built **at the same time as 04 golfer**, so it does NOT depend on it: use the existing shot controls on this island, and give a small API the golfer can call later: `clubs.list`, `clubs.current`, `clubs.select(n)`, `clubs.suggest(distanceToCup, surface)`, and the launch for a given club + power + aim direction
- gives: `club` per player; `shoot(direction, power, club)`
- must also work if: an air shot hits a wall mid-flight, lands on a slope, or lands in water

## Island (`?island=clubs`)
A 200 m grey driving range on terrain with distance markers, a chasm to carry, a raised green on a plateau, and bunkers.

## Done when
- [ ] 1/2/3 and scroll switch clubs; the current club is clearly shown
- [ ] three clubs (decision 5): putter rolls up to ~30 m; chipper lobs high ~30–80 m; driver flies long and low ~150–180 m; full power = the club's max distance; non-putters get air automatically
- [ ] on stepping up, the game pre-selects the club that fits the distance to the hole; 1/2/3 or scroll switches; the current club is shown on screen
- [ ] aim preview shows the expected landing area for air shots
- [ ] ball bounces and rolls after landing, depending on surface and angle
- [ ] air shots stay deterministic (same shot = same result)
- [ ] features 01–03 tests still pass
- [ ] owner played it and approved

## Out of scope
Spin, wind, more than 3 clubs (could be decided later).

## Decide later (owner)
Scroll to switch: is it the same as camera zoom? Proposal: scroll zooms, 1/2/3 switches clubs.
