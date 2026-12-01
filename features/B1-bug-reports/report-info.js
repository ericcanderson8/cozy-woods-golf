// Feature B1: turns a golf page's live state into the bug report's "where" data (used by the play page and the
// golfer island through their mountMenu(..., { info }) call).
//   golfInfo({ hole, holeNo, flow, golfer, club, strokes, ball, golferPos, players? }) -> { where, hole, par, stroke, ... }
const r2 = (v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v);
const xyz = (p) => (p ? { x: r2(p.x), y: r2(p.y), z: r2(p.z) } : null);

export function golfInfo({ hole, holeNo, flow, golfer, club, strokes, ball, golferPos, players }) {
  if (!flow || !hole) return { where: 'Joining the game' };
  const b = flow.ball, v = b && b.velocity;
  const speed = v ? Math.hypot(v.x, v.y, v.z) : 0;
  const dist = Math.round(flow.distanceToCup());
  const stroke = strokes != null ? strokes : flow.strokes;
  return {
    where: `Hole ${holeNo} · ${dist} m from the flag · stroke ${stroke}`,
    hole: holeNo, holeName: hole.name, par: hole.par, stroke, club: club || null,
    distanceToFlag: dist,
    ...(players ? { players } : {}),
    golfer: { ...xyz(golferPos || (golfer && golfer.position)), state: golfer ? golfer.state : null, facing: golfer ? r2(golfer.facing) : null },
    ball: { ...xyz(ball || (b && b.position)), state: b && b.atRest ? 'resting' : 'moving', speed: r2(speed), surface: (flow.sim && flow.sim.surface) || null, holeStatus: flow.status },
  };
}
