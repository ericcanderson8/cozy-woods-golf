# Features: status and sign-off

**How to sign off:** play the island link, then change the status to ✅ approved, or ❌ sent back with a note in the last column. The next run reads this file.

Statuses: 📝 designed → 🔨 building → ⏳ needs sign-off → ✅ approved / ❌ sent back → 🔀 merged → 🗺 in a course

| # | Feature | Status | Island link | Tests | Depends on | Owner notes |
|---|---|---|---|---|---|---|
| 01 | Ball and putt | ✅ approved | `?island=putt` | 10/10 passed | – | Physics approved 2026-11-29. Camera/aim controls get replaced in 04 (always-on mouse look, look = aim, pull mouse back for power). |
| 02 | Terrain and surfaces | ✅ approved | `?island=terrain` | 10/10 passed | 01 | Approved 2026-11-30. Smooth the blocky surface edges later (backlog #1). |
| 03 | Hole flow | ✅ approved | `?island=hole` | 7/7 passed +4 minor in backlog | 01, 02 | Approved 2026-11-30. Owner has vibe changes to come. |
| 04 | Golfer (on foot) | ✅ approved | `?island=golfer` (port 8090) | 9/9 passed +6 minor in backlog | 01–03 | Approved 2026-11-30. Golfer model and swing look awful: redo in the art pass (backlog #16). Defaults kept for keys, aim, stance, speeds. |
| 05 | Clubs | ✅ approved | `?island=clubs` (port 8092) | 7/7 passed +4 minor in backlog | 01–04 | Approved 2026-11-30. Defaults kept: scroll = clubs, Shift+scroll = zoom; putter 30 m on green. |
| 05b | Golfer with clubs (join 04 + 05) | ✅ approved | `?island=golfer&hole=2` (port 8093) | 7/7 passed +6 minor in backlog | 02–05 | Approved 2026-11-30 with owner fixes: shot camera follows the ball (smooth), golfer faces the right way, club meets the ball. Defaults kept: club switch mid-pull cancels; 95 m hole default (N / &hole=2 for 160 m). |
| 06 | Golf carts | 📝 designed (details to decide) | `?island=carts` | – | 02–04 | |
| 07a | Party lobby (network shell) | ✅ approved | `?island=party` (port 8091) | 8/8 passed +3 minor in backlog | 01 | Approved 2026-11-30 for function; host starts without ready; character picker added. Look gets redone later (backlog #24). |
| 07 | Multiplayer | 🔀 merged | `?island=play` | lobby `?island=party` (port 8080), 2-3 tabs; 10/11 passed +5 minor in backlog (#32-#36) | 01–05b, 07a | Approved 2026-12-01, merged with A1: each player shows as their chosen character in their colour, holding their club. Token in the URL (Chrome dropping sessionStorage). Owner questions on defaults still open (tee spacing, coloured balls, late join, released players, bump 0.9). |
| 08 | Knock-downs | 📝 designed (details to decide) | `?island=brawl` | – | 04, 06, 07 | |
| 09 | Power-ups | 📝 designed (details to decide) | `?island=powerups` | – | 07 | |
| 10 | Special surfaces | 📝 designed (details to decide) | `?island=special` | – | 02 | |
| A1 | Art pass (Cozy Woods + characters) | 🔀 merged | `?island=golfer&hole=2` (`&art=0` greybox, C cycles characters) | 5/7 passed +5 minor in backlog (#37, #39 fixed after QA) | 01–05b | Approved 2026-12-01. Owner fix: arms no longer pass through the body (worst 1.8 cm over the whole swing, all characters and clubs; new `clear` check). Puddle got a more compact swing to clear its round body; the drawn backswing trails the pull by ~0.13 s. Decision 29 (stance per character + club) not done yet. |
| A2 | UI pass: trail signs & paper scorecard | 🔀 merged | lobby `?island=party` → play; `?island=golfer&hole=2` | 2026-12-01 | 07, A1 | Owner approved 2026-12-01 (design A2: lighter walnut, rounded STROKE plank with badge, free-standing banner, arrow pin sign, paper cards, help board at the start, H any time). Owner fixes: world markers pass under the side signs; only "Press E" near the ball; "Ball moving…" only within E range. Signs going behind the golfer was tried and rejected. Folds in backlog #3, #4, #8, #14, #22, #24, #28, #36. |
| A3 | Lobby stage (golfers on pads) | 🔀 merged | `?island=party` (plain address) | – | A2, 07a | Owner approved mock-up A "Clubhouse lawn" 2026-12-01 (art/look-dev/ui/lobby/), minus the dev circle. Owner signed off and merged 2026-12-01. |
| B1 | Esc settings menu + bug reports | 🔀 merged | `?island=play`, `?island=golfer&hole=2`, `?island=party`, inbox `?island=reports` | – | A2 | Owner 2026-12-01: Esc opens Settings (placeholder settings, COMING SOON); Report a bug lives there instead of F8; clipboard option B. Mock-up art/look-dev/ui/bugreport/. Built alongside A3 (lobby) - expect a small merge in the lobby mount. Owner signed off and merged 2026-12-01 (with the mid-game leave fix, backlog #59). |
| C1 | Hole builder (recipes) | 📝 designed | – | – | A1 | Decision 31. After B1; includes the missing 3rd Cozy Woods hole. |
| 11 | Swing tempo (option C mouse swing) | 🔀 merged | `?island=golfer&hole=2`, `?island=play` | – | 05b, 07 | Owner picked swing C after playing the shot lab 2026-12-01 ("It felt good and you should implement it"); fix: the landing sign must not overlap the stroke trace. Wind, draw/fade and spin are later decisions. Owner tried it ("It seems fine", friends will playtest) and asked to merge 2026-12-01. Tuning questions open: curve after landing, slow-push penalty (backlog #63). |
