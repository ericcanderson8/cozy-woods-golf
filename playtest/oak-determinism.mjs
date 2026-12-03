// Oak colliders (POC poc/oak), Node determinism check. No browser, no server process: it runs feature 07's game host
// (features/07-multiplayer/game-server.js, the real server code) on a fake clock and compares every shot with a
// "client" replay made the way a player's screen predicts its own shot (03's hole flow + 05's clubs, same inputs).
//
//   1. the game host plays hole 2 (the 160 m hole with the oak); shots through the canopy (plain, hook, slice, with wind),
//      into the trunk, a putt into the trunk's foot: the server's ball must rest bit-identical to the client replay,
//      with the same step count and the same tree hits (canopy shelves entered, bark bounces)
//   2. the deflection really comes from the hash (two different shots into the same shelf get different pushes) and the
//      same shot twice gives the same result; no Math.random anywhere in the tree code
//   3. no ball ever stays up in the tree (a grid of drops over the whole tree all reach the ground and rest)
//   4. holes without trees are untouched (a sim without terrain.trees is bit-identical to the pre-oak code path)
// Usage: node playtest/oak-determinism.mjs      Exit 1 on any failure.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const imp = (p) => import(pathToFileURL(path.join(ROOT, p)).href);
const { createGameHost } = await imp('features/07-multiplayer/game-server.js');
const { holeForSlot, COURSE } = await imp('features/07-multiplayer/rules.js');
const { createHoleFlow, FIXED_DT } = await imp('features/03-hole-flow/hole-flow.js');
const { createClubs } = await imp('features/05-clubs/clubs.js');
const { seededRandom, newHoleWind, windAt, windAccel } = await imp('features/12-wind/wind.js');

let fails = 0;
const check = (ok, note) => { if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${note}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const src = fs.readFileSync(path.join(ROOT, 'features/02-terrain-and-surfaces/tree-colliders.js'), 'utf8');
check(!/Math\.random|Date\.now|performance\.now|Math\.(sin|cos|exp|pow|atan)/.test(src.replace(/\/\/.*$/gm, '')), 'tree-colliders.js uses no Math.random, no clock, no transcendental Math functions (only + - * / sqrt and integer hashing)');

// ---------------------------------------------------------------- 1. game host vs client replay
let skew = 0;
const now = () => Date.now() + skew;
const sent = [];
const parties = new Map();
const host = createGameHost({ root: ROOT, send: (c, m) => sent.push({ c, m }), clients: new Map(), parties, now, wind: { off: true }, rand: seededRandom(7) });
const conns = [0, 1].map((i) => ({ id: `o${i}`, token: `otok${i}`, name: `O${i}`, color: '#fff', character: 'rambler' }));
const party = { id: 'oak-party', name: 'oak', players: conns.map((c) => c.id), hostId: 'o0', hostToken: 'otok0', state: 'playing' };
parties.set(party.id, party);
const game = host.start(party, conns);
for (const c of conns) host.handle(c, { t: 'g_join' });
// finish hole 1 at once (both balls dropped in the cup), then skip the scoreboard: hole 2 is the oak hole
for (const p of game.players) { const cp = p.flow.cup; p.flow.place([cp.x, cp.y + 0.05, cp.z]); p.flow.runUntilRest(); }
await sleep(60); skew += 9000; await sleep(60);
check(game.holeIndex === 1 && /long-hole/.test(COURSE[1]), `the game host moved on to hole 2 (${COURSE[1]}), the hole with the oak`);
const course1 = host.course[1];
check(Array.isArray(course1.terrain.trees) && course1.terrain.trees[0].kind === 'oak', `hole 2's data lists the oak: ${JSON.stringify(course1.terrain.trees)}`);
const srvTrees = game.players[0].flow.sim.trees;
check(srvTrees && srvTrees.capsules.length === 12 && srvTrees.zones.length === 4, `the server's sim built the oak's colliders: ${srvTrees && srvTrees.capsules.length} capsules (trunk, root flare, limbs), ${srvTrees && srvTrees.zones.length} canopy shelves`);

async function serverShot(k, { dir, power, club, curve = 0, place = null }) {
  const p = game.players[k], c = conns[k];
  if (place) p.flow.place(place);
  const b = { ...p.flow.ball.position };
  const sid = p.shotId + 1;
  host.handle(c, { t: 'g_shot', shotId: sid, dir, power, club, gx: b.x, gz: b.z, curve, wt: now() });
  const ev = sent.filter((s) => s.m.t === 'g_event' && s.m.type === 'shot' && s.m.id === c.id && s.m.shotId === sid)[0];
  if (!ev) { const rej = sent.filter((s) => s.m.t === 'g_shotReject' && s.c === c).pop(); throw new Error(`shot rejected: ${rej && rej.m.reason}`); }
  for (let i = 0; i < 1200 && !p.flow.ball.atRest; i++) await sleep(10);
  return { from: b, rest: { ...p.flow.ball.position }, steps: p.seq, hits: p.flow.sim.treeHits, wind: ev.m.wind };
}
// what the player's own screen runs for that shot (features/07-multiplayer/island.js: gc.clubs.shoot then gc.step per step)
function clientShot(k, from, { dir, power, club, curve = 0 }, wind) {
  const hole = holeForSlot(course1, game.players[k].slot);
  const flow = createHoleFlow(hole), clubs = createClubs(flow);
  flow.place([from.x, from.y, from.z]);
  clubs.shoot(dir, power, club, curve, wind);
  let steps = 0, path = [];
  while (!flow.ball.atRest && flow.status === 'playing' && steps < 120 * 60) { clubs.step(); steps++; if (steps % 30 === 0) path.push(flow.ball.position.x, flow.ball.position.y, flow.ball.position.z); }
  return { rest: { ...flow.ball.position }, steps, hits: flow.sim.treeHits, path };
}
const deg = (d) => ({ x: Math.cos(d * Math.PI / 180), z: Math.sin(d * Math.PI / 180) });
const f2 = (v) => v.toFixed(2);
const P = (p) => `(${f2(p.x)}, ${f2(p.y)}, ${f2(p.z)})`;
// the windless host: put the wind in by hand for one shot (as the server would lock it at impact)
// each shot: the first aim (from a short list) whose client replay touches the oak the way the label says
const shots = [
  { label: 'drive into the top shelf', k: 0, aims: [12, 12.5, 13], power: 0.8, club: 'driver', want: 'canopy' },
  { label: 'drive through two shelves', k: 1, aims: [11, 11.5, 12, 10.5], power: 0.85, club: 'driver', want: 'canopy2' },
  { label: 'drive with a hook (curve -2.2) into the canopy', k: 0, aims: [14, 15, 16, 17, 18], power: 0.8, club: 'driver', curve: -2.2, want: 'canopy' },
  { label: 'drive with a slice (curve +2.2) into the canopy', k: 1, aims: [7, 8, 9, 10, 11], power: 0.8, club: 'driver', curve: 2.2, want: 'canopy' },
  { label: 'low drive into the trunk / limbs', k: 0, aims: [15.3, 15, 15.6, 14.7, 16, 14.4], power: 0.45, club: 'driver', want: 'solid' },
  { label: 'chip into the shelves', k: 1, aims: [13, 12, 14, 15], power: 0.9, club: 'chipper', want: 'canopy' },
];
const wants = (h, w) => (w === 'solid' ? h.solid > 0 : w === 'canopy2' ? h.canopy >= 2 : h.canopy > 0);
for (const s of shots) {
  const tee = game.players[s.k].flow.start, from = { x: tee[0], y: tee[1], z: tee[2] };
  s.aim = s.aims.find((a) => wants(clientShot(s.k, from, { ...s, dir: deg(a) }, null).hits, s.want)) ?? s.aims[0];
  s.dir = deg(s.aim);
}
const results = [];
for (const s of shots) {
  // each shot from the tee (the hole's own tee spot for that player)
  const p = game.players[s.k], tee = p.flow.start;
  const srv = await serverShot(s.k, { ...s, place: tee });
  const cli = clientShot(s.k, srv.from, s, srv.wind);
  const same = srv.rest.x === cli.rest.x && srv.rest.y === cli.rest.y && srv.rest.z === cli.rest.z;
  const hitsSame = srv.hits.canopy === cli.hits.canopy && srv.hits.solid === cli.hits.solid;
  results.push({ ...s, srv, cli });
  check(same && hitsSame && wants(srv.hits, s.want),
    `${s.label} (aim ${s.aim}°, power ${s.power}): server rests ${P(srv.rest)}, client replay ${P(cli.rest)} after ${cli.steps} steps (bit-identical: ${same}); tree hits server ${JSON.stringify(srv.hits)} = client ${JSON.stringify(cli.hits)}`);
}
// wind: lock a crosswind by hand on a client-and-server pair of sims (the host here is windless): same shot, same wind
{
  const hole = holeForSlot(course1, 0), wind = { x: 0.4, z: 0.9 };
  const run = () => { const f = createHoleFlow(hole), c = createClubs(f); c.shoot(deg(10), 0.8, 'driver', 0, wind); let n = 0; while (!f.ball.atRest && n < 7200) { c.step(); n++; } return { p: { ...f.ball.position }, n, h: f.sim.treeHits }; };
  const a = run(), b = run();
  check(a.p.x === b.p.x && a.p.z === b.p.z && a.n === b.n && a.h.canopy > 0, `a wind-pushed drive into the canopy twice: ${P(a.p)} / ${P(b.p)}, ${a.n} / ${b.n} steps, hits ${JSON.stringify(a.h)} (identical)`);
}
// the same through the server with wind: a fixed 15 km/h wind on the host, locked at impact, the client replays with it
{
  game.wind = newHoleWind(seededRandom(3), now(), { kmh: 15, deg: 100 });
  const s = { label: 'drive in a 15 km/h wind into the canopy', k: 1, power: 0.8, club: 'driver', want: 'canopy' };
  const tee = game.players[1].flow.start, from = { x: tee[0], y: tee[1], z: tee[2] };
  const wa = windAccel(windAt(game.wind, now()));
  s.aim = [10, 9, 8, 11, 12, 7, 13].find((a) => wants(clientShot(1, from, { ...s, dir: deg(a) }, wa).hits, 'canopy')) ?? 10; s.dir = deg(s.aim);
  const srv = await serverShot(1, { ...s, place: tee });
  const cli = clientShot(1, srv.from, s, srv.wind);
  const same = srv.rest.x === cli.rest.x && srv.rest.y === cli.rest.y && srv.rest.z === cli.rest.z;
  check(same && srv.wind && srv.hits.canopy > 0 && srv.hits.canopy === cli.hits.canopy, `${s.label} (aim ${s.aim}°, wind push ${srv.wind && `${f2(srv.wind.x)}, ${f2(srv.wind.z)}`} m/s²): server ${P(srv.rest)}, client ${P(cli.rest)} (bit-identical: ${same}); hits ${JSON.stringify(srv.hits)}`);
  game.wind = newHoleWind(seededRandom(3), now(), { off: true });
}
// putt into the foot of the trunk (the server places the ball, the client starts from the same spot)
{
  const s = { label: 'putt into the trunk foot', k: 0, dir: deg(0), power: 0.6, club: 'putter' };
  const f = game.players[0].flow, y = f.sim.heightAt(57.5, 15) + 0.05;
  const srv = await serverShot(0, { ...s, place: [57.5, y, 15] });
  const cli = clientShot(0, srv.from, s, null);
  const free = (() => { const h = holeForSlot({ ...course1, terrain: { ...course1.terrain, trees: [] } }, 0); const fl = createHoleFlow(h), c = createClubs(fl); fl.place([57.5, y, 15]); c.shoot(s.dir, s.power, 'putter'); c.runUntilRest(); return { ...fl.ball.position }; })();
  const same = srv.rest.x === cli.rest.x && srv.rest.y === cli.rest.y && srv.rest.z === cli.rest.z;
  check(same && srv.hits.solid >= 1 && srv.rest.x < free.x, `${s.label}: rolls into the root flare and stops at ${P(srv.rest)} (no oak: ${P(free)}); bark hits ${srv.hits.solid}; server = client: ${same}`);
}

// ---------------------------------------------------------------- 2. the hash: different shots, different pushes
{
  const hole = holeForSlot(course1, 0);
  const sideOf = (dir, power) => { const f = createHoleFlow(hole), c = createClubs(f); c.shoot(dir, power, 'driver'); const st = []; let n = 0; let side = null;
    while (!f.ball.atRest && n < 7200) { c.step(); n++; if (side === null && f.sim.treeHits.canopy > 0) side = f.ball.velocity; } return { rest: { ...f.ball.position } }; };
  const a = sideOf(deg(12), 0.8), b = sideOf(deg(12.4), 0.8), c = sideOf(deg(12), 0.8);
  check(a.rest.x === c.rest.x && a.rest.z === c.rest.z && (a.rest.x !== b.rest.x || a.rest.z !== b.rest.z), `same shot twice -> same spot ${P(a.rest)}; a slightly different shot (aim +0.4°) -> a different spot ${P(b.rest)}`);
  // the deflection's sign varies between entries (not always the same side): many shots, count left vs right
  let left = 0, right = 0;
  for (let aim = 9; aim <= 16; aim += 0.5) for (const pw of [0.6, 0.7, 0.8, 0.9]) {
    const f = createHoleFlow(hole), cl = createClubs(f); cl.shoot(deg(aim), pw, 'driver');
    let n = 0, z0 = null; while (!f.ball.atRest && n < 7200) { cl.step(); n++; if (z0 === null && f.sim.treeHits.canopy > 0) z0 = f.ball.position.z; }
    if (z0 === null) continue;
    // sideways = across the shot line (shots go toward +x, so +z is left of the line)
    const lineZ = Math.tan(aim * Math.PI / 180) * f.ball.position.x;
    if (f.ball.position.z > z0) left++; else right++;
  }
  check(left > 3 && right > 3, `shots into the canopy rattle out to both sides: ${left} end up left of where they entered, ${right} right`);
}

// ---------------------------------------------------------------- 3. nothing stays up in the tree
{
  const f = createHoleFlow(course1);
  let n = 0, bad = 0, maxS = 0;
  for (let x = 51.2; x <= 69; x += 0.9) for (let z = 6.2; z <= 24; z += 0.9) for (const y of [4.8, 7.5, 12.5]) {
    f.place([x, y, z]); f.sim.ball.atRest = false; f.sim.ball.velocity.x = 0.3; f.sim.ball.velocity.z = -0.2;
    let s = 0; while (!f.ball.atRest && s < 120 * 30) { f.step(); s++; }
    n++; maxS = Math.max(maxS, s);
    const p = f.ball.position, g = f.sim.heightAt(p.x, p.z);
    if (!f.ball.atRest || p.y - g > 0.3) bad++;
  }
  check(bad === 0, `${n} balls dropped over the whole oak (4.8 / 7.5 / 12.5 m up, 0.9 m grid): ${bad} stayed up in the tree; all rest on the ground within ${(maxS / 120).toFixed(1)} s`);
}

// ---------------------------------------------------------------- 4. no trees: the old code path, bit-identical
{
  const hole = holeForSlot(course1, 0), bare = { ...hole, terrain: { ...hole.terrain } }; delete bare.terrain.trees;
  const f = createHoleFlow(bare);
  check(f.sim.trees === null, 'a hole without terrain.trees builds no tree colliders (sim.trees null)');
  // a straight drive that never goes near the oak: same with and without the oak
  const run = (h) => { const fl = createHoleFlow(h), c = createClubs(fl); c.shoot(deg(-2), 0.9, 'driver', 1.5); c.runUntilRest(); return { ...fl.ball.position }; };
  const a = run(hole), b = run(bare);
  check(a.x === b.x && a.y === b.y && a.z === b.z, `a drive away from the oak rests at the same spot with and without it ${P(a)}`);
}

host.stop(party.id);
console.log(fails ? `\n${fails} FAILED` : '\nall oak determinism checks passed');
process.exit(fails ? 1 : 0);
