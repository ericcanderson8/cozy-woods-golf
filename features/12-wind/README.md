# Feature 12: Wind

## What it is
Wind pushes the ball while it flies, so players read the conditions and aim off (design round
`art/look-dev/ui/shot/`, view `wind.png`; the owner picked swing C + wind as the skill direction, 2026-12-01).
Owner, 2026-12-01: "Yes make it as a feature, I was thinking that wind speed or direction could change during the game".

**Reference:** the shot lab prototype (branch `poc/shot-lab`, `features/P0-shot-lab/island.js`, `LAB.windMaxKmh`,
`LAB.windPush`, the `.sl-wind` sign) had solo wind as a sideways push while the ball is in the air. Read it with
`git show poc/shot-lab:features/P0-shot-lab/island.js`; don't merge that branch.

## How it plays
- **New wind each hole:** a direction and a strength (start gentle: about 5–20 km/h; tunable).
- **It shifts during a hole:** every 20–40 s (tunable) it eases over 2–3 s to a NEARBY new value (about ±5 km/h and
  up to about ±35° from the current one; never a wild jump), staying within the hole's range.
- **Fair per shot:** the wind at the moment the club hits the ball is the wind for that shot's whole flight (locked
  into the shot). A change mid-flight never bends a ball already in the air.
- **What it affects:** air shots (driver, chipper) while in the air; bounces and roll after the first landing are not
  pushed (same as the swing curve). Putts are never affected.
- **The landing ring and distance sign ignore wind:** they show where a perfect shot lands in still air. Reading the
  wind is the player's skill.
- **Wind sign (A2 trail-sign style),** top right under or beside the existing signs, never overlapping them:
  - an arrow showing where the wind blows relative to the CURRENT camera view (it turns as you turn);
  - km/h;
  - a short "shifting…" cue while it eases to a new value.
  - Shown on `?island=golfer` and `?island=play`; check 1280×720 to 2560×1440.
- **Result plank (feature 11):** when wind moved the ball noticeably, add a short note, e.g. "wind pushed it 6 m left".
- **Help board:** one line on wind ("the ring shows still air: aim off for the wind").
- **Tuning:** one exported tuning object (km/h range, shift interval, shift size, push strength) in one shared module.

## Multiplayer (must stay server-authoritative and in sync)
- The SERVER picks each hole's wind and its shifts. It sends the current wind and the time of the next shift in its
  snapshots so every tab shows the same wind, and late joiners and reconnects get it too.
- **The push is in the SHARED shot physics** (like the swing's `curve`): an optional wind value on the shot,
  default 0, so every existing caller and test behaves exactly as before.
- The server applies the wind it had at the moment of impact. The client predicts with the same value, so the
  predicted and the server ball match. Handle the edge case of hitting right as the wind shifts: the server's value
  wins, and the correction must be small and smooth.
- If you change `features/05-clubs/clubs.js` or `features/03-hole-flow/hole-flow.js`, update the A1 test's per-file
  baseline map (`LATER` in `features/A1-art-pass/test.mjs`) to the new commit.
- **Solo golfer island:** the same wind model runs locally (no server). Optional `?wind=0` turns it off for testing.

## Checklist
1. **Every hole has wind,** shown on the sign on both islands. It shifts during a hole (gently, within range), and
   the sign shows "shifting…" and then the new value.
2. **Wind pushes air shots:** the same perfect drive lands downwind of the ring by a sensible amount (about 3–12 m on
   the 160 m drive at 15 km/h crosswind; tunable). A headwind shortens it, and a tailwind lengthens it. Putts are unchanged.
3. **A shot keeps the wind it was hit in:** a shift during flight doesn't bend it. Node check.
4. **Multiplayer:** all tabs show the same wind at the same time. A wind-pushed shot lands in the same place on the
   server and on every tab (07 'same' style), including a shot hit within 0.3 s of a shift. Node determinism check.
5. **The sign** turns with the camera, never overlaps other signs, the swing trace card or the landing sign at
   1280×720, 1600×900 and 1920×1080, and stays on screen.
6. **Result plank note and help line** present.
7. **All earlier feature tests pass;** shots with no wind are unchanged. 60 fps, no page errors.
