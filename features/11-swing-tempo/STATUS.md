# Feature 11: Swing tempo (option C), status for the owner

**Status I would set in FEATURES.md:** ⏳ needs sign-off
**Tests:** 7/7 passed +4 minor in backlog (backlog #61–#64)

(FEATURES.md is not edited here because other features are being built at the same time. The owner's assistant copies this line across.)

**Regression at hand-off (2026-12-01):** `node playtest/regress.mjs 8903` passed 9/9 (01, 02, 03, 04, 05, 05b, 07, 07a, A1) in 30 min on the GPU. A2 is marked "✅ merged" on this branch, so the full run skips it (same problem as backlog #51, already fixed on main). I ran it separately with `--only A2`, and it passed. That makes 10/10 earlier feature tests passing.

## How to start it

```sh
cd /Users/ericanderson/Documents/workspace/golf-game-wt/11-swing-tempo
node server.js --port 8111
```

- Solo: **http://localhost:8111/?island=golfer** (95 m hole). For the 160 m hole, add `&hole=2` or press N.
- Multiplayer: open **http://localhost:8111/?island=party** in two tabs, make a party and start. Both tabs then go to `?island=play`.

## The swing

Walk to your ball and press **E**. The mouse aims as before. Then **hold the left button, pull the mouse back** (toward you) for power. The power bar and the `~N m` estimate work as before. Then **push it forward** to hit.
- **Tempo:** a smooth push takes about 0.15–0.29 s. A push that is quicker (rushed) or slower than that loses distance.
- **Straightness:** if the push drifts sideways, the ball starts off line and curves that way (a hook or slice). Putts miss gently and never curve.
- **Right-click** or **Esc** cancels a swing.
- While you swing, the **stroke trace** card shows your back path and forward path. After the shot, a **result plank** says what happened, for example "Rushed · pulled left / landed 12 m left of the ring".
- **Your fix:** the landing sign (the ring's distance plank) now moves out of the trace card's area so the two never overlap. Neither one is hidden.
- All the tuning is in one place: `SWING` in `features/11-swing-tempo/swing.js` (tempo window, miss size, curve, power loss, putt scale).

## What to try

1. On `?island=golfer&hole=2`, take a driver and make a smooth, straight swing. It should land on the ring.
2. Make a quick, jerky push, then a slow one. Both should come up short, and the plank should say "Rushed" or "Too slow".
3. Push forward while drifting right, then while drifting left. The ball should start off line and curve the same way.
4. Aim far left, far right, near and far, at a few window sizes. The landing sign should never sit on the swing trace card.
5. Putt with a crooked push. It should miss only a little and not curve.
6. Start halfway into a swing, then right-click or press Esc. Nothing should be hit.
7. In a 2-tab party, hit a crooked drive in one tab. The ball should curve the same way and stop at the same spot in both tabs.
8. Clear site data (or use a private window) and press E for the first time. The "How to swing" tip should appear once. Press H to see the swing line on the help board.

## Checklist ("Done when")

| # | Item | Result | Evidence |
|---|------|--------|----------|
| 1 | Swing C works on `?island=golfer` (both holes) and `?island=play`: hold, pull back, push forward hits; pull length sets power; right-click/Esc cancels | ✅ pass | Both golfer holes hit. A 100 px pull gave power 0.38 and a 200 px pull gave 0.77 (exactly double). Right-click and Esc both cancelled (strokes stayed 0), and letting go early showed "No swing". On the play page: E addresses, right-click and Esc cancel, and a full swing hits. With the CPU slowed 20x (about 33 fps), 3 of 3 swings still hit with the full backswing power. That includes one where the button was let go in the same frame as the push. |
| 2 | A smooth, straight push lands on the ring (within ~2 m on the 160 m hole's drive); a rushed/slow push lands short; a crooked push starts off line and curves the matching way; putts miss gently and never curve | ✅ pass | A smooth drive (237 ms) landed 0.00 m from the ring centre (112.7 m). Rushed (118 ms) landed 3.3 m short, and slow (711 ms) 37.4 m short. Pushed right: it started 1.99° right with curve +1.68 and landed 9.0 m right (the start line alone gives 3.9 m). Pulled left landed 9.1 m left. The same crooked push on a putt gave curve 0 and a start line of 0.70°. |
| 3 | The landing sign never overlaps the stroke trace at 1280×720, 1600×900, 1920×1080, aiming in several directions | ✅ pass | Measured from the sign in the 3D scene: 0 overlaps in 135 aims (3 sizes × driver and chipper × 5 directions × 3 pull lengths). The sign was always fully on screen, and the clamp moved it 22 times. A stress test that forced the card to the middle of the screen still had no overlap. Screenshots: `playtest/shots/qa-sw-sign-*.png` (for example `qa-sw-sign-1920-h2-chipper-right-260.png`). |
| 4 | Result plank after every shot, and the first-time swing tip; the help board explains the swing | ✅ pass | Every drive and putt showed a result plank, for example "Perfect! / landed right on the ring" and "Smooth · pushed right · slice / landed 8 m right, 12 m short of the ring". The tip shows on the first address and not again after a reload. The swing line is on the help board on both the golfer island and the play page. |
| 5 | Multiplayer: curve in shared physics; server rejects out-of-range values; curved shot lands in the same place on server and every tab; Node determinism | ✅ pass | In Node, the same curved chip run twice gave identical paths (859 steps), and curve 0 is bit-identical to no curve for all 3 clubs. The server rejected 6 of 6 bad curves (5, -2.21, a string, NaN, a curve on a putt, 1e9). A play-page curved shot (curve 1.82) stopped 0.0 cm apart on the server and tab A, with tab B 1.2 cm from A. The prediction needed 0 corrections. |
| 6 | All earlier feature tests pass, updated only where they drive the old pull-and-release; curve 0 unchanged | ✅ pass | Hand-off regression: 9/9 in the full run, plus A2 alone, so 10/10. Curve-0 paths are bit-identical to before. |
| 7 | 60 fps on the GPU; no page errors | ✅ pass | Golfer island at 1280×720 on Metal averaged 59.8 fps over 2970 frames (95th percentile frame 18.4 ms). There were 0 page or console errors on any page. |

The feature test is `node features/11-swing-tempo/test.mjs <port>` (QA ran it with `--skip-old`, and all 7 groups passed).

## Known issues (minor, in BACKLOG.md)

- **#61** At 1280×720, after a putt on hole 1, the result plank slightly covers the bottom of the pin's "80 m" sign. Cosmetic (`playtest/shots/qa-sw-g-putt.png`).
- **#62** The putt plank can sound contradictory: "Smooth · pushed right" followed by "rolled 8.1° left of your line". The slope turned the ball back.
- **#63** A full-miss drive lands about 9 m offline. The spec aimed for about 12–20 m. This is a tuning choice: raise `missYawDeg` / `missCurve` in `SWING` if you want bigger misses.
- **#64** Test only: with the CPU slowed 20x, the test robot's mouse is too slow to make a "smooth" push. This is not a game bug.
- On this branch, `regress.mjs` skips A2 because of its "✅ merged" status (same as #51, which is already fixed on main). A2 passes when run alone.

## Questions for you

1. The hook or slice curve only acts until the ball first lands; bounces and rolling after that are not bent. Is that how you want it, or should the curve keep acting on later bounces too (the shot lab kept it on while the ball was in the air)?
2. A slow push is punished hard: a 0.7 s push loses about 35% of its power (37 m short on the 160 m hole). Do you want it softer, for example by raising `tempoShort`, `tolMs` or `idealMs` in `SWING`?
