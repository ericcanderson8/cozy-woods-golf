// Flat regression runner (owner decision 2026-11-30: test smarter, not more).
// Runs each approved feature's own test ONCE, with --skip-old so tests never re-run older tests inside
// themselves, one after another, each against its own fresh server, drawing on the GPU (set GOLF_SWIFT=1 to force software).
//
// Usage (from the game folder, a feature worktree works too):
//   node playtest/regress.mjs [port]                   every "✅ approved" / "🔀 merged" feature in FEATURES.md
//   node playtest/regress.mjs [port] --only 04,05b     just these (quick checks for the features a change touched)
//   node playtest/regress.mjs [port] --also 07,A1      approved ones plus these (e.g. the feature being built)
// Exit code 0 when every test passed. Lines a --skip-old run always fails ("earlier tests still pass") and
// "(backlog" notes are not counted as failures.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(new URL('..', import.meta.url).pathname);
const argv = process.argv.slice(2);
const port = Number(argv.find((a) => /^\d+$/.test(a)) || 9300);
const listArg = (flag) => { const i = argv.indexOf(flag); return i >= 0 && argv[i + 1] ? argv[i + 1].split(',').map((s) => s.trim()).filter(Boolean) : null; };
const folders = fs.readdirSync(path.join(ROOT, 'features')).filter((f) => fs.existsSync(path.join(ROOT, 'features', f, 'test.mjs')));
const folderOf = (id) => folders.find((f) => f === id || f.startsWith(id + '-'));

let ids = listArg('--only');
if (!ids) {
  const rows = fs.readFileSync(path.join(ROOT, 'FEATURES.md'), 'utf8').split('\n').filter((l) => /^\| *[0-9A-Z]\w* *\|/.test(l));
  ids = rows.filter((l) => /✅ approved|🔀 merged/.test(l)).map((l) => l.split('|')[1].trim());
  for (const x of listArg('--also') || []) if (!ids.includes(x)) ids.push(x);
}
const order = (id) => { const m = /^(\d+)([a-z]?)$/.exec(id); return m ? Number(m[1]) * 10 + (m[2] ? m[2].charCodeAt(0) - 96 : 0) : 1e6; };
ids.sort((a, b) => order(a) - order(b));

// a fresh server per test: multiplayer tests leave parties and games behind that the next test would see
let server = null;
const freshServer = async () => { if (server) { server.kill(); await new Promise((r) => setTimeout(r, 500)); } server = spawn('node', ['server.js', '--port', String(port)], { cwd: ROOT, stdio: 'ignore' }); await new Promise((r) => setTimeout(r, 2000)); };
const IGNORE = /skipped \(--skip-old\)|still pass|earlier features' tests|\(backlog/i;
const results = [];
const t0 = Date.now();
try {
  for (const id of ids) {
    const f = folderOf(id);
    if (!f) { results.push({ id, ok: false, fails: ['no test.mjs found'] }); continue; }
    await freshServer();
    const s = Date.now();
    const r = spawnSync('node', [path.join('features', f, 'test.mjs'), String(port), '--skip-old'], { cwd: ROOT, encoding: 'utf8', timeout: 20 * 60e3 });
    const out = (r.stdout || '') + (r.stderr || '');
    const fails = out.split('\n').map((l) => l.trim()).filter((l) => /^\[?FAIL\b|^FAIL\b|\[FAIL\]/.test(l) && !IGNORE.test(l));
    const crashed = r.status !== 0 && !fails.length && !/FAIL/.test(out);
    results.push({ id, folder: f, ok: !fails.length && !crashed, fails: crashed ? [`crashed (exit ${r.status}): ${out.trim().split('\n').slice(-3).join(' / ')}`] : fails, secs: Math.round((Date.now() - s) / 1000) });
    const last = results[results.length - 1];
    console.log(`${last.ok ? 'PASS' : 'FAIL'}  ${f} (${last.secs} s)${last.ok ? '' : '\n      ' + last.fails.slice(0, 6).join('\n      ')}`);
  }
} finally { if (server) server.kill(); }
const bad = results.filter((r) => !r.ok);
console.log(`\nRegression: ${results.length - bad.length}/${results.length} feature tests passed in ${Math.round((Date.now() - t0) / 60e3)} min${bad.length ? ' — failing: ' + bad.map((r) => r.id).join(', ') : ''}`);
process.exit(bad.length ? 1 : 0);
