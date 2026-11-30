# Feature 07: Multiplayer

## What it is
Up to 8 friends in an online party play the same hole at the same time, with balls that bump into each other.

## Player experience
Feels instant on your own shots and fair for everyone. Bumping a friend's ball off the green is funny, not frustrating because of lag.

## Contract
- needs: `ball`, `shoot`, `terrain`, `hole`, `club` (features 01–06) plus golfers and carts, all synced with server physics and prediction; also scoring with points for both finish order and strokes (decision 20), shared physics module
- gives: parties (create, join, leave, list), per-player balls, synced strokes and scores, hole timer
- must also work if: a player joins late, disconnects mid-hole, or has 150 ms lag

## How it works (DESIGN.md decision 9)
- The server runs the real physics for every ball.
- Your shot starts instantly on your screen (prediction, same physics file); the server's result wins and your ball glides to the correct spot if a bump changed things.
- Other balls are shown smoothly, slightly behind (interpolation).
- Reuses Linkbreak's party system and `--lag` testing.

## Island (`?island=party`)
A grey terrain hole with a wide green and a narrow land bridge over a chasm, so balls meet and bump.

## Rules
- Everyone plays at once; up to 8 players.
- Hole ends when everyone has sunk it, or the timer (default 30 s, owner to confirm) runs out after the first player finishes; unfinished players get the penalty score.

## Reconnecting (DESIGN.md decision 22)
A player who drops out mid-hole keeps their place for **1 minute**: their ball, strokes and golfer stay put (golfer shown as away). If they reconnect in time they continue where they were; after that they rejoin from the lobby.

## Done when
- [ ] a disconnected player's place is held for 1 minute and they can resume; after that it's released
- [ ] create, join and leave a party from the list; up to 8 players; a 9th gets "full"
- [ ] all players see the same balls in the same places (within a small tolerance) at 0, 50 and 150 ms lag
- [ ] your own shot starts immediately, even at 150 ms lag
- [ ] ball-to-ball bumps look the same on every screen (after correction)
- [ ] timer starts when the first player finishes; penalty applied; scores sync
- [ ] disconnect mid-hole: the game continues for the others
- [ ] can't cheat by sending a fake ball position (server ignores it)
- [ ] features 01–04 tests still pass
- [ ] owner played it with at least one friend and approved

## Out of scope
Power-ups, chat, accounts.
