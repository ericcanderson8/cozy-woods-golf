# Feature 05b: Golfer with clubs (joining 04 and 05)

## What it is
Features 04 (golfer on foot) and 05 (clubs) were built at the same time, separately. This joins them: you walk up to your ball as the golfer, the game picks the club for the distance, and you drive, chip or putt with the golfer's controls (look = aim, hold and pull the mouse back for power). Also moves the clubs' landing rule into the shared physics, and fixes the cliff-climbing bug before courses are built.

## Contract
- needs: golfer (04), clubs (05; API in features/05-clubs/API.md), hole flow (03), terrain physics (02)
- gives:
  - on `?island=golfer`: pressing E at the ball calls `clubs.autoSelect(distanceToCup, surface, rise)`; 1/2/3 and scroll switch clubs (Shift+scroll zooms, as in 05); the selected club and "suggested" tag are shown
  - the shot uses `clubs.shoot(direction, power)` from the golfer's aim and pull-back power; the swing animation's impact moment still starts the ball
  - air-shot preview: the landing ring and flight arc from 05 shown while pulling back
  - the golfer runs after air shots exactly as after putts (ball marker, fly-over)
  - **shared physics:** the air-shot first-landing rule (05's "pitch mark" grip) moves into feature 02's terrain physics as an option the sim applies itself, so the multiplayer server (07) gets it for free; `clubs.step()` then just calls `sim.step()`. Behaviour must stay identical (05's test still passes)
  - **backlog #10 fixed:** the golfer can't walk up slopes steeper than `maxGrade`, however small each step's rise is (no climbing cliffs or the rock bank)
- must also work if: the ball lands on a slope above the golfer, the golfer is in sand or rough when addressing (power kept applies), or the player switches clubs mid-pull (cancel the pull, or apply on release; pick one and say which)

## Island (`?island=golfer`)
Give the golfer island a full-length test hole that needs every club: about 160 m, a drive over a chasm, a chip up to a raised green, then putts. Keep the 95 m hole too (press N to switch).

## Done when
- [ ] stepping up pre-selects the suggested club; 1/2/3 and scroll switch; the club is shown
- [ ] driver, chipper and putter shots all work from the golfer's controls, with the landing preview for air shots
- [ ] a full 160 m hole can be played on foot with all three clubs
- [ ] the landing rule lives in feature 02's physics; 05's distances and test results are unchanged
- [ ] the golfer can't climb slopes steeper than maxGrade (cliffs, the rock bank); normal hills still walkable
- [ ] deterministic and runs in Node
- [ ] tests for 01, 02, 03, 04 and 05 still pass
- [ ] owner played a full hole with clubs on foot and approved

## Out of scope
Art (golfer models, grass, D1 UI), carts, multiplayer.
