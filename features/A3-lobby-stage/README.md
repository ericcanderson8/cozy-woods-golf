# Feature A3: lobby stage (golfers on pads)

## What it is
The party lobby becomes the owner's approved design **A "Clubhouse lawn"**. It is a game-menu layout with your golfer in 3D, standing big in the centre on a glowing log pad, and party members on pads beside and behind you, over a golf scene. The owner asked (2026-12-01): "make it look more like the fornite lobby, but only keep the buttons we have ... 4 place holders but when you get more than 4 more people show up behind the first row ... you should be able to show your skin ... a golf scene in the back ground". The owner approved mock-up A with one change: "go ahead and implement this, but remove the dev circle".

**The target is the mock-up:** `art/look-dev/ui/lobby/A.html` with `lobby-stage.js`. Screenshots are `A-1.png` (not in a party), `A-2.png` (party of 3), `A-3.png` (party of 8), `A-720.png` and `A-skin-swap.png`. Copy its layout, CSS and 3D stage. **This is look and layout only: no rule, network or party behaviour changes.**

## Contract
- **Needs:** main with A2 merged. The lobby is `features/07a-party-lobby/` (`lobby-ui.js`, `island.js`) and opens at the plain address (`DEFAULT_ISLAND = 'party'`).
- **Gives:**
  - **Background:** a full-screen still of the hole 1 island green (`art/look-dev/renders/hole1-island_approach.png`), copied somewhere the game server serves, such as `core/ui/` or the feature folder. It has the same warm vignette as the mock-up.
  - **3D stage:** the real golfer models through `core/art/characters.js` `createCharacter` and its colour tint, exactly as the mock-up does.
    - The pads are log slices, and yours has the glowing ring.
    - Players 2–4 stand on the front row (one left, two right of you, as in the mock-up).
    - Players 5–8 stand on a back row of smaller pads, partly behind the front row, and only appear once the party has more than 4.
    - Each empty front slot is a faded pad with a wooden "+" and "Open spot · join from Parties".
    - The models idle in the stand pose with a small sway. Picking a character or colour changes your golfer live, and other members' golfers update when they change.
  - **Name plank over each golfer:** colour dot, YOU/HOST chips, ✔ Ready or Not ready, ping, and Kick for the host. Back-row tags lift so they never overlap the front-row ones.
  - **Top bar plank:**
    - title "Cozy Woods Golf";
    - a "Parties (n)" tab that opens the party board (open by default when you are not in a party);
    - YOUR NAME with Rename;
    - the round ping badge.
    - **No "dev" circle (owner).**
  - **Bottom-left board:**
    - in a party: the party name, "n/8 golfers", "n ready", READY UP (which becomes "READY ✓ click to stand down"), START for the host (locked until the others are ready, as today), and Leave;
    - not in a party: CREATE with the party name field.
  - **Bottom-right Locker:** 4 character cards and the colour swatches; colours other members have taken are dimmed, as today.
  - **Right side party board:** party rows with Join, Full and Playing.
  - **Messages:** notes and errors as paper slips under the top bar; the "starting…" state as the "Teeing off…" banner.
- **Dev lag controls:** `pl-lag`, `pl-jit` and `pl-lagapply` lose their visible button. Keep the elements, hidden, so tests can still use them; show them only with `?dev=1`.
- **Tests:** keep every element id, `data-` attribute and `window.game` handle that existing tests use, so the 07a, 07 and A2 tests pass. That includes `#pl-create`, `#pl-join`, `.pl-join[data-id]`, `#pl-ready`, `.pl-ready`, `#pl-start`, `#pl-kick`/`.pl-kick`, `#pl-leave`, `#pl-name`, `#pl-rename`, `#pl-members`, `#pl-list`, `#pl-chars`, `#pl-colors`, `#pl-lag`, `#pl-jit`, `#pl-lagapply`, `#pl-myping`, `#pl-err`, `#pl-note` and `#pl-starting`. If text a test reads must change, update that test's expectation in the same commit and say so.
- **Must also work if:**
  - 1 to 8 players;
  - 16-character names;
  - away players;
  - someone joins or leaves while you watch (pads and golfers appear and disappear cleanly);
  - the host leaves (the new host gets START and Kick);
  - `?art=0` (the stage may fall back to simple shapes, but the lobby must work);
  - 1280×720 up to 2560×1440 with nothing cut off or overlapping;
  - Windows and phone fonts through the font fallbacks.
- **Performance:** 60 fps on the GPU with 8 golfers. Dispose of the WebGL stage and models when the game starts (going to `?island=play`), so nothing leaks into play.

## Island
Judge it on `?island=party` (the plain address) with 1 tab, then 3 tabs, then 8 tabs; then Start → play.

## Done when
- [ ] The lobby matches the mock-up at 1600×900 in all three states: screenshots next to `A-1.png`, `A-2.png` and `A-3.png`.
- [ ] There is no dev circle; the lag controls only show with `?dev=1` and still work there.
- [ ] Real 3D golfers on pads. Picking a character or colour changes your golfer live, and another tab's change shows up in your lobby.
- [ ] The front row holds 4; players 5–8 appear on the back row; empty slots show the "+" placeholder.
- [ ] Nothing overlaps or goes off-screen at 1280×720, 1920×1080 and 2560×1440 with 8 players and long names.
- [ ] 60 fps with 8 golfers. The stage is disposed when the game starts.
- [ ] The full suite passes, especially 07a, 07 and A2.
- [ ] The owner played it and approved the look.

## Out of scope
Rules, party behaviour, netcode, new buttons, cosmetics, shops, invites, a new background render.
