# Feature 10: Special surfaces

## What it is
Unusual surfaces for special holes (DESIGN.md decision 16): ice (the ball slides far), mud (the ball stops dead), and bounce pads (launch the ball).

## Status
**Details to decide with the owner before building:** where these appear (only special holes, or anywhere?), and how strong each one is.

## Contract (draft)
- needs: terrain and surface map (feature 02), ball physics (01)
- gives: three more surface types for the surface map, plus bounce pads as a placeable piece
- must also work if: several balls hit a bounce pad at once (multiplayer)

## Done when (draft)
- [ ] each surface behaves the same every time (deterministic; server and client agree)
- [ ] each has its own island test
- [ ] earlier features' tests still pass
- [ ] owner played each one and approved
