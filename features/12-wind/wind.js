// Feature 12: wind. Pure JS (no browser or Node APIs, no clock of its own): the server (07) and the solo golfer
// island run this same model, and every screen draws the same wind from the same small state object.
//
// A hole's wind is a state object (all numbers rounded, so it travels as JSON without changing):
//   { k, d, tk, td, e0, e1, n, on }
//     k, d    the wind before the current/last shift: km/h, and the compass direction it blows TOWARD
//             (degrees; world x = sin(d), z = cos(d))
//     tk, td  the wind after it (equal to k, d when it has never shifted)
//     e0, e1  the shift eases from k,d to tk,td between these times (ms, the owner's clock: server or page)
//     n       when the next shift starts (ms); Infinity-free: 0 = never (fixed wind)
//     on      false = no wind at all (?wind=0)
//
// API
//   WIND                                     the tuning (km/h range, shift interval, shift size, push strength)
//   newHoleWind(rand, t, opts?)              a fresh wind for a new hole; opts: { off, kmh, deg, everySec }
//   stepWind(w, t, rand, opts?)              call often: starts the next shift when its time comes (true if it did)
//   windAt(w, t)                             -> { kmh, deg, x, z (m/s), shifting, on }
//   windAccel(sample)                        -> {x,z} m/s²: the push an air shot gets (clubs.shoot's wind)
//   windArrowDeg(sample, camYaw)             screen rotation of the sign's arrow (0 = up = away from the camera)
//   windNote(drift, aimYaw)                  the result plank's note ("wind pushed it 6 m left") or ''
//   parseWindParam(str)                      '?wind=' value -> opts ('0' off, '15' 15 km/h, '15@90' fixed 15 km/h toward 90°)
//   seededRandom(seed)                       a small deterministic rand() for tests
//   MAX_WIND_ACC                             the biggest push the model can give (validation)

export const WIND = {
  minKmh: 5,          // a hole's wind is between these (gentle to start: owner can tune)
  maxKmh: 20,
  everySec: [20, 40], // a shift starts every 20-40 s ...
  easeSec: [2, 3],    // ... and eases over 2-3 s ...
  shiftKmh: 5,        // ... to a nearby value: up to ±5 km/h ...
  shiftDeg: 35,       // ... and up to ±35° from the current one (never a wild jump)
  push: 0.3,          // push on a ball in the air: m/s² per m/s of wind (15 km/h crosswind ≈ 6 m on the 160 m drive)
  noteMinM: 1.5,      // the result plank mentions the wind when it moved the ball at least this far
};
export const MAX_WIND_ACC = (WIND.maxKmh / 3.6) * WIND.push + 1e-6;

const r2 = (v) => Math.round(v * 100) / 100;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a, b, f) => a + (b - a) * f;
const norm360 = (d) => ((d % 360) + 360) % 360;

export function seededRandom(seed = 1) {
  let s = (seed >>> 0) || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

const between = (rand, [a, b]) => a + (b - a) * rand();

export function newHoleWind(rand, t, opts = {}) {
  const T = { ...WIND, ...(opts.tuning || {}) };
  if (opts.off) return { k: 0, d: 0, tk: 0, td: 0, e0: 0, e1: 0, n: 0, on: false };
  const k = r2(opts.kmh ?? between(rand, [T.minKmh, T.maxKmh]));
  const d = r2(opts.deg ?? rand() * 360);
  const fixed = opts.kmh !== undefined && opts.deg !== undefined && !opts.everySec;
  const every = opts.everySec ? [opts.everySec, opts.everySec] : T.everySec;
  const t0 = Math.round(t);
  return { k, d, tk: k, td: d, e0: t0, e1: t0, n: fixed ? 0 : Math.round(t0 + between(rand, every) * 1000), on: true };
}

// starts the next shift (from wherever the wind is now) when its time has come
export function stepWind(w, t, rand, opts = {}) {
  if (!w || !w.on || !w.n || t < w.n) return false;
  const T = { ...WIND, ...(opts.tuning || {}) };
  const now = windAt(w, w.n);
  const lo = Math.min(T.minKmh, now.kmh), hi = Math.max(T.maxKmh, now.kmh);
  w.k = r2(now.kmh); w.d = r2(now.deg);
  w.tk = r2(clamp(now.kmh + (rand() * 2 - 1) * T.shiftKmh, lo, hi));
  w.td = r2(now.deg + (rand() * 2 - 1) * T.shiftDeg);
  w.e0 = Math.round(w.n);
  w.e1 = Math.round(w.e0 + between(rand, T.easeSec) * 1000);
  const every = opts.everySec ? [opts.everySec, opts.everySec] : T.everySec;
  w.n = Math.round(w.e0 + between(rand, every) * 1000);
  // keep the stored angles small (they only ever move ±shiftDeg per shift)
  if (w.d > 720 || w.d < -720) { const o = w.d - norm360(w.d); w.d = r2(w.d - o); w.td = r2(w.td - o); }
  return true;
}

export function windAt(w, t) {
  if (!w || !w.on) return { kmh: 0, deg: 0, x: 0, z: 0, shifting: false, on: false };
  let f = 1;
  if (w.e1 > w.e0 && t < w.e1) f = t <= w.e0 ? 0 : (t - w.e0) / (w.e1 - w.e0);
  f = f * f * (3 - 2 * f); // smooth ease in and out
  const kmh = lerp(w.k, w.tk, f), deg = lerp(w.d, w.td, f);
  const ms = kmh / 3.6, a = (deg * Math.PI) / 180;
  return { kmh, deg: norm360(deg), x: Math.sin(a) * ms, z: Math.cos(a) * ms, shifting: t >= w.e0 && t < w.e1 && w.e1 > w.e0, on: true };
}

export function windAccel(sample, tuning = WIND) {
  if (!sample || !sample.on) return null;
  return { x: sample.x * tuning.push, z: sample.z * tuning.push };
}

// the sign's arrow: camera forward is (-sin yaw, -cos yaw) and right is (cos yaw, -sin yaw) (the game's yaw convention)
export function windArrowDeg(sample, camYaw) {
  const c = Math.cos(camYaw), s = Math.sin(camYaw);
  const right = sample.x * c - sample.z * s, fwd = -sample.x * s - sample.z * c;
  return (Math.atan2(right, fwd) * 180) / Math.PI;
}

// drift {x,z} (m, the wind's share of the ball's movement) told relative to the shot's aim
export function windNote(drift, aimYaw, tuning = WIND) {
  if (!drift) return '';
  const fx = -Math.sin(aimYaw), fz = -Math.cos(aimYaw), rx = Math.cos(aimYaw), rz = -Math.sin(aimYaw);
  const along = drift.x * fx + drift.z * fz, side = drift.x * rx + drift.z * rz;
  if (Math.hypot(along, side) < tuning.noteMinM) return '';
  if (Math.abs(side) >= Math.abs(along)) return `wind pushed it ${Math.round(Math.abs(side))} m ${side > 0 ? 'right' : 'left'}`;
  return along > 0 ? `wind carried it ${Math.round(along)} m further` : `wind held it up ${Math.round(-along)} m`;
}

export function parseWindParam(str) {
  if (str === null || str === undefined || str === '') return {};
  const [a, b] = String(str).split('@');
  const k = Number(a);
  if (!isFinite(k)) return {};
  if (k <= 0) return { off: true };
  return b !== undefined && isFinite(Number(b)) ? { kmh: k, deg: Number(b) } : { kmh: k };
}

export const HELP_TEXT = 'the ring shows still air: aim off for the wind';
