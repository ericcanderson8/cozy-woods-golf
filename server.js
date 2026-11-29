// Golf with friends server: static files + three.js vendor mapping + a WebSocket on ONE port.
// Usage: node server.js [--port 8080]
// The WebSocket at /ws is a placeholder for now (hello + ping/pong). The real party system
// (reused from Linkbreak's server.js) arrives with feature 04-multiplayer.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 && process.argv[i + 1] != null ? process.argv[i + 1] : def;
}
const PORT = parseInt(arg('port', process.env.PORT || '8080'), 10);

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8',
};

// URL prefix -> directory on disk. Longest prefix first. Only these folders are served.
const MOUNTS = [
  ['/vendor/three/addons/', path.join(ROOT, 'node_modules/three/examples/jsm')],
  ['/vendor/three/', path.join(ROOT, 'node_modules/three/build')],
  ['/core/', path.join(ROOT, 'core')],
  ['/features/', path.join(ROOT, 'features')],
];

function resolveFile(urlPath) {
  let p;
  try { p = decodeURIComponent(urlPath.split('?')[0]); } catch { return null; }
  if (p === '/' || p === '/index.html') return path.join(ROOT, 'index.html');
  for (const [prefix, dir] of MOUNTS) {
    if (!p.startsWith(prefix)) continue;
    const full = path.normalize(path.join(dir, p.slice(prefix.length)));
    if (!full.startsWith(dir + path.sep)) return null; // path traversal guard
    return full;
  }
  return null;
}

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
  if (req.url === '/favicon.ico') { res.writeHead(204); return res.end(); }
  const file = resolveFile(req.url);
  if (!file) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('not found'); }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('not found'); }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': 'no-cache',
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
});

// ---------------------------------------------------------------- WebSocket (placeholder until feature 04)
const wss = new WebSocketServer({ server, path: '/ws' });
let nextId = 1;
wss.on('connection', (ws) => {
  const id = nextId++;
  ws.send(JSON.stringify({ t: 'hello', id }));
  ws.on('message', (data) => {
    let msg; try { msg = JSON.parse(data); } catch { return; }
    if (msg && msg.t === 'ping') ws.send(JSON.stringify({ t: 'pong', c: msg.c }));
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Golf server on http://localhost:${PORT}/  (islands: /?island=putt)`);
});
function shutdown() { wss.close(); server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 500).unref(); }
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
