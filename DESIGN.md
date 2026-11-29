# Golf with friends: game design

An original 3D party golf game for friends to play together online, in the browser. Working title: **TBD (decide)**.

Built the v2 way (see `../STUDIO-V2.md`): **grey boxes first, one feature at a time**, each proven on its own island and signed off by the owner before it's combined into courses. Art is a separate track, made later.

---

## The game in a few sentences

Up to 8 friends join an online party and play a course of holes **all at the same time**. Holes range from short, wacky mini-golf holes (ramps, moving obstacles, loops) to longer holes that need a drive, then a chip, then a putt. Balls **bump into each other**, and **power-ups** add chaos. Fewest strokes wins.

---

## Decisions (owner-approved)

Every overarching decision is recorded here. The owner decides these; agents don't change them.

| # | Decision | Choice | Date |
|---|---|---|---|
| 1 | Kind of golf | **Mix:** mini-golf holes plus some longer holes (drive, then putt) | 2026-11-29 |
| 2 | Turns | **Everyone plays at once** on the same hole | 2026-11-29 |
| 3 | Shot controls | **Pull back and release** (slingshot): drag back from the ball, direction and power in one motion | 2026-11-29 |
| 4 | Player interaction | **Balls collide**, plus **power-ups** | 2026-11-29 |
| 5 | Getting the ball in the air | **Club switch:** putter (rolls), wedge (lob), driver (long, low arc); switch with 1/2/3 or scroll | 2026-11-29 |
| 6 | Scoring and hole end | **Fewest strokes.** The hole ends when everyone has sunk it, or a timer runs out after the first player finishes; unfinished players get a penalty score | 2026-11-29 |
| 7 | Players and joining | **Up to 8**, online party (create/join from a party list, LAN and online, latency tests), reusing Linkbreak's party system | 2026-11-29 |
| 8 | Code reuse | **Reuse Linkbreak's networking** (server, parties, lag testing); **write new ball physics** | 2026-11-29 |
| 9 | Multiplayer physics | **Server runs the real physics + client prediction:** your own shot starts instantly on your screen using the same shared physics code; the server's result wins and the client corrects smoothly if a bump changed things; other balls are shown smoothly, slightly behind | 2026-11-29 |
| 10 | Camera | **3D orbit around your ball:** drag to orbit, scroll to zoom, a key to fly over the whole hole | 2026-11-29 |
| 11 | Water / out of bounds | **Back to your last spot, +1 stroke** | 2026-11-29 |
| 12 | Power-up source | **Both:** pick-up boxes on the course, plus better ones for players who are behind | 2026-11-29 |

### Still to decide (owner)
- Working title.
- Timer length after the first player finishes (default proposal: 30 s) and the penalty for not finishing (default: par + 3, or strokes + 2, whichever is higher).
- Which power-ups (decided when feature 05 starts).
- Which obstacles (decided when feature 06 starts).
- Holes per course, and how many courses.
- Art style (separate art track, later).

---

## Technical foundations (follow from the decisions)

- **Shared physics module:** one ball-physics file used by both the server and the browser, running at a fixed time step so both get the same result. This is what makes prediction work (decision 9), so it's built this way from feature 01, even though multiplayer comes later.
- **Stack:** three.js in the browser, Node server with WebSocket on one port (reusing Linkbreak's `server.js` party code), Playwright for tests with real mouse input.
- **Modules:** each feature lives in its own folder and plugs into the core through hooks; holes are data (lists of pieces and positions), not code.
- **Greybox colours** (readability from day one): green = fairway/green, white = cup and tee, blue = water, red = out of bounds / hazard, yellow = interactive (power-up box, launcher), grey = walls and obstacles.
- **Scale:** 1 unit = 1 metre. Ball diameter 0.1 m (bigger than real golf, so it reads on screen); cup diameter 0.25 m.

---

## Feature order

Smallest first; each must be signed off before the next one builds on it. Status lives in `FEATURES.md`.

1. **Ball and putt:** physics, pull-back shot, orbit camera, one grey test hole. Solo.
2. **Hole flow:** tee, cup, stroke count, out of bounds, hole end, scorecard. Solo.
3. **Clubs:** putter, wedge, driver; air shots. Solo.
4. **Multiplayer:** party of up to 8, server physics + prediction, everyone at once, ball collisions, hole timer.
5. **Power-ups:** pick-up boxes and catch-up power-ups.
6. **Obstacles:** a kit of course pieces (ramps, moving blockers, loops, launchers, water, and so on).

Then: courses (level builder), then the art track.
