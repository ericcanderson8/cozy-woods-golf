# Feature B1: Esc settings menu and bug reports, status for the owner

**Status I would set in FEATURES.md:** 🔨 building (B1 works and its own test passes, but older tests for 04, 07, A1 and A2 now fail because they press Esc and then click the middle of the screen, which lands on the new Settings board. The fix is a one-line test patch that needs your OK. See the questions below.)
**Tests:** 7/8 checklist items passed +6 minor in backlog (#53 to #58). The B1 feature test passed 81/81 checks. Full flat regression: 6/9 feature tests passed (01, 02, 03, 05, 05b, 07a pass; 04, 07, A1 fail), and A2 also fails when run on its own.

(FEATURES.md is not edited here because other features are being built at the same time. The owner's assistant copies this line across.)

The last checklist item, "The owner tried it and approved", is yours.

## How to start it

```
cd /Users/ericanderson/Documents/workspace/golf-game-wt/B1-bug-reports
node server.js --port 8080
```

- Golfer island: http://localhost:8080/?island=golfer&hole=2
- Lobby: http://localhost:8080/?island=party (open 2 tabs, start a game to reach the play page)
- Bug inbox (only works from this Mac): http://localhost:8080/?island=reports

## What to try

1. On the golfer island, press **Esc**. The walnut Settings board opens with Resume, the ladybird "Report a bug" row, How to play (H) and the greyed "Your settings" card stamped COMING SOON. Press Esc or Resume, then click to take the mouse back.
2. Press **Esc** again, then **Report a bug**. This is the option B wooden clipboard you picked. Check the photo, Who and Where, type a sentence and tick a category. Press **Send** (or ⌘+Enter). The "FILED · Report #N saved" stamp shows and fades.
3. While the note is open, type "wasd 1 2 3". The golfer must not move and the club must not change.
4. In the lobby, press Esc. The same board shows, with Close instead of Resume.
5. In a 2-tab game, press Esc, then **Back to the lobby**. It asks "Leave this game?" first. The other tab keeps playing.
6. Open **?island=reports** to see the pinned report cards, open one's details, and tick it done.
7. To see the failure path, stop the server, press Send, and check that the pink "Couldn't send" slip shows and the note is kept.

## Checklist

| # | Item | Result | Evidence |
|---|---|---|---|
| 1 | Esc opens the menu in play, on the golfer island and in the lobby, and looks like `menu.png`. Resume and Esc close it, and the click recaptures the mouse. | ✅ pass | All 14 [menu] checks pass with real input in headless Chromium on the GPU. Esc mid-swing cancels the shot and opens the board. Resume, Esc and a click bring the mouse back, and the golfer then walks more than 0.5 m. Lobby shows Close; the play page shows Back to the lobby. Screenshots in `playtest/shots/qa-B1-*.png`. |
| 2 | The clipboard looks like `B-note.png`. Sending saves `bug-reports/NNNN-*/report.json` plus `shot.jpg` with all the data. FILED stamp; failure path shows the pink slip and keeps the draft. | ✅ pass | All 27 [note] checks pass. The test saved `bug-reports/0057-golfer/report.json` with all fields plus a real 1280x720 `shot.jpg`. The FILED plank is up at 2.5 s and gone by 4.3 s. When the host can't be reached or answers 500, the pink slip shows. The draft survives a reload and sends once the host is back. "Leave the picture out" saves no shot. |
| 3 | Typing in the note never moves the golfer or changes the club, and the other players keep playing. | ✅ pass | All 6 [typing] checks pass. Typing "wasd WASD e 1 2 3 v h r n" leaves the golfer within 0.05 m, with the same club, strokes and hole. With 2 tabs, B keeps moving and A sees it. Tab doesn't open the scoreboard. (Minor: a W held while pressing Esc keeps walking briefly, backlog #54.) |
| 4 | Back to the lobby asks first, then leaves. | ✅ pass | Both [leave] checks pass: "Leave this game? Leave / Stay". Esc and Stay keep you in the game. Leave goes to the lobby, and the other player keeps playing. |
| 5 | The inbox lists the reports with the done tick, and only from localhost. | ✅ pass | All 9 [inbox] checks pass. It shows 66 cards for 66 report folders, and the pictures load. The done tick is saved to disk. The filters and the details panel work. From the LAN address the inbox is locked. |
| 6 | No F8 and no Report slip anywhere; the help board line is updated. | ✅ pass | All 8 [nof8] checks pass. F8 does nothing anywhere. The help board reads "Esc · settings & report a bug". |
| 7 | Nothing overlaps or is cut off at 1280×720 to 2560×1440. 60 fps unchanged. | ✅ pass | All 14 [layout] checks pass (one minor overlap, backlog #53). Measured 60.13 fps playing, 60.07 with the menu open and 60.27 with the note open. |
| 8 | The full suite passes (A2, 07, 07a especially). | ❌ fail (blocker) | `regress.mjs 8803`: 6/9 passed; 04, 07 and A1 failed. A clean rerun on a quiet machine (`--only 04,07,A1,A2`) failed all four again, so these are real failures, not one-offs. (An earlier rerun crashed because another build's regression was using the GPU at the same time; that run doesn't count.) The cause: those older tests press Esc and then click the middle of the screen to recapture the mouse. Esc now opens the Settings board, as decision 32 and the spec require, so the click lands on the board and every later step fails (power 0.00, ball moved 0.0 m, "could not address the ball", no swings seen). 07a passes. The fix is `features/B1-bug-reports/older-tests-esc.patch` (still applies cleanly). Last loop's QA ran 04, 05b, 07, A1 and A2 with the patch, and all passed. |
| 9 | The owner tried it and approved. | ⏳ yours | |

A2 detail: in the clean rerun, A2 failed `play-overlap-A-timer-pull` (the golfer was still "walking" when it should have been pulling back, the same Esc-click cause) and `board-endcard` (end card position). QA's earlier run of A2 without the patch passed, and with the patch passed too. So the end-card failure may be load-related. Recheck it once the patch is in.

## Known issues (minor, in BACKLOG.md)

- #53: Golfer island at 1280x720 and 2560x1440: the pink "Couldn't send" slip covers the "the game keeps going for the others" line.
- #54: Holding W while pressing Esc: the golfer keeps walking about 2.45 m after the menu opens (held keys aren't released).
- #55: The lobby board has no "How to play (H)" row, although `menu-lobby.png` shows one (the lobby has no help board).
- #56: A lobby report sent before joining a party saves `player.color` as null.
- #57: A play-page report has no party name (the players are listed). See the question below.
- #58: Every B1 test run adds about 11 reports to `bug-reports/`, so the inbox fills with QA reports. Clear the folder before you look at the inbox.

Note for the merge: A3 (the lobby rewrite) is being built at the same time. B1 adds one mount line to `features/07a-party-lobby/island.js`. If A3 changes the 07 or 07a tests' Esc-then-click steps, re-apply the same one-line Resume click there.

## Questions for the owner

1. **May the test patch be applied?** `features/B1-bug-reports/older-tests-esc.patch` changes one line in each of the test.mjs files for 04-golfer, 05b-golfer-with-clubs, 07-multiplayer, A1-art-pass and A2-ui-trail-signs. After Esc, the test clicks Resume if the Settings board is showing, then clicks to take the mouse back. It is the only thing blocking "full suite passes". To apply it: `cd /Users/ericanderson/Documents/workspace/golf-game-wt/B1-bug-reports && git apply features/B1-bug-reports/older-tests-esc.patch`. B1 isn't allowed to edit other features' tests, so you or the integrator have to OK it.
2. **Or change the menu instead?** The alternative, which I don't recommend: a click on the dimmed game view outside the Settings board (or anywhere on the board that isn't a button) could also resume and take the mouse back. That changes how Esc and the mouse behave. It differs from the approved mock-up and the spec ("only Resume or Esc closes it"), and clicks outside the board wouldn't fix the old tests, which click the board itself. Keep the current rule?
3. **Party name on play-page reports:** once the game starts, the party name isn't available on the play page. Play reports list the players (name, colour, strokes) but no party name. Is that enough, or should the lobby pass the party name on to the play page?
4. **A3 merge:** if A3 changes the 07 or 07a tests in parallel, the integrator should add the same one-line Resume click to their new Esc-then-click steps when merging.
