// dev probe: 8 players in one party at 720p; is the latency test inside the visible panel (lag on and off)?
import path from 'node:path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const { chromium } = await import(path.join(ROOT, 'playtest/node_modules/playwright/index.mjs'));
const port = process.argv[2] || 8601;
const b = await chromium.launch({ args: ['--use-angle=metal', '--ignore-gpu-blocklist', '--enable-gpu'] });
const tabs = [];
async function open() { const p = await (await b.newContext({ viewport: { width: 1280, height: 720 } })).newPage(); await p.goto(`http://localhost:${port}/?island=party`); await p.waitForFunction(() => window.game?.party?.state.connected && window.game.party.state.id); tabs.push(p); return p; }
async function click(p, sel) { const e = await p.waitForSelector(sel, { state: 'visible' }); const bb = await e.boundingBox(); await p.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2); await p.waitForTimeout(150); }
const A = await open(); await click(A, '#pl-create');
for (let i = 0; i < 7; i++) { const p = await open(); await p.waitForSelector('#pl-list .pl-join'); await click(p, '#pl-list .pl-join'); }
const B = tabs[1]; await B.waitForTimeout(1500);
async function te(sel, text, enter = true) {
  const el = await B.waitForSelector(sel, { state: 'visible' }); const bb = await el.boundingBox();
  const hit = await B.evaluate(([x, y]) => document.elementFromPoint(x, y)?.id, [bb.x + bb.width / 2, bb.y + bb.height / 2]);
  await B.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2);
  await B.keyboard.press('Meta+A'); await B.keyboard.press('Backspace'); await B.keyboard.type(text, { delay: 15 });
  if (enter) await B.keyboard.press('Enter'); await B.waitForTimeout(150);
  console.log(sel, text, 'center y', Math.round(bb.y + bb.height / 2), 'hit', hit);
}
const panelBottom = await B.evaluate(() => document.getElementById('pl').getBoundingClientRect().bottom);
console.log('members', await B.evaluate(() => window.game.party.state.party.members.length), 'panel bottom', panelBottom);
await te('#pl-lag', '200', false); await te('#pl-jit', '20');
await B.waitForTimeout(4000);
await B.screenshot({ path: path.join(ROOT, 'playtest/shots/dev-lobbyfit-lag.png') });
await te('#pl-lag', '0', false); await te('#pl-jit', '0');
await B.waitForTimeout(4000);
console.log('after off', await B.evaluate(() => [window.game.party.state.rttMs, document.getElementById('pl-lagstate').textContent]));
await B.screenshot({ path: path.join(ROOT, 'playtest/shots/dev-lobbyfit-off.png') });
await b.close();
