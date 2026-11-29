# Feature 06: Obstacles

## What it is
A kit of course pieces for building holes: ramps, moving blockers, loops, launchers, water, and more. Each piece is its own module with its own test.

## Status
**Details to decide with the owner before building:** which pieces are in the first kit.

## Ideas to discuss (not decided)
- Ramp and jump
- Moving blocker (slides or spins)
- Windmill-style rotating blades
- Loop-the-loop
- Launcher / bumper (yellow)
- Conveyor belt
- Tube or tunnel
- Sand (slows the ball) and rough (slows rolling)
- Elevator platform

## Contract (draft)
- needs: ball physics (01), hole data format (02)
- gives: each piece as a data-placeable module with size, position and settings
- must also work if: several balls hit a moving piece at once (multiplayer)

## Done when (draft)
- [ ] each piece behaves the same every time (deterministic, server and client agree)
- [ ] each piece has its own island test
- [ ] owner played each piece and approved
