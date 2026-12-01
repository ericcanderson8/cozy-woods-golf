// Island registry: ?island=<name> -> the feature module that builds it.
// Each feature adds ONE line here. The module's default export is mount(app).
export const ISLANDS = {
  putt: '/features/01-ball-and-putt/island.js',
  terrain: '/features/02-terrain-and-surfaces/island.js',
  hole: '/features/03-hole-flow/island.js',
  golfer: '/features/04-golfer/island.js',
  clubs: '/features/05-clubs/island.js',
  party: '/features/07a-party-lobby/island.js',
  play: '/features/07-multiplayer/island.js',
  reports: '/features/B1-bug-reports/inbox/island.js', // B1: the host's bug inbox
};
export const DEFAULT_ISLAND = 'party'; // the plain address opens the real game (the lobby); test islands stay at ?island=...
