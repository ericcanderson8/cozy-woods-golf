# Feature A2: UI pass, trail signs and paper scorecard

## What it is
Replace the plain grey panels with the owner's chosen on-screen look, **D1 "Trail signs & paper scorecard"** (DESIGN.md decision 21). Wooden plank signs for the hole, stroke and club. A hanging banner for messages. A wooden power rod. A handwritten paper scorecard pinned up for hole results and the Tab board. Mock-up: `art/look-dev/ui/ui-1-trail-signs.html` and `.png` (copy its CSS; the mock-up is the target). The party lobby gets redone in the same style (backlog #24). **Look only: no rule, control or network behaviour changes.**

## Contract
- needs: the merged game (01–07, A1). The real game is the lobby `?island=party` and the play page `?island=play` (`features/07-multiplayer/play-hud.js`), plus the solo golfer island `?island=golfer&hole=2` (`features/04-golfer/island.js`, `features/05b-golfer-with-clubs/`).
- gives: a shared `core/ui/` layer (CSS plus small helpers such as plank sign, banner, power rod, paper card and portrait) that both the play page and the golfer island use. Older test islands (putt, terrain, hole, clubs) may keep their old panels.
  - **Play page HUD** (`play-hud.js`):
    - Top left: hole sign showing the number, par and distance.
    - Stroke plank with tally marks.
    - Hanging banner: messages such as "Mia holed out! 30 s to finish", the hole timer, out of bounds and bumps.
    - Flag distance pin sign.
    - Bottom left: club sign with the name and the 1/2/3 keys.
    - Bottom middle: wooden power rod showing "~N m" and the "pull back, release to hit" hint.
    - Name tags over golfers as small plank tags in the player's colour.
    - Mini board (top right) and the Tab scoreboard as the pinned paper scorecard: handwritten strokes, a circled best score, and points in green.
    - End-of-hole card and the final board as paper scorecards.
    - The help box and "Click to play" overlay restyled as a sign that can be folded away (H toggles the help).
  - **Golfer island HUD**: the same signs for hole, stroke, club, power, banner and the side-view panel.
  - **Party lobby** (#24) as a trail-signs screen:
    - A wooden board listing parties.
    - A clean create / join / ready / start flow.
    - A character picker with the four portraits as big cards, plus a colour picker.
    - The member list on a paper card with ready ticks.
    - Fix #22: the Ready button is hard to read on hover.
  - **Backlog folded in:**
    - #3, #14, #28: HUD pieces never overlap each other or sit over the golfer's legs; the distance label stays readable.
    - #4: the end card says "penalties".
    - #36: the HUD behind the final board is hidden.
  - **Fonts:** Rockwell / Georgia stack for signs and Noteworthy / "Bradley Hand" / cursive for the card, as in the mock-up. These are system fonts with fallbacks, so nothing is downloaded. It must still look right on Windows and phones through the fallbacks; check with a forced fallback.
  - **Sizes:** it scales for 1280×720 up to 2560×1440 and stays readable. Nothing goes off-screen at 1280×720.
- must also work if:
  - 1 player or 8 players are on the board.
  - Names are long (16 characters).
  - The hole timer is running.
  - A player is away.
  - `?art=0` is used: the greybox world with the new UI is fine.
- **Tests:** keep every element id, `data-` attribute and `window.game` handle that existing tests use (`#mp-mini`, `.mp-tag[data-id]`, `#pl-create`, `#pl-join`, `.pl-join[data-id]`, `#pl-ready`, `#pl-start`, `#pl-name`, `#pl-rename`, `#pl-lag`, …) so 05b, 07a and 07 tests pass unchanged. If text a test reads must change, update that test's expectation in the same commit and say so.

## Island
Judge it on the lobby `?island=party` → Start → `?island=play` with 2–3 tabs, and on `?island=golfer&hole=2`.

## Done when
- [ ] Play page HUD matches the mock-up: hole sign, stroke plank, hanging banner, distance pin, club sign, power rod (screenshot next to `ui-1-trail-signs.png`).
- [ ] The scoreboard, end-of-hole card and final board are paper scorecards with handwritten numbers and points.
- [ ] The lobby is redone: party board, character cards with portraits, colour picker, member card. Ready button readable on hover (#22).
- [ ] No HUD overlaps at 1280×720 and 1920×1080, with 8 players and long names (#3, #14, #28, #36). Automated: bounding boxes of the HUD pieces don't intersect, and none covers the golfer's screen box.
- [ ] Golfer island uses the same signs.
- [ ] Still 60 fps on the GPU with the HUD up (the HUD is DOM/CSS, not per-frame re-layout).
- [ ] All earlier feature tests pass (05b, 07a, 07 especially).
- [ ] The owner played it and approved the look.

## Out of scope
Rules and controls. Menus beyond the lobby, such as settings or a main menu. Sound. Carts. A course picker.
