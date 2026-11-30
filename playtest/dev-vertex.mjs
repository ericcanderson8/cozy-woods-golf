// Dev check: balls dropped on grid vertices of steep hill sides roll away (loop 3 fix). Screenshots dev-v*.
import { chromium } from 'playwright';
const port = process.argv[2] || 8501;
const out = new URL('./shots/', import.meta.url).pathname;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errs = []; page.on('pageerror', (e) => errs.push(e.message));
await page.goto(`http://localhost:${port}/?island=terrain`);
await page.waitForFunction(() => window.game && window.game.ready, null, { timeout: 30000 });
for (const [x, z, name] of [[-27, 15, 'v1'], [-15, -19.5, 'v2'], [28.5, -21, 'v3']]) {
  const r = await page.evaluate(([x, z]) => { const t = window.game.terrain; t.place([x, t.heightAt(x, z) + 0.05, z]); return { atRest: t.ball.atRest }; }, [x, z]);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}dev-${name}-start.png` });
  await page.waitForFunction(() => window.game.terrain.ball.atRest, null, { timeout: 60000 }).catch(() => {});
  const p = await page.evaluate(() => ({ ...window.game.terrain.ball.position }));
  await page.screenshot({ path: `${out}dev-${name}-end.png` });
  console.log(name, x, z, 'restAfterPlace', r.atRest, '-> moved', Math.hypot(p.x - x, p.z - z).toFixed(2), 'm');
}
// then a real mouse shot from where it ended
const b = await page.evaluate(() => window.game.terrain.ballScreen());
await page.mouse.move(b.x, b.y); await page.mouse.down();
for (let i = 1; i <= 12; i++) await page.mouse.move(b.x - 6 * i, b.y + 8 * i);
await page.mouse.up();
await page.waitForFunction(() => window.game.terrain.ball.atRest, null, { timeout: 60000 }).catch(() => {});
await page.screenshot({ path: `${out}dev-v4-after-shot.png` });
console.log('errors', errs);
await browser.close();
