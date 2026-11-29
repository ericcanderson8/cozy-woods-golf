// Entry point: picks the island from ?island=<name> and mounts it on the core app.
import { createApp } from './app.js';
import { ISLANDS, DEFAULT_ISLAND } from './islands.js';

const params = new URLSearchParams(location.search);
const name = params.get('island') || DEFAULT_ISLAND;
const hud = document.getElementById('hud');

async function boot() {
  const url = ISLANDS[name];
  if (!url) {
    hud.innerHTML = `<div style="padding:24px;font-size:18px">Unknown island "${name.replace(/[<>&"]/g, '')}". Try: ${Object.keys(ISLANDS).map((k) => `<a style="pointer-events:auto" href="?island=${k}">${k}</a>`).join(', ')}</div>`;
    return;
  }
  const app = createApp({ canvas: document.getElementById('view'), hud });
  app.params = params;
  const mod = await import(url);
  await mod.default(app);
  app.start();
  app.expose('ready', true);
}
boot().catch((err) => {
  console.error(err);
  hud.innerHTML = `<pre style="padding:24px;color:#b00">${String(err && err.stack || err).replace(/[<>&]/g, '')}</pre>`;
});
