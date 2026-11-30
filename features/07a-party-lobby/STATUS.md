# Feature 07a: Party lobby (network shell): status

**Status: ⏳ needs sign-off.** **Tests: 8/8 passed +3 minor in backlog.**
(For FEATURES.md row 07a. The owner's assistant updates FEATURES.md, because parallel builds would conflict on it.)

All 8 automated checklist items pass. The regression tests for the approved features 01, 02 and 03 also pass on this branch. The last item, "owner tested it with two or more tabs and approved", is yours.

Branch: `feature/07a-party-lobby` (worktree `golf-game-wt/07a-party-lobby`). It was built at the same time as the other features. Each one has its own worktree, branch and test port.

## How to start it

From the `golf-game-wt/07a-party-lobby` folder (or from `golf-game` once this branch is merged):

```
node server.js --port 8080
```

(or `npm start`). Then open **http://localhost:8080/?island=party** in **two or more tabs**. A friend on your network can use `http://<your-computer's-IP>:8080/?island=party`.

To test with lag added on the server for everyone: `node server.js --port 8080 --lag 100 --jitter 10`.

## What to try

1. **Tab 1:** type a name, type a party name, click **Create**. **Tab 2:** the party shows in the list (`name · host · 1/8`). Click **Join**.
2. Give both tabs the **same name**: the second one becomes "Name 2". Pick a **colour**. Colours other players already use are greyed out. The capsule on the grey island changes colour too.
3. Click **Ready up** in one tab and watch it change in the other.
4. As host, **Kick** a player. Then have the host click **Leave** and check that the other tab becomes host and gets the Start and Kick buttons.
5. **Refresh** a tab. It comes back into the party with the same name and colour. **Close** a tab. It drops out of the list for everyone.
6. **Fake lag:** set e.g. 200 ms ± 20 and click Apply (or press Enter). That tab's ping goes up for everyone. Setting 0 ± 0 turns it off. `?lag=120` in the URL also works.
7. Have everyone press Ready, then the host clicks **Start**. Every tab moves to the hole island (`?island=hole`), each still playing solo for now.
8. To test the 9th-player refusal you need 9 tabs: the 9th sees "Full" and gets a message if it tries.

## Checklist

| Item | Result | Evidence |
|---|---|---|
| create, list, join and leave parties; up to 8 players; the 9th is refused | ✅ pass | A created "QA Sunday". B saw `QA Sunday · host Ann · 1/8` and joined. 6 more tabs joined and all 8 showed 8 rows. The 9th tab saw `8/8 Full`, and clicking it gave `"QA Sunday" is full (8/8 players).` The party stayed at 8. When a player left, the 9th tab's list updated live to 7/8 and it could join. Two parties were listed side by side, and an empty party disappeared from the list. |
| names, colours and ready states update live in every tab | ✅ pass | Two players named "Ann" showed as "Ann" and "Ann 2" in every tab. All 8 tabs had different colour dots. A rename to "Zed" showed in all 8 tabs, and a second "zed" became "zed 2". Ready on and off showed in all 8 tabs. Colours other players used were disabled (7 of them). A freed colour could be taken, and the 3D capsule turned the same colour (#f2c12e). |
| host can kick and start; host leaving hands the host role to someone else | ✅ pass | Only the host had Kick and Start. The kicked player was told `You were removed from "QA Sunday".` and dropped out of every tab. Start stayed disabled until everyone, host included, was ready. When host A left, all 5 remaining tabs showed B as the only host, and B got Start and Kick. |
| disconnect and rejoin work | ✅ pass | A refreshed tab came back with the same name and colour and was listed once. A closed tab dropped out of the 4 other tabs, and a new tab rejoined from the list. A tab taken offline dropped out, then rejoined by itself once it was back online. |
| ping per player is shown; the fake-lag option works | ✅ pass | Every row shows `N ms`, and the status line shows your own ping. With 200 ± 20 on B, B's ping went from 1 to about 427 ms in every tab while A stayed at 1 ms. A `net.send` message took 205 ms, and serverTime was within 4 ms of the server. 0 ± 0 turned it off. `?lag=120` gave 247 ms. A server started with `--lag 100 --jitter 10` gave 213 ms, and the panel said "Server adds 100 ms ± 10 ms". |
| on Start every client receives gameStart and goes to the hole island | ✅ pass | All 5 tabs got `gameStart`, with the player list, their own id, names and colours. Each loaded `?island=hole` completely. The list then showed the party as "playing". There were 0 console errors. |
| reuses Linkbreak's party code (adapted), not a rewrite | ✅ pass | `server.js` has all 9 of Linkbreak's party structures (partyView, pushParty, withRid, sweepParties, partyList, broadcastList, list handler, join error ladder, heartbeat), with 53 long lines identical to Linkbreak's. `core/net.js` has all 6 of its client structures (outbox, SILENCE_MS, ping median, waiters, sendQ). Both files say they were adapted from Linkbreak. |
| earlier features' tests still pass | ✅ pass | See Regression below. |
| owner tested it with two or more tabs (or a friend) and approved | (owner) | Yours. |

The QA test is `features/07a-party-lobby/test.mjs`. It uses real mouse clicks and keyboard typing in up to 10 headless tabs. The last full run had 63 checks ok and 0 failures. Screenshots are `playtest/shots/qa-party-*.png` and the results are in `playtest/shots/qa-party-results.json`. These are local files and are not committed.

## Regression (approved features, on this branch, port 8803)

| Feature | Result |
|---|---|
| 01 Ball and putt | ✅ exit 0, all items PASS |
| 02 Terrain and surfaces | ✅ exit 0, all items PASS (includes "feature 01 tests still pass") |
| 03 Hole flow | ✅ 6/6 own items PASS. It ran with `--skip-old` because 01 and 02 had just been run on their own, so its "01 and 02 still pass" line shows FAIL only because of that flag. QA's full run of the 03 test, including 02 and 01, passed 7/7 with exit 0 (`playtest/shots/qa-party-old-tests.log`). |

## Known issues (minor, in BACKLOG.md as #21–#23)

- **#21:** The lobby panel stops updating while you are typing in a text box (name, party name or lag). It catches up when you click out of the box.
- **#22:** The "Ready ✓" button is hard to read while the mouse is over it (white text on light grey). This can be fixed in the UI redo (#8).
- **#23:** The "Full" button in the party list can still be clicked. It gives the right refusal message, but it could be greyed out instead.

## Questions for the owner

1. **Start rule:** right now the host can press Start only when every player, the host included, is ready. Should the host be able to start once everyone else is ready, without readying up themselves?
2. **Rejoin after a disconnect:** a dropped player comes back as a new player with the same name, colour and party. Once real games are running (feature 07), should their place in a hole be held for a while (and for how long), or do they simply rejoin from the lobby?
