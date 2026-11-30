# Feature 06: Golf carts

## What it is
Free golf carts on the course (DESIGN.md decision 19): parked at each tee and along the course; anyone can drive, others can ride along or steal one. Faster than running, but you must get out to hit.

## Contract (draft)
- needs: golfer (04), terrain (02), hole (03)
- gives: `cart` (position, speed, driver, passenger seats), get in and out (E), driving physics on the heightfield (tips on very steep slopes? to decide), cart spawn points as part of hole data, carts respawn at the tee if abandoned or lost in water
- must also work if: the cart drives into water or a chasm, two golfers try to get in at once (multiplayer), the cart is on a slope when you get out

## Done when (draft)
- [ ] drive, steer, brake and reverse feel good on hills; a cart is clearly faster than running
- [ ] get in, get out, ride as a passenger
- [ ] cannot shoot from inside the cart
- [ ] a lost cart respawns
- [ ] deterministic and runs in Node
- [ ] earlier tests still pass; owner approved the feel

**To decide with the owner first:** cart speed, whether carts can flip, how many seats.
