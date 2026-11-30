# Feature 03: Hole flow — status

**Status: ⏳ needs sign-off.** All 7 automated checklist items pass. The regression tests for features 01 (10/10) and 02 (10/10) also pass on this branch. The last item, "owner played it and approved", is yours.

> Note: your message said "continue with feature 02", but 02 is already approved in `FEATURES.md`, so this is the next one, 03 (hole flow). See question 1.

## How to start it

From the `golf-game` folder:

```
node server.js --port 8080
```

(or `npm start`, which does the same). Then open:

**http://localhost:8080/?island=hole**

Controls: press on the ball and **drag back**, release to putt. Drag elsewhere to orbit, scroll to zoom. **F** faces the flag, hold **Tab** for the scorecard, **R** retries the hole, **N** goes to the next hole.

## What to try

1. **Hole 1 (41 m, par 3):** putt up to the raised green, past the bunker, and sink it. Watch the stroke counter go up by 1 for each putt.
2. **Hit the cup too hard.** A fast ball rolls over the cup and you see "Lipped out! / Too fast to drop". A soft putt drops in and you see "In the hole!".
3. **Read the end card.** It names your result (birdie, par, bogey…), shows strokes vs par, and has a scorecard with a running total.
4. **Next hole / retry.** Click "Next hole (N)" or "Retry hole (R)", or use the keys mid-hole.
5. **Hole 2 (80 m, par 5):** putt into the pond and into the chasm on purpose. You get a red banner ("Splash! In the water: +1 stroke / Back to your last spot"), the ball goes back to where you hit from, and the counter goes up by 2 (the shot plus the penalty).
6. After hole 2, the button reads "Play again from hole 1 (N)", which starts over with an empty scorecard.

## Checklist

Run the test with `node features/03-hole-flow/test.mjs <port>` while the server is running on that port. It exits 0 when everything passes, and it runs feature 02's test (which runs feature 01's) as part of it. Screenshots are in `playtest/shots/qa-h*.png`.

| Item | Result | Evidence |
|---|---|---|
| Ball starts on the tee; stroke counter goes up by 1 per shot | ✅ pass | In Node, on both holes the ball starts at rest on the tee with 0 strokes. Each shot adds 1, and shots while rolling or at zero power are refused. In the browser, Hole 1 loads with the ball on the tee and "Strokes 0" (`qa-h01-tee.png`). Every real putt added exactly 1 (plus 1 for a penalty). All 16 browser putts ended exactly where the Node replay said. |
| Slow ball over the cup drops in; fast ball lips out | ✅ pass | 2,916 rolls over the cup in Node. Every slow roll (under 1 m/s) through the middle dropped in, and nothing faster than 2.6 m/s dropped in (fastest drop 2.48 m/s, slowest lip-out through the middle 2.37 m/s). A ball resting on the edge stays out; one a little further in drops. In the browser, a real putt at 3.19 m/s lipped out with a message, and a soft one at 0.74 m/s dropped in. |
| Water and out of bounds: ball returns to last spot, +1 stroke, with a clear message | ✅ pass | In the browser, a real putt into the pond went back to the tee with strokes 0 → 2 and a red "Splash!" banner (`qa-h08-water-message.png`). A putt into the chasm from the fairway went back to that fairway spot (not the tee) with strokes 4 → 6 (`qa-h09-chasm-message.png`). Node gave the same results. |
| Hole end shows strokes vs par (birdie, par, bogey…) and a scorecard | ✅ pass | All result names, from hole in one and albatross to triple bogey and +6, checked. Browser: Hole 1 card "Bogey! / 4 strokes on a par 3" (`qa-h06-hole1-card.png`); Hole 2 card "Triple bogey!" with the total over both holes (`qa-h12-hole2-card.png`); Tab shows the scorecard mid-hole (`qa-h11-tab-scorecard.png`). |
| Next hole / retry works | ✅ pass | With real clicks and keys: Next hole goes to Hole 2 with the ball on its tee and 0 strokes. After Hole 2, "Play again from hole 1" clears the scorecard. Retry puts the ball back on the tee and clears that hole's score. R and N work mid-hole. No console errors. |
| Holes are pure data (adding a hole = adding a data file) | ✅ pass | Holes are `holes/course.json` plus `hole-1.json` and `hole-2.json` (name, par, tee, cup, terrain). The code names no hole files or cup positions. The test served a third hole as a data file (plus one line in `course.json`) without changing code. It loaded as "QA hole 3 · Par 2" and was holed in one (`qa-h15-data-hole-card.png`). |
| Features 01 and 02 tests still pass | ✅ pass | Inside the QA run: feature 02 10/10, including feature 01 10/10. The integrator's regression run on this branch (port 8503): feature 01 10/10, exit 0; feature 02 10/10, exit 0. |
| Owner played it and approved | ⬜ yours | |

## Known issues

These are minor and logged in `BACKLOG.md` (#3 to #6):

- **Distance label hidden** (#3): from the tee or fairway, the distance label above the flag sits right under the status line or a message banner, so it's partly hidden ("48 m" behind "Stroke 4: drag back from the ball").
- **Wording** (#4): the end card says "(incl. 2 penalty)" instead of "penalties".
- **Camera after holing out** (#5): the camera stays right at the flagstick, so the card's background is a close-up of the pole with no view of the hole. Cosmetic.
- **Rim clips on very slow balls** (#6): a very slow ball (0.7–0.9 m/s) that only just clips the rim lips out and turns by up to 40°. It's realistic, but you may want to judge the feel.
- **Putter only.** Clubs come in feature 05, so both holes are played with putts and the pars are placeholders (question 3).
- **Already in the backlog:** the blocky edges between the green, fairway and rough (#1, from your note) also show here. They stay out of scope for this feature.

## Questions for you

1. Your message said to continue with feature 02, but 02 is already approved in FEATURES.md, so I built the next one, 03 (hole flow). Is that what you meant?
2. How easily should the ball drop in? Right now a putt straight at the middle of the cup drops in up to about 2.2 m/s (a ball that would have rolled roughly 3–4 m past on the green); faster ones lip out. Should that be tighter, or more forgiving for a party game?
3. The pars are placeholders until clubs exist: Hole 1 (41 m) is par 3 and Hole 2 (80 m) is par 5, which suits playing with only the putter. Keep these for now?
4. The flagstick doesn't block the ball; it's only there so you can see where the cup is. Should it ever stop a ball, or be taken out once you're on the green?
