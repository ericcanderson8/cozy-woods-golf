# Feature 07: Multiplayer, status for the owner

**Status I would set in FEATURES.md:** ⏳ needs sign-off
**Tests:** 10/11 passed +5 minor in backlog (backlog #32–#36). The one item not fully passed is minor: the chosen character isn't visible yet (#32).

(FEATURES.md is not edited here because other features are being built at the same time. The owner's assistant copies this line across.)

The last item on the checklist, "owner played it with at least one friend and approved", is yours.

## How to start it

```sh
cd /Users/ericanderson/Documents/workspace/golf-game-wt/07-multiplayer
node server.js --port 8094
```

Then open **http://localhost:8094/?island=party** in two or more browser tabs, or have a friend on the same Wi-Fi open `http://<your computer's IP>:8094/?island=party`. In each tab, type a name and pick a colour and a character. One tab creates a party and the others join it. Everyone except the host presses Ready, then the host presses **Start**. Every tab moves to **`?island=play`** together and lands on hole 1 (95 m), followed by hole 2 (160 m).

To try it with lag, start the server with fake lag added to every message in both directions:

```sh
node server.js --port 8094 --lag 75        # 75 ms each way = 150 ms round trip
```

You can also use the lobby's own fake-lag box for a single tab.

Controls are the same as 05b: **click** to capture the mouse, **Esc** frees it. **WASD** walks, **Shift** runs, **Space** jumps. **E** at your ball steps up to it. **1/2/3** or **scroll** changes club. **Hold the left button and pull back**, then release to hit. **V** flies over the hole. **Hold Tab** to see the scoreboard.

## What to try

1. Start a 2–3 tab party. Check that every tab shows every golfer in their chosen colour with a name tag, and that all balls start side by side on the tee.
2. Hit your shot. It should leave at once, even with `--lag 75`. In another tab, the same ball should fly the same way a moment later.
3. Putt into a friend's ball on the green. It should get knocked away, and once both balls stop they should be in the same place on every tab.
4. Run around and swing in one tab while watching from another. The other golfer should run and swing smoothly.
5. Sink it in one tab. A **45 s** timer should start for everyone. Let it run out in another tab: that player gets par + 3 and no order points. The scoreboard between holes and the final board should be identical in every tab, and the final board has a **Back to the lobby** button.
6. Close a tab in the middle of a hole. The others see that player as "away" with a 60 s countdown and keep playing. Reopen the tab within the minute: you're back with the same ball and the same strokes.
7. While a game is running, open a new tab in the lobby and click the party marked "Playing" to join late (see question 3).

## Checklist ("Done when")

| Item | Result | Evidence |
|---|---|---|
| A disconnected player's place is held for 1 minute and they can resume; after that it's released | ✅ pass | Bots at 75 ms each way: the dropped player's ball and strokes stayed put and the others saw "away" until +60000 ms. The player reconnected after 8.4 s as the same player and its next shot counted. A player who stayed away was released at +60005 ms, removed from the board and refused on return. Browser: Ben closed the tab, showed as "(away)", reopened the page and got his ball back 0.00 m from where it was held. |
| Host presses Start and every player lands on the same hole, as their chosen colour and character | ⚠️ minor fail | All 3 tabs landed on `?island=play` at hole 1 and saw all 3 players, each golfer drawn in its chosen colour on every tab. The chosen characters reach the game state (puddle / pro / brock). **However, the character itself isn't visible:** every greybox golfer is the same model, and the tag shows only the player's name (backlog #32, question 7). |
| All players see the same balls in the same places at 0, 50 and 150 ms lag | ✅ pass | At rest, the worst gap across the three tabs was 2.9 cm. Stroke counts agree. The server's result matches the same shot run in Node within 0.05 cm. |
| Your own shot starts immediately, even at 150 ms lag | ✅ pass | Cy at 150 ms each way saw his ball move 327 ms after release (a 191 ms downswing plus headless frame time), 378 ms before the server confirmed it. Ada at 0 ms took 305 ms, about the same. |
| Ball-to-ball bumps look the same on every screen | ✅ pass | Ada putted into Ben's ball with real mouse input. All 3 tabs got the bump and Ben's ball moved 0.19 m. After correction, both balls rested within 0.1 cm of each other across the tabs. |
| Every player's golfer is visible running and swinging on every screen | ✅ pass | Each tab saw every other golfer run and swing (6–24 frames each). Name tags showed on every tab (`playtest/shots/qa-mp-06-running-B.png`, `qa-mp-03-bump-B.png`). |
| 45 s timer, penalty, points per decision 24, identical scoreboard | ✅ pass | Points table and penalty checked in Node. Hole end came exactly 45000 ms after the first finish. The idle player scored par + 3 for −1 point. Between-holes and final boards were identical on all tabs (`qa-mp-13-final-B.png`). "Back to the lobby" returned to the lobby (`qa-mp-14*.png`). |
| Disconnect mid-hole: the game continues for the others | ✅ pass | With players gone, the server kept stepping and the others kept shooting. With Ben's tab closed, Ada kept getting updates and walked 2.48 m, and Cy saw her move. |
| Can't cheat by sending a fake ball position | ✅ pass | Fake ball and golfer position messages left the server's ball unchanged. A shot claiming a spot 40 m away was refused. A valid shot with a fake ball position rolled from the real spot. Shots with absurd power, a made-up club or a NaN direction were refused. |
| Tests for 01–05b and 07a still pass | ✅ pass | See "Regression" below. |
| A headless 4-player bot match completes both holes with consistent scores | ✅ pass | 4 bots finished both holes in 57.6 s. The final board was identical on all 4 clients (14 / 14 / 10 / 8 points) and matched decision 24 recomputed from the events. 3 bumps happened. |
| Owner played it with at least one friend and approved | ⏳ yours | |

QA logs: `/private/tmp/claude-501/-Users-ericanderson-Documents-workspace/d1098f9c-f0ee-4303-b813-9134063f2357/scratchpad/qa-run1.log` … `qa-run4.log`. Screenshots: `playtest/shots/qa-mp-*.png`. QA test: `node features/07-multiplayer/test.mjs <port>` (add `--skip-old` to skip the earlier features' tests).

## Regression

Integrator run on 2026-11-30 on this branch (`feature/07-multiplayer` at 2b2139a), with the server on port 9003 and each test run in full (earlier features' tests nested inside, no `--skip-old`). Logs are in `/private/tmp/claude-501/-Users-ericanderson-Documents-workspace/d1098f9c-f0ee-4303-b813-9134063f2357/scratchpad/integ07/`.

| Feature | Exit | Result |
|---|---|---|
| 01 Ball and putt | 0 | 10/10 pass |
| 02 Terrain and surfaces | 0 | 10/10 pass |
| 03 Hole flow | 0 | 7/7 pass |
| 04 Golfer | 0 | 10/10 pass, including its nested 03/02/01 run |
| 05 Clubs | 0 | 8/8 checklist items pass. Its 2 "(backlog, not a checklist item)" FAIL lines are the existing backlog #17, #18 and #20. |
| 05b Golfer with clubs | 0 | 7/7 pass, including its nested 04 and 05 runs |
| 07a Party lobby | 1 | 7/8 pass. The only failing item is "on Start every client ... goes to the hole island": the test waits for `?island=hole`, and every tab went to `?island=play` as feature 07's spec requires. Because the URL wait fails, the test never reads the gameStart message, which is why it logs "null players". 07's own test checks the new destination and the gameStart contents (Part C). This fails by design, so it isn't counted as a regression (backlog #33, question 6). |

No real regressions. 01's camera check, which fails sometimes under load (#26 / #34), passed this time.

## Known issues (all minor, in `/Users/ericanderson/Documents/workspace/golf-game/BACKLOG.md`)

- **#32** The chosen character isn't visible in play: all golfers share one greybox model and the tag shows only the player's name. This may resolve with the A1 art pass (see question 7).
- **#33** 07a's own test still expects Start to load `?island=hole`. Feature 07 moves Start to `?island=play` as its spec requires, so that check fails by design until the test is updated (question 6).
- **#34** 01's camera-follow check fails sometimes when the machine is busy (same as #26). It passes when run alone.
- **#35** On a loaded machine, the lobby once took more than 15 s to connect after "Back to the lobby". It usually takes about 3 s.
- **#36** On the final board, the HUD behind it still shows "Strokes 0" and "Ball 160 m from the cup". This is cosmetic.
- Golf carts (06) aren't synced yet because they don't exist. The game server has a clear place to add them later.

## Questions for the owner

1. **Tee spots:** Each player's ball starts on its own spot across the tee box, 0.4 m apart, so balls don't start inside each other (they would collide on the first shot). Is that OK, or should everyone tee off from the exact same spot with no bumps until the first shot?
2. **Ball colour:** Balls are coloured in each player's colour so you can tell them apart, where the greybox look would have them all white. Keep that, or white balls with a coloured marker?
3. **Late joining:** Clicking a party marked "Playing" in the lobby now drops you into the current hole. You start from the tee with 0 strokes and get no points for holes you missed. Is that the rule you want?
4. **Dropped players:** If a player drops out and is still unfinished when the 45 s timer runs out, they get the penalty score (par + 3). If they are released after a minute, they leave the scoreboard. Should a released player's points stay on the final board instead?
5. **Bump feel:** Bump bounciness between balls is set to 0.9 (my guess; please judge the feel).
6. **QA note:** The 07a test (line 339) still expects Start to go to `?island=hole`. The 07 spec requires `?island=play`, so that one check now fails by design and the test needs updating.
7. **Name tag:** The contract's "character name shown above" could mean the character (Puddle, Pro, Brock) or the player's own name. Tags currently show only the player's name (Ada, Ben, Cy), and in the greybox every character is the same capsule. Should the tag also show the character until the A1 art pass gives each character its own look?
