# Feature 03: Clubs

## What it is
Three clubs: putter (rolls along the ground), wedge (high lob, short), driver (long, low arc). Switch with 1/2/3 or the scroll wheel.

## Player experience
Longer holes become a real decision: drive far, then chip close, then putt. Air shots should be readable: you can see roughly where the ball will land before you shoot.

## Contract
- needs: `ball`, `shoot`, `hole` (features 01, 02)
- gives: `club` per player; `shoot(direction, power, club)`
- must also work if: an air shot hits a wall mid-flight, lands on a slope, or lands in water

## Island (`?island=clubs`)
A long grey range with distance markers, a raised green, a wall to chip over, and water to carry.

## Done when
- [ ] 1/2/3 and scroll switch clubs; the current club is clearly shown
- [ ] putter rolls; wedge lobs high and short; driver flies long and low
- [ ] aim preview shows the expected landing area for air shots
- [ ] ball bounces and rolls after landing, depending on surface and angle
- [ ] air shots stay deterministic (same shot = same result)
- [ ] features 01 and 02 tests still pass
- [ ] owner played it and approved

## Out of scope
Spin, wind, more than 3 clubs (could be decided later).

## Decide later (owner)
Scroll to switch: is it the same as camera zoom? Proposal: scroll zooms, 1/2/3 switches clubs.
