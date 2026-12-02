// Feature B1: bug report routes for server.js (DESIGN.md decision 32). Reports stay on the host Mac in bug-reports/.
//   POST /api/bug-report                 JSON { report, shot? (data:image/jpeg;base64,...) }, body <= 8 MB
//                                        -> bug-reports/NNNN-<player-slug>/report.json (+ shot.jpg); answers { n }
//   GET  /api/bug-reports                (localhost only) every report, newest first
//   GET  /api/bug-reports/N/shot.jpg     (localhost only) the picture
//   POST /api/bug-reports/N/done         (localhost only) JSON { done } -> saved as done: true/false in report.json
// handleBugReports(req, res, root) returns true when it answered the request.
import fs from 'node:fs';
import path from 'node:path';

const MAX_BODY = 8 * 1024 * 1024;
const isLocal = (req) => /^(::1|127\.\d+\.\d+\.\d+|::ffff:127\.\d+\.\d+\.\d+)$/.test(req.socket.remoteAddress || '');
const slug = (s) => String(s || 'player').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) || 'player';
const json = (res, code, obj) => { const b = JSON.stringify(obj); res.writeHead(code, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(b), 'Cache-Control': 'no-store' }); res.end(b); };

function readBody(req, cb) {
  const parts = []; let size = 0, done = false;
  req.on('data', (c) => {
    if (done) return;
    size += c.length;
    if (size > MAX_BODY) { done = true; cb(new Error('too big')); req.destroy(); return; }
    parts.push(c);
  });
  req.on('end', () => { if (!done) { done = true; cb(null, Buffer.concat(parts).toString('utf8')); } });
  req.on('error', (e) => { if (!done) { done = true; cb(e); } });
}

function listDirs(dir) {
  try { return fs.readdirSync(dir).filter((d) => /^\d{4}-/.test(d)).sort(); } catch { return []; }
}
function findDir(dir, n) { return listDirs(dir).find((d) => parseInt(d, 10) === n) || null; }

export function handleBugReports(req, res, root) {
  const url = (req.url || '').split('?')[0];
  if (!url.startsWith('/api/bug-report')) return false;
  const dir = path.join(root, 'bug-reports');

  if (url === '/api/bug-report' && req.method === 'POST') {
    readBody(req, (err, text) => {
      if (err) return json(res, 413, { error: 'too big' });
      let body;
      try { body = JSON.parse(text); } catch { return json(res, 400, { error: 'bad json' }); }
      const report = body && typeof body.report === 'object' && body.report ? body.report : null;
      if (!report || !String(report.text || '').trim()) return json(res, 400, { error: 'empty report' });
      report.text = String(report.text).slice(0, 500);
      fs.mkdirSync(dir, { recursive: true });
      const last = listDirs(dir).map((d) => parseInt(d, 10)).reduce((a, b) => Math.max(a, b), 0);
      const n = last + 1;
      const folder = path.join(dir, `${String(n).padStart(4, '0')}-${slug(report.player && report.player.name)}`);
      fs.mkdirSync(folder, { recursive: true });
      report.n = n; report.receivedAt = new Date().toISOString(); report.from = req.socket.remoteAddress || null; report.done = false;
      const m = typeof body.shot === 'string' && body.shot.match(/^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/);
      if (m) { fs.writeFileSync(path.join(folder, 'shot.jpg'), Buffer.from(m[1], 'base64')); report.shot = 'shot.jpg'; } else report.shot = null;
      fs.writeFileSync(path.join(folder, 'report.json'), JSON.stringify(report, null, 2));
      console.log(`Bug report #${n} saved: ${path.relative(root, folder)}`);
      json(res, 200, { n });
    });
    return true;
  }

  // the inbox: only the host Mac may read reports
  if (!isLocal(req)) { json(res, 403, { error: 'only the host Mac can open the bug inbox' }); return true; }

  if (url === '/api/bug-reports' && req.method === 'GET') {
    const out = [];
    for (const d of listDirs(dir).reverse()) {
      try { const r = JSON.parse(fs.readFileSync(path.join(dir, d, 'report.json'), 'utf8')); r.folder = `bug-reports/${d}`; out.push(r); } catch { /* half-written */ }
    }
    json(res, 200, { reports: out });
    return true;
  }
  let mm = url.match(/^\/api\/bug-reports\/(\d+)\/shot\.jpg$/);
  if (mm && req.method === 'GET') {
    const d = findDir(dir, +mm[1]);
    const f = d && path.join(dir, d, 'shot.jpg');
    if (!f || !fs.existsSync(f)) { res.writeHead(404); res.end(); return true; }
    const b = fs.readFileSync(f);
    res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': b.length, 'Cache-Control': 'no-cache' }); res.end(b);
    return true;
  }
  mm = url.match(/^\/api\/bug-reports\/(\d+)\/done$/);
  if (mm && req.method === 'POST') {
    readBody(req, (err, text) => {
      const d = findDir(dir, +mm[1]);
      if (err || !d) return json(res, 404, { error: 'no such report' });
      let done = true;
      try { const b = JSON.parse(text || '{}'); if (b && b.done === false) done = false; } catch { /* default true */ }
      const f = path.join(dir, d, 'report.json');
      try { const r = JSON.parse(fs.readFileSync(f, 'utf8')); r.done = done; fs.writeFileSync(f, JSON.stringify(r, null, 2)); json(res, 200, { n: +mm[1], done }); } catch { json(res, 500, { error: 'could not save' }); }
    });
    return true;
  }
  json(res, 404, { error: 'not found' });
  return true;
}
