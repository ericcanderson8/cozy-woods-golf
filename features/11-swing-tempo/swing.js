// Feature 11: swing tempo (option C). Pure JS (no DOM, no clock of its own): the browser islands use it to judge
// the mouse swing, and the server imports SWING to validate the shot's curve.
//
// Hold the left button, pull the mouse back (toward you: the pull length sets power, like before), then push it
// forward about SWING.fwdPx to hit. The push time against SWING.idealMs ± tolMs is the tempo (rushed / slow costs
// distance); sideways drift during the push is the miss (a push/pull start line plus a hook/slice curve).
//
//   const sw = createSwing()          one per island
//   sw.start()                        left button down while addressing
//   sw.move(dx, dy, nowMs)            every frame's mouse movement while swinging; returns the judged result when the
//                                     forward push completes (the hit), else null. sw.power = the pull (0..1)
//   sw.cancel()                       right click / Esc / button released early
//   sw.phase                          'idle' | 'back' | 'fwd'
//   sw.backPts, sw.fwdPts             the stroke trace (mouse px, from where the button went down)
//   shotFromSwing(result, aimYaw, power, putt)  -> { aimYaw, dir:{x,z}, power, curve } what to hand clubs.shoot()
//   landingWords(...)                 the result plank's second line
//
// The owner tweaks SWING. Started from the shot lab's numbers (owner: "it felt good"), a little gentler on misses:
// a full miss with the driver ends up about 12-20 m offline instead of the lab's 20-30 m.
export const SWING = {
  pullPx: 260,        // pulling the mouse back this many px = full power (same as the old pull-and-release)
  fwdPx: 120,         // forward push needed to hit (px)
  startPx: 14,        // forward movement that commits to the downswing (smaller wobbles still count as the backswing)
  minBackPx: 10,      // you must pull back at least this far before a forward push counts
  idealMs: 220,       // the ideal forward-push time (ms) ...
  tolMs: 70,          // ... ± this is "smooth"
  drift: 1.6,         // sideways drift ratio (px sideways per px forward) → miss: (ratio - driftTol) × this, capped at 1
  driftTol: 0.06,     // drift ratio under this counts as straight
  missYawDeg: 2.6,    // a full miss starts this many degrees off line ...
  missCurve: 2.2,     // ... and curves sideways at this many m/s² while in the air (the hook / slice)
  missShort: 0.15,    // ... and loses this share of its power
  tempoShort: 0.35,   // a fully rushed / slow push loses this share of its power
  puttScale: 0.35,    // putts: misses are this fraction as big, and never curve
};
// the biggest curve a client may send (the server rejects anything larger)
export const MAX_CURVE = SWING.missCurve;

export function createSwing(T = SWING) {
  const s = { phase: 'idle', back: 0, fwd: 0, dx: 0, t1: 0, cx: 0, cy: 0, backPts: [], fwdPts: [], last: null };
  function reset() { s.phase = 'idle'; s.back = s.fwd = s.dx = 0; s.t1 = 0; s.cx = s.cy = 0; s.backPts = []; s.fwdPts = []; }
  function judge(now) {
    const ms = Math.max(0, now - s.t1), r = s.dx / Math.max(1, s.fwd);
    const miss = Math.abs(r) <= T.driftTol ? 0 : Math.sign(r) * Math.min(1, (Math.abs(r) - T.driftTol) * T.drift);
    const off = Math.abs(ms - T.idealMs) - T.tolMs, slack = off <= 0 ? 0 : Math.min(1, off / (T.idealMs * 1.5));
    const tempo = off <= 0 ? 'smooth' : ms < T.idealMs ? 'rushed' : 'too slow';
    const dir = miss === 0 ? 'straight' : Math.abs(miss) < 0.3 ? `drifted ${miss < 0 ? 'left' : 'right'}`
      : miss < 0 ? 'pulled left · hook' : 'pushed right · slice';
    const perfect = miss === 0 && slack === 0;
    const title = perfect ? 'Perfect!' : `${tempo[0].toUpperCase()}${tempo.slice(1)} · ${dir}`;
    return { miss, slack, tempo, dir, title, perfect, ms: Math.round(ms), drift: r };
  }
  const api = {
    get phase() { return s.phase; },
    get swinging() { return s.phase !== 'idle'; },
    get power() { return Math.min(1, s.back / T.pullPx); },
    get backPts() { return s.backPts; },
    get fwdPts() { return s.fwdPts; },
    get last() { return s.last; },
    start() { reset(); s.phase = 'back'; s.backPts = [[0, 0]]; },
    cancel() { reset(); },
    // mouse movement this frame (px; +y = toward you). Returns the judged swing at the hit, else null.
    move(dx, dy, now) {
      if (s.phase === 'idle' || (!dx && !dy)) return null;
      s.cx += dx; s.cy += dy;
      if (s.phase === 'back') {
        if (dy > 0) { s.back += dy; s.fwd = 0; s.t1 = 0; s.backPts.push([s.cx, s.cy]); }
        else if (dy < 0 && s.back > T.minBackPx) {
          if (!s.t1) { s.t1 = now; s.dx = 0; s.fwdPts = [[s.cx - dx, s.cy - dy]]; }
          s.fwd += -dy; s.dx += dx; s.fwdPts.push([s.cx, s.cy]);
          if (s.fwd > T.startPx) s.phase = 'fwd';
        } else s.backPts.push([s.cx, s.cy]);
      } else {
        if (dy < 0) s.fwd += -dy;
        s.dx += dx; s.fwdPts.push([s.cx, s.cy]);
      }
      if (s.phase === 'fwd' && s.fwd >= T.fwdPx) {
        const res = judge(now);
        res.power = Math.min(1, s.back / T.pullPx);
        s.last = { ...res, backPts: s.backPts, fwdPts: s.fwdPts };
        s.phase = 'idle';
        return res;
      }
      return null;
    },
  };
  return api;
}

// The judged swing → the shot to hit. Putts: misses are puttScale as big and never curve.
// + miss = right: the start line turns right (aimYaw decreases) and the ball curves right (+curve).
export function shotFromSwing(res, aimYaw, power, putt, T = SWING) {
  const sc = putt ? T.puttScale : 1;
  const miss = res ? res.miss * sc : 0;
  const loss = res ? Math.min(0.9, Math.abs(miss) * T.missShort + res.slack * T.tempoShort * sc) : 0;
  const yaw = aimYaw - miss * T.missYawDeg * Math.PI / 180;
  return { aimYaw: yaw, dir: { x: -Math.sin(yaw), z: -Math.cos(yaw) }, power: power * (1 - loss), curve: putt ? 0 : miss * T.missCurve, miss, loss };
}

// The result plank's second line: where the ball came down vs the ring (air), or how far off line it rolled (putts).
// aimYaw: the aim when you swung; ideal: the ring's centre {x,z} (or null); start: where the ball was; at: where it landed
export function landingWords({ aimYaw, ideal, start, at, putt }) {
  const fx = -Math.sin(aimYaw), fz = -Math.cos(aimYaw), rx = Math.cos(aimYaw), rz = -Math.sin(aimYaw);
  if (ideal && !putt) {
    const dx = at.x - ideal.x, dz = at.z - ideal.z, side = dx * rx + dz * rz, lng = dx * fx + dz * fz;
    const parts = [];
    if (Math.abs(side) >= 1) parts.push(`${Math.round(Math.abs(side))} m ${side > 0 ? 'right' : 'left'}`);
    if (Math.abs(lng) >= 1) parts.push(`${Math.round(Math.abs(lng))} m ${lng > 0 ? 'long' : 'short'}`);
    return parts.length ? `landed ${parts.join(', ')} of the ring` : 'landed right on the ring';
  }
  const dx = at.x - start.x, dz = at.z - start.z, ang = Math.atan2(dx * rx + dz * rz, dx * fx + dz * fz) * 180 / Math.PI;
  return Math.abs(ang) < 0.5 ? 'rolled dead on your line' : `rolled ${Math.abs(ang).toFixed(1)}° ${ang > 0 ? 'right' : 'left'} of your line`;
}
