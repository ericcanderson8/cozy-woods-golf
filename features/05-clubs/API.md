# Clubs API (feature 05)

`features/05-clubs/clubs.js`: pure JS (no browser, no clock, no randomness), runs in the browser and in Node.
It does not edit feature 02's terrain physics: a club shot goes through the sim's own `shoot()` (stroke, last spot,
surface power loss) and then sets the launch velocity.

```js
import { createClubs, CLUBS, predictShot, suggestClub } from '/features/05-clubs/clubs.js';

const clubs = createClubs(flowOrSim);   // a feature 03 hole flow, or a feature 02 terrain sim
clubs.list                              // CLUBS: [{ id, key, name, speed, angle, maxDistance, air, use }]
clubs.current                           // the selected club object (starts on the putter)
clubs.select(2)                         // 1..3 or 'putter' | 'chipper' | 'driver'
clubs.cycle(+1)                         // next / previous (scroll)
clubs.suggest(distanceToCup, surface, rise?)    // -> club id; pure. rise = cup height - ball height (m)
clubs.autoSelect(distanceToCup, surface, rise?) // selects the suggestion: call it when the golfer steps up
clubs.shoot(direction, power, club?)    // direction {x,z} on the ground, power 0..1; false if the ball is moving
clubs.step()                            // USE INSTEAD OF flow.step()/sim.step(): adds the air-shot landing rule
clubs.on('change', ({ club, reason }) => {})    // reason: 'key' | 'scroll' | 'suggest' | 'api'
clubs.landing / clubs.inFlight / clubs.lastShot // read-only info about the current shot
```

Preview (where an air shot lands), exact because it runs the same code on a spare sim:

```js
const spare = createTerrainSim({ ...terrain, start });
const r = predictShot(spare, [x, y, z], dir, power, clubs.current, { stopAtLanding: true });
// r.landing {x,y,z,surface} (null for the putter), r.path [x,y,z,...] (the flight), r.outOfBounds
```

## Clubs (decision 5; values are a proposal for the owner to judge)

| Club | Key | Launch | Full power (flat) |
|---|---|---|---|
| Putter | 1 | rolls along the ground | ~30 m on green (~19 m on fairway) |
| Chipper | 2 | 52 degrees, high lob | ~74 m carry, ~80 m total on fairway |
| Driver | 3 | 17 degrees, long low arc | ~143 m carry, ~180 m total on fairway |

- Air clubs use a square-root power curve, so half power is about half the distance. The putter is linear (like feature 01).
- Hitting from rough or sand: the lie's "power kept" (feature 02) applies first.
- First landing of an air shot ("pitch mark"): the speed along the ground is multiplied by
  `surface keep x (1 - 0.7 x sin(landing angle))` (green 0.26, fairway 0.22, rough 0.10, sand 0.02, rock 0.60),
  so steep landings and soft ground stop the ball sooner; the sim's own bounce handles the rest.
  Walls and cliff faces use the sim's wall bounce. Water and chasms are feature 02's out of bounds.
- Suggest (each limit is about what that club reaches at full power from that lie, so the suggestion always reaches):
  on the green = putter; putter also within 20 m on fairway/rock, 4 m in rough, never from sand, and not when the cup
  is more than 1.5 m above the ball; then chipper within 80 m (60 m from rough, 48 m from sand); further = driver.
  Limits live in `SUGGEST` in clubs.js.

## Island handle (`window.game.clubs` on `?island=clubs`)
`clubs, flow, sim, ball, rig, input, log, current(), suggested(), select(n), shoot(dir, power, club?), preview(),
landing(), surface(), distanceToCup(), ballScreen(), maxDragPx(), place([x,y,z]), spot(i), faceCup(), heightAt(x,z)`.

Tools: `node features/05-clubs/tools/make-range.mjs` rebuilds `range.json`;
`node features/05-clubs/tools/tune-clubs.mjs [--fit]` prints (or refits) each club's distances on flat ground.
