# Feature 07a: Party lobby (network shell)

## What it is
The online party, with no gameplay yet: create a party, see a party list, join (LAN and online), see who's in, ready up, and a host starts the game (DESIGN.md decisions 7 and 8). Reuses Linkbreak's party system from `/Users/ericanderson/Documents/workspace/chained-game/` (server.js and its party/lobby client code) instead of writing it fresh. Feature 07 Multiplayer later puts the real game on top of it.

## Contract
- needs: the base server (`server.js`, one port, WebSocket) from feature 01
- gives:
  - parties of up to 8: create (with a name), list, join, leave, kick by host, host hand-over if the host leaves
  - player name and colour per player, ready toggle, host "Start" button
  - a message channel the game will use later: `net.send(type, data)`, `net.on(type, fn)`, with server time and ping per player
  - a latency test option (like Linkbreak's: add fake lag/jitter) for testing later features
  - on Start: every client gets `gameStart` with the player list and loads `?island=hole` (each still playing solo for now)
- must also work if: a player refreshes or disconnects (they drop out of the list and can rejoin), two players pick the same name, the 9th player tries to join (refused with a message)

## Island (`?island=party`)
A grey lobby screen. Open several browser tabs to test.

## Done when
- [ ] create, list, join and leave parties; up to 8 players; the 9th is refused
- [ ] names, colours and ready states update live in every tab
- [ ] host can kick and start; host leaving hands the host role to someone else
- [ ] disconnect and rejoin work
- [ ] ping per player is shown; the fake-lag option works
- [ ] on Start every client receives gameStart and goes to the hole island
- [ ] reuses Linkbreak's party code (adapted), not a rewrite
- [ ] earlier features' tests still pass
- [ ] owner tested it with two or more tabs (or a friend) and approved

## Out of scope
Syncing balls or golfers (07), scoring with points (07), voice or chat, accounts.
