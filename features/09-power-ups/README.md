# Feature 09: Power-ups

## What it is
Power-ups that add chaos: pick-up boxes on the course, plus better power-ups for players who are behind (DESIGN.md decision 12).

## Status
**Details to decide with the owner before building:** which power-ups, how many can be held, which key uses them, and how "behind" is measured.

## Ideas to discuss (not decided)
- Sticky ball (stops dead on landing)
- Big ball (heavier, bumps others harder)
- Ghost ball (passes through other balls for one shot)
- Freeze a rival's ball for 3 s
- Magnet cup (pulls your ball in when close)
- Bouncy ball

## Contract (draft)
- needs: multiplayer (feature 07), ball and shot (01)
- gives: `powerUp` held per player, `usePowerUp()`, pick-up boxes as a course piece

## Done when (draft)
- [ ] each power-up works solo and online, synced through the server
- [ ] players behind get better ones, but it stays fair
- [ ] earlier features' tests still pass
- [ ] owner played it with friends and approved
