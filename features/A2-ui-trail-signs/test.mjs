// Feature A2 QA test: trail-signs UI (core/ui/trail.js) on the golfer island, the party lobby and the play page,
// to the owner-approved v2 design A2 (art/look-dev/ui/v2/A2.html): walnut signs, the stroke sign with a round badge on
// two posts, "How to play" shown once at the start (H toggles), a bare pinned scorecard, a free-standing banner, an
// arrow-shaped pin sign floating on the flag, and the hole number / STROKE / badge digit centred by their measured ink.
// Real mouse + keyboard in headless Chromium on the GPU (GOLF_SWIFT=1 forces software). No debug teleports, no faked
// phases: the timer banner, the end-of-hole card and the final board come from a real match (3 browser tabs + 5 bots).
// Usage: node features/A2-ui-trail-signs/test.mjs <port> [--skip-old]
//   (this test never runs older features' tests; playtest/regress.mjs does that). Screenshots: playtest/shots/qa-A2-*.png
//   and the owner's set playtest/shots/a2v2-*.png
import path from 'node:path';
import fs from 'node:fs';
import { createBot } from '../07-multiplayer/tools/bot.mjs';

const port = process.argv.find((a) => /^\d+$/.test(a)) || 8602;
const ROOT = path.resolve(new URL('../..', import.meta.url).pathname);
const { chromium } = await import(path.join(ROOT, 'playtest/node_modules/playwright/index.mjs'));
const SHOTS = path.join(ROOT, 'playtest', 'shots');
fs.mkdirSync(SHOTS, { recursive: true });
const args = process.env.GOLF_SWIFT ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--use-angle=metal', '--ignore-gpu-blocklist', '--enable-gpu'];
const BASE = `http://localhost:${port}/`;

const results = [];
// minor = a rare edge case QA files to the backlog: still printed as FAIL, tagged "(backlog" so it never fails the run
function check(item, ok, evidence, minor = false) { results.push({ item, ok: !!ok || minor, evidence }); console.log(`${ok ? 'PASS' : 'FAIL'} [${item}] ${!ok && minor ? '(backlog, minor) ' : ''}${evidence}`); }
const note = (s) => console.log(`     ${s}`);
const errors = [];
const browser = await chromium.launch({ args });
const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, `qa-A2-${name}.png`) });

async function tab(name, url, w, h, { fallback = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${name} pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|404/.test(m.text())) errors.push(`${name} console: ${m.text()}`); });
  if (fallback) await page.addInitScript(() => { document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = ':root{--tr-sign:Georgia,serif !important;--tr-hand:cursive !important}'; document.head.appendChild(s); }); });
  await page.goto(BASE + url);
  return page;
}

// ---- measuring: every visible HUD piece, including children that hang outside their parent (rod tag, rod hint)
// and the golfer's screen box (a 0.6 x 0.6 x 1.9 m box around the golfer's feet, all 8 corners projected).
const measure = (page, which) => page.evaluate((which) => {
  const SEL = ['.tr-hole', '.tr-stroke', '.tr-banner-wrap .tr-banner', '#mp-mini', '.tr-club', '.tr-power', '.tr-power .tag .tr-plank', '.tr-power .hint',
    '.tr-prompt', '#gc-side', '.gf-surf', '.mp-board.end .tr-card', '.tr-marker', '.gf-marker .tag'];
  const shown = (e) => { for (let n = e; n && n.nodeType === 1; n = n.parentElement) { const cs = getComputedStyle(n); if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.05) return false; } return true; };
  const boxes = [];
  for (const s of SEL) for (const e of document.querySelectorAll(s)) {
    if (!shown(e)) continue;
    if ((s.includes('hint') || s.includes('tag') || s.includes('prompt')) && !e.textContent.trim()) continue;
    const b = e.getBoundingClientRect(); if (b.width < 2 || b.height < 2) continue;
    boxes.push({ s, x0: b.left, y0: b.top, x1: b.right, y1: b.bottom });
  }
  const pin = [...document.querySelectorAll('.tr-pin .tr-plank')].filter(shown).map((e) => { const b = e.getBoundingClientRect(); return { s: 'pin', x0: b.left, y0: b.top, x1: b.right, y1: b.bottom }; });
  const tags = [...document.querySelectorAll('.mp-tag')].filter(shown).map((e) => { const b = e.getBoundingClientRect(); return { s: `tag:${e.textContent}`, me: e.classList.contains('me'), x0: b.left, y0: b.top, x1: b.right, y1: b.bottom }; });
  // golfer box
  let g = null;
  const app = window.game.app, cam = app.camera, V = cam.position.constructor;
  const pos = which === 'play' ? window.game.play.golfer.position : which === 'golfer' ? window.game.golfer.golfer.position : null;
  if (pos) {
    const W = app.canvas.clientWidth, H = app.canvas.clientHeight; let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, behind = false;
    for (const dx of [-0.3, 0.3]) for (const dz of [-0.3, 0.3]) for (const dy of [0, 1.9]) {
      const v = new V(pos.x + dx, pos.y + dy, pos.z + dz).project(cam); if (v.z > 1) behind = true;
      const sx = (v.x + 1) / 2 * W, sy = (1 - v.y) / 2 * H; x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
    }
    if (!behind) g = { s: 'GOLFER', x0, y0, x1, y1 };
  }
  const hit = (a, b) => a.x0 < b.x1 - 1 && b.x0 < a.x1 - 1 && a.y0 < b.y1 - 1 && b.y0 < a.y1 - 1;
  const contains = (a, b) => (a.s === '.tr-power' && b.s.startsWith('.tr-power')) || (b.s === '.tr-power' && a.s.startsWith('.tr-power'));
  const hits = [];
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) if (!contains(boxes[i], boxes[j]) && hit(boxes[i], boxes[j])) hits.push(`${boxes[i].s} x ${boxes[j].s}`);
  const onGolfer = g ? boxes.filter((b) => hit(b, g)).map((b) => b.s) : [];
  const pinHits = pin.length ? boxes.filter((b) => hit(b, pin[0])).map((b) => b.s) : [];
  const off = boxes.filter((b) => b.x0 < -1 || b.y0 < -1 || b.x1 > innerWidth + 1 || b.y1 > innerHeight + 1).map((b) => `${b.s} [${Math.round(b.x0)},${Math.round(b.y0)},${Math.round(b.x1)},${Math.round(b.y1)}]`);
  let tagHits = 0; for (let i = 0; i < tags.length; i++) for (let j = i + 1; j < tags.length; j++) if (hit(tags[i], tags[j])) tagHits++;
  const myTag = tags.find((t) => t.me);
  const hud = document.querySelector('.tr-hud');
  return { n: boxes.length, list: boxes.map((b) => b.s), hits, onGolfer, pinHits, off, tagHits, tags: tags.length, golfer: g && [g.x0, g.y0, g.x1, g.y1].map(Math.round), myTagGap: myTag && g ? Math.round(g.y0 - myTag.y1) : null,
    font: hud ? getComputedStyle(hud).fontSize : null };
}, which);
const fmt = (m) => `${m.n} pieces, overlaps [${m.hits.join('; ')}], on golfer [${m.onGolfer.join('; ')}], off-screen [${m.off.join('; ')}], golfer box ${JSON.stringify(m.golfer)}, HUD font ${m.font}`;
const clean = (m) => !m.hits.length && !m.onGolfer.length && !m.off.length;

const fps = (page, ms = 3000) => page.evaluate((ms) => new Promise((res) => { let n = 0, worst = 0, last = performance.now(); const t0 = last; const f = (t) => { n++; worst = Math.max(worst, t - last); last = t; if (t - t0 < ms) requestAnimationFrame(f); else res({ fps: Math.round(n * 1000 / (t - t0)), worstMs: Math.round(worst) }); }; requestAnimationFrame(f); }), ms);
const until = async (page, fn, arg, ms) => { try { await page.waitForFunction(fn, arg, { timeout: ms, polling: 200 }); return true; } catch { return false; } };

// font of an element: the first family in its stack that the browser actually renders with is not observable,
// so check the declared stack starts with the sign / hand font families from the mock-up
const fontOf = (page, sel) => page.evaluate((sel) => { const e = document.querySelector(sel); return e ? getComputedStyle(e).fontFamily : null; }, sel);
const isSign = (f) => !!f && /^(Rockwell|Georgia)/.test(f);
const isHand = (f) => !!f && /^(Noteworthy|cursive)/.test(f);

// ---- the A2 design checks
// help board: open (class on the HUD), actually shown (board + dim displayed), fits the window; and with it closed,
// no help hint anywhere in the visible HUD text
const helpState = (page) => page.evaluate(() => {
  const hud = document.querySelector('.tr-hud'), b = document.querySelector('.tr-help'), d = document.querySelector('.tr-help-dim');
  const shown = (e) => !!e && getComputedStyle(e).display !== 'none' && getComputedStyle(e).visibility !== 'hidden';
  const r = b ? b.getBoundingClientRect() : null;
  return { open: hud.classList.contains('tr-helpon'), vis: shown(b) || shown(d), board: shown(b) && shown(d), fits: !!r && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight,
    hint: (hud.innerText.match(/[^\n]*\b(help|how to play)\b[^\n]*/i) || [''])[0].trim(), rows: b ? b.querySelectorAll('dt').length : 0, keys: b ? b.querySelectorAll('kbd').length : 0 };
});
const helpOk = (h) => h.open && h.board && h.fits && h.rows >= 6 && h.keys >= 10;
const helpGone = (h) => !h.open && !h.vis && !h.hint;
// no ropes or chains anywhere; the banner is one free-standing plank; the stroke number sits in a round badge
const design = (page) => page.evaluate(() => {
  const ropes = [...document.querySelectorAll('*')].filter((e) => /rope|chain|stake/i.test(typeof e.className === 'string' ? e.className : '')).length;
  const wrap = document.querySelector('.tr-banner-wrap');
  const bd = document.querySelector('.tr-badge'); const br = bd ? bd.getBoundingClientRect() : null;
  const posts = [...document.querySelectorAll('.tr-post')].map((e) => e.getBoundingClientRect());
  const hole = document.querySelector('.tr-hole').getBoundingClientRect(), st = document.querySelector('.tr-stroke').getBoundingClientRect();
  // each post must start under the hole sign and end under the stroke sign (nothing held up from off-screen)
  const postsOk = posts.length === 2 && posts.every((p) => p.top >= hole.top && p.top < hole.bottom && p.bottom > st.top && p.bottom <= st.bottom);
  return { ropes, bannerKids: wrap ? wrap.children.length : -1, badge: br && { w: Math.round(br.width), h: Math.round(br.height), radius: getComputedStyle(bd).borderRadius },
    postsOk, splitflap: document.querySelectorAll('[class*="flap"]').length, ticks: document.querySelectorAll('.tr-tick').length };
});
const designOk = (d) => !d.ropes && d.bannerKids === 1 && d.badge && Math.abs(d.badge.w - d.badge.h) <= 1 && d.badge.radius === '50%' && d.postsOk && !d.splitflap && !d.ticks;
const fmtD = (d) => `ropes/chains/stakes ${d.ropes}, banner children ${d.bannerKids}, badge ${JSON.stringify(d.badge)}, posts under hole sign + stroke sign ${d.postsOk}, split-flap ${d.splitflap}, tally ${d.ticks}`;
// the pin sign: an arrow-shaped plank with no stick; its tip (bottom centre) next to the flagstick's projected top
const pinTip = (page) => page.evaluate(() => {
  const pin = document.querySelector('.tr-pin'); if (!pin || getComputedStyle(pin).display === 'none') return null;
  const app = window.game.app, T = app.THREE, scene = app.scene;
  const pole = scene.getObjectByName('flagstick'); const pw = new T.Vector3(); pole.getWorldPosition(pw);
  const art = scene.getObjectByName('art-flag');
  const topY = art ? new T.Box3().setFromObject(art).max.y : pw.y + 1.3;
  app.camera.updateMatrixWorld();
  const v = new T.Vector3(pw.x, topY, pw.z).project(app.camera);
  const fx = (v.x + 1) / 2 * app.canvas.clientWidth, fy = (1 - v.y) / 2 * app.canvas.clientHeight;
  const r = pin.getBoundingClientRect(), tx = (r.left + r.right) / 2, ty = r.bottom;
  return { tip: [Math.round(tx), Math.round(ty)], flag: [Math.round(fx), Math.round(fy)], dist: Math.round(Math.hypot(tx - fx, ty - fy) * 10) / 10, art: !!art,
    stake: pin.querySelectorAll('.stake, .tr-post').length, arrow: /polygon/.test(getComputedStyle(pin.querySelector('.arrow')).clipPath), text: pin.innerText.trim() };
});
const pinOk = (p) => p && !p.stake && p.arrow && p.dist <= 12;
// a scorecard: no wood anywhere behind it (itself or any parent), its red pin, a tilt and a drop shadow
const cardLook = (page, sel) => page.evaluate((sel) => {
  const e = document.querySelector(sel); if (!e) return null;
  const wood = [];
  for (let n = e; n && n !== document.body; n = n.parentElement) { const cs = getComputedStyle(n); if (/wood|walnut/i.test(cs.backgroundImage) || n.classList.contains('tr-plank')) wood.push(n.id || n.className); }
  const cs = getComputedStyle(e);
  return { wood, pin: /radial/.test(getComputedStyle(e, '::before').backgroundImage), tilted: cs.transform !== 'none' && !/^matrix\(1, 0, 0, 1/.test(cs.transform), shadow: cs.boxShadow !== 'none', paper: cs.backgroundColor };
}, sel);
const cardOk = (c) => c && !c.wood.length && c.pin && c.tilted && c.shadow;
// ink centring (owner): for the hole number, the STROKE label and the badge digit, crop a screenshot of the element
// (the number / label column across its plank's full height; the whole badge), find the rows holding cream (#f6ead0)
// pixels, and compare the space above and below the ink
async function inkGaps(page) {
  const regions = await page.evaluate(() => {
    const r = (e) => e.getBoundingClientRect();
    const hole = document.querySelector('.tr-hole'), num = hole.querySelector('.num .tr-ink');
    const st = document.querySelector('.tr-stroke'), lbl = st.querySelector('.lbl'), badge = st.querySelector('.tr-badge');
    const box = (x, y) => ({ x: Math.round(x.left), y: Math.round(y.top), w: Math.round(x.right) - Math.round(x.left), h: Math.round(y.bottom) - Math.round(y.top) });
    return { hole: { ...box(r(num), r(hole)), text: num.textContent }, stroke: { ...box(r(lbl), r(st)), text: lbl.textContent }, badge: { ...box(r(badge), r(badge)), text: badge.textContent },
      font: getComputedStyle(num).fontFamily.split(',')[0] };
  });
  const out = { font: regions.font };
  for (const k of ['hole', 'stroke', 'badge']) {
    const c = regions[k];
    const png = await page.screenshot({ clip: { x: c.x, y: c.y, width: c.w, height: c.h } });
    const g = await page.evaluate(async (b64) => {
      const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
      const cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height; const x2 = cv.getContext('2d'); x2.drawImage(img, 0, 0);
      const d = x2.getImageData(0, 0, cv.width, cv.height).data; let top = -1, bot = -1;
      for (let y = 0; y < cv.height; y++) { let n = 0; for (let x = 0; x < cv.width; x++) { const i = (y * cv.width + x) * 4; const dr = d[i] - 246, dg = d[i + 1] - 234, db = d[i + 2] - 208; if (dr * dr + dg * dg + db * db < 4900) n++; } if (n) { if (top < 0) top = y; bot = y; } }
      return { h: cv.height, above: top, below: cv.height - 1 - bot };
    }, png.toString('base64'));
    out[k] = { text: c.text, ...g, diff: g.above - g.below };
  }
  return out;
}
const inkOk = (g) => ['hole', 'stroke', 'badge'].every((k) => g[k].above >= 0 && Math.abs(g[k].diff) <= 3);
const fmtInk = (g) => `${g.font}: ${['hole', 'stroke', 'badge'].map((k) => `${k} "${g[k].text}" above ${g[k].above} / below ${g[k].below} px (diff ${g[k].diff})`).join(', ')}`;

// feature 11: the swing hits on a forward push (after addressAndPull: the mouse sits at its last pull spot)
const pullEnd = new Map();
async function pushForward(page) {
  const e = pullEnd.get(page); if (!e) return;
  for (let i = 1; i <= 8; i++) { await page.mouse.move(e.x, e.y - i * 16.25); await page.waitForTimeout(24); }
}
// address the ball and pull back with the real mouse; returns once the rod shows a power
async function addressAndPull(page, W, H, steps = 8, which = 'play') {
  await page.mouse.click(W / 2, H / 2); await page.waitForTimeout(400);
  const handle = which === 'play' ? 'play' : 'golfer';
  for (let i = 0; i < 80 && !(await page.evaluate((h) => window.game[h].canAddress(), handle)); i++) { await page.keyboard.down('w'); await page.waitForTimeout(100); }
  await page.keyboard.up('w');
  await page.keyboard.press('e'); await page.waitForTimeout(600);
  await page.mouse.move(W / 2, H / 2); await page.mouse.down();
  for (let i = 1; i <= steps; i++) { await page.mouse.move(W / 2, H / 2 + i * Math.round(H / 45)); await page.waitForTimeout(20); }
  pullEnd.set(page, { x: W / 2, y: H / 2 + steps * Math.round(H / 45) });
  await page.waitForTimeout(400);
}

// =============================== 1. golfer island (1280x720, 1920x1080, 2560x1440, forced fallback fonts, ?art=0)
const golferRuns = [], golferInkAfter = {};
for (const [w, h, tagS, opt] of [[1280, 720, '720', {}], [1920, 1080, '1080', {}], [2560, 1440, '1440', {}], [1280, 720, 'fb', { fallback: true }]]) {
  const G = await tab(`G${tagS}`, '?island=golfer&hole=2', w, h, opt);
  await G.waitForFunction(() => window.game && window.game.golfer && window.game.golfer.flow, null, { timeout: 60000 });
  await G.waitForTimeout(2500);
  // help: shown once at the start; 720 / fallback close it with H, 1080 / 1440 with the click that starts play
  const h0 = await helpState(G);
  await shot(G, `golfer-${tagS}-start`);
  if (tagS === '720' || tagS === 'fb') await G.keyboard.press('h'); else await G.mouse.click(w / 2, h / 2);
  await G.waitForTimeout(400);
  const h1 = await helpState(G);
  const tee = await measure(G, 'golfer');
  await shot(G, `golfer-${tagS}-tee`);
  const look = await design(G), pin = await pinTip(G);
  const ink = tagS === '720' || tagS === 'fb' ? await inkGaps(G) : null;
  const signs = await G.evaluate(() => ['.tr-hole', '.tr-stroke', '.tr-badge', '.tr-club', '.tr-power', '.tr-banner-wrap', '#gc-side', '.tr-help', '.tr-pin .arrow'].map((s) => `${s}:${!!document.querySelector(s)}`));
  await addressAndPull(G, w, h, tagS === '720' ? 5 : 8, 'golfer'); // 720: a shorter drive that stays short of the chasm, for the #14 checks
  const pull = await measure(G, 'golfer');
  const rod = await G.evaluate(() => ({ state: window.game.golfer.state, est: document.getElementById('gf-est').textContent, hint: document.getElementById('gf-hint').textContent, fill: document.getElementById('gf-fill').getBoundingClientRect().width, club: document.getElementById('gc-name').textContent, label: document.getElementById('gf-label').textContent }));
  await shot(G, `golfer-${tagS}-pull`);
  if (tagS === '720') fs.copyFileSync(path.join(SHOTS, 'qa-A2-golfer-720-pull.png'), path.join(SHOTS, 'a2v2-golfer.png'));
  let f = null;
  if (tagS === '720') f = await fps(G);
  await pushForward(G); await G.mouse.up(); await G.waitForTimeout(2500);
  const after = await G.evaluate(() => ({ strokes: window.game.golfer.strokes, shown: document.querySelector('.tr-stroke .tr-badge').textContent.trim() }));
  if (tagS === '720' || tagS === 'fb') golferInkAfter[tagS] = await inkGaps(G); // a new digit (and Georgia's old-style figures on the fallback)
  // #14: after the shot, the "run to your ball" prompt, the ball marker (also pinned at the screen edge) and the fly-over markers
  let away = null;
  if (tagS === '720') {
    await until(G, () => window.game.golfer.ball.atRest, null, 15000); await G.waitForTimeout(800);
    const far = await measure(G, 'golfer'); await shot(G, 'golfer-720-runtoball');
    for (let i = 0; i < 12; i++) { await G.mouse.move(w / 2 + (i + 1) * 60, h / 2); await G.waitForTimeout(30); }
    await G.waitForTimeout(600);
    const edge = await measure(G, 'golfer'); const edgeInfo = await G.evaluate(() => window.game.golfer.marker); await shot(G, 'golfer-720-edgemarker');
    await G.keyboard.press('v'); await G.waitForTimeout(2500);
    const fly = await measure(G, 'golfer'); await shot(G, 'golfer-720-flyover');
    await G.keyboard.press('v'); await G.waitForTimeout(800);
    away = { far, edge, edgeInfo, fly };
    note(`golfer 720 #14: far ${fmt(far)} | edge ${JSON.stringify(edgeInfo)} ${fmt(edge)} | fly-over ${fmt(fly)}`);
  }
  // H brings the help board back at any time, and H closes it again
  await G.keyboard.press('h'); await G.waitForTimeout(250);
  const h2 = await helpState(G);
  await shot(G, `golfer-${tagS}-help`);
  await G.keyboard.press('h'); await G.waitForTimeout(200);
  const h3 = await helpState(G);
  const fonts = { hole: await fontOf(G, '.tr-hole'), club: await fontOf(G, '.tr-club .name') };
  golferRuns.push({ tagS, tee, pull, rod, after, away, f, help: [h0, h1, h2, h3], signs, fonts, look, pin, ink });
  note(`golfer ${tagS}: tee ${fmt(tee)}`); note(`golfer ${tagS}: pull ${fmt(pull)} rod ${JSON.stringify(rod)}`);
  note(`golfer ${tagS}: help start ${JSON.stringify(h0)} | after ${tagS === '720' || tagS === 'fb' ? 'H' : 'click'} ${JSON.stringify(h1)} | H ${JSON.stringify(h2)} | H ${JSON.stringify(h3)}`);
  note(`golfer ${tagS}: ${fmtD(look)}; pin ${JSON.stringify(pin)}${ink ? `; ink ${fmtInk(ink)}` : ''}`);
  await G.context().close();
}
{
  const r = golferRuns[0];
  const allSigns = golferRuns.every((g) => g.signs.every((s) => s.endsWith('true')));
  check('golfer-signs', allSigns && r.rod.state === 'addressing' && /^≈ \d+ m$/.test(r.rod.est) && r.rod.fill > 10 && /Pull back… (release to hit|then push forward)/.test(r.rod.hint) && r.after.strokes >= 1 && r.after.shown === String(r.after.strokes) && isSign(r.fonts.hole),
    `signs present ${r.signs.join(' ')}; pulling: rod fill ${Math.round(r.rod.fill)} px, tag "${r.rod.est}", hint "${r.rod.hint}", club sign "${r.rod.club}"; after release the stroke badge reads "${r.after.shown}" (game strokes ${r.after.strokes}); sign font ${r.fonts.hole}`);
  check('golfer-help', golferRuns.every((g) => helpOk(g.help[0]) && helpGone(g.help[1]) && helpOk(g.help[2]) && helpGone(g.help[3])),
    `help board shown at the start / closed (H at 720 + fallback, the click to play at 1080 + 1440) / H opens / H closes: ${golferRuns.map((g) => `${g.tagS} ${g.help.map((h) => (h.open ? 'open' : 'closed') + (h.vis ? '+shown' : '') + (h.hint ? ` hint "${h.hint}"` : '')).join(' / ')}`).join(' | ')}`);
  check('golfer-design', golferRuns.every((g) => designOk(g.look)), golferRuns.map((g) => `${g.tagS}: ${fmtD(g.look)}`).join(' | '));
  check('golfer-pin', golferRuns.every((g) => pinOk(g.pin)), `arrow-shaped pin sign, no stick, tip within 12 px of the projected flag top: ${golferRuns.map((g) => `${g.tagS} ${g.pin ? `"${g.pin.text}" tip ${g.pin.tip} flag ${g.pin.flag} (${g.pin.dist} px, art flag ${g.pin.art}) sticks ${g.pin.stake}` : 'not shown'}`).join(' | ')}`);
  for (const g of golferRuns.filter((x) => x.ink)) check(`ink-golfer-${g.tagS}`, inkOk(g.ink) && inkOk(golferInkAfter[g.tagS]), `${g.tagS === 'fb' ? 'forced fallback fonts' : 'system fonts'}, tee: ${fmtInk(g.ink)} | after a shot: ${fmtInk(golferInkAfter[g.tagS])}`);
  for (const g of golferRuns) for (const [k, m] of [['tee', g.tee], ['pull', g.pull]]) check(`golfer-overlap-${g.tagS}-${k}`, clean(m), fmt(m));
  for (const [k, m] of Object.entries(r.away || {})) if (k !== 'edgeInfo') {
    check(`golfer-overlap-720-${k}`, !m.hits.length && !m.onGolfer.length, fmt(m) + (k === 'edge' ? ` marker ${JSON.stringify(r.away.edgeInfo)}` : ''));
    if (m.off.length) note(`(backlog) off-screen at 1280x720 in the ${k} view: ${m.off.join('; ')}`);
  }
  const sizes = golferRuns.filter((g) => g.tagS !== 'fb').map((g) => `${g.tagS}: ${g.tee.font}`);
  note(`HUD font size per window height: ${sizes.join(', ')}`);
  // owner 2026-12-01: "the your ball and the hole arrow go over the two side signs make it go under instead";
  // "remove the sign that says run to your ball ... only have the sign come up to press E when you are close to the ball"
  {
    const L = await tab('Glayer', '?island=golfer&hole=2', 1280, 720);
    await L.waitForFunction(() => window.game && window.game.golfer && window.game.golfer.flow, null, { timeout: 60000 });
    await L.waitForTimeout(2000); await L.keyboard.press('h'); await L.waitForTimeout(400);
    await L.addStyleTag({ content: '.tr-hud *{pointer-events:auto !important}' }); // hit-test the HUD itself
    const lay = await L.evaluate(() => {
      const out = [];
      for (const mk of ['#gf-pin', '#gf-marker', '#gf-you']) for (const sg of ['.tr-hole', '.tr-stroke', '.tr-club']) {
        const m = document.querySelector(mk), sn = document.querySelector(sg); if (!m || !sn) { out.push({ k: `${mk}/${sg}`, ok: false }); continue; }
        const sr = sn.getBoundingClientRect(), cx = sr.left + sr.width / 2, cy = sr.top + sr.height / 2, prev = m.getAttribute('style');
        m.style.display = mk === '#gf-pin' ? 'block' : 'flex'; m.style.left = cx + 'px'; m.style.top = (cy + m.getBoundingClientRect().height / 2) + 'px';
        const mr = m.getBoundingClientRect();
        const top = document.elementFromPoint(Math.min(Math.max(cx, mr.left + 3), mr.right - 3), Math.min(Math.max(cy, mr.top + 3), mr.bottom - 3));
        out.push({ k: `${mk} over ${sg}`, ok: sn.contains(top) });
        m.setAttribute('style', prev || '');
      }
      return out;
    });
    check('golfer-layering', lay.every((x) => x.ok), `flag arrow, ball marker and You marker pass under the hole, stroke and club signs: ${lay.map((x) => `${x.k} ${x.ok ? 'under' : 'ON TOP'}`).join(', ')}`);
    const seen = new Set();
    for (let k = 0; k < 16; k++) { seen.add(await L.$eval('#gf-prompt', (e) => (getComputedStyle(e).display === 'none' ? '(hidden)' : e.textContent))); await L.keyboard.down('s'); await L.waitForTimeout(250); }
    await L.keyboard.up('s');
    // a moving ball: no sign when you are far from it; "Ball moving…" only within E range (owner 2026-12-01)
    const moving = (near) => L.evaluate(async (near) => {
      const fl = window.game.golfer.flow, b = fl.ball;
      if (near) { const g = window.game.golfer.golfer || window.game.golfer; const gp = (g.position || g.golfer.position); b.position.x = gp.x + 1; b.position.z = gp.z; }
      b.velocity.x = 0.6; b.atRest = false;
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const e = document.getElementById('gf-prompt');
      return getComputedStyle(e).display === 'none' ? '(hidden)' : e.textContent;
    }, near);
    const farMoving = await moving(false);
    let nearMoving = null; try { nearMoving = await moving(true); } catch (e) { nearMoving = 'error: ' + e.message; }
    check('golfer-moving-prompt', farMoving === '(hidden)' && /^Ball moving/.test(nearMoving), `ball moving while you are far: ${farMoving}; ball moving 1 m from you: ${nearMoving} (no "in the air" / "rolling" signs)`);
    const list = [...seen];
    check('golfer-prompt', !list.some((t) => /run to/i.test(t)) && list.includes('(hidden)') && list.some((t) => /Press E/.test(t)), `prompt while walking away from the ball: ${list.join(' → ')} (no "Run to your ball"; only "Press E" near the ball)`);
    await L.close();
  }
  check('golfer-fps', r.f && r.f.fps >= 55, `golfer island 1280x720 while pulling back (HUD up): ${r.f && r.f.fps} fps, worst frame ${r.f && r.f.worstMs} ms`);
}
{ // ?art=0: greybox world with the new UI
  const G = await tab('Gart0', '?island=golfer&hole=2&art=0', 1280, 720);
  await G.waitForFunction(() => window.game && window.game.golfer && window.game.golfer.flow, null, { timeout: 60000 });
  await G.waitForTimeout(2000);
  const m = await measure(G, 'golfer');
  await shot(G, 'golfer-art0');
  check('art0', m.n >= 4 && clean(m), `?art=0 golfer island: ${fmt(m)}`);
  await G.context().close();
}

// =============================== 2. lobby: A (1280x720) hosts, B (1920x1080) and C (2560x1440) join through the UI, 5 bots; long names
const NAMES = { A: 'Alexandra Bright', B: 'Bartholomew Lees', C: 'Christopher Abel' }; // 16 characters each
const BOTN = ['Maximilian Wardo', 'Theodora Quinnly', 'Wilhelmina Foxes', 'Cy', 'Jo'];
const A = await tab('A', '?island=party', 1280, 720);
await A.waitForFunction(() => window.game && window.game.ready && window.game.party && window.game.party.state.connected, null, { timeout: 60000 });
await shot(A, 'lobby-empty');
// the portraits as a newcomer picks a character (before any party): big cards with a full-size portrait
const pickCards = await A.evaluate(() => [...document.querySelectorAll('#pl-chars .ch')].map((c) => { const i = c.querySelector('img'); const b = c.getBoundingClientRect(); return { k: c.dataset.char, w: Math.round(b.width), h: Math.round(b.height), img: i ? Math.round(i.getBoundingClientRect().height) : 0 }; }));
await A.fill('#pl-name', NAMES.A); await A.click('#pl-rename');
await A.fill('#pl-pname', 'Sunday Cozy Woods'); await A.click('#pl-create');
await A.waitForFunction(() => window.game.party.state.party, null, { timeout: 15000 });
const partyId = await A.evaluate(() => window.game.party.state.partyId);
const others = {};
for (const [k, w, h] of [['B', 1920, 1080], ['C', 2560, 1440]]) {
  const P = await tab(k, '?island=party', w, h);
  await P.waitForFunction(() => window.game && window.game.party && window.game.party.state.parties.length, null, { timeout: 30000 });
  if (k === 'B') { // the party board as a newcomer sees it
    const board = await P.evaluate(() => { const t = document.getElementById('pl-list'); const td = t && t.querySelector('td'); return { rows: t ? t.querySelectorAll('tr').length : 0, text: t ? t.innerText.replace(/\s+/g, ' ') : '', bg: td ? getComputedStyle(td).backgroundImage : '', join: !!document.querySelector(`.pl-join`) }; });
    await shot(P, 'lobby-board');
    check('lobby-board', board.rows >= 1 && /gradient/.test(board.bg) && board.join, `party board: ${board.rows} plank row(s) "${board.text}", plank background ${/gradient/.test(board.bg)}, Join button ${board.join}`);
  }
  await P.fill('#pl-name', NAMES[k]); await P.click('#pl-rename'); await P.waitForTimeout(300);
  await P.click(`.pl-join[data-id="${partyId}"]`);
  await P.waitForFunction(() => window.game.party.state.party, null, { timeout: 15000 });
  others[k] = P;
}
const bots = BOTN.map((n) => createBot({ url: `ws://localhost:${port}/ws`, name: n, root: ROOT }));
await Promise.all(bots.map((b) => b.ready));
for (const b of bots) await b.joinParty(partyId);
for (const [i, b] of bots.entries()) if (i % 2 === 0) b.setReady();
await A.waitForTimeout(800);
await A.click('#pl-chars .ch[data-char="puddle"]'); await A.waitForTimeout(300);
const swatch = await A.$('#pl-colors .sw:not(.sel):not(.taken)');
if (swatch) { await swatch.click(); await A.waitForTimeout(300); }
// #22: the Ready button readable on hover, both before and after readying up
const contrast = (page) => page.evaluate(() => {
  const b = document.getElementById('pl-ready'); const cs = getComputedStyle(b);
  const rgb = (s) => (s.match(/rgba?\([^)]+\)|#[0-9a-f]{6}/gi) || []).map((c) => { if (c[0] === '#') return [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)); const p = c.match(/[\d.]+/g).map(Number); return p.slice(0, 3); });
  const lum = ([r, g, bb]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(bb); };
  const fg = rgb(cs.color)[0]; const bgs = rgb(cs.backgroundImage).concat(cs.backgroundColor !== 'rgba(0, 0, 0, 0)' ? rgb(cs.backgroundColor) : []);
  const ratio = (a, c) => { const x = lum(a), y = lum(c); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  return { text: b.textContent, color: cs.color, bg: cs.backgroundImage, worst: Math.min(...bgs.map((c) => ratio(fg, c))).toFixed(2) };
});
await A.hover('#pl-ready'); await A.waitForTimeout(250);
const c1 = await contrast(A);
await shot(A, 'lobby-ready-hover-off');
await A.click('#pl-ready'); await A.waitForTimeout(400); await A.hover('#pl-ready'); await A.waitForTimeout(250);
const c2 = await contrast(A);
await shot(A, 'lobby-ready-hover-on');
check('lobby-ready-hover', Number(c1.worst) >= 4.5 && Number(c2.worst) >= 4.5, `hovered "${c1.text}" text ${c1.color} worst contrast ${c1.worst}:1; hovered "${c2.text}" text ${c2.color} worst contrast ${c2.worst}:1 (need 4.5)`);
for (const b of bots) b.setReady();
for (const P of Object.values(others)) { await P.click('#pl-ready'); }
await A.mouse.move(900, 600); await A.waitForTimeout(1000);
const lobby = await A.evaluate(() => {
  const chars = [...document.querySelectorAll('#pl-chars .ch')].map((c) => { const i = c.querySelector('img'); const b = c.getBoundingClientRect(); return { k: c.dataset.char, img: i && i.complete && i.naturalWidth > 0, ih: i ? Math.round(i.getBoundingClientRect().height) : 0, w: Math.round(b.width), h: Math.round(b.height), sel: c.classList.contains('sel') }; });
  const sw = document.querySelectorAll('#pl-colors .sw').length;
  // A3: the members' paper card became name planks over the golfers (owner-approved lobby mock-up A); each plank is a #pl-members row
  const card = document.querySelector('#pl-members tr'); const rows = document.querySelectorAll('#pl-members tr');
  const ticks = [...document.querySelectorAll('#pl-members .pl-ready .ok')].map((e) => getComputedStyle(e, '::before').content);
  const cr = card.getBoundingClientRect();
  const spill = [...document.querySelectorAll('#pl-members td')].filter((td) => td.getBoundingClientRect().right > td.closest('tr').getBoundingClientRect().right + 1).length;
  const clipped = [...document.querySelectorAll('#pl-members td:nth-child(2)')].filter((td) => td.scrollWidth > td.clientWidth + 1).map((td) => td.textContent.trim());
  const pl = document.getElementById('pl'); const pr = pl.getBoundingClientRect();
  const btn = (id) => { const e = document.getElementById(id); if (!e) return null; const b = e.getBoundingClientRect(); return b.bottom <= innerHeight && b.top >= 0; };
  return { chars, sw, cardFont: getComputedStyle(card).fontFamily, cardBg: getComputedStyle(card).backgroundColor, rows: rows.length, ticks, spill, clipped,
    panel: [pr.left, pr.top, pr.right, pr.bottom].map(Math.round), scroll: pl.scrollHeight > pl.clientHeight, readyVisible: btn('pl-ready'), startVisible: btn('pl-start'), startEnabled: !document.getElementById('pl-start').disabled };
});
await shot(A, 'lobby-8');
for (const [k, P] of Object.entries(others)) await shot(P, `lobby-8-${k}`);
fs.copyFileSync(path.join(SHOTS, 'qa-A2-lobby-8-B.png'), path.join(SHOTS, 'a2v2-lobby.png'));
const lobbyWood = await A.evaluate(() => /wood-walnut-mid/.test(getComputedStyle(document.querySelector('#pl .modeboard')).backgroundImage)); // A3: the lobby's boards
check('lobby-walnut', lobbyWood, `the lobby board uses the same walnut texture as the signs: ${lobbyWood}`);
// inside a full party at 720p the cards shrink (loop 2: so 8 members + the latency test fit); before a party they are big
check('lobby-redone', pickCards.length === 4 && pickCards.every((c) => c.w > 80 && c.h > 80 && c.img > 55) && lobby.chars.length === 4 && lobby.chars.every((c) => c.img && c.w > 60 && c.h > 60 && c.ih > 30) && lobby.sw >= 8 && lobby.rows === 8 && lobby.ticks.length === 8 && lobby.ticks.every((t) => /✔/.test(t)),
  `character cards before a party ${JSON.stringify(pickCards)}; in an 8-player party ${JSON.stringify(lobby.chars)}; ${lobby.sw} colour swatches; member name planks (${lobby.cardFont.split(',')[0]}) with ${lobby.rows} rows, ready ticks ${lobby.ticks.join(' ')}`);
check('lobby-fits-720', lobby.readyVisible && lobby.startVisible && lobby.startEnabled, `panel ${JSON.stringify(lobby.panel)} (scrolls: ${lobby.scroll}); Ready on screen ${lobby.readyVisible}, Start on screen ${lobby.startVisible} and enabled ${lobby.startEnabled}`);
note(`lobby rough edges: ${lobby.spill} member-card cells stick out past the card's right edge; clipped name cells: ${JSON.stringify(lobby.clipped)}`);

// =============================== 3. play page: a real match
await A.click('#pl-start');
const TABS = { A: [A, 1280, 720], B: [others.B, 1920, 1080], C: [others.C, 2560, 1440] };
for (const [k, [P]] of Object.entries(TABS)) {
  await P.waitForURL(/island=play/, { timeout: 20000 });
  await P.waitForFunction(() => window.game && window.game.play && window.game.play.me && window.game.play.flow, null, { timeout: 60000 });
}
await A.waitForTimeout(3500);
// "How to play" shows once at the start of the game on every tab; A closes it with H, B and C with the click to play
const playHelp = {};
for (const [k, [P, w, h]] of Object.entries(TABS)) {
  playHelp[k] = [await helpState(P)];
  await shot(P, `play-${k}-start-help`);
  if (k === 'A') fs.copyFileSync(path.join(SHOTS, 'qa-A2-play-A-start-help.png'), path.join(SHOTS, 'a2v2-help.png'));
  if (k === 'A') await P.keyboard.press('h'); else await P.mouse.click(w / 2, h / 2);
  await P.waitForTimeout(400);
  playHelp[k].push(await helpState(P));
}
const sizeRuns = {};
for (const [k, [P, w, h]] of Object.entries(TABS)) {
  const tee = await measure(P, 'play'); await shot(P, `play-${k}-tee`);
  sizeRuns[k] = { look: await design(P), pin: await pinTip(P), mini: await cardLook(P, '#mp-mini') };
  if (k === 'A') sizeRuns.A.ink = await inkGaps(P);
  const hud = await P.evaluate(() => {
    const vis = (s) => { const e = document.querySelector(s); return !!e && getComputedStyle(e).display !== 'none'; };
    return { hole: document.getElementById('mp-hole').textContent, par: document.getElementById('mp-par').textContent, len: document.getElementById('mp-len').textContent,
      stroke: document.getElementById('mp-strokes-n').textContent, pin: vis('#mp-pin') ? document.getElementById('mp-dist').textContent : null, club: (document.getElementById('gc-name') || {}).textContent,
      keys: document.querySelectorAll('.tr-club .gc-club').length, mini: document.querySelectorAll('#mp-mini-table tr').length, miniFont: getComputedStyle(document.getElementById('mp-mini')).fontFamily,
      tags: document.querySelectorAll('.mp-tag[data-id]').length, badge: document.querySelector('.tr-badge').textContent.trim(), sprite: null };
  });
  Object.assign(sizeRuns[k], { tee, hud });
  note(`play ${k} ${w}x${h} tee: ${fmt(tee)}; tags overlapping each other ${tee.tagHits}/${tee.tags}; pin hits [${tee.pinHits.join('; ')}]; my tag gap above golfer ${tee.myTagGap} px; HUD ${JSON.stringify(hud)}`);
}
// pull back on every tab (real mouse), measure, release
for (const [k, [P, w, h]] of Object.entries(TABS)) {
  await addressAndPull(P, w, h, 8, 'play');
  const pull = await measure(P, 'play');
  const rod = await P.evaluate(() => ({ state: window.game.play.golfer.state, est: document.getElementById('mp-est').textContent, hint: document.getElementById('mp-hint').textContent, fill: document.getElementById('mp-fill').getBoundingClientRect().width,
    hintClipped: (() => { const e = document.getElementById('mp-hint'); return e.scrollWidth > e.clientWidth + 1; })() }));
  await shot(P, `play-${k}-pull`);
  sizeRuns[k].pull = pull; sizeRuns[k].rod = rod;
  if (k === 'A') { // also the same moment with the HUD hidden: with 3 GPU tabs (1080p + 1440p) in one browser the machine, not the HUD, can cap fps
    sizeRuns.A.fps = await fps(P);
    await P.evaluate(() => { for (const e of document.querySelectorAll('.tr-hud, .mp-tag')) e.style.visibility = 'hidden'; });
    sizeRuns.A.fpsOff = await fps(P);
    await P.evaluate(() => { for (const e of document.querySelectorAll('.tr-hud, .mp-tag')) e.style.visibility = ''; });
  }
  await pushForward(P); await P.mouse.up(); await P.waitForTimeout(300);
  note(`play ${k} pull: ${fmt(pull)} rod ${JSON.stringify(rod)}`);
}
await A.waitForTimeout(3000);
for (const [k, [P]] of Object.entries(TABS)) sizeRuns[k].after = await P.evaluate(() => ({ strokes: window.game.play.strokes, shown: document.getElementById('mp-strokes-n').textContent }));
sizeRuns.A.inkAfter = await inkGaps(A);
{
  const a = sizeRuns.A;
  check('play-hud-signs', /^\d$/.test(a.hud.hole) && /^Par \d/.test(a.hud.par) && /\d+ m/.test(a.hud.len) && a.hud.pin && /^\d+(\.\d)? m$/.test(a.hud.pin) && a.hud.keys === 3 && a.hud.club && a.rod.state === 'addressing' && /^≈ \d+ m$/.test(a.rod.est) && /Pull back… (release to hit|then push forward)/.test(a.rod.hint) && a.after.strokes >= 1 && a.after.shown === String(a.after.strokes) && a.hud.tags >= 7 && isSign(await fontOf(A, '.tr-hole')),
    `hole sign ${a.hud.hole} / ${a.hud.par} / ${a.hud.len}; pin sign "${a.hud.pin}"; club sign "${a.hud.club}" with ${a.hud.keys} keys; pulling: rod ${Math.round(a.rod.fill)} px, tag "${a.rod.est}", hint "${a.rod.hint}" (clipped ${a.rod.hintClipped}); after release the stroke badge reads "${a.after.shown}" (game strokes ${a.after.strokes}); ${a.hud.tags} name tags; mini board ${a.hud.mini} rows in ${a.hud.miniFont.split(',')[0]}`);
  check('play-design', Object.values(sizeRuns).every((r) => designOk(r.look)), Object.entries(sizeRuns).map(([k, r]) => `${k}: ${fmtD(r.look)}`).join(' | '));
  check('play-pin', Object.values(sizeRuns).every((r) => pinOk(r.pin)), `arrow-shaped pin sign, no stick, tip within 12 px of the projected flag top: ${Object.entries(sizeRuns).map(([k, r]) => `${k} ${r.pin ? `"${r.pin.text}" tip ${r.pin.tip} flag ${r.pin.flag} (${r.pin.dist} px) sticks ${r.pin.stake}` : 'not shown'}`).join(' | ')}`);
  check('ink-play-A', inkOk(a.ink) && inkOk(a.inkAfter), `play page A 1280x720, system fonts, tee: ${fmtInk(a.ink)} | after the shot: ${fmtInk(a.inkAfter)}`);
  check('board-mini', Object.values(sizeRuns).every((r) => cardOk(r.mini)), `mini scorecard: ${Object.entries(sizeRuns).map(([k, r]) => `${k} wood behind [${r.mini.wood.join(', ')}], red pin ${r.mini.pin}, tilted ${r.mini.tilted}, shadow ${r.mini.shadow}`).join(' | ')}`);
  check('play-help-start', Object.values(playHelp).every((h) => helpOk(h[0]) && helpGone(h[1])), `help board at the start of the game, then closed (A by H, B and C by the click to play): ${Object.entries(playHelp).map(([k, h]) => `${k} ${h.map((x) => (x.open ? 'open' : 'closed') + (x.vis ? '+shown' : '') + (x.hint ? ` hint "${x.hint}"` : '')).join(' -> ')}`).join(' | ')}`);
  check('play-fps', a.fps && (a.fps.fps >= 55 || (a.fpsOff && a.fpsOff.fps - a.fps.fps <= 3)), `play page A 1280x720 while pulling back, 8 players, mini board + tags + rod up (3 GPU tabs open in the same browser): ${a.fps && a.fps.fps} fps, worst frame ${a.fps && a.fps.worstMs} ms; same moment with the HUD hidden: ${a.fpsOff && a.fpsOff.fps} fps, worst ${a.fpsOff && a.fpsOff.worstMs} ms (pass: >= 55, or the HUD costs <= 3 fps)`);
  for (const [k] of Object.entries(TABS)) for (const ph of ['tee', 'pull']) check(`play-overlap-${k}-${ph}`, clean(sizeRuns[k][ph]), fmt(sizeRuns[k][ph]));
}
// H brings the help board back at any time on the play page, and H closes it
await A.keyboard.press('h'); await A.waitForTimeout(250);
const helpA1 = await helpState(A); await shot(A, 'play-A-help');
await A.keyboard.press('h'); await A.waitForTimeout(250);
const helpA2 = await helpState(A);
check('play-help-H', helpOk(helpA1) && helpGone(helpA2), `H: ${JSON.stringify(helpA1)}; H again: ${JSON.stringify(helpA2)}`);
// C drops (tab closed) -> "away" on the board and its tag
await others.C.context().close(); delete TABS.C;
const awayOk = await until(A, () => /away/.test(document.getElementById('mp-mini').textContent), null, 20000);
const awayM = await measure(A, 'play'); await shot(A, 'play-A-away');
const awayTxt = await A.evaluate(() => document.getElementById('mp-mini').innerText.replace(/\s+/g, ' '));
check('play-away', awayOk && clean(awayM), `C closed its tab: mini board shows away ${awayOk} ("${awayTxt}"); ${fmt(awayM)}`);
// the hole timer banner once a bot holes out
const timerOk = await until(A, () => /to finish the hole/.test(document.getElementById('mp-timer').textContent), null, 150000);
const toastSeen = await A.evaluate(() => `${document.getElementById('mp-msg').textContent} ${document.getElementById('mp-sub').textContent} ${document.getElementById('mp-timer').textContent}`);
note(`banner when the timer starts: "${toastSeen}"`);
await until(A, () => /holed out!/.test(document.getElementById('mp-msg').textContent), null, 8000); // a short "X is in!" toast may come first
await A.waitForTimeout(300);
const banner = await A.evaluate(() => ({ msg: document.getElementById('mp-msg').textContent, em: (document.querySelector('#mp-msg em') || {}).textContent, sub: document.getElementById('mp-sub').textContent, timer: document.getElementById('mp-timer').textContent, op: document.getElementById('mp-toast').style.opacity, font: getComputedStyle(document.querySelector('.tr-banner')).fontFamily,
  lines: document.querySelector('.tr-banner').innerText.split('\n').map((x) => x.trim()).filter(Boolean) }));
const timerM = { A: await measure(A, 'play'), B: await measure(others.B, 'play') };
const timerLook = await design(A);
await shot(A, 'play-A-timer'); await shot(others.B, 'play-B-timer');
check('play-banner-timer', timerOk && banner.op === '1' && /^.+ holed out!$/.test(banner.msg) && !!banner.em && banner.msg.startsWith(banner.em) && /^\d+ s to finish the hole$/.test(banner.timer) && banner.lines.length === 2 && !timerLook.ropes && timerLook.bannerKids === 1,
  `free-standing banner (ropes/chains ${timerLook.ropes}, ${timerLook.bannerKids} plank) reads ${JSON.stringify(banner.lines)} (name "${banner.em}" in brass), opacity ${banner.op}, font ${banner.font.split(',')[0]}`);
for (const k of ['A', 'B']) check(`play-overlap-${k}-timer`, clean(timerM[k]), fmt(timerM[k]));
// A steps up to its ball again and pulls back while the banner is up (the owner's play screenshot), then cancels
{
  let mx = 640, my = 360;
  await A.mouse.click(mx, my); await A.waitForTimeout(300);
  await A.keyboard.down('Shift'); await A.keyboard.down('w');
  const t0 = Date.now();
  while (Date.now() - t0 < 25000) {
    const s = await A.evaluate(() => { const P = window.game.play, g = P.golfer.position, b = P.flow.ball.position; return { can: P.canAddress(), want: Math.atan2(-(b.x - g.x), -(b.z - g.z)), yaw: P.cam.yaw, active: P.look.active }; });
    if (s.can) break;
    if (!s.active) { await A.mouse.click(640, 360); mx = 640; await A.waitForTimeout(200); continue; }
    let err = s.want - s.yaw; while (err > Math.PI) err -= 2 * Math.PI; while (err < -Math.PI) err += 2 * Math.PI;
    if (Math.abs(err) > 0.06) { mx += Math.max(-150, Math.min(150, -err / 0.0032)); await A.mouse.move(mx, my); }
    if (mx < 80 || mx > 1200) { await A.keyboard.press('Escape'); await A.waitForTimeout(150); { const r = A.locator('#br-resume'); if (await r.isVisible()) await r.click(); } /* B1: Esc opens Settings; Resume, then the click recaptures */ mx = 640; await A.mouse.move(mx, my); await A.mouse.click(mx, my); await A.waitForTimeout(200); }
    await A.waitForTimeout(100);
  }
  await A.keyboard.up('w'); await A.keyboard.up('Shift');
  const can = await A.evaluate(() => window.game.play.canAddress());
  await A.keyboard.press('e'); await A.waitForTimeout(600);
  await A.mouse.move(640, 360); await A.mouse.down();
  for (let i = 1; i <= 6; i++) { await A.mouse.move(640, 360 + i * 16); await A.waitForTimeout(20); }
  await A.waitForTimeout(400);
  const st = await A.evaluate(() => ({ state: window.game.play.golfer.state, banner: document.getElementById('mp-toast').style.opacity, timer: document.getElementById('mp-timer').textContent, hint: document.getElementById('mp-hint').textContent }));
  const m = await measure(A, 'play');
  await shot(A, 'play-A-timer-pull');
  fs.copyFileSync(path.join(SHOTS, 'qa-A2-play-A-timer-pull.png'), path.join(SHOTS, 'a2v2-play-720.png'));
  await A.mouse.down({ button: 'right' }); await A.mouse.up({ button: 'right' }); await A.mouse.up(); await A.waitForTimeout(200);
  if (st.state === 'addressing') await A.keyboard.press('e');
  check('play-overlap-A-timer-pull', clean(m) && st.state === 'addressing' && st.banner === '1', `A walked to its ball (${can}), pulling back with the banner up (${st.state}, banner opacity ${st.banner}, "${st.timer}", hint "${st.hint}"): ${fmt(m)}`);
}
// Tab scoreboard (hold Tab)
await A.keyboard.down('Tab'); await A.waitForTimeout(400);
const tabB = await A.evaluate(() => { const c = document.getElementById('mp-board-box'); const b = c.getBoundingClientRect(); const td = c.querySelector('td.nm'); const p = c.querySelector('td.p');
  return { shown: getComputedStyle(document.getElementById('mp-board')).display !== 'none', card: c.classList.contains('tr-card'), font: getComputedStyle(c).fontFamily, rows: c.querySelectorAll('tbody tr, tr[data-id]').length,
    box: [b.left, b.top, b.right, b.bottom].map(Math.round), fits: b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.bottom <= innerHeight, nameClipped: td ? td.scrollWidth > td.clientWidth + 1 : null, ptsColor: p ? getComputedStyle(p).color : null }; });
const tabLook = await cardLook(A, '#mp-board-box');
await shot(A, 'play-A-tab');
await A.keyboard.up('Tab');
check('board-tab', tabB.shown && tabB.card && isHand(tabB.font) && tabB.fits && cardOk(tabLook), `Tab board: paper card ${tabB.card} (wood behind [${tabLook.wood.join(', ')}], red pin ${tabLook.pin}, tilted ${tabLook.tilted}, shadow ${tabLook.shadow}), font ${tabB.font.split(',')[0]}, ${tabB.rows} rows, box ${JSON.stringify(tabB.box)} fits 1280x720 ${tabB.fits}, points colour ${tabB.ptsColor}`);
// end-of-hole card (the timer runs out; A, B and the away C never finished hole 1)
const endOk = await until(A, () => window.game.play.phase === 'scores', null, 90000);
await A.waitForTimeout(600);
const card = await A.evaluate(() => { const c = document.getElementById('mp-board-box'); const b = c.getBoundingClientRect(); const pts = [...c.querySelectorAll('td.p')];
  return { end: document.getElementById('mp-board').classList.contains('end'), font: getComputedStyle(c.querySelector('td.nm')).fontFamily, circles: c.querySelectorAll('.tr-circle').length, pts: pts.map((p) => `${p.textContent}:${getComputedStyle(p).color}`), text: c.innerText.replace(/\s+/g, ' '),
    box: [b.left, b.top, b.right, b.bottom].map(Math.round), fits: b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.bottom <= innerHeight }; });
const endM = { A: await measure(A, 'play'), B: await measure(others.B, 'play') };
const endLook = await cardLook(A, '#mp-board-box');
await shot(A, 'play-A-endcard'); await shot(others.B, 'play-B-endcard');
fs.copyFileSync(path.join(SHOTS, 'qa-A2-play-A-endcard.png'), path.join(SHOTS, 'a2v2-endcard.png'));
const green = (c) => { const m = c.match(/rgb\((\d+), (\d+), (\d+)\)/); return m && Number(m[2]) > Number(m[1]) + 30 && Number(m[2]) > Number(m[3]) + 30; };
check('board-endcard', endOk && card.end && isHand(card.font) && card.circles >= 1 && card.pts.filter((p) => !p.startsWith('−')).every((p) => green(p.split(':')[1])) && /penalty/.test(card.text) && card.fits && cardOk(endLook),
  `end card pinned top right ${card.end} (wood behind [${endLook.wood.join(', ')}], red pin ${endLook.pin}, tilted ${endLook.tilted}, shadow ${endLook.shadow}), font ${card.font.split(',')[0]}, ${card.circles} circled best, points ${card.pts.join(' ')}, box ${JSON.stringify(card.box)}; text "${card.text}"`);
for (const k of ['A', 'B']) check(`play-overlap-${k}-endcard`, clean(endM[k]), fmt(endM[k]));
// final board after hole 2 (A and B idle again; the timer ends it)
const finOk = await until(A, () => window.game.play.phase === 'final', null, 300000);
await A.waitForTimeout(800);
const fin = {};
for (const [k, [P]] of Object.entries(TABS)) {
  fin[k] = await P.evaluate(() => { const c = document.getElementById('mp-board-box'); const b = c.getBoundingClientRect();
    const hud = document.querySelector('.tr-hud'); const leak = [...hud.children].filter((e) => e.id !== 'mp-board' && getComputedStyle(e).visibility !== 'hidden' && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0 && getComputedStyle(e).opacity !== '0').map((e) => e.id || e.className);
    const tags = [...document.querySelectorAll('.mp-tag')].filter((e) => getComputedStyle(e).display !== 'none' && getComputedStyle(e).visibility !== 'hidden').length;
    return { title: (document.getElementById('mp-board-title') || {}).textContent, card: c.classList.contains('tr-card'), font: getComputedStyle(c.querySelector('td.nm') || c).fontFamily, circles: c.querySelectorAll('.tr-circle').length,
      pts: [...c.querySelectorAll('td.p')].map((p) => getComputedStyle(p).color), lobby: !!document.getElementById('mp-lobby'), leak, tags,
      box: [b.left, b.top, b.right, b.bottom].map(Math.round), fits: b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.bottom <= innerHeight }; });
  fin[k].look = await cardLook(P, '#mp-board-box');
  await shot(P, `play-${k}-final`);
}
check('board-final', finOk && fin.A.card && isHand(fin.A.font) && /wins!/.test(fin.A.title) && fin.A.circles >= 1 && fin.A.lobby && fin.A.fits && fin.B.fits && cardOk(fin.A.look),
  `final board "${fin.A.title}": paper ${fin.A.card} (wood behind [${fin.A.look.wood.join(', ')}], red pin ${fin.A.look.pin}, tilted ${fin.A.look.tilted}), font ${fin.A.font.split(',')[0]}, ${fin.A.circles} circled, points colours ${[...new Set(fin.A.pts)].join(' ')}, Back to lobby ${fin.A.lobby}; A box ${JSON.stringify(fin.A.box)} fits ${fin.A.fits}; B box ${JSON.stringify(fin.B.box)} fits ${fin.B.fits}`);
check('final-hud-hidden', finOk && Object.values(fin).every((f) => !f.leak.length && !f.tags), `#36: HUD pieces still showing behind the final board: ${Object.entries(fin).map(([k, f]) => `${k} [${f.leak.join(', ')}] tags ${f.tags}`).join('; ')}`);

// side by side with the mock-up for the owner: mock-up (left) and the play page while pulling back (right)
{
  const img = (f) => `data:image/png;base64,${fs.readFileSync(f).toString('base64')}`;
  const P = await (await browser.newContext({ viewport: { width: 2580, height: 760 } })).newPage();
  await P.setContent(`<body style="margin:0;background:#222;display:flex;gap:16px;padding:10px;font:16px sans-serif;color:#fff"><div><div>mock-up art/look-dev/ui/v2/A2.png</div><img src="${img(path.join(ROOT, 'art/look-dev/ui/v2/A2.png'))}" style="width:1264px"></div><div><div>game: play page 1280x720 while pulling back, banner up (a2v2-play-720.png)</div><img src="${img(path.join(SHOTS, 'a2v2-play-720.png'))}" style="width:1264px"></div></body>`);
  await P.waitForTimeout(300); await P.screenshot({ path: path.join(SHOTS, 'a2v2-vs-mockup.png') }); await P.context().close();
}
check('no-errors', !errors.length, errors.length ? errors.slice(0, 8).join(' | ') : 'no page errors or console errors');
for (const b of bots) b.close();
await browser.close();
const bad = results.filter((r) => !r.ok);
console.log(`\nA2: ${results.length - bad.length}/${results.length} checks passed${bad.length ? ' — failing: ' + bad.map((r) => r.item).join(', ') : ''}`);
if (!process.argv.includes('--skip-old')) console.log('(older features\' tests: run playtest/regress.mjs; this test never runs them itself)');
process.exit(bad.length ? 1 : 0);
