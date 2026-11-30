# Backlog

Small issues that don't block a feature. The owner decides when each gets fixed.

| # | Feature | Issue | How to reproduce | Status |
|---|---|---|---|---|
| 1 | 02 Terrain and surfaces | Boundaries between surfaces (green / fairway / rough) are jagged rectangles that follow the terrain grid; they should be smooth curves. Owner 2026-11-30: can be an artistic touch only (smooth the drawn edge; physics grid underneath may stay), as long as the drawn edge and the physics edge never disagree by more than a few cm. → art pass | Open `?island=terrain` and look at the edge of the green or the fairway from above | open (owner, 2026-11-30) |
| 2 | 01 Ball and putt | Right-click while aiming doesn't cancel the shot (aim controls get replaced in 04 anyway) | Aim, right-click, release | open |
| 3 | 03 Hole flow | The distance label above the flag sits right under the HUD status line or a message banner when seen from the tee or fairway, so the distance is partly hidden ('48 m' behind 'Stroke 4: drag back from the ball') | Open `?island=hole`, press F from the tee or the hole 2 fairway; see `playtest/shots/qa-h01-tee.png` and `qa-h11-tab-scorecard.png` | open |
| 4 | 03 Hole flow | The end card says '(incl. 2 penalty)' instead of 'penalties' | Hole 2: putt into the pond and the chasm, then hole out; see `playtest/shots/qa-h12-hole2-card.png` | open |
| 5 | 03 Hole flow | After holing out, the camera stays right at the flagstick, so the card's background is a close-up of the pole and terrain with no sense of the hole (cosmetic) | Sink any putt; see `playtest/shots/qa-h06-hole1-card.png` | open |
| 6 | 03 Hole flow | A very slow ball (0.7-0.9 m/s) whose centre only just clips the rim (0.116-0.125 m from the centre) lips out and is turned by up to 40 degrees. Realistic, but the owner may want to judge the feel | In Node, roll at hole 2's cup from 2.5 m on the +x side at about power 0.23 | open |
| 7 | Art / look | **Real cup:** the hole should be an actual hole cut into the green (recessed cup with a rim and liner), not a flat disc. Visual; the drop-in physics already exists. | Look at any cup on `?island=hole` | open (owner, 2026-11-30) → art pass |
| 8 | UI | **Redo the on-screen overlay** (stroke counter, messages, power bar, distance label, end card): owner doesn't like the current one but hasn't picked a direction. Plan: show 2–3 mock-up styles to choose from, like the art style board. Fold in #3, #4. | Any island | direction chosen 2026-11-30: D1 trail signs → build in the art/UI pass |
| 9 | Art / look | **Grass detail:** small grass tufts on the rough; colour variation (patches, mowing stripes, fringe ring) on fairway and green instead of flat colours. Visual only; must stay fast: draw only grass in view (tiles), thinner with distance (see art/ART-NOTES.md). | Any island | open (owner, 2026-11-30) → art pass |
