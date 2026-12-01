// Swing clearance check for the four golfers (feature A1): samples the whole swing exactly as the game draws it
// (core/art/characters.js update() driven by golfer states: the backswing at many pull powers, the downswing
// blend top -> impact at several powers, the follow-through, and the stand -> address fade) and measures how deep
// any arm, hand or club vertex goes inside the torso, pelvis or head.
//   inside = odd number of crossings of the closed body shell along 3 rays (majority vote);
//   depth  = distance to the nearest body surface. Upper-arm vertices within 12 cm of the shoulder joint are
//   skipped (the shoulder ball is meant to sit in the torso), as in art/golfers/scripts/glib.py penetration().
// Usage (server running): node features/A1-art-pass/swing-clearance.mjs <port> [limitCm=2] [--all] [--fine n]
// Or import { swingClearance } and call it with a playwright page already on the game.
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export async function swingClearance(page, { fine = 1 } = {}) {
  return page.evaluate(async (fine) => {
    const THREE = await import('three');
    const { createCharacter, CHARACTER_IDS } = await import('/core/art/characters.js');
    const BODY = ['torso', 'pelvis', 'head'];
    const LIMBS = ['upperarm_L', 'upperarm_R', 'forearm_L', 'forearm_R', 'hand_L', 'hand_R', 'club'];
    const SKIP = 0.12, BMAX = 2.5, THRU = 2.3;
    const meshesOf = (n) => { const out = []; n.traverse((o) => { if (o.isMesh) { let vis = o.visible && o.material.visible !== false, q = o; while (q && q !== n) { vis = vis && q.visible; q = q.parent; } if (vis) out.push(o); } }); return out; };
    const v = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), cp = new THREE.Vector3();
    const tri = new THREE.Triangle();
    const DIRS = [[0.0123, 1, 0.0071], [0.71, 0.05, 0.7], [-0.6, -0.1, 0.79]].map((d) => new THREE.Vector3(...d).normalize());
    function bodyTris(node) {
      const T = [];
      for (const m of meshesOf(node)) {
        const pos = m.geometry.attributes.position, idx = m.geometry.index;
        const n = idx ? idx.count : pos.count;
        const P = [];
        for (let i = 0; i < pos.count; i++) P.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld));
        for (let i = 0; i < n; i += 3) { const i0 = idx ? idx.getX(i) : i, i1 = idx ? idx.getX(i + 1) : i + 1, i2 = idx ? idx.getX(i + 2) : i + 2; T.push([P[i0], P[i1], P[i2]]); }
      }
      const box = new THREE.Box3(); for (const t of T) for (const p of t) box.expandByPoint(p);
      return { T, box };
    }
    const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), h = new THREE.Vector3(), s = new THREE.Vector3(), q = new THREE.Vector3();
    function crossings(T, o, d) {
      let k = 0;
      for (const [p0, p1, p2] of T) {
        e1.subVectors(p1, p0); e2.subVectors(p2, p0); h.crossVectors(d, e2); const det = e1.dot(h);
        if (Math.abs(det) < 1e-12) continue; const f = 1 / det; s.subVectors(o, p0); const u = f * s.dot(h);
        if (u < 0 || u > 1) continue; q.crossVectors(s, e1); const w = f * d.dot(q);
        if (w < 0 || u + w > 1) continue; if (f * e2.dot(q) > 1e-6) k++;
      }
      return k;
    }
    function depthIn(B, p) {
      if (!B.box.containsPoint(p)) return 0;
      let votes = 0; for (const d of DIRS) votes += crossings(B.T, p, d) % 2;
      if (votes < 2) return 0;
      let best = 1e9; for (const [p0, p1, p2] of B.T) { tri.set(p0, p1, p2); tri.closestPointToPoint(p, cp); best = Math.min(best, cp.distanceToSquared(p)); }
      return Math.sqrt(best);
    }
    function measure(ch) {
      ch.root.updateMatrixWorld(true);
      const nodes = {}; ch.root.traverse((o) => { if (o.name) nodes[o.name] = nodes[o.name] || o; });
      const bodies = BODY.filter((n) => nodes[n]).map((n) => ({ name: n, ...bodyTris(nodes[n]) }));
      let worst = 0, where = '';
      for (const l of LIMBS) {
        const node = nodes[l]; if (!node) continue;
        const sh = l.startsWith('upperarm') ? new THREE.Vector3().setFromMatrixPosition(node.matrixWorld) : null;
        for (const m of meshesOf(node)) {
          const pos = m.geometry.attributes.position;
          for (let i = 0; i < pos.count; i++) {
            v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
            if (sh && v.distanceTo(sh) < SKIP) continue;
            for (const B of bodies) { const d = depthIn(B, v); if (d > worst) { worst = d; where = `${l} in ${B.name}${sh ? ` (${Math.round(v.distanceTo(sh) * 100)} cm from the shoulder)` : ''}`; } }
          }
        }
      }
      return { depth: worst, where };
    }
    const ball = { x: 0, y: 0.05, z: 0 }, base = { ball, facing: 0, speed: 0, grounded: true, tuning: { backswingMax: BMAX, throughAngle: THRU } };
    const rows = [];
    for (const id of CHARACTER_IDS) {
      const ch = await createCharacter(id);
      for (const club of ['driver', 'chipper', 'putter']) {
        const go = (g, label, dt = 10) => { ch.update({ ...base, ...g }, new THREE.Vector3(), dt, club); const r = measure(ch); rows.push({ id, club, label, ...r }); };
        // stand -> address fade (stepping up to the ball)
        ch.update({ ...base, state: 'idle' }, new THREE.Vector3(), 10, club);
        for (let k = 0; k <= 11 * fine; k++) go({ state: 'addressing', swing: { angle: 0 } }, `step-up fade ${k}/${11 * fine}`, k === 0 ? 0 : 0.022 / fine);
        // backswing: follows the pull power
        for (let u = 0; u <= 1.0001; u += 0.05 / fine) go({ state: 'addressing', swing: { angle: -u * BMAX } }, `backswing u=${u.toFixed(2)}`);
        // downswing: top (at this power) -> impact
        for (const p of [0.3, 0.6, 1]) {
          go({ state: 'addressing', swing: { angle: -p * BMAX } }, `pulled back p=${p}`); // released from here
          for (let k = 1; k >= -0.0001; k -= 0.1 / fine) go({ state: 'swinging', swing: { phase: 'down', power: p, from: -p * BMAX, angle: -p * BMAX * Math.max(0, k) } }, `downswing p=${p} k=${Math.max(0, k).toFixed(1)}`);
        }
        // follow-through
        for (let u = 0; u <= 1.0001; u += 0.1 / fine) go({ state: 'swinging', swing: { phase: 'through', angle: u * THRU } }, `through u=${u.toFixed(1)}`);
        // finish -> stand fade (the golfer relaxes after the shot)
        for (let k = 0; k <= 20 * fine; k++) go({ state: 'idle' }, `finish->stand ${k}/${20 * fine}`, k === 0 ? 0 : 0.03 / fine);
        go({ state: 'idle' }, 'stand');
        // address -> stand fade (walking away from the ball) and back
        go({ state: 'addressing', swing: { angle: 0 } }, 'address');
        for (let k = 0; k <= 11 * fine; k++) go({ state: 'idle' }, `address->stand fade ${k}/${11 * fine}`, k === 0 ? 0 : 0.022 / fine);
      }
    }
    return rows;
  }, fine);
}

export function summarize(rows) {
  const by = {};
  for (const r of rows) { const k = `${r.id}/${r.club}`; if (!by[k] || r.depth > by[k].depth) by[k] = r; }
  return Object.entries(by).map(([k, r]) => ({ key: k, depth: r.depth, label: r.label, where: r.where }));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const port = process.argv[2] || 9150, limit = parseFloat(process.argv[3] || '2') / 100;
  const { chromium } = await import(pathToFileURL(path.join(ROOT, 'playtest/node_modules/playwright/index.mjs')).href);
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage();
  await page.goto(`http://localhost:${port}/?island=golfer&art=0`);
  await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 90000 });
  const fi = process.argv.indexOf('--fine');
  const rows = await swingClearance(page, { fine: fi > 0 ? Number(process.argv[fi + 1]) : 1 });
  await browser.close();
  if (process.argv.includes('--all')) for (const r of rows) console.log(`${r.id}/${r.club} ${r.label}: ${(r.depth * 100).toFixed(1)} cm ${r.where}`);
  let ok = true;
  for (const s of summarize(rows)) { const bad = s.depth > limit; ok &&= !bad; console.log(`${bad ? 'FAIL' : 'ok  '} ${s.key.padEnd(16)} worst ${(s.depth * 100).toFixed(1).padStart(5)} cm at ${s.label} (${s.where || '-'})`); }
  process.exit(ok ? 0 : 1);
}
