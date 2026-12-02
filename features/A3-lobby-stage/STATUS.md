# Feature A3: lobby stage (golfers on pads), status for the owner

**Status I would set in FEATURES.md:** ⏳ needs sign-off (mock-up A "Clubhouse lawn", with no dev circle)
**Tests:** 7/7 passed +2 minor in backlog (#49, #50). Full flat regression 11/11 feature tests passed on the GPU (port 8703): the 9 the runner picks (29 min) plus A2 and A3 run with `--only A2,A3` (5 min), because the runner skips A2 (backlog #51).

(FEATURES.md is not edited here because other features are being built at the same time. The owner's assistant copies this line across.)

The last checklist item, "The owner played it and approved the look", is yours.

## How to start it

```sh
cd /Users/ericanderson/Documents/workspace/golf-game-wt/A3-lobby-stage
node server.js --port 8703
```

- **Lobby:** open **http://localhost:8703/** (the plain address is `?island=party`). Open it in 3 tabs to see a party.
- **Lag controls (dev only):** **http://localhost:8703/?dev=1**
- **No art:** **http://localhost:8703/?art=0** (capsule golfers; the lobby still works)
- **Fill a party of 8 with bots:** `node playtest/dev-lobbystage.mjs 8703` (screenshots go to `playtest/shots/dev-a3-*.png`).

## What to try

1. One tab: the party board is open on the right, CREATE is bottom-left, the Locker is bottom-right, and your golfer stands big on the glowing log pad with three "+ Open spot" pads.
2. Pick another character and colour in the Locker: your golfer changes at once.
3. Open 2 more tabs and join the party: their golfers appear on the pads beside you. Change a colour in another tab and watch it change in yours. Taken colours are dimmed.
4. Press READY UP (it becomes "READY ✓ click to stand down"); as host, START unlocks when everyone is ready.
5. Bring the party past 4 (bot script above): players 5–8 stand on the smaller back-row pads.
6. Look at the top bar: "Cozy Woods Golf", "Parties (n)", your name with Rename, and the ping badge. There is no dev circle.
7. Press START: the "Teeing off…" banner shows and the game starts, with the lobby stage cleaned up.

## Checklist

| # | Item | Result | Evidence |
|---|------|--------|----------|
| 1 | The lobby matches the mock-up at 1600×900 in all three states | ✅ pass | Side by side with A-1/A-2/A-3: `playtest/shots/qa-a3-cmp-1.png`, `-2.png`, `-3.png`. Solo, party of 3 and party of 8 all match the mock-up layout; READY UP toggles; no overlaps. |
| 2 | No dev circle; lag controls only show with `?dev=1` and still work there | ✅ pass | Plain address: no "dev" text, one round badge (ping), `#pl-lag/#pl-jit/#pl-lagapply` present but hidden. With `?dev=1`: visible; 120/20 + Apply set the fake lag, and ping rose to 264 ms. |
| 3 | Real 3D golfers on pads; character/colour change live; other tabs' changes show up | ✅ pass | Real models in a party of 3. Picking The Pro and a purple colour changed the pixels over your pad. Another tab's change to The Rambler / red showed in the first tab. `?art=0` shows capsules and CREATE / READY UP work. |
| 4 | Front row holds 4; players 5–8 on the back row; empty slots show "+" | ✅ pass | Solo: 3 "+" slots. Party of 3: one "+". Party of 4: no "+", no back pads. Party of 5: one back pad. Party of 8: back-row golfers smaller and higher (187–194 px vs 246–326 px). Someone leaving removes their pad cleanly. |
| 5 | Nothing overlaps or goes off-screen at 1280×720, 1920×1080, 2560×1440 with 8 players and long names | ✅ pass | Also checked 1366×768, 1440×900, 1600×900; board closed and open: 0 overlaps, 0 off-screen, 0 clipped text. Every plank sits over its own golfer. Shots: `qa-a3-6-party8-<w>.png` and `-board.png`. (One plank hides while the board is open on small screens; see known issues.) |
| 6 | 60 fps with 8 golfers; stage disposed when the game starts | ✅ pass | 60.3 fps with 8 golfers at 1600×900 on Metal. On Start the WebGL context is lost and the canvas removed before play loads; `?island=play` has no lobby stage. No console errors. |
| 7 | The full suite passes, especially 07a, 07 and A2 | ✅ pass | Hand-off regression: 01, 02, 03, 04, 05, 05b, 07, 07a, A1 all pass (29 min), then A2 and A3 pass (5 min). |
| 8 | The owner played it and approved the look | ⏳ yours | |

## What changed outside the feature folder

- `features/07a-party-lobby/lobby-ui.js` and `island.js`: the lobby DOM and CSS are now mock-up A. Every id and `data-` attribute the tests use is kept.
- `features/07a-party-lobby/test.mjs` and `features/07-multiplayer/test.mjs`: they open the lobby with `&dev=1`, because the lag controls are now hidden without it.
- `features/A2-ui-trail-signs/test.mjs`: its lobby check reads the name planks instead of the old members' paper card, which is gone in mock-up A.
- `playtest/dev-lobbystage.mjs`: the developer's playtest script (1, 3, then 8 players with bots).
- No change to party or network behaviour, rules, physics, `core/net.js`, `server.js`, the game server or `core/art/`.

## Known issues (in BACKLOG.md)

- **#49 (minor):** with the party board open at 1280×720 or 1440×900 with 8 long-named players, Bartholomew_Putt's plank hides because it has no free space, while his golfer is still visible. Closing the board brings it back. See `playtest/shots/qa-a3-6-party8-1280-board.png`.
- **#50 (test flake, same as #48):** the 07a test failed once in QA under load (a click found no element) and passed on a rerun and in this hand-off run.
- **#51 (test runner):** `playtest/regress.mjs` doesn't pick up a "✅ merged" status, so the full run skips A2. A2 was run separately here and passed.

## Open questions for the owner

1. The lag controls are now hidden unless the address has `?dev=1`, so the 07a and 07 tests now open the lobby with `&dev=1`, and the A2 lobby check now reads the name planks instead of the old members' paper card (that card is gone in mock-up A). These go beyond changing lobby text. Are these test edits OK?
2. Party names are shortened by the server ("Golfer-687's party" shows as "Golfer-687's par"). That is existing server behaviour, which this feature must not touch. Should it be raised separately?
3. The party board's Join button stays disabled while you are already in a party, as in the mock-up. Full and Playing still respond to a click with the server's message, as today. Is that right?
4. When the party board is open on smaller screens (1280×720, 1440×900) with 8 players, a plank with no free space hides until the board is closed. That's Bartholomew's at both sizes, while his golfer is still visible; Fairway's plank also hides because his golfer is under the board. Is it OK for names to hide while the board is open, or would you rather they shrink?
