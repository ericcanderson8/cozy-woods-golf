# Feature B1: Esc settings menu and bug reports

## What it is
Pressing Esc opens a **Settings** menu, and that menu is where friends report bugs (DESIGN.md decision 32, changed by the owner on 2026-12-01: "when you press esc that like settings show up ... that is where the bug report will be instead of f8"). Reports are saved on the host Mac in `bug-reports/`; nothing leaves it. **There is no F8 and no on-screen "Report a bug" slip.**

**Target mock-up:** `art/look-dev/ui/bugreport/` (`mock.html`, `board.png`). The menu is `menu.png` / `menu-720.png` / `menu-lobby.png`. The report note is **option B, the wooden clipboard** (owner: "I like option B with the clipboard a little better"): `B-note.png`, with `B-thanks.png` for the "FILED · Report #N saved" stamp. Errors reuse A's pink "Couldn't send" slip (`A-error.png`), and the inbox is `inbox.png`. Match the mock-up's look; it already uses the real A2 styles from `core/ui/trail.js`.

## Contract
- **Needs:** main with A2 (`core/ui/trail.js`). The play page is `features/07-multiplayer/` (play-hud.js and island.js), the solo golfer island is `features/04-golfer/island.js`, and the lobby is `features/07a-party-lobby/`.
- **Gives:** a shared `core/ui/menu.js` (the Esc menu) and `core/ui/bugreport.js` (the clipboard note, the capture and the send). Each page mounts them with one small call, so the lobby rewrite (feature A3, built at the same time) only has to keep a single mount line.

### Esc menu
- Esc opens the walnut "Settings" board. In play, the browser's own Esc releases pointer lock, so open the menu when the lock is lost through Esc; when no lock is held, Esc toggles the menu. Esc again or Resume closes it, and the next click recaptures the mouse. This replaces the "Click to play" sign while the menu is open; "Click to play" still shows at the start and after Resume until you click.
- **Items:**
  - Resume.
  - Report a bug (ladybird).
  - How to play (H), which opens the existing help board.
  - Back to the lobby (play page only), through the existing `backToLobby()`, with a "Leave this game?" confirm first.
  - The "Your settings" paper card stamped COMING SOON, with greyed rows that do nothing (mouse sensitivity, camera distance, sound) and "Nothing here works yet. More settings are coming soon."
  - The line "the game keeps going for the others".
- **Esc while addressing or aiming:** the same Esc cancels the aim and opens the menu (owner-recommended default).
- **While the menu or the note is open:**
  - the game keeps running and your golfer just stands;
  - game keys (W A S D, Shift, Space, E, 1 2 3, H, Tab, V, the mouse buttons and the wheel) do nothing;
  - typing in the note never reaches the game.
- **Lobby:** Esc opens the same board with Close instead of Resume, and no Back to the lobby.
- **Help board:** the line becomes "Esc · settings & report a bug"; "Esc frees it" goes from the first line.

### Bug report (option B clipboard)
- **Screenshot:** captured the moment Esc opens the menu, before the board covers the view. This is the 3D canvas only: render once and `toDataURL` in the same frame, or use `preserveDrawingBuffer` only for that frame. Downscale to about 1280 px wide JPEG.
- **The clipboard:**
  - the polaroid with "hole N · hh:mm" and "Leave the picture out";
  - Who and Where filled in (name; hole · distance to flag · stroke, or "Lobby");
  - "What went wrong?" (required, 500 characters max, with a counter);
  - optional category tick boxes: Ball / physics, Golfer / controls, Camera, Looks, Multiplayer, Other;
  - the "Sent with it" fine print;
  - Back (Esc) and Send (⌘/Ctrl+Enter).
- **Sending:** POST to the game server. On success, return to the menu with the "FILED · Report #N saved" stamp, fading after about 3 s. On failure, show the pink "Couldn't send: the host isn't answering. Your note is kept." slip, Send becomes "Try again", and the draft stays in localStorage so a reload keeps it.
- **Data in `report.json`:**
  - text, category, time, game version (the git short hash if easy, else a constant);
  - page (lobby, play or golfer), hole number, par, stroke, club, golfer and ball positions, ball state (resting or moving, speed, surface);
  - the last ~30 s of game events (shots, hits, bumps, holes, joins and leaves, messages) and console errors and warnings, from a small ring buffer started at page load;
  - browser and OS, screen size and pixel ratio, fps, ping, and the fake-lag settings;
  - player name and colour, party name and members.
- **Server:** a small route in `server.js`, `POST /api/bug-report` (JSON, body ≤ 8 MB). It writes `bug-reports/NNNN-<player-slug>/report.json` plus `shot.jpg` and returns `{ n }`. Add `bug-reports/` to `.gitignore`. No other server changes.

### Bug inbox (host only)
- `?island=reports`, read from `GET /api/bug-reports`.
- Pinned paper cards with the screenshot, text, player, hole, time and category, plus a "mark done" tick saved as `done: true` in the report through `POST /api/bug-reports/N/done`.
- A details panel with the data and the last 30 s.
- It is only served to localhost, so friends on the network can't read it.

## Island
Play `?island=play` through the lobby with 2 tabs, `?island=golfer&hole=2`, and `?island=party`: press Esc, then Report a bug, send, and open `?island=reports`.

## Done when
- [ ] Esc opens the menu in play, on the golfer island and in the lobby, and looks like `menu.png`. Resume and Esc close it, and the click recaptures the mouse.
- [ ] The report clipboard looks like `B-note.png`. Sending saves `bug-reports/NNNN-*/report.json` plus `shot.jpg` with all the data above. The FILED stamp shows, and the failure path shows the pink slip and keeps the draft.
- [ ] Typing in the note never moves the golfer or changes the club, and the other players keep playing.
- [ ] Back to the lobby asks first, then leaves.
- [ ] The inbox lists the reports with the done tick, and only from localhost.
- [ ] No F8 and no Report slip anywhere; the help board line is updated.
- [ ] Nothing overlaps or is cut off at 1280×720 to 2560×1440. 60 fps is unchanged.
- [ ] The full suite passes (A2, 07, 07a especially).
- [ ] The owner tried it and approved.

## Out of scope
Real settings (the rows are placeholders), accounts, sending reports off the host Mac, players' report history.
