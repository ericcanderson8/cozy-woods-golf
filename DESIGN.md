# Golf with friends: game design

An original 3D party golf game for friends to play together online, in the browser. Working title: **TBD (decide)**.

Built the v2 way (see `../STUDIO-V2.md`): **grey boxes first, one feature at a time**, each proven on its own island and signed off by the owner before it's combined into courses. Art is a separate track, made later.

---

## The game in a few sentences

Up to 8 friends join an online party and play a course of **real-looking golf holes, exaggerated for fun**, **all at the same time**. Each player is **a golfer on foot**: hit your ball, then **run (or grab a golf cart) to where it landed** and hit again, while tackling, whacking and ramming each other along the way. The holes have rolling hills, deep valleys, fairway, rough and green, sand bunkers, water, and chasms you have to carry the ball over. A hole takes a drive, then a chip, then a putt. Balls **bump into each other**, **power-ups** add chaos, and points go to both finish order and fewest strokes.

---

## Decisions (owner-approved)

Every overarching decision is recorded here. The owner decides these; agents don't change them.

| # | Decision | Choice | Date |
|---|---|---|---|
| 1 | Kind of golf | ~~Mix: mini-golf holes plus some longer holes~~ → **Real golf only** (revised 2026-11-29): open terrain, no rails or mini-golf contraptions; the party chaos comes from bumping balls, power-ups and wild terrain | 2026-11-29 |
| 2 | Turns | **Everyone plays at once** on the same hole | 2026-11-29 |
| 3 | Shot controls | Revised 2026-11-29: **your view is your aim**: step up to the ball and the camera sits behind it; moving the mouse turns your aim; **hold the left button and pull the mouse back for power, release to hit** (no cursor). Originally: pull back and release (slingshot): drag back from the ball, direction and power in one motion | 2026-11-29 |
| 4 | Player interaction | **Balls collide**, plus **power-ups** | 2026-11-29 |
| 5 | Getting the ball in the air | Revised 2026-11-29: **three clubs, each built for a distance; every club except the putter gets air automatically**: **putter** rolls, up to ~30 m; **chipper** high lob, ~30–80 m (raised greens, over bunkers); **driver** long low arc, ~150–180 m (off the tee, over chasms). Full power = that club's max distance. **The game suggests the club that fits the distance when you step up; switch with 1/2/3 or scroll.** Originally: club switch: putter (rolls), wedge (lob), driver (long, low arc); switch with 1/2/3 or scroll | 2026-11-29 |
| 6 | Scoring and hole end | ~~Fewest strokes~~ → see decision 20. **Hole end:** The hole ends when everyone has sunk it, or a timer runs out after the first player finishes; unfinished players get a penalty score | 2026-11-29 |
| 7 | Players and joining | **Up to 8**, online party (create/join from a party list, LAN and online, latency tests), reusing Linkbreak's party system | 2026-11-29 |
| 8 | Code reuse | **Reuse Linkbreak's networking** (server, parties, lag testing); **write new ball physics** | 2026-11-29 |
| 9 | Multiplayer physics | **Server runs the real physics + client prediction:** your own shot starts instantly on your screen using the same shared physics code; the server's result wins and the client corrects smoothly if a bump changed things; other balls are shown smoothly, slightly behind | 2026-11-29 |
| 10 | Camera | ~~3D orbit around your ball~~ → **third-person camera behind your golfer** (revised 2026-11-29, decision 17); **the mouse always looks around, no holding a button** (pointer lock, Esc frees the cursor); **after a shot the camera follows the ball until it stops, then glides back behind your golfer facing the ball; any movement key returns at once** (added 2026-11-30); when addressing the ball it sits behind the golfer for aiming; a key to fly over the whole hole | 2026-11-29 |
| 11 | Water / out of bounds | **Back to your last spot, +1 stroke** | 2026-11-29 |
| 12 | Power-up source | **Both:** pick-up boxes on the course, plus better ones for players who are behind | 2026-11-29 |
| 13 | Art direction | **Cozy Woods:** low-poly trees, wood rails, mossy rocks, ponds with lily pads, flowers, warm sunset light (chosen from the style board in `art/style-explore/`). Made in **Blender** (scripted, exported as `.glb`); art only dresses locked greybox holes, and physics always uses the grey shapes | 2026-11-29 |
| 14 | Terrain | **Real golf, exaggerated:** recognisable golf (fairways, greens, bunkers, water) but bigger: steep hills, deep valleys, chasms and canyons to carry, elevated greens on cliffs | 2026-11-29 |
| 15 | Hole length | **Compressed: 40–200 m** (par 3 about 40–80 m, par 5 up to about 200 m); a hole takes 1–3 minutes | 2026-11-29 |
| 16 | Surfaces | Each plays differently: **fairway, green, rough** (slow, hard to hit out of), **sand bunkers** (ball sinks in, shots lose power), **water and chasms** (out of bounds: last spot +1 stroke), plus **ice, mud and bounce pads** for special holes | 2026-11-29 |
| 17 | Playing as a golfer | **You are a person on foot**, not just a ball. Hit, then run to your ball and hit again. Taking a shot: **walk up, address the ball, then the same pull-back-and-release** aim from behind your golfer (keeps decision 3 and feature 01's shot) | 2026-11-29 |
| 18 | Messing with each other | **All four, cartoony knock-downs** (ragdoll for a moment, then get up; nobody is ever out): **tackle/shove** by running into someone, **swing your club** at a nearby player, **hit them with your ball**, and **ram them with a cart** | 2026-11-29 |
| 19 | Golf carts | **Free carts on the course:** a few parked at each tee and along the way; anyone can drive, others can ride along or steal it; faster than running, but you must get out to hit | 2026-11-29 |
| 20 | Scoring | **Points for both:** points for finish order on each hole plus points for fewest strokes (exact points table to decide) | 2026-11-29 |
| 21 | On-screen display (UI) | **D1 "Trail signs & paper scorecard"** from the look-dev board: wooden plank signs, a hanging banner for messages, a wooden power rod, a handwritten pinned scorecard (mock-up: `art/look-dev/ui/ui-1-trail-signs.html`) | 2026-11-30 |
| 22 | Party rules | **The host can start without readying up** (everyone else must be ready). **A player who disconnects mid-game keeps their place for 1 minute** (ball, strokes, golfer held); after that they rejoin from the lobby | 2026-11-30 |
| 23 | Characters | **Pick your golfer at the start** (party lobby): The Rambler, Puddle, The Pro or Brock (`art/golfers/board.html`). Several players may pick the same one; the player colour tells them apart | 2026-11-30 |
| 24 | Points table | **Finish order:** 1st 5, 2nd 4, 3rd 3, 4th 2, everyone else 1. **Strokes vs par:** eagle or better +3, birdie +2, par +1, bogey 0, double bogey or worse −1. Both added each hole; most points after the course wins | 2026-11-30 |
| 25 | Hole timer and penalty | After the first player sinks it, the others have **45 seconds**. Anyone unfinished scores **par + 3** (or their strokes + 1 if higher) and gets **no finish-order points** | 2026-11-30 |
| 26 | First course | **3 holes** in Cozy Woods, e.g. a par 3 island green, a par 4 over a chasm, a par 5 through the woods | 2026-11-30 |
| 27 | Build order | **Multiplayer (07) before golf carts (06)**, built alongside the art pass; carts get synced when they arrive | 2026-11-30 |
| 28 | Scenery collision | Trees, bushes and rocks become **solid for balls and golfers** (a ball can hit a tree and drop; golfers walk around trunks). Its own small physics feature after multiplayer, run on the server | 2026-11-30 |
| 29 | Stance distance | The ball-to-feet distance at address is **per character and club**, matching each character's swing pose, so the model doesn't shift when you step up. Physics change, done with the multiplayer + art merge so it syncs | 2026-11-30 |
| 30 | Zoom (revises 5 and 10) | The **mouse wheel zooms** the camera (2.5–14 m, remembered between games); clubs switch with **1/2/3 only**. Default camera closer: 4 m behind the golfer (was 5.4) | 2026-11-30 |
| 31 | Making holes | Larger courses later. Holes will come from **hole recipes** (tee, cup, par, fairway path and width, bunkers, ponds, green, hills) that a generator turns into terrain, scenery and art; a top-down editor may follow. Courses stay **hand-designed**: no random holes for now (the recipe format leaves room for them later). Planned as a feature after A2. | 2026-12-01 |
| 32 | Bug reports | Friends report bugs in the game: **F8** (or a small Report sign) opens a paper note for a sentence; it saves a screenshot, hole / position / ball / club / strokes, the last ~30 s of game events and errors, browser, screen and lag, and the player name to `bug-reports/` on the host Mac (nothing leaves it). Claude turns each report into a backlog item, a fix and a regression check. **Next feature after A2, before the hole builder (31).** | 2026-12-01 |

### Still to decide (owner)
- Working title.
- Knock-down rules: how long you're down, any cooldown so one player can't keep someone down forever, and whether you can knock someone over while they're aiming.
- Running speed vs cart speed vs hole length (200 m on foot is about 30 s of running).
- Which power-ups (decided when that feature starts).
- Exact surface tuning (how much slower rough is, how much power sand costs): agents propose, owner judges the feel.
- Where ice, mud and bounce pads appear (special holes only?).
- How many courses (first course: 3 holes, decision 26).
- Art details within Cozy Woods (full asset kit comes after a few holes are locked).

---

## Technical foundations (follow from the decisions)

- **Shared physics module:** one ball-physics file used by both the server and the browser, running at a fixed time step so both get the same result. This is what makes prediction work (decision 9), so it's built this way from feature 01, even though multiplayer comes later.
- **Stack:** three.js in the browser, Node server with WebSocket on one port (reusing Linkbreak's `server.js` party code), Playwright for tests with real mouse input.
- **Modules:** each feature lives in its own folder and plugs into the core through hooks; holes are data (terrain + surface map + tee, cup and hazards), not code.
- **Terrain:** hole ground is a **heightfield** (a grid of heights, like a landscape) with a **surface map** saying which grass or sand is where. The physics supports heightfields from feature 02 on; box shapes remain for cliffs, bridges and special pieces.
- **Greybox colours** (readability from day one): light green = green, mid green = fairway, dark green = rough, tan = sand, blue = water, black/red = chasm and out of bounds, white = cup and tee, light blue = ice, brown = mud, yellow = interactive (power-up box, bounce pad), grey = rock and cliffs.
- **Scale:** 1 unit = 1 metre. Ball diameter 0.1 m (bigger than real golf, so it reads on screen); cup diameter 0.25 m. On 200 m holes the ball needs a visible trail and a marker so it can always be found.

---

## Feature order

Smallest first; each must be signed off before the next one builds on it. Status lives in `FEATURES.md`.

1. **Ball and putt:** physics, pull-back shot, orbit camera, one grey test area. Solo. (Started before decisions 14–16; its box-based test area is fine as a physics test.)
2. **Terrain and surfaces:** heightfield hills and valleys, fairway / green / rough / sand, water and chasms. Solo.
3. **Hole flow:** tee, cup, stroke count, out of bounds, hole end, scorecard. Solo.
4. **Golfer:** a character that walks and runs on the terrain, third-person camera, walk up to your ball, address it and shoot. Solo.
5. **Clubs:** putter, wedge, driver; air shots to carry chasms. Solo.
6. **Golf carts:** drive, get in and out, ride along. Solo first.
7. **Multiplayer:** party of up to 8, server physics + prediction for balls, golfers and carts, everyone at once, ball collisions, hole timer, scoring.
8. **Knock-downs:** tackle, club whack, ball hit, cart ram, ragdoll and get up.
9. **Power-ups:** pick-up boxes and catch-up power-ups.
10. **Special surfaces:** ice, mud, bounce pads.

Then: courses (level builder), then the art track.
