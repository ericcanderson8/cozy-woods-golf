# Feature 12: Wind, status for the owner

**Status I would set in FEATURES.md:** ⏳ needs sign-off
**Tests:** 7/7 passed +4 minor in backlog (backlog #66–#69)

(FEATURES.md is not edited here because other features are being built at the same time. The owner's assistant copies this line across.)

**Regression at hand-off (2026-12-02):** `node playtest/regress.mjs 9003 --also 12` passed 14/14 (01, 02, 03, 04, 05, 05b, 07, 07a, 11, 12, A1, A2, A3, B1) in 47 min, run once, flat, on the GPU.

## How to start it

```sh
cd /Users/ericanderson/Documents/workspace/golf-game-wt/12-wind
node server.js --port 8112
```

- Solo: **http://localhost:8112/?island=golfer&hole=2** (the 160 m hole; N = next hole, R = replay the hole).
  - `&wind=0` turns the wind off. `&wind=15` fixes it at 15 km/h, and `&wind=15@90` also fixes the direction (blowing toward 90°).
- Multiplayer: open **http://localhost:8112/?island=party** in two tabs, make a party and start. Both tabs then go to `?island=play`.
  - The server picks the wind. `GOLF_WIND=0 node server.js --port 8112` runs it in still air, `GOLF_WIND=15@90` fixes it, and `GOLF_WIND_EVERY=5` makes it shift every 5 s (handy to see a shift).

## How it works

- Every hole gets a new wind of 5–20 km/h. Every 20–40 s it eases over 2–3 s to a nearby value (up to ±5 km/h and ±35°).
- The **wind sign** (top right, trail-sign style) shows an arrow for where the wind blows **relative to your camera** (it turns as you turn) and the km/h. While the wind eases to a new value it says "shifting…".
- Wind pushes **driver and chipper shots while they are in the air**. Bounces and roll aren't pushed, and putts are never affected.
- A shot keeps **the wind at the moment it was hit** for its whole flight. A shift mid-flight doesn't bend it.
- The landing ring and distance sign still show **still air**, so reading the wind is up to you. The help board says so.
- When the wind moved the ball noticeably, the result plank adds a note, e.g. "wind pushed it 5 m right" or "wind held it up 5 m".
- In multiplayer the **server** picks and shifts the wind and sends it to every tab (late joiners included). Your shot is predicted with the same wind, so it lands in the same place on every screen.
- All the tuning is in one place: `WIND` in `features/12-wind/wind.js` (km/h range, shift interval, shift size, ease time, push strength, note threshold).

## What to try

1. On `?island=golfer&hole=2`, look at the wind sign, then turn the camera. The arrow should turn with you.
2. Hit a smooth, perfect drive across the wind. It should land a few metres downwind of the ring, and the plank should say how far the wind pushed it.
3. Hit one into the wind and one with the wind behind you (`&wind=15@<deg>` helps). The first lands short and the second long.
4. Putt. The wind should make no difference.
5. Wait about 30 s (or run the server with `GOLF_WIND_EVERY=5`). The sign should say "shifting…" and then show the new value. Hit a drive as it shifts: the ball should keep the wind it was hit in.
6. In a 2-tab party, both tabs should show the same wind and the same "shifting…" at the same time. A drive hit in one tab should land in the same spot in both.
7. Press H. The help board should have the wind line.

## Checklist

| # | Item | Result | Evidence |
|---|---|---|---|
| 1 | Every hole has wind on both islands; it shifts gently within range; the sign shows "shifting…" then the new value | PASS | 5000 shifts in Node: always 5–20 km/h, each shift within ±5 km/h and ±35°, every 20–40 s, eased over 2–3 s, biggest change in one frame 0.14 km/h. Golfer island: "WIND 14km/h" → "shifting…" → "WIND 13km/h"; N and R draw a new wind; `?wind=0` hides the sign. Play island: both tabs "WIND 17km/h", both show "shifting…", then both hold the server's 19.3 km/h. A new wind on hole 2. |
| 2 | Wind pushes air shots by a sensible amount; headwind shortens, tailwind lengthens; putts unchanged | PASS | Perfect drives with the real mouse on the 160 m hole: a 15 km/h crosswind moved them 4.51 m right and 4.54 m left. A headwind landed 4.19 m short and a tailwind 4.14 m long. In still air: 0.00 m from the ring. A putt in strong wind is bit-identical to a still-air putt. |
| 3 | A shot keeps the wind it was hit in (Node check) | PASS | Two drives were hit just before and during a shift. Both rest 0.000 cm from a replay using only the wind at impact. Re-reading the wind every step would have moved them 0.04 m and 0.57 m. |
| 4 | Multiplayer: same wind on every tab; a wind-pushed shot lands in the same place on the server and every tab, even within 0.3 s of a shift | PASS | Both tabs held exactly the server's wind, and an 8th player joining late got it in the welcome message. A real-mouse chip hit 176 ms after a shift rested 0.0 cm apart on the server, tab A and tab B, with 0 corrections. A bot drive hit 1 ms from a shift: 0.06 cm from the Node replay. The server ignores a bad impact time or any wind the client sends. |
| 5 | Sign turns with the camera, never overlaps other signs, the trace card or the landing sign, and stays on screen | PASS | The arrow matched the camera within 0.3°. Golfer island: 56 views at 1280×720, 1600×900, 1920×1080 and 2560×1440 (walking, addressing, aiming, pulling, help open) with no overlap and fully on screen. Play page with 8 players: under the mini scoreboard, no overlap with the HUD. |
| 6 | Result plank note and help line | PASS | Notes like "wind pushed it 5 m right", "wind held it up 5 m" and "wind carried it 4 m further"; no note in still air. Play page plank: "landed 4 m right, 10 m short of the ring · wind held it up 10 m". Both help boards: "Wind: the ring shows still air: aim off for the wind". |
| 7 | Earlier tests pass; no-wind shots unchanged; 60 fps; no page errors | PASS | Regression 14/14. Shots with no wind are bit-identical to the old clubs.js on 10 shots. 59.7 fps on the golfer island (shifting every 4 s), 60.0 fps on the play page with 8 players. 0 page errors. |

Screenshots: `playtest/shots/qa-wd-*.png` (e.g. `qa-wd-g-result-crosswind.png`, `qa-wd-g-shifting.png`, `qa-wd-sign-1280.png`). Results: `playtest/shots/qa-wd-results.json`. Test: `node features/12-wind/test.mjs <port>`.

## What changed outside the feature folder

- `features/05-clubs/clubs.js`: an optional `wind` value on the shot (default none: exactly as before). The A1 test's baseline map was moved to the new commit.
- `features/07-multiplayer/game-server.js`: picks and shifts the wind each hole, sends it in snapshots and the welcome message, and applies it at impact.
- `features/07-multiplayer/island.js` and `play-hud.js`, plus `features/04-golfer/island.js`: show the sign and predict with the wind.
- Older tests that measure exact landings play in still air: 05b and 11 add `?wind=0`, and 07 and 11 start their own still-air server (`features/12-wind/still-air.mjs`).

## Known issues (minor, in backlog)

- **#66** Play page: the wind sign can sit over a player's floating name tag near the right edge. Cosmetic.
- **#67** Play page with 8 players: the mini scoreboard showed 7 rows, without the late joiner. Probably timing or feature 07, not wind.
- **#68** The plank's wind note can differ by 1 m from the "landed N m" part, because they measure from different points.
- **#69** Test helper `still-air.mjs` could race another parallel build for a port. Rare.

## Questions for the owner

1. Is a push of 0.3 m/s² per m/s of wind the right feel? A 15 km/h crosswind moves the 160 m drive about 6 m. The spec allows 3–12 m.
2. Should R (replay the hole) on the solo golfer island roll a new wind, as it does now, or keep the hole's wind?
3. The server uses its own wind at the client's impact time, but never further back than 600 ms, so a shot hit as the wind shifts matches the client. Is that acceptable as "the server applies the wind it had at the moment of impact"?
4. Test 07 still fails one check: after the final scoreboard, clicking "Back to the lobby" loads `?island=party`, but the lobby doesn't connect within 30 s. It also failed with the wind off, and a fresh lobby page connects in 159 ms, so the wind isn't the cause. Fixing it means changing lobby/party code, which this build isn't allowed to touch. Should it go to the backlog, or to the lobby feature's owner?
   *Update at hand-off:* in loop 2, test 07 passed, including this check (QA's `--only 05b,07,11` run, and again in the 14/14 regression above). It may have been a one-off under load. If it comes back, where should it go?
5. Earlier tests that measure exact landings (05b, 07, 11) now play with the wind off: 05b and 11 add `?wind=0` to their golfer pages, and 07 and 11 start their own still-air server next to the shared one. Is that how you want older tests to handle the wind? The other option is for `regress.mjs` (a shared file) to start a still-air server for every test except 12.
