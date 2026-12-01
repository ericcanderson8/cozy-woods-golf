import { chromium } from 'playwright';
const port = process.argv[2];
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } }); if (process.argv[3] === 'nostorage') await ctx.addInitScript(() => { Object.defineProperty(window, 'sessionStorage', { get() { throw new Error('blocked'); } }); }); // ONE browser, three tabs (like the owner)
const logs = [];
const tabs = [];
for (const n of ['Ann', 'Bo', 'Cat']) {
  const p = await ctx.newPage(); p.on('console', (m) => logs.push(`${n} ${m.text()}`)); p.on('pageerror', (e) => logs.push(`${n} ERR ${e.message}`));
  await p.goto(`http://localhost:${port}/?island=party`);
  await p.waitForFunction(() => window.game?.party?.state?.connected, null, { timeout: 60000 });
  await p.fill('#pl-name', n); await p.click('#pl-rename'); tabs.push(p);
}
const [A, B, C] = tabs;
await A.click('#pl-create'); await A.waitForFunction(() => window.game.party.state.party);
const id = await A.evaluate(() => window.game.party.state.partyId);
for (const p of [B, C]) { await p.bringToFront(); await p.waitForTimeout(400); await p.click(`.pl-join[data-id="${id}"]`); await p.waitForFunction(() => window.game.party.state.party); }
for (const p of [A, B, C]) { await p.bringToFront(); await p.click('#pl-ready'); await p.waitForTimeout(300); }
await A.bringToFront(); await A.click('#pl-start');
await A.waitForTimeout(8000);
for (const [i, p] of tabs.entries()) console.log(i, p.url(), await p.evaluate(() => document.body.innerText.match(/No game to rejoin|Hole \d/)?.[0] || 'none'));
console.log(logs.filter((l) => !/GPU stall|ReadPixels/.test(l)).slice(-15).join('\n'));
await browser.close();
