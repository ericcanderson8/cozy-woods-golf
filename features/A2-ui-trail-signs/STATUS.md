# Feature A2: UI pass, trail signs and paper scorecard, status for the owner

**Status I would set in FEATURES.md:** ⏳ needs sign-off (v2: the owner-approved design A2 is now in the game)
**Tests:** A2 test 50/50 checks passed; full flat regression 10/10 feature tests passed (38 min, GPU, port 9454)

(FEATURES.md is not edited here because other features are being built at the same time. The owner's assistant copies this line across.)

The last checklist item, "The owner played it and approved the look", is yours.

## What changed in v2 (design A2, `art/look-dev/ui/v2/A2.html`)

- **Wood:** every sign, including the lobby board and its buttons and party rows, is the medium-dark walnut
  (`core/ui/wood-walnut-mid.png`, copied from the look-dev folder so the game serves it). It has A2's bevel, nails and
  cream text (#f6ead0). The sizes are A2's own pixel numbers, scaled with the window: one mock-up pixel is the HUD
  font size / 15, so 1600×900 matches the mock-up 1:1.
- **Hole sign:** a big number, HOLE, par and distance.
- **Stroke sign:** a rounded plank reading STROKE, with the number in a round sunken wooden badge. It stands on two
  posts under the hole sign, at the same position and post length as in A2. The tally marks and the split-flap are gone.
- **Ink centring:** the hole number, the STROKE label and the badge digit are each centred top to bottom by their
  measured ink. `core/ui/trail.js` reads the glyph ascent and descent with canvas `measureText`, reads the baseline
  from a zero-size marker, and shifts the text so the space above and below is equal. It runs at load, when fonts
  load, when a stylesheet changes, on resize, and whenever the number changes. It holds with fallback fonts too,
  including Georgia's old-style figures.
- **Club sign:** CLUB, the club's name and the 1/2/3 keys only. There is no help hint anywhere on screen. The little
  "suggested" leaf is hidden too; the suggested club is still the one lit when you step up.
- **Help:** a free-standing "How to play" walnut board with keycaps over a dimmed scene. It shows once at the start
  (when the play page loads, and when the golfer island loads). It closes on H or on the click to play, and H toggles
  it at any time after that. The always-visible help panel and the folded "How to play · H" plank are gone. While the
  board is up, the banner, power rod, pin sign and "Click to play" sign are hidden, as in A2-help.png.
- **Scorecards:** the mini board, the Tab board, the end-of-hole card, the final board and the golfer island's card
  are the paper card with the red pin. Each is slightly tilted, has a soft drop shadow and has no wood behind it. They
  keep the handwritten numbers, the circled best score and the green points.
- **Banner:** a free-standing plank with no ropes. The text reads "**Mia** holed out!" (the name in brass), with a
  second line "30 s to finish the hole". The toasts say "Cy is in! #4". The first one in adds "45 s to finish the hole",
  and you see "You're in! #1" with "45 s for the others to finish the hole".
- **Flag distance:** an arrow-shaped plank, pointed at the bottom, with no stick. Every frame it floats 4 px above
  the flag, with its tip on the projected top of the flagstick (the art flag's real top once it is dressed). It is
  hidden when the flag is off-screen or behind the camera, and during the fly-over.
- **Kept from the A2 build:**
  - the power rod at the bottom right, with "Pull back… release to hit" and the "≈ N m" tag;
  - the plank name tags and the prompts plank;
  - the side view (now framed in walnut) and the overlap avoidance;
  - no tag over your own golfer;
  - tags projected with this frame's camera;
  - tag height from `tagY`;
  - `data-id` on the tags.

## How to start it

```sh
cd /Users/ericanderson/Documents/workspace/golf-game-wt/A2-ui-trail-signs
node server.js --port 8096   # (the preview server is already running on 8096)
```

- **Real game:** open **http://localhost:8096/?island=party** in 2 or 3 tabs. Create a party, join it, press Ready
  and then Start.
- **Solo golfer island:** **http://localhost:8096/?island=golfer&hole=2**.

## Screenshots

- `playtest/shots/a2v2-play-720.png`: the play page at 1280×720 while pulling back, with the timer banner up.
- `playtest/shots/a2v2-help.png`: the start of a game, with the help board shown.
- `playtest/shots/a2v2-endcard.png`: the end-of-hole card.
- `playtest/shots/a2v2-golfer.png`: the golfer island at 1280×720 while pulling back.
- `playtest/shots/a2v2-lobby.png`: the lobby at 1920×1080 with 8 players.
- `playtest/shots/a2v2-vs-mockup.png`: A2.png on the left, the game on the right.

## Tests

**A2 test:** `node features/A2-ui-trail-signs/test.mjs <port> --skip-old` passed 50/50 checks. It ran with 3 GPU tabs
and 5 bots, at 1280×720, 1920×1080 and 2560×1440, plus a run with forced fallback fonts and an `?art=0` run.

**Ink centring:** the space above and below each element's cream ink, in px at 1280×720.

| Element | System fonts (Rockwell) | Forced fallback (Georgia) |
|---|---|---|
| Hole number | 20 / 21 (diff −1); play page "1": 20 / 22 (−2) | 27 / 28 (−1) |
| STROKE label | 27 / 28 (−1) | 28 / 28 (0) |
| Badge digit | "0" 16 / 16, "1" 16 / 16, "2" 16 / 16 (0) | "0" 18 / 20 (−2), "1" 19 / 19 (0) |

**Pin sign:** the tip lands 4 px above the projected flag top at all three sizes, on the golfer island and on the play
page. It has no stick.

**Speed:** 60 fps on the GPU, worst frame 17 ms. That holds on the golfer island while pulling back, and on the play page
with 8 players, the HUD up and 3 GPU tabs open (also 60 with the HUD hidden).

**Overlaps:** none, with nothing over the golfer and nothing off-screen, at 720p, 1080p and 1440p. The states checked
were the tee, the pull, away, the timer, pulling with the timer banner up, and the end card.

**Full regression:** `node playtest/regress.mjs 9454 --also A2`, run once, flat, on the GPU:

| Feature test | Result | Time |
|---|---|---|
| 01-ball-and-putt | ✅ PASS | 84 s |
| 02-terrain-and-surfaces | ✅ PASS | 228 s |
| 03-hole-flow | ✅ PASS | 345 s |
| 04-golfer | ✅ PASS | 305 s |
| 05-clubs | ✅ PASS | 58 s |
| 05b-golfer-with-clubs | ✅ PASS | 76 s |
| 07-multiplayer | ✅ PASS | 639 s |
| 07a-party-lobby | ✅ PASS | 73 s |
| A1-art-pass | ✅ PASS | 221 s |
| A2-ui-trail-signs | ✅ PASS | 198 s |

**Regression: 10/10 feature tests passed in 38 min.**

**Known minor issues:**
- Backlog #45 is still open: in the golfer island fly-over at 720p, the ball marker can go just off the bottom.
- Name tags of golfers standing together can stack on top of each other. You can see this in a2v2-play-720.png.

**Test changes:**
- **A2 test, updated to the new design:**
  - The help board is checked at the start, then closed with H or a click; H opens and closes it again. With it
    closed, no help element and no "help" text is visible.
  - New checks: no ropes, chains or stakes; the banner is a single plank; the stroke badge is a circle; the posts run
    from under the hole sign to under the stroke sign; there is no split-flap and no tally.
  - The pin sign has no stick, and its tip is within 12 px of the projected flag top.
  - The scorecards (mini, Tab, end card, final) have no wood behind them and keep the red pin, a tilt and a shadow.
  - The lobby uses the walnut.
  - New ink-centring check: the test crops screenshots of the hole number, the STROKE label and the badge, finds the
    cream rows, and requires the space above and below to differ by 3 px or less. It runs with the system fonts and
    with forced fallback fonts (Georgia).
  - Text expectations changed: the pin reads "N m", the rod tag reads "≈ N m", the hint reads "Pull back… release to
    hit", and the timer reads "N s to finish the hole".
  - The "help sign open" overlap case was dropped: the help is now a board over a dimmed scene.
- **07 test:** the timer text it reads now expects "4x s to finish the hole" instead of "4x s left" (one regex,
  line 673).

## Differences from the mock-up

- **Banner height:** the banner sits level with the hole sign (top centre), not at the mock-up's y = 176. In the
  game camera the golfer's head is about there at 1280×720, and the first test run caught the banner covering the
  golfer (overlap avoidance must hold).
- **Mini scorecard width:** it is 21 em (about 315 mock-up px) instead of 268 px, so 8 players with 16-character names
  still fit.
- **Help rows:** they follow each page's real controls. The play page has no restart, so its last row is
  "V Tab: fly over the hole · hold Tab for the scoreboard". The golfer island's last row is "V R N: fly over · restart ·
  next hole".
- **Club sign:** the small "suggested" leaf is hidden so the sign shows only CLUB, the name and the keys. The
  suggested club is still the one lit when you step up.
- **Pin sign:** it is also hidden during the fly-over (V). It grows wider for long distances.
- **Pieces the mock-up doesn't show:** these stay as walnut planks, as in the A2 build:
  - the prompts plank, the "Click to play" sign and the surface plank;
  - the side view and the ball marker;
  - the name tags, which stay in the player's colour.
