# Feature 11: Swing tempo (option C)

## What it is
The shot becomes a real mouse swing (owner, 2026-12-01, after playing the shot lab: "It felt good and you should
implement it"). Hold the button, pull the mouse back for power, then push it forward to hit. How smooth (tempo) and
how straight the forward push is decide how good the shot is. This replaces today's pull-and-release everywhere you
hit a ball: the solo golfer island (`?island=golfer`) and the multiplayer play page (`?island=play`).

**Reference:** the playable prototype is branch `poc/shot-lab`, `features/P0-shot-lab/island.js` (mode C, the
`LAB` tuning object, the stroke trace), served at `?island=shotlab`. The design round is `art/look-dev/ui/shot/`
(`C-aim.png`, `C-result.png`, `putt.png`, `board.png`). Start from the prototype's numbers: the owner liked the feel.

## Owner decisions
- **Swing C** for every club. Trackpad works (owner tried it), so no "easy swing" fallback for now.
- **Owner fix:** the landing sign (the ring's distance plank / landing marker label) must never overlap the stroke
  trace ("mouse tracker"). Keep the trace card in a fixed spot clear of the 3D landing sign, and if the landing sign
  would cover it, move the sign (clamp it out of the trace's rectangle) rather than hide either. Check at 1280×720,
  1600×900 and 1920×1080, aiming left, right, near and far.
- Not in this feature (separate decisions later): wind, deliberate draw/fade shot shaping, spin, special surfaces.

## How it plays (from the prototype)
- At the ball (E), the mouse turns the aim as today. Hold the left button, pull the mouse back (toward you): the
  distance pulled sets power (same pull length and power bar / `~N m` estimate as today). Then push it forward about
  `cFwdPx` px to hit; the club meets the ball as today (swing animation).
- **Tempo:** the forward push time is judged against `cIdealMs` ± `cTolMs`. Rushed or slow costs distance.
- **Straightness:** sideways drift during the push gives a push/pull start line plus a hook/slice curve.
- **Putter:** same swing, misses are `puttScale` as big and don't curve (putting stays forgiving).
- The landing ring and the distance plank show the IDEAL shot (a target, not a guarantee).
- **Result plank** after each shot: what happened and where it landed vs the ring ("Rushed · pulled left /
  landed 12 m left of the ring"). Short, fades after a few seconds.
- **The stroke trace** (back path and forward path) shows while swinging and briefly after.
- Right-click (and Esc) cancels a swing.
- **First time you address the ball,** a short "How to swing" tip (once per browser, localStorage), plus an H help
  board line.
- **Tuning:** keep one exported tuning object (miss size, curve, power loss, tempo window, drift tolerance, putt
  scale) in one shared module so the owner can tweak it. Start a little gentler than the lab: full-miss drives
  were 20–30 m offline; aim for about 12–20 m.

## Multiplayer (must stay server-authoritative)
- The client judges the swing (it owns the mouse) and sends the result with `g_shot`: the already-bent direction
  and power, plus a `curve` value (signed sideways acceleration, m/s², 0 for putts). The server validates ranges
  (|curve| ≤ the tuning max, power 0..1) and rejects anything outside.
- The curve must be applied in the SHARED shot physics (the server and the client's prediction run the same code,
  so predicted and server balls still match). Add it as an optional shot parameter that defaults to 0, so every
  existing caller and test behaves exactly as before. This is the only physics change allowed; it needs a
  determinism check (same shot twice in Node gives the identical path) and the 07 'same' checks still passing.
  If you change `features/05-clubs/clubs.js` or `features/03-hole-flow/hole-flow.js`, update the A1 test's
  per-file baseline map (`LATER` in `features/A1-art-pass/test.mjs`) to the new commit.
- Other players see your shot exactly as the server runs it (curve included).

## Checklist
1. Swing C works on `?island=golfer` (both holes) and `?island=play`: hold, pull back, push forward hits; pull
   length sets power; right-click/Esc cancels.
2. A smooth, straight push lands on the ring (within ~2 m on the 160 m hole's drive, flat ground); a rushed/slow
   push lands short; a crooked push starts off line and curves the matching way; putts miss gently and never curve.
3. The landing sign never overlaps the stroke trace (owner fix) at 1280×720, 1600×900, 1920×1080, aiming in
   several directions; screenshots as evidence.
4. Result plank after every shot, and the first-time swing tip; the help board explains the swing.
5. Multiplayer: the curve is in shared physics; the server rejects out-of-range values; a curved shot lands in the
   same place on the server and on every tab (07 'same' style check); Node determinism check passes.
6. All earlier feature tests pass (01–05b, 07, 07a, A1, A2), updated only where they drive the old
   pull-and-release (they must now swing: pull back, then push forward). Old shots with curve 0 are unchanged.
7. 60 fps on the GPU; no page errors.
