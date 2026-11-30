// Island registry: ?island=<name> -> the feature module that builds it.
// Each feature adds ONE line here. The module's default export is mount(app).
export const ISLANDS = {
  putt: '/features/01-ball-and-putt/island.js',
  terrain: '/features/02-terrain-and-surfaces/island.js',
  hole: '/features/03-hole-flow/island.js',
};
export const DEFAULT_ISLAND = 'putt';
