// Feature 12 helper for OLDER tests that measure exact landings on the server (07, 11).
// The wind is on by default, and regress.mjs starts the shared server without GOLF_WIND, so such a test starts
// its own still-air server (GOLF_WIND=0) next to it and talks to that one instead. Killed when the test exits.
//   const port = await stillAirServer(process.argv[2] || 9002);   // -> the still-air server's port
import { spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const free = (p) => new Promise((res) => {
  const s = net.createServer();
  s.once('error', () => res(false));
  s.listen(p, () => s.close(() => res(true)));
});

const up = async (p, ms) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try { const r = await fetch(`http://localhost:${p}/`); if (r.ok) return true; } catch { /* not yet */ }
    await new Promise((r) => setTimeout(r, 150));
  }
  return false;
};

export async function stillAirServer(basePort) {
  let p = Number(basePort) + 50;
  while (!(await free(p))) p++;
  const child = spawn(process.execPath, ['server.js', '--port', String(p)], { cwd: ROOT, stdio: 'ignore', env: { ...process.env, GOLF_WIND: '0' } });
  const stop = () => { try { child.kill(); } catch { /* gone */ } };
  process.on('exit', stop);
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => { stop(); process.exit(130); });
  if (!(await up(p, 15000))) { stop(); throw new Error(`still-air server did not start on port ${p}`); }
  console.log(`(feature 12: this test uses its own still-air server, GOLF_WIND=0, on port ${p})`);
  return p;
}
