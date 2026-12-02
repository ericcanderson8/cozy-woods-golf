// Dev playtest for B1 (not QA's test): Esc menu + bug report clipboard on the golfer island, the lobby and the play
// page (lobby -> 2 tabs), then the inbox. Real mouse and keyboard. Screenshots: playtest/shots/dev-b1-*.png
// Usage: node features/B1-bug-reports/dev-play.mjs [port] [--big]
import path from 'node:path';
const ROOT = path.resolve(new URL('../..', import.meta.url).pathname);
const { chromium } = await import(path.join(ROOT, 'playtest/node_modules/playwright/index.mjs'));
const port = process.argv.find((a) => /^\d+$/.test(a)) || 8801;
const big = process.argv.includes('--big');
const VW = big ? 2560 : 1280, VH = big ? 1440 : 720, T = big ? 'big-' : '';
const out = path.join(ROOT, 'playtest/shots/');
const args = process.env.GOLF_SWIFT ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'];
const browser = await chromium.launch({ args });
const logs = [];
const fails = [];
const ok = (name, cond, info = '') => { console.log(`${cond ? 'PASS' : 'FAIL'} ${name} ${info}`); if (!cond) fails.push(name); };
async function tab(name, url) {
  const ctx = await browser.newContext({ viewport: { width: VW, height: VH } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => logs.push(`${name} [pageerror] ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') logs.push(`${name} [error] ${m.text()}`); });
  await page.goto(`http://localhost:${port}/${url}`);
  await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 60000 });
  return page;
}
const shot = (p, n) => p.screenshot({ path: `${out}dev-b1-${T}${n}.png` });
const offscreen = (p) => p.evaluate(() => {
  const bad = [];
  for (const e of document.querySelectorAll('#br-menu.on, #br-note.on, .br-clip.on .br-sheet, .br-clip.on .btns, .br-clip.on .br-pol, #br-filed.on')) {
    const b = e.getBoundingClientRect(); if (b.left < -1 || b.top < -1 || b.right > innerWidth + 1 || b.bottom > innerHeight + 1) bad.push(`${e.id || e.className} ${Math.round(b.left)},${Math.round(b.top)},${Math.round(b.right)},${Math.round(b.bottom)}`);
  }
  return bad;
});

// ---- golfer island
{
  const G = await tab('G', '?island=golfer&hole=2');
  await G.waitForTimeout(1500);
  await G.mouse.click(VW / 2, VH / 2); await G.waitForTimeout(500);
  // walk a little, then Esc
  await G.keyboard.down('w'); await G.waitForTimeout(500); await G.keyboard.up('w');
  await G.keyboard.press('Escape'); await G.waitForTimeout(400);
  let m = await G.evaluate(() => window.game.menu.state);
  ok('golfer: Esc opens the menu', m === 'menu', m);
  ok('golfer: picture taken', await G.evaluate(() => (window.game.menu.shot || '').startsWith('data:image/jpeg')));
  ok('golfer: menu fits', (await offscreen(G)).length === 0, JSON.stringify(await offscreen(G)));
  await shot(G, '01-golfer-menu');
  // game keys do nothing while the menu is open
  const p0 = await G.evaluate(() => ({ ...window.game.golfer.pos }));
  const c0 = await G.evaluate(() => window.game.golfer.club);
  await G.keyboard.down('w'); await G.waitForTimeout(600); await G.keyboard.up('w');
  await G.keyboard.press('3');
  const p1 = await G.evaluate(() => ({ ...window.game.golfer.pos }));
  ok('golfer: W does nothing with the menu open', Math.hypot(p1.x - p0.x, p1.z - p0.z) < 0.05, JSON.stringify([p0, p1]));
  ok('golfer: 3 does not switch club', (await G.evaluate(() => window.game.golfer.club)) === c0);
  // Report a bug
  await G.click('#br-report'); await G.waitForTimeout(300);
  ok('golfer: note open', (await G.evaluate(() => window.game.menu.state)) === 'note');
  await G.keyboard.type('Walked wasd into a hill and 123 hEv the ball went sideways', { delay: 10 });
  await G.click('.br-checks label:nth-child(1)'); await G.click('.br-checks label:nth-child(3)');
  const p2 = await G.evaluate(() => ({ ...window.game.golfer.pos }));
  ok('golfer: typing never moves the golfer', Math.hypot(p2.x - p0.x, p2.z - p0.z) < 0.05, JSON.stringify(p2));
  ok('golfer: typing never changes the club', (await G.evaluate(() => window.game.golfer.club)) === c0);
  ok('golfer: H did not open the help board', !(await G.evaluate(() => document.getElementById('app-hud') ? false : document.querySelector('.tr-hud').classList.contains('tr-helpon'))));
  ok('golfer: clipboard fits', (await offscreen(G)).length === 0, JSON.stringify(await offscreen(G)));
  await shot(G, '02-golfer-note');
  // failure path: block the route
  await G.route('**/api/bug-report', (r) => r.abort());
  await G.keyboard.press('Control+Enter'); await G.waitForTimeout(600);
  ok('golfer: failure shows the pink slip', await G.evaluate(() => document.getElementById('br-err').classList.contains('on')));
  ok('golfer: Send becomes Try again', (await G.textContent('#br-send')).startsWith('Try again'));
  ok('golfer: draft kept', (await G.evaluate(() => localStorage.getItem('golf.bugDraft') || '')).includes('sideways'));
  await shot(G, '03-golfer-error');
  await G.unroute('**/api/bug-report');
  await G.click('#br-send'); await G.waitForTimeout(800);
  const n = await G.evaluate(() => window.game.menu.lastN);
  ok('golfer: sent, back on the menu with FILED', n > 0 && (await G.evaluate(() => window.game.menu.state)) === 'menu' && await G.isVisible('#br-filed'), `#${n}`);
  ok('golfer: draft cleared', !(await G.evaluate(() => localStorage.getItem('golf.bugDraft'))));
  await shot(G, '04-golfer-filed');
  await G.waitForTimeout(3800);
  ok('golfer: FILED fades', !(await G.isVisible('#br-filed')));
  // Resume and recapture
  await G.keyboard.press('Escape'); await G.waitForTimeout(300);
  ok('golfer: Esc closes', (await G.evaluate(() => window.game.menu.state)) === 'closed');
  await shot(G, '05-golfer-closed');
  await G.mouse.click(VW / 2, VH / 2); await G.waitForTimeout(500);
  const p3 = await G.evaluate(() => ({ ...window.game.golfer.pos }));
  await G.keyboard.down('w'); await G.waitForTimeout(600); await G.keyboard.up('w');
  const p4 = await G.evaluate(() => ({ ...window.game.golfer.pos }));
  ok('golfer: walking works again after closing', Math.hypot(p4.x - p3.x, p4.z - p3.z) > 0.5);
  // help board line
  ok('golfer: help line', await G.evaluate(() => document.querySelector('.tr-help').textContent.includes('settings & report a bug') && !document.querySelector('.tr-help').textContent.includes('frees it')));
  await G.context().close();
}

// ---- lobby
{
  const L = await tab('L', '?island=party');
  await L.waitForTimeout(800);
  await L.keyboard.press('Escape'); await L.waitForTimeout(400);
  ok('lobby: Esc opens the menu', (await L.evaluate(() => window.game.menu.state)) === 'menu');
  ok('lobby: Close, no Back to the lobby', (await L.textContent('#br-resume')).startsWith('Close') && !(await L.$('#br-leave')));
  await shot(L, '06-lobby-menu');
  await L.click('#br-report'); await L.waitForTimeout(300);
  await L.keyboard.type('Ready button did nothing the first time', { delay: 5 });
  await shot(L, '07-lobby-note');
  await L.click('#br-send'); await L.waitForTimeout(800);
  ok('lobby: sent', (await L.evaluate(() => window.game.menu.lastN)) > 0);
  await L.click('#br-resume'); await L.waitForTimeout(200);
  ok('lobby: Close closes', (await L.evaluate(() => window.game.menu.state)) === 'closed');
  await L.context().close();
}

// ---- play page: 2 tabs through the lobby
{
  const A = await tab('A', '?island=party');
  await A.fill('#pl-pname', 'Bug Hunt'); await A.click('#pl-create');
  await A.waitForFunction(() => window.game.party.state.party);
  const B = await tab('B', '?island=party');
  await B.waitForFunction(() => window.game.party.state.parties.length, null, { timeout: 20000 });
  const pid = await A.evaluate(() => window.game.party.state.partyId);
  await B.evaluate((id) => window.game.party.net.joinParty(id), pid);
  await B.waitForTimeout(600);
  await B.evaluate(() => window.game.party.net.ready(true));
  await A.waitForTimeout(600);
  await A.click('#pl-start');
  await A.waitForURL(/island=play/, { timeout: 15000 });
  await A.waitForFunction(() => window.game && window.game.play && window.game.play.me && window.game.play.flow, null, { timeout: 60000 });
  await B.waitForURL(/island=play/, { timeout: 15000 });
  await B.waitForFunction(() => window.game && window.game.play && window.game.play.me && window.game.play.flow, null, { timeout: 60000 });
  await A.waitForTimeout(2500);
  await A.mouse.click(VW / 2, VH / 2); await A.waitForTimeout(400);
  await B.mouse.click(VW / 2, VH / 2); await B.waitForTimeout(400);
  // address, then Esc: aim cancelled + menu
  const near = await A.evaluate(() => window.game.play.canAddress());
  if (near) { await A.keyboard.press('e'); await A.waitForTimeout(400); }
  const st0 = await A.evaluate(() => window.game.play.golfer.state);
  await A.keyboard.press('Escape'); await A.waitForTimeout(400);
  const st1 = await A.evaluate(() => window.game.play.golfer.state);
  ok('play: Esc opens the menu', (await A.evaluate(() => window.game.menu.state)) === 'menu');
  ok('play: Esc cancelled the aim', st1 !== 'addressing', `${st0} -> ${st1}`);
  ok('play: menu fits', (await offscreen(A)).length === 0);
  await shot(A, '08-play-menu');
  // B keeps playing while A types
  const bg0 = await B.evaluate(() => ({ ...window.game.play.golfer.position }));
  await A.click('#br-report'); await A.waitForTimeout(300);
  await B.keyboard.down('w');
  await A.keyboard.type('Ball went through the wall on hole one, wasd e 123', { delay: 10 });
  await B.keyboard.up('w');
  const bg1 = await B.evaluate(() => ({ ...window.game.play.golfer.position }));
  ok('play: the other player keeps playing', Math.hypot(bg1.x - bg0.x, bg1.z - bg0.z) > 0.5);
  const ag = await A.evaluate(() => window.game.play.golfers()[window.game.play.me]);
  await shot(A, '09-play-note');
  await A.keyboard.press('Meta+Enter'); await A.keyboard.press('Control+Enter'); await A.waitForTimeout(900);
  const n = await A.evaluate(() => window.game.menu.lastN);
  ok('play: sent', n > 0, `#${n} golfer ${JSON.stringify(ag)}`);
  await shot(A, '10-play-filed');
  // back to the lobby asks first
  await A.click('#br-leave'); await A.waitForTimeout(200);
  ok('play: asks Leave this game?', await A.isVisible('#br-confirm'));
  await shot(A, '11-play-confirm');
  await A.click('#br-leave-no'); await A.waitForTimeout(100);
  ok('play: Stay keeps the game', /island=play/.test(A.url()));
  await A.click('#br-leave'); await A.click('#br-leave-yes');
  await A.waitForURL(/island=party/, { timeout: 10000 });
  ok('play: Leave goes to the lobby', /island=party/.test(A.url()));
  await A.context().close(); await B.context().close();
}

// ---- inbox
{
  const I = await tab('I', '?island=reports');
  await I.waitForTimeout(1200);
  const k = await I.evaluate(() => window.game.reports.S.reports.length);
  ok('inbox: lists reports', k >= 3, `${k}`);
  await shot(I, '12-inbox');
  await I.click('.ic:nth-child(2)'); await I.waitForTimeout(200);
  await I.click('.ic:nth-child(1) .done'); await I.waitForTimeout(500);
  ok('inbox: done tick saved', await I.evaluate(() => window.game.reports.S.reports[0].done === true));
  await shot(I, '13-inbox-done');
  await I.context().close();
}
console.log(logs.length ? logs.join('\n') : 'no page errors');
console.log(fails.length ? `FAILED: ${fails.join(', ')}` : 'ALL PASS');
await browser.close();
