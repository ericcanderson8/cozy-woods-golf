# Feature 08: Knock-downs

## What it is
Cartoony ways to mess with each other (DESIGN.md decision 18): tackle/shove by running into someone, swing your club at a nearby player, hit them with your ball, ram them with a cart. A knocked-down golfer ragdolls for a moment, then gets up. Nobody is ever out of the game.

## Contract (draft)
- needs: golfer (04), carts (06), multiplayer (07)
- gives: `knockDown(golfer, impulse)`, a ragdoll-then-recover state, the four ways to trigger it, and a short immunity after getting up
- must also work if: several hits land at once, someone is knocked down while addressing the ball (the shot is cancelled), or a knock-down sends someone into water

## Done when (draft)
- [ ] each of the four knock-downs works and reads clearly
- [ ] ragdoll looks funny, not broken; the golfer always gets up
- [ ] immunity stops chain-knocking forever
- [ ] server decides hits; no "I hit him on my screen but nothing happened"
- [ ] earlier tests still pass; owner approved the feel

**To decide with the owner first:** how long you're down, immunity length, whether you can be hit while aiming, whether knock-downs can push you into water (and if that costs a stroke).
