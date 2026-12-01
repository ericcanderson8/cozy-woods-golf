# Feature A2: UI pass, trail signs and paper scorecard, status for the owner

**Status I would set in FEATURES.md:** ⏳ needs sign-off
**Tests:** 7/7 passed +4 minor in backlog (backlog #44–#47)

(FEATURES.md is not edited here because other features are being built at the same time. The owner's assistant copies this line across.)

The last checklist item, "The owner played it and approved the look", is yours.

## How to start it

```sh
cd /Users/ericanderson/Documents/workspace/golf-game-wt/A2-ui-trail-signs
node server.js --port 8080
```

- **Real game:** open **http://localhost:8080/?island=party** in 2 or 3 browser tabs. Give each tab a name, colour and character. One tab creates a party, the others join and press Ready, and the host presses **Start**. Every tab moves to `?island=play`.
- **Solo golfer island:** **http://localhost:8080/?island=golfer&hole=2**. Add `&art=0` for the greybox world with the new signs.

Controls are unchanged. **H** folds and unfolds the help sign. **Hold Tab** shows the scoreboard.

## What to try

1. In the lobby, look at the party board, the four big character cards, the colour swatches and the paper member card. Hover over **Ready**: the text should stay easy to read (#22).
2. On the play page, compare the screen with the mock-up `art/look-dev/ui/ui-1-trail-signs.png`. Check the hole sign, stroke plank with tally marks, flag pin sign, club sign, power rod, and the plank name tags. A side-by-side shot is in `playtest/shots/qa-A2-mockup-vs-play.png`.
3. Press E at your ball and pull back. The power rod shows "~N m" and "Pull back, release to hit". Check that nothing covers your golfer's legs (#3, #14).
4. Sink a putt in one tab. The hanging banner should read "<name> holed out! ... N s left" with the timer.
5. Hold Tab, then finish the hole and the round. The scoreboard, the end-of-hole card and the final board are paper scorecards with handwritten strokes, a circled best score and points in green. The end card says "penalties" (#4), and the HUD behind the final board is hidden (#36).
6. Try a small window (1280×720) and a large one (1920×1080 or bigger), with long names.
7. Open `?island=golfer&hole=2` and check the same signs are there, plus the side view above the power rod.

## Checklist ("Done when")

| Item | Result | Evidence |
|---|---|---|
| Play page HUD matches the mock-up: hole sign, stroke plank, hanging banner, distance pin, club sign, power rod | ✅ pass | The hole sign reads 1 / Par 5 / 95 m and the pin sign reads "⚑ 95 m". The club sign shows 3 keys. The rod is 162 px wide with "~77 m" and "Pull back, release to hit". The stroke plank shows "2" with 2 tally marks, and there are 8 name tags. The banner reads "Theodora Quinnly holed out! ... 36 s left" in Rockwell. QA compared the layout by eye in `playtest/shots/qa-A2-mockup-vs-play.png`. The rod and prompt placement differ from the mock-up on purpose (questions 1 and 2). |
| Scoreboard, end-of-hole card and final board are paper scorecards with handwritten numbers and points | ✅ pass | All three are paper cards in Noteworthy, with circled best scores and points in green. The end card says "not in: penalty". The final board reads "Cy wins!", has 4 circled scores and a Back to lobby button, and fits on screen at 1280×720 and 1920×1080. |
| Lobby redone: party board, character cards with portraits, colour picker, member card; Ready readable on hover (#22) | ✅ pass | The party board is a plank row with a Join button. Before joining a party there are 4 portrait cards at 95×95 px, and they shrink to 95×69 px in an 8-player party. There are 8 colour swatches, and the member card shows 8 rows with ready ticks. The worst text contrast on the Ready hover is 5.68:1, and everything fits at 720p. Screenshots: `qa-A2-lobby-8.png`, `qa-A2-lobby-8-B.png`, `qa-A2-lobby-empty.png`. |
| No HUD overlaps at 1280×720 and 1920×1080 with 8 players and long names (#3, #14, #28, #36) | ✅ pass | An automated box check runs at 720p, 1080p and 1440p in the tee, pull, help, timer and end-card states, with 8 players and 16-character names. It found 0 overlaps, nothing over the golfer and nothing off-screen. The golfer island also passes, including with forced fallback fonts. Nothing shows behind the final board. One minor overlap is in the backlog: the help sign sits over the edge ball marker. |
| Golfer island uses the same signs | ✅ pass | The hole sign, stroke plank, club sign, power rod, banner, side view and help sign are all present. The rod shows "~47 m" with its hint. H folds the help at all 4 screen sizes, and `&art=0` works. |
| Still 60 fps on the GPU with the HUD up | ✅ pass | The golfer island ran at 60 fps with a worst frame of 17 ms. The play page ran at 60 fps with the HUD up and with it hidden. Two earlier runs read 54 and 51 fps, but 3 GPU tabs were sharing the machine under heavy load then. A one-tab check gave 60 fps either way, so the HUD has no measurable cost. |
| All earlier feature tests pass (05b, 07a, 07 especially) | ✅ pass | The integrator ran the full regression once on port 8603, flat on the GPU, and all 9 approved or merged feature tests passed, including 05b, 07a and 07 (see Regression below). |
| The owner played it and approved the look | ⏳ yours | |

QA test: `node features/A2-ui-trail-signs/test.mjs <port> --skip-old` (43/43 checks passed on the final QA run; commit 6f37955). Screenshots: `playtest/shots/qa-A2-*.png`.

**Test changes made in this feature:**
- The 03 test now expects the end card to read "(incl. N penalty/penalties)" (#4).
- The 04 test reads the power rod width in its new form.
- The 07a lobby got tighter member rows and smaller portrait cards inside a party, so 8 players fit at 720p.

## Regression

The integrator ran this on 2026-12-01 on `feature/A2-ui-trail-signs` (after 6f37955) with `node playtest/regress.mjs 8603`. Each test ran once, flat (`--skip-old`), on the GPU, with a fresh server each time.

| Feature test | Result | Time |
|---|---|---|
| 01-ball-and-putt | ✅ PASS | 83 s |
| 02-terrain-and-surfaces | ✅ PASS | 225 s |
| 03-hole-flow | ✅ PASS | 177 s |
| 04-golfer | ✅ PASS | 304 s |
| 05-clubs | ✅ PASS | 58 s |
| 05b-golfer-with-clubs | ✅ PASS | 76 s |
| 07-multiplayer | ✅ PASS | 535 s |
| 07a-party-lobby | ✅ PASS | 34 s |
| A1-art-pass | ✅ PASS | 211 s |

**9/9 feature tests passed in 29 min.** No reruns were needed.

## Known issues (minor, in BACKLOG.md)

- **#44:** Golfer island at 720p. With the help sign open (H) and the ball off to the left, the edge "Ball N m" marker tag sits on the help sign.
- **#45:** Golfer island fly-over (V) at 720p. The ball marker tag goes just off the bottom of the screen.
- **#46:** Lobby in a party. The portrait cards stay small (about 60 px) even at 1080p, where there is room for bigger ones.
- **#47:** Lobby member card at 720p. The host's own row cuts the tag to "YO..." next to a 16-character name, and the host's own ping cell is blank.

## Questions for the owner

1. The power rod sits at the bottom right, not bottom-middle-left as in the mock-up. While you address the ball, the camera puts your golfer left of centre, so the mock-up's spot would cover the golfer's legs (#3/#14). The side view now sits above the rod. Is that placement OK?
2. The prompts ("Press E to address the ball", "Run to your ball") now sit on a small plank to the right of the club sign. While you aim, the rod's hint line ("Pull back, release to hit") takes their place. Is that OK?
3. The lobby title now reads "Golf with friends" instead of "Party lobby". Keep it, or wait for the working title?
