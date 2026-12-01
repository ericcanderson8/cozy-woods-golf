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
| 07 | Multiplayer | ⏳ needs sign-off | `?island=play` | lobby `?island=party` on port 8094, 2-3 tabs; 10/11 passed +5 minor in backlog (#32-#36) | 01–05b, 07a | |
| 08 | Knock-downs | 📝 designed (details to decide) | `?island=brawl` | – | 04, 06, 07 | |
| 09 | Power-ups | 📝 designed (details to decide) | `?island=powerups` | – | 07 | |
| 10 | Special surfaces | 📝 designed (details to decide) | `?island=special` | – | 02 | |
| A1 | Art pass (Cozy Woods + characters) | ⏳ needs sign-off | `?island=golfer&hole=2` (port 8095; `&art=0` greybox, C cycles characters) | 5/7 passed +5 minor in backlog (#37, #39 fixed after QA) | 01–05b | |
