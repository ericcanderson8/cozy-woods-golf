# Feature 07: Multiplayer

## What it is
Up to 8 friends in an online party (07a's lobby: names, colours, characters) play the same holes at the same time **as golfers on foot with clubs** (05b), with balls that bump into each other, and points scoring.

## Player experience
Feels instant on your own shots and fair for everyone. Bumping a friend's ball off the green is funny, not frustrating because of lag.

## Contract
- needs: the merged solo game (01–05b: ball, terrain physics with the air-landing rule, hole flow, golfer, clubs), the party lobby and `core/net.js` (07a). Golf carts (06) are NOT built yet (decision 27): leave a clear place to sync them later
- gives:
  - after the host presses Start in the lobby, everyone loads the same course and plays it together
  - **server-authoritative balls** (decision 9): the server runs `terrain-physics` for every ball; your own shot is predicted instantly on your screen and corrected smoothly; other balls interpolated slightly behind; ball-to-ball collisions
  - **golfers synced:** every player's golfer (their colour, character name shown above) runs and swings on everyone's screen; your own golfer moves instantly (client-predicted), others interpolated. Golfers don't block each other yet (knock-downs are feature 08)
  - **scoring** (decisions 24, 25): per-hole points (finish order + strokes vs par), 45 s timer after the first finisher, penalty par + 3 / no order points, a shared scoreboard between holes and at the end
  - the multiplayer course: the golfer island's two holes (95 m and 160 m) played in a row, until the real 3-hole course exists
  - reconnect hold 1 minute (decision 22)
- must also work if: a player joins late, disconnects mid-hole, or has 150 ms lag

## How it works (DESIGN.md decision 9)
- The server runs the real physics for every ball.
- Your shot starts instantly on your screen (prediction, same physics file); the server's result wins and your ball glides to the correct spot if a bump changed things.
- Other balls are shown smoothly, slightly behind (interpolation).
- Reuses Linkbreak's party system and `--lag` testing.

## Island (`?island=play`)
Start from the lobby (`?island=party`): Start sends everyone to `?island=play`, which plays the course together. Open two or more tabs (or a friend on the same Wi-Fi) to test.

## Rules
- Everyone plays at once; up to 8 players.
- Hole ends when everyone has sunk it, or **45 s** after the first player finishes; unfinished players score par + 3 (or strokes + 1 if higher) with no order points.
- Points per hole: order 5/4/3/2/1(rest) + strokes vs par (eagle+ +3, birdie +2, par +1, bogey 0, double+ −1). Most points after the course wins.

## Reconnecting (DESIGN.md decision 22)
A player who drops out mid-hole keeps their place for **1 minute**: their ball, strokes and golfer stay put (golfer shown as away). If they reconnect in time they continue where they were; after that they rejoin from the lobby.

## Done when
- [ ] a disconnected player's place is held for 1 minute and they can resume; after that it's released
- [ ] host presses Start in the lobby and every player lands on the same hole, as their chosen colour and character
- [ ] all players see the same balls in the same places (within a small tolerance) at 0, 50 and 150 ms lag
- [ ] your own shot starts immediately, even at 150 ms lag
- [ ] ball-to-ball bumps look the same on every screen (after correction)
- [ ] every player's golfer is visible running and swinging on every screen
- [ ] 45 s timer starts when the first player finishes; penalty applied; points per hole match decision 24; scoreboard identical on every screen
- [ ] disconnect mid-hole: the game continues for the others
- [ ] can't cheat by sending a fake ball position (server ignores it)
- [ ] tests for 01–05b and 07a still pass
- [ ] a headless 4-player bot match (scripted players) completes both holes with consistent scores on all clients
- [ ] owner played it with at least one friend and approved

## Out of scope
Golf carts (06), knock-downs (08), power-ups (09), chat, accounts, art.
