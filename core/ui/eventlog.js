// Feature B1: a small ring buffer of the last ~30 s of game events plus console errors and warnings, started at page
// load (the first import), so a bug report can carry what just happened.
//   logEvent(type, data)   add one event (shot, hit, bump, hole, join, leave, message, ...)
//   trackLog(arr)          every arr.push(e) also lands here (the islands' own debug logs)
//   recentEvents(ms)       [{ t (ms before now, negative), type, data }] of the last ms (default 30 s)
const KEEP_MS = 30000, MAX = 400;
const buf = [];
const now = () => performance.now();
const trim = () => { const cut = now() - KEEP_MS - 5000; while (buf.length && (buf[0].at < cut || buf.length > MAX)) buf.shift(); };

function safe(data) {
  if (data == null) return null;
  try { const s = JSON.stringify(data, (k, v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v)); return s.length > 600 ? s.slice(0, 600) + '…' : JSON.parse(s); } catch { return String(data).slice(0, 300); }
}
export function logEvent(type, data) { buf.push({ at: now(), type: String(type || 'event'), data: safe(data) }); trim(); }

export function trackLog(arr) {
  if (!arr || arr.__tracked) return arr;
  const push = arr.push;
  Object.defineProperty(arr, '__tracked', { value: true });
  arr.push = function (...items) { for (const e of items) logEvent((e && e.type) || 'event', e); return push.apply(this, items); };
  return arr;
}

export function recentEvents(ms = KEEP_MS) {
  const t0 = now();
  return buf.filter((e) => e.at >= t0 - ms).map((e) => ({ t: Math.round(e.at - t0), type: e.type, data: e.data }));
}

// console errors and warnings (and uncaught errors) from page load on
if (!window.__golfEventLog) {
  window.__golfEventLog = true;
  const fmt = (args) => args.map((a) => (a instanceof Error ? a.message : typeof a === 'string' ? a : (() => { try { return JSON.stringify(a); } catch { return String(a); } })())).join(' ').slice(0, 400);
  for (const level of ['error', 'warn']) {
    const orig = console[level].bind(console);
    console[level] = (...args) => { try { logEvent(level, fmt(args)); } catch { /* never break logging */ } orig(...args); };
  }
  window.addEventListener('error', (e) => logEvent('error', `${e.message} (${(e.filename || '').split('/').pop()}:${e.lineno})`));
  window.addEventListener('unhandledrejection', (e) => logEvent('error', `unhandled: ${e.reason && e.reason.message || e.reason}`));
  logEvent('page', { href: location.search });
}
