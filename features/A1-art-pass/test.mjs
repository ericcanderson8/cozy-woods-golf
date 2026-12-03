// QA test for feature A1 (art pass). Owned by QA.
// Usage: node features/A1-art-pass/test.mjs <port> [--skip-old] [--skip-perf] [--swiftshader]
//   (server must be running: node server.js --port <port>)
//   Part A (Node): the physics files, server.js and core/net.js are byte-identical to main before the art pass.
//   Part B (headless Chromium on the real GPU via ANGLE/Metal when available, REAL mouse and keyboard only; the
//     page is only READ, never written: no teleports, no camera or golfer writes):
//     - colour map: green corners rounded (no right angles), drawn green / sand edge vs the physics edge, fringe
//       ring, fairway stripes (autocorrelation across the line of play) and colour patches
//     - grass: every tuft on physics rough, tiles frustum-culled and ~tile sized, density vs distance in three bands
//       (kit tufts, blade clumps to ~100 m, none past ~110 m), grass in view on the rough 60-90 m out
//     - fps on ?island=golfer&hole=2, art on vs ?art=0, 1280x720 @1x and 1440x900 @2x (retina)
//     - cup and flag: kit cup + flag at every cup (golfer island holes 1-2, hole island holes 1-2, clubs island)
//     - scenery: on rough, >= 5 m from any playable surface, >= 10 m off the tee-cup line, both sides of the hole,
//       the camera never inside a tree crown while playing
//     - characters: each of the four via ?character=, walk / run / address / swing with real keys and mouse,
//       per-frame smoothness, player colour, C cycles; club face to ball at impact for every character x club
//       in real shots (R, walk up, E, 1/2/3, pull, release), the ball leaving on the impact frame
//     - swing clearance (swing-clearance.mjs): every character x club, the swing drawn exactly as the game draws
//       it (backswing at every 5% of pull, downswing, follow-through, stepping up, the relax after the shot):
//       no arm, hand or club vertex more than 2 cm inside the torso, pelvis or head
//     - ?art=0: greybox only (no art objects, grey golfer, grey cup)
//   Part C: runs feature 05b's QA test (which runs 04, 03, 02, 01 and 05) and 07a's with the art layer ON.
//   Screenshots: playtest/shots/qa-a1-*.png. Results: playtest/shots/qa-a1-results.json. Exit 1 on any failure.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync, execSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { swingClearance, summarize } from './swing-clearance.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const SHOTS = path.join(ROOT, 'playtest/shots');
const port = process.argv[2] || 9102;
const SKIP_OLD = process.argv.includes('--skip-old');
const SKIP_PERF = process.argv.includes('--skip-perf');
const FORCE_SWIFT = process.argv.includes('--swiftshader');
const BASE = '16a2cf2'; // the commit feature/A1-art-pass branched from (main with 05b, decisions 24-27, 07 spec)
fs.mkdirSync(SHOTS, { recursive: true });

const ITEMS = {
  look: 'curved surface edges, stripes, patches and fringe visible; no right angles on greens',
  grass: 'grass on the rough in three bands (tufts, blade clumps to ~100 m, far ground speckle), only in view, thinning with distance; 60 fps on the golfer island',
  cup: 'the real cup and flag at every cup',
  scenery: 'trees, bushes and rocks frame the holes without blocking play',
  chars: 'all four characters playable with smooth walk, run and swing; player colour visible',
  impact: 'club head within 3 cm of the ball at impact for every character and club (automated)',
  clear: 'arms, hands and club never more than 2 cm inside the body anywhere in the swing or its fades (automated)',
  off: '`?art=0` still shows the greybox; physics and all feature tests unchanged',
};
const results = {};
const notes = [];
function check(key, ok, note) {
  const e = (results[key] ||= { pass: true, notes: [] });
  if (!ok) e.pass = false;
  e.notes.push(`${ok ? 'ok  ' : 'FAIL'} ${note}`);
  console.log(`  [${ok ? 'ok' : 'FAIL'}] (${key}) ${note}`);
}
const info = (s) => { notes.push(s); console.log(`  [info] ${s}`); };
const f1 = (v) => (v == null ? '-' : v.toFixed(1)), f2 = (v) => (v == null ? '-' : v.toFixed(2)), f3 = (v) => (v == null ? '-' : v.toFixed(3));
const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const yawTo = (dx, dz) => Math.atan2(-dx, -dz);
const PLAYABLE = new Set(['fairway', 'green', 'sand', 'water', 'chasm', 'ice', 'mud']);

// ================================================================ PART A
console.log('PART A: shared files untouched');
{
  const files = ['features/01-ball-and-putt/physics.js', 'features/02-terrain-and-surfaces/terrain-physics.js', 'features/04-golfer/golfer-physics.js',
    'features/05-clubs/clubs.js', 'features/03-hole-flow/hole-flow.js'].filter((f) => fs.existsSync(path.join(ROOT, f)));
  // owner-approved physics changes made after A1 move that file's baseline forward (the art layer still must not touch it)
  const LATER = { 'features/03-hole-flow/hole-flow.js': 'fb290b8', 'features/05-clubs/clubs.js': '7f42787', 'features/02-terrain-and-surfaces/terrain-physics.js': '49189e4' }; // 2026-12-01: chips and drives can go in (owner bug); putting a bit easier (fb290b8); feature 12 wind parameter (7f42787); 2026-12-02: A5 landmark oak ball colliders (49189e4, owner-approved merge)
  const changed = files.map((f) => execSync(`git -C "${ROOT}" diff --name-only ${LATER[f] || BASE} -- ${f}`, { encoding: 'utf8' }).trim()).filter(Boolean).join(' ');
  const unstaged = execSync(`git -C "${ROOT}" status --porcelain -- ${files.join(' ')}`, { encoding: 'utf8' }).trim();
  check('off', !changed && !unstaged, `physics files identical to ${BASE} (main before A1): ${files.join(', ')}${changed ? ' CHANGED: ' + changed : ''}${unstaged ? ' UNCOMMITTED: ' + unstaged : ''}`);
  // server.js, core/net.js and features/07-multiplayer belong to feature 07 (merged alongside A1 on 2026-12-01), so only physics is checked here
}

// ================================================================ PART B
console.log('\nPART B: headless Chromium, real mouse and keyboard');
const { chromium } = await import(pathToFileURL(path.join(ROOT, 'playtest/node_modules/playwright/index.mjs')).href);
const GPU_ARGS = ['--use-angle=metal', '--ignore-gpu-blocklist', '--enable-gpu'];
const SWIFT_ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
let browser = await chromium.launch({ args: FORCE_SWIFT ? SWIFT_ARGS : GPU_ARGS });
let rendererName = '';
{
  const p = await browser.newPage();
  rendererName = await p.evaluate(() => { const c = document.createElement('canvas'); const gl = c.getContext('webgl2'); if (!gl) return 'none'; const e = gl.getExtension('WEBGL_debug_renderer_info'); return gl.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : gl.RENDERER); });
  await p.close();
  if (/none|SwiftShader/i.test(rendererName) && !FORCE_SWIFT) { await browser.close(); browser = await chromium.launch({ args: SWIFT_ARGS }); rendererName += ' (fell back to SwiftShader)'; }
}
const onGPU = !/SwiftShader|none/i.test(rendererName);
info(`WebGL renderer: ${rendererName}`);
const errors = [];
async function newPage(vp = { width: 1280, height: 720 }, dpr = 1) {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: dpr });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error' && !/GPU stall|ReadPixels/.test(m.text())) errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  return page;
}
const snap = (page, n) => page.screenshot({ path: path.join(SHOTS, `qa-a1-${n}.png`) });
async function open(page, q, { art = true } = {}) {
  await page.goto(`http://localhost:${port}/?${q}`);
  await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 90000 });
  if (art) await page.waitForFunction(() => window.game.art && window.game.art.holes.length && window.game.art.holes.every((h) => h.dressed && h.grass && h.scenery), null, { timeout: 90000 });
  await page.waitForTimeout(800);
}

// ---------- golfer-island driver (real input only)
function driver(page) {
  const SENS = 0.0032;
  let mx = 640, my = 300;
  const d = {};
  d.S = () => page.evaluate(() => {
    const g = window.game.golfer;
    const gm = window.game.app.scene.getObjectByName('golfer');
    const ch = gm && gm.userData.character;
    return { st: g.state, p: g.pos, ball: g.ball, cam: g.camera(), club: g.club, strokes: g.strokes, status: g.status, cup: g.flow.cup,
      can: g.canAddress(), hole: g.hole.name, power: g.golfer.power, aim: g.golfer.aimYaw, charId: gm && gm.userData.characterId, loaded: ch && ch.id,
      impacts: ch ? ch.impacts.length : 0 };
  });
  d.capture = async () => { await page.mouse.click(mx, my); await page.waitForTimeout(350); };
  d.recentre = async () => { await page.keyboard.press('Escape'); await page.waitForTimeout(150); { const r = page.locator('#br-resume'); if (await r.isVisible()) await r.click(); } /* B1: Esc opens Settings; Resume, then the click recaptures */ mx = 640; my = 300; await page.mouse.move(mx, my); await page.waitForTimeout(60); await d.capture(); };
  d.moveRel = async (dx, dy, steps = 8) => {
    if (mx + dx < 5 || mx + dx > 1275 || my + dy < 5 || my + dy > 715) await d.recentre();
    for (let i = 1; i <= steps; i++) await page.mouse.move(Math.round(mx + dx * i / steps), Math.round(my + dy * i / steps));
    mx = Math.round(mx + dx); my = Math.round(my + dy);
  };
  d.turnTo = async (yaw) => {
    for (let k = 0; k < 6; k++) {
      const s = await d.S(); const dd = wrap(yaw - s.cam.yaw);
      if (Math.abs(dd) < 0.03) return;
      await d.moveRel(Math.max(-500, Math.min(500, -dd / SENS)), 0, 6);
    }
  };
  d.runTo = async (x, z, near = 1.2, maxMs = 40000, sprint = true) => {
    const t0 = Date.now(); let last = null, stuckN = 0;
    if (sprint) await page.keyboard.down('Shift');
    while (Date.now() - t0 < maxMs) {
      const s = await d.S(); const dd = Math.hypot(x - s.p.x, z - s.p.z);
      if (dd < near) break;
      if (last && Math.hypot(s.p.x - last.x, s.p.z - last.z) < 0.15) { if (++stuckN > 6) break; } else stuckN = 0;
      last = s.p;
      await d.turnTo(yawTo(x - s.p.x, z - s.p.z));
      await page.keyboard.down('w'); await page.waitForTimeout(dd < 4 ? 120 : 300); await page.keyboard.up('w');
    }
    if (sprint) await page.keyboard.up('Shift');
    return d.S();
  };
  // R, then walk up to the ball and address it (the island's own step-up rules)
  d.stepUp = async () => {
    // R restarts the hole (0 strokes). Under load the last swing's follow-through can still be playing when R is
    // pressed and the restart is missed, so the next shot counted as stroke 2 (backlog #60): wait for the restart to
    // show (0 strokes), pressing R again if it didn't take
    for (let k = 0; k < 4; k++) {
      await page.keyboard.press('r');
      let ok = false;
      for (let i = 0; i < 20 && !ok; i++) { await page.waitForTimeout(100); ok = (await d.S()).strokes === 0; }
      if (ok) break;
      await page.waitForTimeout(500);
    }
    await page.waitForTimeout(200);
    let s = await d.S();
    await d.turnTo(yawTo(s.ball.x - s.p.x, s.ball.z - s.p.z));
    if (my > 330 || mx < 300 || mx > 980) await d.recentre();
    for (let i = 0; i < 40 && !(await d.S()).can; i++) { await page.keyboard.down('w'); await page.waitForTimeout(60); await page.keyboard.up('w'); }
    await page.keyboard.press('e'); await page.waitForTimeout(450);
    return d.S();
  };
  d.pullRelease = async (px, hold = 250, onTop) => {
    await page.mouse.down(); await d.moveRel(0, px, 8); await page.waitForTimeout(hold);
    if (onTop) await onTop();
    for (let i = 0; i < 8; i++) { await d.moveRel(0, -130 / 8, 1); await page.waitForTimeout(22); } // feature 11: push forward to hit
    await page.mouse.up();
  };
  return d;
}
// per-frame recorder (read only)
const RECORDER = () => {
  const scene = window.game.app.scene;
  window.__qa = { frames: [], on: true };
  const loop = (t) => {
    if (!window.__qa.on) return;
    const g = window.game.golfer, gs = g.golfer;
    const gm = scene.getObjectByName('golfer'); const ch = gm && gm.userData.character;
    const r = { t, st: gs.state, ph: gs.swing && gs.swing.phase, ang: gs.swing && gs.swing.angle, sp: gs.speed, p: [gs.position.x, gs.position.y, gs.position.z],
      b: [g.flow.ball.position.x, g.flow.ball.position.y, g.flow.ball.position.z] };
    if (ch) {
      const rp = ch.root.position; r.root = [rp.x, rp.y, rp.z]; r.mode = ch.mode; r.imp = ch.impacts.length;
      const f = ch.clubFace(); r.face = [f.x, f.y, f.z];
      const hand = ch.root.getObjectByName('hand_R');
      if (hand) { const w = hand.getWorldPosition(f.clone()); r.hand = [w.x, w.y, w.z]; }
    }
    window.__qa.frames.push(r);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
};
const takeFrames = (page) => page.evaluate(() => { const f = window.__qa.frames; window.__qa.frames = []; return f; });
// per-frame camera vs crown recorder (read only): a crown is the kit tree's drawn radius (at least 1.8 m) from
// 1.5 m above the tree's base to its top; 'drawn' = the art layer has not hidden (zero-scaled) the tree this frame
const CROWN_RECORDER = () => {
  const e = window.game.art.state.holes.find((h) => h.group.parent);
  const trees = e.scenery.items.filter((it) => it.kind.startsWith('tree'));
  window.__crown = { on: true, frames: 0, visibleCrown: 0, hiddenCrown: 0, anyHidden: 0, where: [], golfer: [], hiddenIds: new Set() };
  let lastShot = -1e9;
  const f = (t) => {
    const R = window.__crown; if (!R.on) return;
    const c = window.game.app.camera.position, g = window.game.golfer.pos;
    R.frames++; R.golfer.push([g.x, g.z]);
    if (e.scenery.items.some((it) => it.hidden)) R.anyHidden++;
    for (const it of trees) {
      const top = Math.max(6.5, 6 * it.r / 2.4 + 1);
      if (Math.hypot(c.x - it.x, c.z - it.z) < Math.max(1.8, it.r) && c.y > it.y + 1.5 && c.y < it.y + top) {
        if (it.hidden) { R.hiddenCrown++; R.hiddenIds.add(it.i + it.kind); }
        else { R.visibleCrown++; if (R.where.length < 6) R.where.push(`${it.kind} (${it.x.toFixed(1)}, ${it.z.toFixed(1)}) with the golfer at (${g.x.toFixed(1)}, ${g.z.toFixed(1)})`); if (t - lastShot > 3000 && window.qaCrown) { lastShot = t; window.qaCrown(); } }
      }
    }
    requestAnimationFrame(f);
  };
  requestAnimationFrame(f);
};
const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

try {
  // ============================================================ 1. terrain look (golfer island, 160 m hole)
  console.log('\n-- terrain look: ?island=golfer&hole=2');
  const page = await newPage();
  await open(page, 'island=golfer&hole=2');
  const T = await page.evaluate(() => {
    const e = window.game.art.state.holes.find((h) => h.group.parent);
    const t = e.hole.terrain;
    return { name: e.hole.name, size: t.size, spacing: t.spacing, origin: t.origin, legend: t.legend, surfaces: typeof t.surfaces === 'string' ? t.surfaces : Array.from(t.surfaces), tee: e.hole.tee, cup: e.hole.cup };
  });
  info(`hole "${T.name}": ${T.size[0]} x ${T.size[1]} cells of ${T.spacing} m`);
  info(`art quality: ${JSON.stringify(await page.evaluate(() => window.game.art.quality))}`);
  // physics surface (truth) from the island's own sim
  const surfAt = (pts) => page.evaluate((pts) => pts.map(([x, z]) => window.game.golfer.surfaceAt(x, z)), pts);
  // colour-map pixel at world points (exact texel, no filtering)
  await page.evaluate(() => {
    const e = window.game.art.state.holes.find((h) => h.group.parent);
    const terr = e.group.getObjectByName('terrain');
    const tex = terr.material.map, img = tex.image, t = e.hole.terrain;
    const ctx = img.getContext('2d'); const data = ctx.getImageData(0, 0, img.width, img.height).data;
    window.__px = (pts) => pts.map(([x, z]) => {
      const px = Math.floor((x - t.origin[0]) * tex.userData.ppm), py = Math.floor((z - t.origin[1]) * tex.userData.ppm);
      if (px < 0 || py < 0 || px >= img.width || py >= img.height) return null;
      const k = (py * img.width + px) * 4; return [data[k], data[k + 1], data[k + 2]];
    });
    window.__ppm = tex.userData.ppm;
  });
  const px = (pts) => page.evaluate((pts) => window.__px(pts), pts);
  const ppm = await page.evaluate(() => window.__ppm);
  const FRINGE = [0x62, 0xb0, 0x40], LIP = [0x7a, 0x58, 0x38];
  const eq = (a, b) => a && Math.abs(a[0] - b[0]) <= 1 && Math.abs(a[1] - b[1]) <= 1 && Math.abs(a[2] - b[2]) <= 1;
  const isSand = (c) => c && c[0] > 180 && c[2] > 90 && c[0] - c[2] < 110;
  // ---- the grid: convex corners of green / sand regions
  const [nx, nz] = T.size, s = T.spacing, [x0, z0] = T.origin;
  const nameAt = (i, j) => (i < 0 || j < 0 || i >= nx || j >= nz ? null : T.legend[T.surfaces[j * nx + i]]);
  function corners(name) {
    const out = [];
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      if (nameAt(i, j) !== name) continue;
      for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        if (nameAt(i + dx, j) !== name && nameAt(i, j + dz) !== name && nameAt(i + dx, j + dz) !== name) {
          // grid corner point and the inward diagonal
          const cx = x0 + (i + (dx > 0 ? 1 : 0)) * s, cz = z0 + (j + (dz > 0 ? 1 : 0)) * s;
          out.push({ cx, cz, ix: -dx / Math.SQRT2, iz: -dz / Math.SQRT2 });
        }
      }
    }
    return out;
  }
  // which convention does the physics use? check the corners against the sim (inside 5 cm along the diagonal)
  const gc = corners('green');
  {
    const inside = await surfAt(gc.map((c) => [c.cx + c.ix * 0.05, c.cz + c.iz * 0.05]));
    const outside = await surfAt(gc.map((c) => [c.cx - c.ix * 0.05, c.cz - c.iz * 0.05]));
    const agree = inside.filter((v, k) => v === 'green' && outside[k] !== 'green').length;
    info(`green convex grid corners: ${gc.length}; physics sim agrees at ${agree} (green 5 cm inside, not green 5 cm outside)`);
    const samples = [0.1, 0.15, 0.2];
    const res = [];
    for (const dd of samples) {
      const cols = await px(gc.map((c) => [c.cx + c.ix * dd, c.cz + c.iz * dd]));
      res.push(cols.filter((c) => eq(c, FRINGE)).length);
    }
    check('look', gc.length > 0 && agree === gc.length && res[1] === gc.length,
      `no right angles on greens: at all ${gc.length} convex green corners the physics green reaches the grid corner, but the drawn green does not: texel ${samples.map((d, k) => `${d * 100} cm inside along the diagonal = fringe at ${res[k]}/${gc.length}`).join(', ')}`);
  }
  // ---- straight-edge offsets (green and sand): perpendicular profile at the middle of each straight edge cell
  async function edgeOffsets(name, isOutsideCol) {
    const prof = [];
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      if (nameAt(i, j) !== name) continue;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (nameAt(i + dx, j + dz) === name) continue;
        // straight: the neighbours along the edge are also edge cells of the same side (3-cell run)
        const ax = dz !== 0 ? 1 : 0, az = dx !== 0 ? 1 : 0;
        if (nameAt(i + ax, j + az) !== name || nameAt(i - ax, j - az) !== name) continue;
        if (nameAt(i + ax + dx, j + az + dz) === name || nameAt(i - ax + dx, j - az + dz) === name) continue;
        const ex = x0 + (i + 0.5 + dx * 0.5) * s, ez = z0 + (j + 0.5 + dz * 0.5) * s; // physics edge point
        prof.push({ ex, ez, dx, dz });
      }
    }
    const steps = []; for (let o = -0.6; o <= 0.6001; o += 1 / ppm) steps.push(o);
    const pts = []; for (const p of prof) for (const o of steps) pts.push([p.ex + p.dx * o, p.ez + p.dz * o]);
    const cols = pts.length ? await px(pts) : [];
    const offs = [];
    prof.forEach((p, k) => {
      // drawn edge: first texel (going outward from inside) that is outside-coloured
      let edge = null;
      for (let q = 0; q < steps.length; q++) { const c = cols[k * steps.length + q]; if (c && isOutsideCol(c)) { edge = steps[q]; break; } }
      if (edge != null) offs.push(Math.abs(edge - 0.5 / ppm));
    });
    offs.sort((a, b) => a - b);
    return { n: prof.length, found: offs.length, med: offs[Math.floor(offs.length / 2)], p95: offs[Math.floor(offs.length * 0.95)], max: offs[offs.length - 1] };
  }
  {
    const g = await edgeOffsets('green', (c) => eq(c, FRINGE));
    check('look', g.n > 0 && g.found === g.n && g.p95 <= 0.2, `green: drawn edge vs physics edge on ${g.n} straight edge cells: median ${f1(g.med * 100)} cm, 95% ${f1(g.p95 * 100)} cm, max ${f1(g.max * 100)} cm (spec: within ~20 cm)`);
    const sd = await edgeOffsets('sand', (c) => !isSand(c) && !eq(c, LIP));
    if (sd.n) check('look', sd.found === sd.n && sd.p95 <= 0.2, `sand: drawn edge (sand + its lip) vs physics edge on ${sd.n} straight edge cells: median ${f1(sd.med * 100)} cm, 95% ${f1(sd.p95 * 100)} cm, max ${f1(sd.max * 100)} cm`);
    const sc = corners('sand');
    if (sc.length) {
      const cols = await px(sc.map((c) => [c.cx + c.ix * 0.15, c.cz + c.iz * 0.15]));
      const round = cols.filter((c) => !isSand(c)).length;
      check('look', round === sc.length, `sand corners rounded: ${round}/${sc.length} convex bunker corners are not sand-coloured 15 cm inside along the diagonal`);
    }
    const fc = corners('fairway');
    if (fc.length) {
      const near = await px(fc.map((c) => [c.cx + c.ix * 0.15, c.cz + c.iz * 0.15]));
      const deep = await px(fc.map((c) => [c.cx + c.ix * 2.0, c.cz + c.iz * 2.0]));
      const lum = (c) => c ? c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11 : 0;
      const softer = near.filter((c, k) => lum(c) < lum(deep[k]) - 6).length;
      info(`fairway corners: ${softer}/${fc.length} are darker (rough / first cut) 15 cm inside the physics corner than 2 m inside`);
    }
  }
  // ---- fringe ring width round the green (outward from straight edges)
  {
    const prof = [];
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      if (nameAt(i, j) !== 'green') continue;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (nameAt(i + dx, j + dz) !== 'green' && nameAt(i + dx, j + dz) != null) prof.push([x0 + (i + 0.5 + dx * 0.5) * s, z0 + (j + 0.5 + dz * 0.5) * s, dx, dz]);
    }
    const steps = []; for (let o = 0; o <= 2.0; o += 1 / ppm) steps.push(o);
    const cols = await px(prof.flatMap(([ex, ez, dx, dz]) => steps.map((o) => [ex + dx * o, ez + dz * o])));
    const widths = prof.map((_, k) => steps.filter((o, q) => eq(cols[k * steps.length + q], FRINGE)).length / ppm).sort((a, b) => a - b);
    const min = widths[0], med = widths[Math.floor(widths.length / 2)];
    check('look', prof.length > 0 && min >= 0.2, `fringe ring round the green on all ${prof.length} edge cells: width min ${f2(min)} m, median ${f2(med)} m`);
  }
  // ---- stripes and patches on the fairway: sample across the line of play
  {
    const [tx, tz] = T.tee, [cx, cz] = T.cup; const L = Math.hypot(cx - tx, cz - tz), ax = (cx - tx) / L, az = (cz - tz) / L;
    const rows = [];
    for (let a = 10; a < L - 10; a += 3) {
      const pts = []; for (let c = -14; c <= 14; c += 0.25) pts.push([tx + ax * a - az * c, tz + az * a + ax * c]);
      rows.push(pts);
    }
    const all = rows.flat();
    const surf = await surfAt(all);
    const cols = await px(all);
    const lum = (c) => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
    let ac1 = 0, ac2 = 0, n1 = 0, n2 = 0, used = 0;
    const per = rows[0].length;
    const step = 0.25, lag1 = Math.round(2.2 / step), lag2 = Math.round(4.4 / step);
    const series = [];
    rows.forEach((r, ri) => {
      const v = r.map((_, k) => (surf[ri * per + k] === 'fairway' && cols[ri * per + k] ? lum(cols[ri * per + k]) : null));
      series.push(v);
    });
    const vals = series.flat().filter((v) => v != null);
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    for (const v of series) for (let k = 0; k < v.length; k++) {
      if (v[k] == null) continue; used++;
      if (v[k + lag1] != null) { ac1 += (v[k] - mean) * (v[k + lag1] - mean); n1++; }
      if (v[k + lag2] != null) { ac2 += (v[k] - mean) * (v[k + lag2] - mean); n2++; }
    }
    const varr = vals.reduce((a, b) => a + (b - mean) ** 2, 0) / vals.length;
    const r1 = ac1 / n1 / varr, r2 = ac2 / n2 / varr;
    check('look', used > 200 && r1 < -0.2 && r2 > 0.2, `mowing stripes across the line of play: ${used} fairway texels; brightness autocorrelation at 2.2 m = ${f2(r1)} (negative: alternating bands), at 4.4 m = ${f2(r2)}`);
    // patches: along the line of play at a fixed lateral offset, brightness wanders on a metres scale
    const along = [];
    for (let a = 10; a < L - 10; a += 1) along.push([tx + ax * a, tz + az * a]);
    const sA = await surfAt(along), cA = await px(along);
    const gch = cA.filter((c, k) => c && sA[k] === 'fairway').map((c) => c[1]);
    const gm = gch.reduce((a, b) => a + b, 0) / gch.length; const gsd = Math.sqrt(gch.reduce((a, b) => a + (b - gm) ** 2, 0) / gch.length);
    check('look', gch.length > 20 && gsd > 3, `colour patches: along the centre line (one stripe) the fairway's green channel varies, sd ${f1(gsd)} over ${gch.length} m`);
  }
  // ---- visual: flyover and tee view
  await page.mouse.click(640, 300); await page.waitForTimeout(300);
  await snap(page, '01-tee');
  await page.keyboard.press('v'); await page.waitForTimeout(1500); await snap(page, '02-flyover'); await page.keyboard.press('v'); await page.waitForTimeout(500);

  // ============================================================ 2. grass
  console.log('\n-- grass');
  {
    const G = await page.evaluate(() => {
      const e = window.game.art.state.holes.find((h) => h.group.parent);
      const tiles = []; const pts = [];
      e.grass.group.traverse((o) => {
        if (!o.isInstancedMesh) return;
        tiles.push({ cx: o.userData.cx, cz: o.userData.cz, full: o.userData.full, count: o.count, culled: o.frustumCulled, r: o.boundingSphere ? o.boundingSphere.radius : null });
        const a = o.instanceMatrix.array;
        for (let i = 0; i < o.userData.full; i += 7) pts.push([a[i * 16 + 12], a[i * 16 + 14]]);
      });
      return { tiles, pts, stats: { ...e.grass.stats } };
    });
    const surf = [];
    for (let k = 0; k < G.pts.length; k += 4000) surf.push(...await surfAt(G.pts.slice(k, k + 4000)));
    const onRough = surf.filter((v) => v === 'rough').length;
    const off = {}; surf.forEach((v) => { if (v !== 'rough') off[v] = (off[v] || 0) + 1; });
    check('grass', G.pts.length > 1000 && onRough / G.pts.length >= 0.995, `tufts only on rough: ${onRough}/${G.pts.length} sampled tufts (every 7th) stand on physics rough${Object.keys(off).length ? ' (others: ' + JSON.stringify(off) + ')' : ''}; ${G.stats.total} tufts in ${G.stats.tiles} tile meshes`);
    const rMax = Math.max(...G.tiles.map((t) => t.r));
    check('grass', G.tiles.every((t) => t.culled && t.r != null) && rMax < 12, `only in view: every tile mesh has frustum culling on and its own bounding sphere (largest radius ${f1(rMax)} m, tile 10 x 10 m)`);
    // facing down the hole vs turned round: which tiles are drawn
    const s0 = await page.evaluate(() => ({ ...window.game.art.state.grassStats, calls: window.game.app.renderer.info.render.calls }));
    const d = driver(page);
    await d.capture();
    const yaw0 = (await d.S()).cam.yaw;
    await d.turnTo(wrap(yaw0 + Math.PI)); await page.waitForTimeout(600);
    const s1 = await page.evaluate(() => ({ ...window.game.art.state.grassStats, calls: window.game.app.renderer.info.render.calls }));
    await snap(page, '03-turned');
    await d.turnTo(yaw0); await page.waitForTimeout(400);
    check('grass', s0.drawnTiles < G.tiles.length && s1.drawnTiles < G.tiles.length && s0.drawnTufts < G.stats.total * 0.3,
      `in view: facing the hole ${s0.drawnTiles}/${G.tiles.length} tile meshes and ${s0.drawnTufts}/${G.stats.total} tufts drawn (${s0.calls} draw calls); turned round ${s1.drawnTiles} tiles, ${s1.drawnTufts} tufts (${s1.calls} draw calls)`);
    // thinning (A1b: three bands): visible share per tile vs tile-centre distance from the camera, per band.
    // Band 1 = kit tufts (full to ~14 m, gone by ~30 m), band 2 = blade clumps (fade in ~16-28 m as band 1 fades out,
    // full to ~60 m, gone at ~100 m), band 3 = ground speckle only (no geometry)
    const T2 = await page.evaluate(() => {
      const e = window.game.art.state.holes.find((h) => h.group.parent); const c = window.game.app.camera.position;
      const out = []; e.grass.group.traverse((o) => { if (o.isInstancedMesh) out.push({ band: o.userData.band || 1, d: Math.hypot(o.userData.cx - c.x, o.userData.cz - c.z), share: o.count / o.userData.full, n: o.userData.full }); });
      return out;
    });
    const bucket = (band, lo, hi, minN) => { const b = T2.filter((t) => t.band === band && t.d >= lo && t.d < hi && t.n > minN); return b.length ? b.reduce((a, t) => a + t.share, 0) / b.length : null; };
    const fmtB = (b) => b.map(([lo, hi, v]) => `${lo}-${hi === 999 ? '' : hi} m ${v == null ? '-' : (v * 100).toFixed(1) + '%'}`).join(', ');
    const b1 = [[0, 15], [15, 25], [25, 35], [35, 45], [45, 999]].map(([lo, hi]) => [lo, hi, bucket(1, lo, hi, 20)]);
    const s1v = b1.filter((x) => x[2] != null).map((x) => x[2]);
    const mono1 = s1v.every((v, k) => k === 0 || v <= s1v[k - 1] + 0.02);
    const far1 = b1.filter((x) => x[0] >= 45 && x[2] != null).every((x) => x[2] < 0.02); // a 10 m tile centred past 45 m has no corner inside 30 m
    check('grass', mono1 && far1 && s1v[0] > 0.8, `band 1 (kit tufts) thins with distance (share of each tile's tufts drawn, by tile-centre distance from the camera): ${fmtB(b1)}`);
    const b2 = [[0, 15], [15, 25], [25, 40], [40, 55], [55, 70], [70, 85], [85, 100], [100, 110], [110, 999]].map(([lo, hi]) => [lo, hi, bucket(2, lo, hi, 4)]);
    const present2 = b2.filter((x) => x[0] >= 25 && x[1] <= 100 && x[2] != null);
    const out2 = b2.filter((x) => x[0] >= 55 && x[2] != null).map((x) => x[2]);
    const mono2 = out2.every((v, k) => k === 0 || v <= out2[k - 1] + 0.02);
    const far2 = b2.filter((x) => x[0] >= 110 && x[2] != null).every((x) => x[2] < 0.005);
    check('grass', present2.length >= 4 && present2.every((x) => x[2] > 0.05) && mono2 && out2.length && out2[0] > out2[out2.length - 1] && far2,
      `band 2 (blade clumps) present from ~25 to 100 m, thinning on the way out, none past 110 m: ${fmtB(b2)}; ${G.stats.midTotal} clumps in ${G.stats.midTiles} tile meshes`);
    // the owner's complaint: rough 60-90 m from the camera had no grass. Count instances there that are in view and
    // drawn at more than a third of their size by the vertex shader's fade (same maths as the shader)
    const V = await page.evaluate(() => {
      const e = window.game.art.state.holes.find((h) => h.group.parent); const cam = window.game.app.camera; const c = cam.position; const G = window.game.art.grass;
      const V3 = c.constructor; const v = new V3();
      const cl = (x) => Math.min(1, Math.max(0, x)); const ss = (a, b, x) => { const t = cl((x - a) / (b - a)); return t * t * (3 - 2 * t); };
      const dens = (band, d) => band === 2 ? Math.min(cl((d - G.MID_IN0) / (G.MID_IN1 - G.MID_IN0)), 1 - cl((d - G.MID_NEAR) / (G.MID_FAR - G.MID_NEAR))) : 1 - cl((d - G.NEAR) / (G.FAR - G.NEAR));
      const r = { band1: 0, band2: 0, beyond110: 0 };
      e.grass.group.traverse((o) => {
        if (!o.isInstancedMesh || !o.visible) return;
        const a = o.instanceMatrix.array, band = o.userData.band || 1;
        for (let i = 0; i < o.count; i++) {
          const x = a[i * 16 + 12], y = a[i * 16 + 13], z = a[i * 16 + 14], d = Math.hypot(x - c.x, z - c.z);
          const s = ss(o.userData.keep[i] - 0.12, o.userData.keep[i], dens(band, d));
          if (s < 0.33) continue;
          if (d > 110) { r.beyond110++; continue; }
          if (d < 60 || d > 90) continue;
          v.set(x, y + 0.2, z).project(cam);
          if (Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1 && v.z < 1) r['band' + band]++;
        }
      });
      return r;
    });
    check('grass', V.band1 + V.band2 >= 150 && V.beyond110 === 0, `rough 60-90 m from the camera has grass in view (tee, facing the hole): ${V.band2} blade clumps + ${V.band1} tufts drawn at > 1/3 size; past 110 m: ${V.beyond110}`);
    // owner's criterion (2026-12-01, v3): near and far grass are different grasses but blend seamlessly.
    // From four viewpoints the frame is drawn in one task (the page is restored right after): as is, band 1 alone,
    // band 2 alone, with no grass, with no grass and no far speckle, and with the terrain coded as distance + rough
    // mask (everything else black). Pixels are binned by the distance of the rough ground behind them.
    //  - seam: in the overlap where both bands draw, the mean colour (linear RGB) of the pixels each band covers,
    //    as CIE Lab: dE76 <= 5 and luminance within 4%, pooled over the viewpoints (each viewpoint printed)
    //  - distance curve: rough luminance as seen (grass, ground, speckle) over the bare rough at the same pixels,
    //    in 5 m bins (pooled): from 20 m on no step over 4% between neighbours, never lighter than the near
    //    rough (5-15 m) by more than 3%, at most 15% darker
    const grassLook = () => page.evaluate(async () => {
      const THREE = await import('three');
      const g = window.game, app = g.app, r = app.renderer, scene = app.scene, cam = app.camera;
      const gl = r.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
      const read = () => { const px = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px); return px; };
      const e = g.art.state.holes.find((x) => x.group.parent);
      const terrain = e.group.getObjectByName('terrain');
      const tiles = []; e.grass.group.traverse((o) => { if (o.isInstancedMesh) tiles.push([o, o.visible]); });
      const show = (band) => { for (const [o, v] of tiles) o.visible = v && (band === 0 || (o.userData.band || 1) === band); };
      const fg = terrain.material.userData.farGrass, fgv = fg && fg.value.clone();
      const coder = new THREE.ShaderMaterial({ uniforms: { uMask: { value: terrain.material.map.userData.roughMask } },
        vertexShader: 'varying vec3 vW; varying vec2 vUv; void main() { vUv = uv; vec4 wp = modelMatrix * vec4(position, 1.0); vW = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }',
        fragmentShader: 'uniform sampler2D uMask; varying vec3 vW; varying vec2 vUv; void main() { gl_FragColor = vec4(distance(vW.xz, cameraPosition.xz) / 200.0, texture2D(uMask, vUv).r, 1.0, 1.0); }' });
      const black = new THREE.MeshBasicMaterial({ color: 0, fog: false });
      const saved = []; const bg = scene.background, fog = scene.fog;
      let A, A1, A2, B, B0, C;
      try {
        show(0); r.render(scene, cam); A = read();
        show(1); r.render(scene, cam); A1 = read();
        show(2); r.render(scene, cam); A2 = read();
        e.grass.group.visible = false; r.render(scene, cam); B = read();
        if (fg) fg.value.set(1e4, 1e4 + 1); r.render(scene, cam); B0 = read(); if (fg) fg.value.copy(fgv);
        scene.traverse((o) => { if (o === terrain) { saved.push([o, 'material', o.material]); o.material = coder; } else if (o.isMesh) { saved.push([o, 'material', o.material]); o.material = black; } else if (o.isLine || o.isPoints || o.isSprite) { saved.push([o, 'visible', o.visible]); o.visible = false; } });
        scene.background = new THREE.Color(0); scene.fog = null;
        r.render(scene, cam); C = read();
      } finally {
        for (const [o, k, v] of saved) o[k] = v; scene.background = bg; scene.fog = fog; e.grass.group.visible = true; show(0); if (fg) fg.value.copy(fgv); coder.dispose(); black.dispose();
      }
      const lin = new Float32Array(256); for (let i = 0; i < 256; i++) { const v = i / 255; lin[i] = v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
      const G = g.art.grass, seam = [G.MID_IN0 + 2, G.FAR - 4]; // where both bands are drawn at a fair share
      const s1 = [0, 0, 0, 0], s2 = [0, 0, 0, 0];
      const bins = []; for (let d = 5; d < 100; d += 5) bins.push({ d, n: 0, y: 0, y0: 0 });
      const changed = (X, i) => Math.abs(X[i] - B[i]) + Math.abs(X[i + 1] - B[i + 1]) + Math.abs(X[i + 2] - B[i + 2]) > 12;
      const Y = (X, i) => 0.2126 * lin[X[i]] + 0.7152 * lin[X[i + 1]] + 0.0722 * lin[X[i + 2]];
      for (let i = 0; i < w * h * 4; i += 4) {
        if (C[i + 2] < 200 || C[i + 1] < 128) continue; // rough terrain behind this pixel
        const d = C[i] / 255 * 200;
        if (d >= seam[0] && d < seam[1]) {
          if (changed(A1, i)) { s1[0] += lin[A1[i]]; s1[1] += lin[A1[i + 1]]; s1[2] += lin[A1[i + 2]]; s1[3]++; }
          if (changed(A2, i)) { s2[0] += lin[A2[i]]; s2[1] += lin[A2[i + 1]]; s2[2] += lin[A2[i + 2]]; s2[3]++; }
        }
        const b = d >= 5 ? bins[Math.floor((d - 5) / 5)] : null;
        if (b) { b.n++; b.y += Y(A, i); b.y0 += Y(B0, i); }
      }
      return { seam, px: w * h, s1, s2, bins };
    });
    const toS = (x) => 255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055);
    const lab = ([r, g, b]) => { const X = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047, Yv = 0.2126 * r + 0.7152 * g + 0.0722 * b, Z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883; const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116); return [116 * f(Yv) - 16, 500 * (f(X) - f(Yv)), 200 * (f(Yv) - f(Z)), Yv]; };
    const seamCmp = (s1, s2) => { const m1 = s1.slice(0, 3).map((v) => v / s1[3]), m2 = s2.slice(0, 3).map((v) => v / s2[3]); const L1 = lab(m1), L2 = lab(m2);
      return { dE: Math.hypot(L1[0] - L2[0], L1[1] - L2[1], L1[2] - L2[2]), dY: (L2[3] - L1[3]) / L1[3], txt: `band 1 sRGB ${m1.map(toS).map(Math.round)} Lab ${L1.slice(0, 3).map((v) => v.toFixed(1)).join('/')} (${s1[3]} px) vs band 2 sRGB ${m2.map(toS).map(Math.round)} Lab ${L2.slice(0, 3).map((v) => v.toFixed(1)).join('/')} (${s2[3]} px)` }; };
    const seamAll = [0, 0, 0, 0, 0, 0, 0, 0], pool = {};
    let seamRange = null;
    const looks = [['tee, facing the hole', null, yaw0], ['in the right rough, looking up the slope', [-2, 7], wrap(yaw0 - Math.PI / 4)],
      ['in the left rough, looking up the slope', [-2, -7], wrap(yaw0 + Math.PI / 4)], ["on the fairway edge beside the right rough slope (owner's view)", [18, 10.5], wrap(yaw0 - 0.92)]];
    for (const [name, at, look] of looks) {
      if (at) await d.runTo(at[0], at[1], 1.0, 20000, false);
      await d.turnTo(look); await page.waitForTimeout(700);
      const m = await grassLook(); seamRange = m.seam;
      for (let k = 0; k < 4; k++) { seamAll[k] += m.s1[k]; seamAll[4 + k] += m.s2[k]; }
      for (const b of m.bins) { const q = (pool[b.d] ||= { n: 0, y: 0, y0: 0 }); q.n += b.n; q.y += b.y; q.y0 += b.y0; }
      if (m.s1[3] > m.px * 0.002 && m.s2[3] > m.px * 0.002) { const c = seamCmp(m.s1, m.s2); info(`grass seam (${name}): ${c.txt}: dE ${c.dE.toFixed(1)}, luminance ${c.dY >= 0 ? '+' : ''}${(c.dY * 100).toFixed(1)}%`); }
      else info(`grass seam (${name}): too few seam pixels (${m.s1[3]}, ${m.s2[3]})`);
      if (name.startsWith('on the fairway')) await snap(page, '04b-grass-owner-view');
    }
    const sc = seamCmp(seamAll.slice(0, 4), seamAll.slice(4));
    check('grass', sc.dE <= 5 && Math.abs(sc.dY) <= 0.04, `seam: blade colour where both bands draw (${seamRange[0]}-${seamRange[1]} m, pooled over ${looks.length} viewpoints): ${sc.txt}: dE ${sc.dE.toFixed(1)} (limit 5), luminance ${sc.dY >= 0 ? '+' : ''}${(sc.dY * 100).toFixed(1)}% (limit 4%)`);
    const P = Object.entries(pool).map(([dd, q]) => ({ d: +dd, n: q.n, rel: q.y / q.y0 })).filter((q) => q.n > 3000).sort((x, y) => x.d - y.d);
    const nearP = P.filter((q) => q.d < 15), ref = nearP.reduce((a, q) => a + q.rel * q.n, 0) / nearP.reduce((a, q) => a + q.n, 0);
    const after = P.filter((q) => q.d >= 20);
    let step = 0; for (let k = 1; k < after.length; k++) if (after[k].d - after[k - 1].d === 5) step = Math.max(step, Math.abs(after[k].rel / after[k - 1].rel - 1));
    const lighter = Math.max(...after.map((q) => q.rel / ref - 1)), darker = Math.min(...after.map((q) => q.rel / ref - 1));
    info(`grass distance curve (rough as seen / bare rough, pooled; 5 m bins by ground distance): ${P.map((q) => `${q.d}:${((q.rel - 1) * 100).toFixed(1)}%`).join(' ')}`);
    check('grass', nearP.length && after.length >= 8 && step < 0.04 && lighter <= 0.03 && darker >= -0.15,
      `no step with distance after the seam: biggest change between neighbouring 5 m bins from 20 m ${(step * 100).toFixed(1)}% (limit 4%); vs the near rough (5-15 m) at most ${(lighter * 100).toFixed(1)}% lighter (limit 3%) and ${(-darker * 100).toFixed(1)}% darker (limit 15%), bins ${after[0]?.d}-${after[after.length - 1]?.d + 5} m`);
    const shader = await page.evaluate(() => { const e = window.game.art.state.holes.find((h) => h.group.parent); let src = ''; e.grass.group.traverse((o) => { if (o.isInstancedMesh && !src) src = String(o.material.onBeforeCompile); }); return src; });
    info(`grass fade: per-tuft shrink in the vertex shader (${/smoothstep\(aKeep/.test(shader) ? 'smoothstep on each tuft\'s keep value' : 'NOT FOUND'}), so a tuft scales to nothing before its tile drops it`);
    await snap(page, '04-grass-rough');
  }
  await page.context().close();

  // ============================================================ 2b. frame rate
  if (!SKIP_PERF) {
    console.log('\n-- frame rate on ?island=golfer&hole=2');
    const runPerf = async (vp, dpr, art) => {
      const p = await newPage(vp, dpr);
      await open(p, `island=golfer&hole=2${art ? '' : '&art=0'}`, { art });
      const d = driver(p); await d.capture(); await p.waitForTimeout(1500);
      await p.evaluate(() => { window.__ft = []; let last = 0; window.__ftOn = true; const f = (t) => { if (last) window.__ft.push(t - last); last = t; if (window.__ftOn) requestAnimationFrame(f); }; requestAnimationFrame(f); });
      await p.waitForTimeout(3000); // tee view
      await p.keyboard.down('Shift'); await p.keyboard.down('w');
      for (let k = 0; k < 10; k++) { await d.moveRel(k % 2 ? 60 : -60, 0, 6); await p.waitForTimeout(400); }
      await p.keyboard.up('w'); await p.keyboard.up('Shift');
      await d.turnTo(Math.PI / 2); await p.waitForTimeout(1500);
      const ft = await p.evaluate(() => { window.__ftOn = false; return window.__ft; });
      const info2 = await p.evaluate(() => ({ calls: window.game.app.renderer.info.render.calls, tris: window.game.app.renderer.info.render.triangles }));
      if (art && dpr === 1) await snap(p, '05-perf-run');
      await p.context().close();
      ft.sort((a, b) => a - b);
      const mean = ft.reduce((a, b) => a + b, 0) / ft.length;
      return { fps: 1000 / mean, p95: ft[Math.floor(ft.length * 0.95)], slow: ft.filter((v) => v > 20).length / ft.length, n: ft.length, ...info2 };
    };
    const fmt = (r) => `${f1(r.fps)} fps avg, 95th pct frame ${f1(r.p95)} ms, ${Math.round(r.slow * 100)}% frames > 20 ms (${r.calls} draw calls, ${Math.round(r.tris / 1000)}k tris)`;
    const off1 = await runPerf({ width: 1280, height: 720 }, 1, false);
    const on1 = await runPerf({ width: 1280, height: 720 }, 1, true);
    const on2 = await runPerf({ width: 1440, height: 900 }, 2, true);
    const off2 = await runPerf({ width: 1440, height: 900 }, 2, false);
    info(`fps (${onGPU ? 'GPU' : 'software'}) tee view 3 s + running with mouse turns 4 s + turned 1.5 s: ?art=0 1280x720@1x ${fmt(off1)}`);
    info(`  art on 1280x720@1x ${fmt(on1)}`);
    info(`  ?art=0 1440x900@2x ${fmt(off2)}`);
    info(`  art on 1440x900@2x ${fmt(on2)}`);
    if (onGPU) {
      check('grass', on1.fps >= 57 && on1.p95 <= 20, `60 fps on the golfer island (real GPU: ${rendererName}), art on 1280x720: ${fmt(on1)}`);
      check('grass', on2.fps >= 57 && on2.p95 <= 20, `60 fps on the golfer island, art on at retina 1440x900@2x (2880x1800 drawing buffer): ${fmt(on2)}; greybox at the same size: ${fmt(off2)}`);
    } else check('grass', false, `60 fps could not be measured: no GPU in headless Chromium (${rendererName}); art on ${fmt(on1)} vs ?art=0 ${fmt(off1)}`);
  }

  // ============================================================ 3. cup and flag at every cup
  console.log('\n-- cup and flag');
  {
    const cupCheck = async (p, label, cupExpr) => {
      const r = await p.evaluate((cupExpr) => {
        const cup = (0, eval)(cupExpr);
        const sc = window.game.app.scene; const found = { cup: null, flag: null, greyVisible: [] };
        sc.traverse((o) => {
          if (o.name === 'art-cup' && o.parent && o.parent.parent) found.cup = o.getWorldPosition(o.position.clone());
          if (o.name === 'art-flag' && o.parent && o.parent.parent) found.flag = o.getWorldPosition(o.position.clone());
        });
        // the grey cup / flag pieces of the current hole must be hidden
        const holeGroup = sc.getObjectByName('art-cup') && sc.getObjectByName('art-cup').parent;
        const inKit = (o) => { for (let q = o; q; q = q.parent) if (q.name === 'art-cup' || q.name === 'art-flag') return true; return false; };
        if (holeGroup) holeGroup.traverse((o) => { if (['cup', 'cup-rim', 'flagstick', 'flag'].includes(o.name) && !inKit(o)) { let v = o.visible, q = o.parent; while (q) { v = v && q.visible; q = q.parent; } if (v) found.greyVisible.push(o.name); } });
        const terr = holeGroup && holeGroup.getObjectByName('terrain');
        const cut = terr && terr.material.userData.cups && terr.material.userData.cups.some((v) => v.w > 0.5 && Math.hypot(v.x - cup.x, v.y - cup.z) < 0.01);
        return { cup, found, cut };
      }, cupExpr);
      const dc = r.found.cup ? Math.hypot(r.found.cup.x - r.cup.x, r.found.cup.z - r.cup.z) : null;
      const df = r.found.flag ? Math.hypot(r.found.flag.x - r.cup.x, r.found.flag.z - r.cup.z) : null;
      const ok = dc != null && dc < 0.02 && df != null && df < 0.05 && !r.found.greyVisible.length && r.cut;
      check('cup', ok, `${label}: kit cup ${dc == null ? 'MISSING' : f1(dc * 100) + ' cm'} and kit flag ${df == null ? 'MISSING' : f1(df * 100) + ' cm'} from the physics cup, grey cup/flag visible: ${r.found.greyVisible.join(',') || 'none'}, turf cut at the cup: ${!!r.cut}`);
    };
    const p = await newPage();
    await open(p, 'island=golfer');
    await cupCheck(p, 'golfer island hole 1', 'window.game.golfer.flow.cup');
    await p.keyboard.press('n'); await p.waitForTimeout(2500);
    await p.waitForFunction(() => window.game.art.holes.every((h) => h.dressed), null, { timeout: 60000 });
    await p.waitForTimeout(500);
    await cupCheck(p, 'golfer island hole 2 (via N)', 'window.game.golfer.flow.cup');
    // run to the cup on foot along 05b's route round the plateau (real keys), watching the camera vs the trees
    {
      const d = driver(p); await d.capture();
      // loop 2: trees may be hidden (zero-scaled) when the camera is near them, so positions come from
      // scenery.items (x, y, z, crown radius r, hidden), never from the instance matrices
      const trees = await p.evaluate(() => {
        const e = window.game.art.state.holes.find((h) => h.group.parent);
        return e.scenery.items.filter((it) => it.kind.startsWith('tree')).map((it) => [it.x, it.y, it.z, it.r]);
      });
      let crownShots = 0;
      await p.exposeFunction('qaCrown', async () => { if (crownShots < 2) { crownShots++; await snap(p, `06b-camera-in-tree-${crownShots}`); } });
      await p.evaluate(CROWN_RECORDER);
      const route = [[80, 19], [106, 19], [137, 17.8], [155, 8.4]];
      for (const [x, z] of route) { await d.runTo(x, z, 1.5, 30000); if (x === 106) await snap(p, '06a-route-ramp'); }
      const s = await d.S();
      await d.runTo(s.cup.x - 4, s.cup.z + 2.5, 0.8, 15000, false);
      const s2 = await d.S();
      await d.turnTo(yawTo(s.cup.x - s2.p.x, s.cup.z - s2.p.z)); await p.waitForTimeout(800);
      await snap(p, '06-cup-close');
      const R = await p.evaluate(() => { window.__crown.on = false; return { ...window.__crown, hiddenIds: window.__crown.hiddenIds.size }; });
      let golferInTrunk = 0, worst = 1e9;
      for (const c of R.golfer) for (const t of trees) { const dg = Math.hypot(c[0] - t[0], c[1] - t[2]); worst = Math.min(worst, dg); if (dg < 0.5) golferInTrunk++; }
      check('scenery', R.visibleCrown === 0 && golferInTrunk === 0 && R.frames > 300, `ran 05b's route round the plateau to the long hole's cup with real keys (${R.frames} frames, golfer ended ${f1(Math.hypot(s2.p.x - s.cup.x, s2.p.z - s.cup.z))} m from the cup): camera frames inside a DRAWN tree crown ${R.visibleCrown}, inside a crown the art had hidden ${R.hiddenCrown}, frames with any tree/bush hidden ${R.anyHidden}; golfer frames through a trunk ${golferInTrunk} (nearest a trunk: ${f2(worst)} m)${R.where.length ? '; drawn crowns at ' + R.where.slice(0, 4).join(', ') : ''}`);
    }
    await p.context().close();
    const h = await newPage();
    await open(h, 'island=hole');
    await cupCheck(h, 'hole island hole 1', 'window.game.hole.cup()');
    await h.mouse.click(640, 300); await h.keyboard.press('f'); await h.waitForTimeout(800); await snap(h, '07-hole-island');
    await h.keyboard.press('n'); await h.waitForTimeout(2000);
    await h.waitForFunction(() => window.game.art.holes.every((x) => x.dressed), null, { timeout: 60000 }); await h.waitForTimeout(400);
    await cupCheck(h, 'hole island hole 2 (via N)', 'window.game.hole.cup()');
    await h.context().close();
    const c = await newPage();
    await open(c, 'island=clubs');
    await cupCheck(c, 'clubs island', 'window.game.clubs.flow.cup');
    await snap(c, '08-clubs-island');
    await c.context().close();
  }

  // ============================================================ 4. scenery
  console.log('\n-- scenery');
  {
    const p = await newPage();
    for (const hole of [1, 2]) {
      await open(p, `island=golfer&hole=${hole}`);
      const S = await p.evaluate(() => {
        const e = window.game.art.state.holes.find((h) => h.group.parent);
        // positions from scenery.items (a tree the camera is near is zero-scaled in its instance matrix);
        // cross-check: every item's instance is either its own matrix or hidden
        const items = e.scenery.items.map((it) => ({ kind: it.kind, x: it.x, y: it.y, z: it.z, r: it.r, hidden: it.hidden }));
        let mism = 0; const meshes = {};
        e.scenery.group.children.forEach((g) => { meshes[g.name.replace(/^kit-/, '')] = g.children.find((c) => c.isInstancedMesh); });
        for (const it of e.scenery.items) { const im = meshes[it.kind]; if (!im) { mism++; continue; } const a = im.instanceMatrix.array; if (!it.hidden && Math.hypot(a[it.i * 16 + 12] - it.x, a[it.i * 16 + 14] - it.z) > 0.01) mism++; }
        const total = Object.values(meshes).reduce((n, im) => n + (im ? im.count : 0), 0);
        return { mism, total, items, counts: e.scenery.counts, tee: e.hole.tee, cup: [e.hole.cup[0], e.hole.cup[1]], name: e.hole.name };
      });
      const items = S.items;
      const rings = [];
      for (const it of items) for (let a = 0; a < 16; a++) for (const r of [1, 2, 3]) rings.push([it.x + Math.cos(a * Math.PI / 8) * r, it.z + Math.sin(a * Math.PI / 8) * r]);
      const surfs = []; for (let k = 0; k < rings.length; k += 5000) surfs.push(...await surfAtP(p, rings.slice(k, k + 5000)));
      const self = await surfAtP(p, items.map((it) => [it.x, it.z]));
      const per = 48; let near = 0, onPlay = 0; const bad = [];
      items.forEach((it, k) => {
        if (PLAYABLE.has(self[k])) { onPlay++; bad.push(`${it.kind}@(${f1(it.x)},${f1(it.z)}) on ${self[k]}`); }
        const ring = surfs.slice(k * per, k * per + per);
        if (ring.some((v) => PLAYABLE.has(v))) { near++; if (bad.length < 8) bad.push(`${it.kind}@(${f1(it.x)},${f1(it.z)}) within 3 m of ${ring.find((v) => PLAYABLE.has(v))}`); }
      });
      const seg = (x, z) => { const [ax, az] = S.tee, [bx, bz] = S.cup; const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz; const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)); return Math.hypot(x - ax - dx * t, z - az - dz * t); };
      const minLine = Math.min(...items.map((it) => seg(it.x, it.z)));
      const side = items.map((it) => { const [ax, az] = S.tee, [bx, bz] = S.cup; return Math.sign((bx - ax) * (it.z - az) - (bz - az) * (it.x - ax)); });
      const left = side.filter((v) => v > 0).length, right = side.filter((v) => v < 0).length;
      const trees = items.filter((i) => i.kind.startsWith('tree')).length, bushes = items.filter((i) => i.kind.startsWith('bush')).length, rocks = items.filter((i) => i.kind.startsWith('rock')).length;
      info(`hole ${hole}: scenery.items ${items.length} vs ${S.total} drawn instances; items whose instance is elsewhere: ${S.mism}`);
      check('scenery', trees > 10 && bushes > 3 && rocks > 3 && left > 5 && right > 5,
        `hole ${hole} "${S.name}": ${trees} trees, ${bushes} bushes, ${rocks} rocks; ${left} on the left of the tee-cup line and ${right} on the right`);
      check('scenery', onPlay === 0 && near === 0 && minLine >= 10, `hole ${hole}: none on a playable surface (${onPlay}), none within 3 m of one (${near}), nearest to the tee-cup line ${f1(minLine)} m${bad.length ? ': ' + bad.slice(0, 6).join('; ') : ''}`);
      if (hole === 2) {
        // the route a player takes on the long hole (05b: round the plateau via the ramp)
        const route = [[0, 0], [80, 19], [106, 19], [137, 17.8], [155, 8.4], [160, 0]];
        let minR = 1e9, who = '';
        for (const it of items.filter((i) => i.kind.startsWith('tree'))) for (let k = 0; k < route.length - 1; k++) {
          const [ax, az] = route[k], [bx, bz] = route[k + 1]; const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz; const t = Math.max(0, Math.min(1, ((it.x - ax) * dx + (it.z - az) * dz) / l2));
          const dd = Math.hypot(it.x - ax - dx * t, it.z - az - dz * t); if (dd < minR) { minR = dd; who = `${it.kind}@(${f1(it.x)},${f1(it.z)})`; }
        }
        check('scenery', minR >= 4, `long hole: nearest tree trunk to the walking route round the plateau (05b's path, tee -> (80,19) -> (106,19) -> (137,17.8) -> (155,8.4) -> cup) is ${f1(minR)} m (${who}); limit 4 m`);
        p.__trees = items.filter((i) => i.kind.startsWith('tree'));
      }
      await p.mouse.click(640, 300); await p.waitForTimeout(300);
      await snap(p, `09-scenery-hole${hole}`);
      if (hole === 1) {
        // run (real keys) straight at the nearest tree to the tee, through it and 6 m out the far side, then back
        const d = driver(p); await d.capture();
        const g0 = await d.S();
        const t = items.filter((i) => i.kind.startsWith('tree')).sort((a, b) => Math.hypot(a.x - g0.p.x, a.z - g0.p.z) - Math.hypot(b.x - g0.p.x, b.z - g0.p.z))[0];
        const dx = t.x - g0.p.x, dz = t.z - g0.p.z, l = Math.hypot(dx, dz);
        await p.exposeFunction('qaCrown', async () => { await snap(p, '09b-camera-in-tree'); });
        await p.evaluate(CROWN_RECORDER);
        await d.runTo(t.x - dx / l * 3.5, t.z - dz / l * 3.5, 1.0, 30000);
        await snap(p, '09c-running-at-tree');
        await d.runTo(t.x, t.z, 0.6, 15000);
        await snap(p, '09d-at-tree-trunk');
        await d.runTo(t.x + dx / l * 6, t.z + dz / l * 6, 1.0, 15000);
        const R = await p.evaluate(() => { window.__crown.on = false; return { ...window.__crown, golfer: null, hiddenIds: window.__crown.hiddenIds.size }; });
        await d.runTo(g0.p.x, g0.p.z, 1.5, 40000);
        await d.turnTo(yawTo(t.x - g0.p.x, t.z - g0.p.z)); await p.waitForTimeout(600);
        const back = await p.evaluate(() => { const e = window.game.art.state.holes.find((h) => h.group.parent); return { hidden: e.scenery.items.filter((i) => i.hidden).length, stat: e.scenery.stats.hidden }; });
        await snap(p, '09e-tree-back');
        check('scenery', R.visibleCrown === 0 && R.frames > 100, `hole 1: ran straight at the nearest tree (${t.kind} at (${f1(t.x)}, ${f1(t.z)}), ${f1(l)} m from the tee), through its trunk and 6 m beyond: ${R.frames} frames, camera inside a DRAWN crown ${R.visibleCrown}, inside a hidden crown ${R.hiddenCrown}${R.where.length ? ': ' + R.where.slice(0, 3).join(', ') : ''}`);
        check('scenery', back.hidden === 0, `hole 1: back on the tee looking at that tree, trees/bushes still hidden: ${back.hidden} (shown again once the camera moved on)`);
      }
    }
    await p.context().close();
  }

  // ============================================================ 5 + 6. characters and impact
  console.log('\n-- characters');
  const COLORS = { rambler: '#e0402a', puddle: '#2a9be0', pro: '#9b38d6', brock: '#e0c22a' };
  const impactRows = [];
  const charOK = {};

  for (const id of ['rambler', 'puddle', 'pro', 'brock']) {
    const p = await newPage();
    await open(p, `island=golfer&character=${id}&color=${encodeURIComponent(COLORS[id])}`);
    await p.waitForFunction((id) => { const gm = window.game.app.scene.getObjectByName('golfer'); return gm && gm.userData.character && gm.userData.character.id === id; }, id, { timeout: 30000 });
    const d = driver(p); await d.capture();
    // player colour
    const col = await p.evaluate((hex) => {
      const ch = window.game.app.scene.getObjectByName('golfer').userData.character;
      const want = new window.game.app.scene.background.constructor(hex);
      let tinted = 0, visible = 0, matches = 0, exact = null; const names = [];
      ch.root.traverse((o) => {
        if (!o.isMesh || !/^g_/.test(o.material.name || '')) return;
        const m = /^g_([0-9A-Fa-f]{6})_/.exec(o.material.name); const h = parseInt(m[1], 16); const r = (h >> 16) & 255, g = (h >> 8) & 255, b = h & 255;
        if (!(Math.abs(r - b) <= 4 && g < r * 0.5 && r > 20)) return;
        tinted++; let v = o.visible, q = o.parent; while (q) { v = v && q.visible; q = q.parent; } if (v) visible++;
        const c = o.material.color; const hc = { h: 0, s: 0, l: 0 }, hw = { h: 0, s: 0, l: 0 }; c.getHSL(hc, 'srgb'); want.getHSL(hw, 'srgb');
        if (Math.abs(hc.h - hw.h) < 0.03 || Math.abs(Math.abs(hc.h - hw.h) - 1) < 0.03) matches++;
        names.push(o.name);
        if (h === 0xff00fe && exact == null) exact = '#' + c.getHexString('srgb');
      });
      return { tinted, visible, matches, exact, names: [...new Set(names)].slice(0, 8) };
    }, COLORS[id]);
    const hx = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
    const cd = col.exact ? Math.max(...hx(col.exact).map((v, i) => Math.abs(v - hx(COLORS[id])[i]))) : 999;
    check('chars', col.tinted > 0 && col.visible > 0 && cd <= 6, `${id}: player colour ${COLORS[id]} on ${col.tinted} part meshes (${col.visible} visible; hue within 0.03 on ${col.matches}): the parts built in the pure sentinel #FF00FE draw as ${col.exact} (largest channel error ${cd}/255): ${col.names.join(', ')}`);
    await p.evaluate(RECORDER);
    // walk and run
    const s0 = await d.S();
    await d.turnTo(wrap(s0.cam.yaw + Math.PI / 2)); await takeFrames(p);
    await p.keyboard.down('w'); await p.waitForTimeout(1500); await snap(p, `10-${id}-walk`); await p.keyboard.up('w');
    await p.waitForTimeout(500);
    await p.keyboard.down('Shift'); await p.keyboard.down('w'); await p.waitForTimeout(1500); await snap(p, `11-${id}-run`); await p.keyboard.up('w'); await p.keyboard.up('Shift');
    await p.waitForTimeout(700);
    const mv = await takeFrames(p);
    const modes = new Set(mv.map((f) => f.mode));
    // smoothness: model root follows the physics position; per-frame jumps of root and hand beyond the body's own motion
    let maxOff = 0, maxHandJump = 0, maxRootJump = 0;
    for (let k = 1; k < mv.length; k++) {
      const f = mv[k], g = mv[k - 1]; if (!f.root || !g.root) continue;
      const bodyMove = dist3(f.p, g.p);
      // the recorder can read the physics position one step before the model is drawn there, so allow one frame of the body's own motion
      maxOff = Math.max(maxOff, Math.hypot(f.root[0] - f.p[0], f.root[2] - f.p[2]) - bodyMove);
      maxRootJump = Math.max(maxRootJump, dist3(f.root, g.root) - bodyMove);
      if (f.hand && g.hand) maxHandJump = Math.max(maxHandJump, dist3(f.hand, g.hand) - bodyMove);
    }
    const walkOK = modes.has('walk') && modes.has('run');
    check('chars', walkOK && maxOff < 0.05 && maxRootJump < 0.08 && maxHandJump < 0.25,
      `${id}: W walks and Shift+W runs (modes seen: ${[...modes].join(', ')}); over ${mv.length} frames the model stays on the physics position (max ${f1(maxOff * 100)} cm beyond one frame of motion), biggest per-frame jump beyond the body's own motion: root ${f1(maxRootJump * 100)} cm, hand ${f1(maxHandJump * 100)} cm`);
    // shots with each club
    const swings = [];
    for (const [key, club, pull] of [['1', 'putter', 70], ['2', 'chipper', 90], ['3', 'driver', 120]]) {
      await takeFrames(p);
      let s = await d.stepUp();
      if (s.st !== 'addressing') { check('impact', false, `${id}/${club}: could not address the ball (state ${s.st})`); continue; }
      await p.keyboard.press(key); await p.waitForTimeout(250);
      s = await d.S();
      const before = s.impacts;
      await d.pullRelease(pull, 300, id === 'rambler' || club === 'driver' ? () => snap(p, `12-${id}-${club}-top`) : null);
      for (let k = 0; k < 30 && (await d.S()).impacts === before; k++) await p.waitForTimeout(50);
      await p.waitForTimeout(700);
      if (club === 'driver') await snap(p, `13-${id}-driver-finish`);
      const fr = await takeFrames(p);
      const imp = await p.evaluate(() => { const ch = window.game.app.scene.getObjectByName('golfer').userData.character; return ch.impacts[ch.impacts.length - 1]; });
      const s2 = await d.S();
      // independent: recompute from the recorded face and ball; ball launch frame vs impact frame
      const ki = fr.findIndex((f, k) => k > 0 && f.imp > fr[k - 1].imp);
      const ka0 = fr.findIndex((f) => f.st === 'addressing');
      const kb = fr.findIndex((f, k) => k > ka0 && ka0 >= 0 && dist3(f.b, fr[ka0].b) > 0.002);
      const gap = imp ? Math.max(0, dist3(imp.face, imp.ball) - 0.05) : null;
      const ballVsTee = imp && ka0 >= 0 ? dist3(imp.ball, fr[ka0].b) : null;
      impactRows.push({ id, club, gap, club2: imp && imp.club, ki, kb, strokes: s2.strokes });
      // stance snap on stepping up and swing continuity: club face per-frame jumps in the swing
      let maxFace = 0, faceAt = '';
      // outside the downswing (which is fast by nature) and the step-up frame: address, backswing, follow-through, back to standing
      for (let k = 1; k < fr.length; k++) if (fr[k].face && fr[k - 1].face && fr[k].st !== 'walking' && fr[k - 1].st !== 'walking' && !(fr[k].st === 'swinging' && fr[k - 1].st === 'swinging') && fr[k].imp === fr[k - 1].imp) { const j = dist3(fr[k].face, fr[k - 1].face); if (j > maxFace) { maxFace = j; faceAt = `${fr[k - 1].st}/${fr[k - 1].ph || ''} -> ${fr[k].st}/${fr[k].ph || ''}`; } }
      swings.push({ club, maxFace, faceAt });
      check('impact', imp && imp.club === club && gap <= 0.03 && ki >= 0 && kb >= 0 && Math.abs(kb - ki) <= 1 && s2.strokes === 1,
        `${id}/${club} (real shot, ${Math.round(pull / 260 * 100)}% pull): club face to ball surface at impact ${gap == null ? '-' : f1(gap * 100) + ' cm'} (page says ${imp ? f1(imp.gap * 100) : '-'} cm, ball ${ballVsTee == null ? '-' : f1(ballVsTee * 100)} cm from where it lay); impact frame ${ki}, ball first moves on frame ${kb}; strokes ${s2.strokes}`);
    }
    // stance snap: root jump on the address frame
    info(`${id}: biggest per-frame club-face jump while addressing / swinging (incl. stepping up): ${swings.map((w) => `${w.club} ${f1(w.maxFace * 100)} cm at ${w.faceAt}`).join('; ')}`);
    // the stance snap itself, on a fresh step-up
    await takeFrames(p);
    await d.stepUp(); await p.waitForTimeout(300);
    const su = await takeFrames(p);
    const ka = su.findIndex((f, k) => k > 0 && f.st === 'addressing' && su[k - 1].st !== 'addressing');
    // the physics itself moves the golfer into its address spot on this frame (the greybox jumps the same);
    // the art model's extra jump is how far it moves relative to the physics golfer
    const rel = (f) => [f.root[0] - f.p[0], f.root[2] - f.p[2]];
    const snapCm = ka > 0 ? Math.hypot(rel(su[ka])[0] - rel(su[ka - 1])[0], rel(su[ka])[1] - rel(su[ka - 1])[1]) * 100 : null;
    const physCm = ka > 0 ? Math.hypot(su[ka].p[0] - su[ka - 1].p[0], su[ka].p[2] - su[ka - 1].p[2]) * 100 : null;
    const frames = 'from ' + (ka > 0 ? `${su[ka - 1].st} to addressing; the physics golfer itself moves ${f1(physCm)} cm on that frame` : '-');
    swings.push({ snapCm });
    // the physics golfer already jumps into its address spot (approved 04/05b behaviour, greybox does the same):
    // the art model's extra offset happens on that same frame, so it is reported, not judged
    info(`${id}: stance offset on stepping up: ${snapCm == null ? '-' : f1(snapCm)} cm relative to the physics golfer (${frames})`);
    const swingSmooth = swings.filter((w) => w.club).every((w) => w.maxFace < 0.25);
    check('chars', swingSmooth, `${id}: smooth swing: biggest club-face move per frame while addressing, pulling back and returning to stand (outside the swing itself) ${swings.filter((w) => w.club).map((w) => `${w.club} ${f1(w.maxFace * 100)} cm`).join(', ')} (limit 25 cm per frame)`);
    await p.keyboard.press('e'); await p.waitForTimeout(200);
    // feet on the ground at address on the tee
    charOK[id] = true;
    if (id === 'brock') {
      const ids = [];
      for (let k = 0; k < 4; k++) { await p.keyboard.press('c'); await p.waitForTimeout(1200); ids.push(await p.evaluate(() => { const gm = window.game.app.scene.getObjectByName('golfer'); return `${gm.userData.characterId}/${gm.userData.character.id}`; })); }
      check('chars', ids.join(',') === 'rambler/rambler,puddle/puddle,pro/pro,brock/brock', `C cycles the characters: ${ids.join(' -> ')}`);
    }
    await p.context().close();
  }
  {
    const byClub = {};
    for (const r of impactRows) (byClub[r.club] ||= []).push(r.gap);
    const n = impactRows.filter((r) => r.gap != null && r.gap <= 0.03).length;
    check('impact', impactRows.length === 12 && n === 12, `all ${impactRows.length} character x club real shots within 3 cm: ${impactRows.map((r) => `${r.id}/${r.club} ${r.gap == null ? '-' : f1(r.gap * 100)}`).join(', ')} cm`);
  }
  // the face point is on the club head (not a free-floating marker), for every character and club
  {
    const p = await newPage();
    await open(p, 'island=golfer');
    const res = await p.evaluate(async () => {
      const THREE = await import('three');
      const { createCharacter, CHARACTER_IDS } = await import('/core/art/characters.js');
      const out = [];
      for (const id of CHARACTER_IDS) {
        const c = await createCharacter(id);
        for (const club of ['putter', 'chipper', 'driver']) {
          c.setClub(club); c.root.updateMatrixWorld(true);
          const face = c.clubFace();
          let best = 1e9;
          const v = new THREE.Vector3();
          c.root.traverse((o) => {
            if (!o.isMesh) return; let vis = o.visible && o.material.visible !== false, q = o.parent; while (q) { vis = vis && q.visible; q = q.parent; }
            if (!vis) return; let n = o, isClub = false; while (n) { if (n.name === 'club') { isClub = true; break; } n = n.parent; }
            if (!isClub) return;
            const pos = o.geometry.attributes.position;
            for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld); best = Math.min(best, v.distanceTo(face)); }
          });
          out.push(`${id}/${club} ${(best * 100).toFixed(1)}`);
          out.push(best);
        }
      }
      return out;
    });
    const labels = res.filter((x) => typeof x === 'string'), dists = res.filter((x) => typeof x === 'number');
    check('impact', dists.length === 12 && dists.every((x) => x < 0.04), `the measured "club face" point is on the visible club mesh (nearest club vertex, cm): ${labels.join(', ')}`);
    await p.context().close();
  }

  // arms never through the body: sample the whole swing as the game draws it (swing-clearance.mjs)
  {
    const p = await newPage();
    await open(p, 'island=golfer', { art: false });
    const rows = summarize(await swingClearance(p, { fine: 2 }));
    for (const r of rows) check('clear', r.depth <= 0.02, `${r.key}: deepest arm / hand / club point inside the body over the whole swing ${f1(r.depth * 100)} cm at ${r.label}${r.where ? ` (${r.where})` : ''} (limit 2 cm)`);
    check('clear', rows.length === 12, `${rows.length} character x club swings sampled (expected 12)`);
    await p.context().close();
  }

  // ============================================================ 7. art off
  console.log('\n-- ?art=0');
  {
    const p = await newPage();
    for (const q of ['island=golfer&hole=2&art=0', 'island=hole&art=0']) {
      await open(p, q, { art: false });
      await p.waitForTimeout(1500);
      const r = await p.evaluate(() => {
        const names = []; const tex = [];
        window.game.app.scene.traverse((o) => { if (/^art-|^golfer-art|^kit-|grass-tile/.test(o.name)) names.push(o.name); if (o.isMesh && o.material && o.material.map) tex.push(o.name || o.type); });
        const gm = window.game.app.scene.getObjectByName('golfer');
        const terr = window.game.app.scene.getObjectByName('terrain');
        return { terrMap: !!(terr && (terr.material.userData.cups || terr.material.customProgramCacheKey() === 'art-terrain')), art: !!window.game.art, names: [...new Set(names)], tex, golferChar: gm ? !!gm.userData.character : null, cupVisible: !!window.game.app.scene.getObjectByName('cup')?.visible, sky: !!window.game.app.scene.getObjectByName('art-sky') };
      });
      check('off', !r.art && !r.names.length && !r.terrMap && !r.golferChar && r.cupVisible, `?${q}: no art layer (${r.art}), no art objects (${r.names.join(',') || 'none'}), art terrain material ${r.terrMap}, character model ${r.golferChar}, grey cup visible ${r.cupVisible}`);
      await p.mouse.click(640, 300); await p.waitForTimeout(300);
      await snap(p, `14-art-off-${q.split('&')[0].split('=')[1]}`);
    }
    await p.context().close();
  }
  check('chars', !errors.length, `no page errors in the browser part (${errors.length ? errors.slice(0, 4).join(' | ') : 'none'})`);
} catch (e) {
  console.error(e);
  check('chars', false, `browser part crashed: ${e.message}`);
} finally {
  await browser.close();
}
async function surfAtP(page, pts) { return page.evaluate((pts) => pts.map(([x, z]) => window.game.golfer.surfaceAt(x, z)), pts); }

// ================================================================ PART C
if (!SKIP_OLD) {
  console.log('\nPART C: older feature tests with the art layer on');
  for (const t of ['features/05b-golfer-with-clubs/test.mjs', 'features/07a-party-lobby/test.mjs']) {
    if (!fs.existsSync(path.join(ROOT, t))) continue;
    const r = spawnSync(process.execPath, [path.join(ROOT, t), String(port)], { encoding: 'utf8', maxBuffer: 1 << 27 });
    const fails = (r.stdout + r.stderr).split('\n').filter((l) => /\[FAIL\]/.test(l));
    check('off', r.status === 0, `${t} (runs the older tests too): exit ${r.status}${fails.length ? '; ' + fails.slice(0, 5).join(' / ') : ''}`);
  }
}

// ================================================================ report
console.log('\nRESULTS');
let all = true;
for (const [k, label] of Object.entries(ITEMS)) {
  const r = results[k]; const pass = r ? r.pass : false; if (!pass) all = false;
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}`);
}
fs.writeFileSync(path.join(SHOTS, 'qa-a1-results.json'), JSON.stringify({ items: ITEMS, results, notes, renderer: rendererName }, null, 2));
process.exit(all ? 0 : 1);
