// Feature B1: the Esc "Settings" menu (DESIGN.md decision 32, owner 2026-12-01; mock-up art/look-dev/ui/bugreport/
// menu.png, menu-lobby.png). One call per page mounts it, and it brings the bug report clipboard (core/ui/bugreport.js):
//
//   mountMenu(app, { page, help, backToLobby, net, info })
//     page         'play' | 'golfer' | 'lobby'   (lobby: Close instead of Resume, no Back to the lobby)
//     help         the helpToggle() handle, for "How to play" (optional)
//     backToLobby  the page's own leave action (play page only); asks "Leave this game?" first
//     net          core/net.js (optional): player name and colour, party, ping and fake lag for the report
//     info()       page data for the report: { where, caption, hole, par, stroke, club, golfer, ball, ... }
//
// Esc: in play the browser's own Esc releases pointer lock, so the menu opens when the lock is lost that way; with no
// lock held, Esc toggles the menu. While the menu or the note is open the game keeps running, but game keys, mouse
// buttons and the wheel never reach it (a capture-phase guard on window), and typing in the note stays in the note.
import { useTrail, esc } from './trail.js';
import { recentEvents, logEvent } from './eventlog.js';
import { BUG, CLIP_CSS, captureShot, createClipboard } from './bugreport.js';

export const GAME_VERSION = 'B1-2026-12-01';
const U = (n) => `calc(${n} * var(--tu))`;

const MENU_CSS = `
  .br-root { position:absolute; inset:0; z-index:7; pointer-events:auto; display:none; font-family:var(--tr-sign); }
  .tr-hud.br-open .br-root { display:block; }
  .tr-hud.br-open .tr-capture, .tr-hud.br-open .tr-power, .tr-hud.br-open .tr-help, .tr-hud.br-open .tr-help-dim { visibility:hidden; }
  .br-dim { position:absolute; inset:0; background:radial-gradient(ellipse at 50% 50%,rgba(10,6,3,.4),rgba(10,6,3,.72)); }
  .br-mn { left:50%; top:50%; transform:translate(-50%,-50%); width:min(${U(880)}, calc(100vw - 2em)); padding:${U(26)} ${U(34)} ${U(24)}; white-space:normal; z-index:7; display:none; }
  .br-mn.on { display:block; }
  .br-mn h2 { margin:0 0 ${U(4)}; font-size:${U(36)}; display:flex; justify-content:space-between; align-items:baseline; }
  .br-mn h2 kbd, .br-mbtn kbd { font:bold ${U(14)} var(--tr-sign); background:var(--tr-cream); color:var(--tr-ink); border-radius:${U(5)}; padding:${U(2)} ${U(8)}; box-shadow:0 ${U(2)} 0 #8a7650; text-shadow:none; }
  .br-mn .rule { height:${U(2)}; background:linear-gradient(90deg,transparent,rgba(226,180,92,.6),transparent); margin:${U(10)} 0 ${U(18)}; }
  .br-mn .cols { display:grid; grid-template-columns:${U(340)} 1fr; gap:${U(34)}; align-items:start; }
  .br-mbtn { display:flex; align-items:center; justify-content:space-between; width:100%; margin:0 0 ${U(12)}; padding:${U(13)} ${U(18)}; border:0; border-radius:${U(9)}; cursor:pointer;
    font:bold ${U(23)} var(--tr-sign); color:var(--tr-cream); text-shadow:0 ${U(2)} 0 rgba(0,0,0,.6); text-align:left;
    background:rgba(0,0,0,.28); box-shadow:inset 0 ${U(2)} ${U(4)} rgba(0,0,0,.5), 0 1px 0 rgba(255,214,160,.12); }
  .br-mbtn:hover, .br-mbtn:focus-visible { outline:${U(3)} solid var(--tr-brass); outline-offset:${U(2)}; }
  .br-mbtn .ic2 { display:inline-block; width:${U(30)}; text-align:center; margin-right:${U(10)}; }
  .br-mbtn .bug { width:${U(24)}; height:${U(24)}; vertical-align:${U(-4)}; }
  .br-mbtn.primary { background:var(--tr-cream); color:var(--tr-ink); text-shadow:none; box-shadow:0 ${U(4)} 0 #8a7650, 0 ${U(8)} ${U(14)} rgba(0,0,0,.35); }
  .br-mbtn.primary kbd { background:var(--tr-ink); color:var(--tr-cream); box-shadow:none; }
  .br-mbtn.quiet { font-size:${U(18)}; font-weight:normal; color:var(--tr-cream-dim); background:none; box-shadow:inset 0 0 0 ${U(2)} rgba(246,234,208,.18); padding:${U(9)} ${U(18)}; }
  .br-mn .sep { height:1px; background:rgba(246,234,208,.15); margin:${U(16)} 0 ${U(14)}; }
  .br-confirm { display:none; margin:0 0 ${U(12)}; padding:${U(10)} ${U(14)}; border-radius:${U(9)}; background:rgba(0,0,0,.35); box-shadow:inset 0 0 0 ${U(2)} rgba(228,80,58,.45); }
  .br-confirm.on { display:block; }
  .br-confirm b { display:block; font-size:${U(20)}; margin-bottom:${U(8)}; }
  .br-confirm .row { display:flex; gap:${U(10)}; }
  .br-confirm button { flex:1; font:bold ${U(17)} var(--tr-sign); border:0; border-radius:${U(7)}; padding:${U(8)} ${U(10)}; cursor:pointer; }
  .br-confirm .yes { background:#b23a2b; color:#fff3e6; box-shadow:0 ${U(3)} 0 #6d1e14; }
  .br-confirm .no { background:var(--tr-cream); color:var(--tr-ink); box-shadow:0 ${U(3)} 0 #8a7650; }
  .br-mn .live { font-size:${U(14)}; color:var(--tr-cream-dim); margin-top:${U(8)}; }
  .br-mn .live i, .br-clip .live i { display:inline-block; width:${U(8)}; height:${U(8)}; border-radius:50%; background:#6fd05f; margin-right:${U(7)}; vertical-align:${U(1)}; box-shadow:0 0 ${U(6)} #6fd05f; }
  .br-sets { position:relative; transform:rotate(.8deg); font-size:${U(15)}; padding:${U(16)} ${U(22)} ${U(14)}; background-image:none; }
  .br-sets h3 { font-size:${U(24)}; margin:0 0 ${U(10)}; align-items:center; }
  .br-soon { font:bold ${U(13)} var(--tr-sign); letter-spacing:${U(2)}; text-transform:uppercase; color:#b23a2b; border:${U(2.5)} solid #b23a2b; border-radius:${U(4)}; padding:${U(1)} ${U(8)}; transform:rotate(-4deg); opacity:.85; }
  .br-srow { display:grid; grid-template-columns:${U(170)} 1fr ${U(46)}; gap:${U(12)}; align-items:center; padding:${U(9)} 0; border-bottom:1px solid rgba(80,120,160,.22); opacity:.42; filter:grayscale(1); pointer-events:none; user-select:none; }
  .br-srow .nm { font:normal ${U(17)} var(--tr-sign); }
  .br-srow .track { position:relative; height:${U(8)}; border-radius:${U(4)}; background:rgba(43,28,18,.25); }
  .br-srow .track::after { content:""; position:absolute; left:var(--v); top:50%; width:${U(18)}; height:${U(18)}; margin:${U(-9)} 0 0 ${U(-9)}; border-radius:50%; background:#8a7650; }
  .br-srow .val { font:${U(17)} var(--tr-hand); text-align:right; }
  .br-sets .hand { font-family:var(--tr-hand); font-size:${U(19)}; color:#1d3f7a; margin-top:${U(12)}; line-height:1.3; }
  /* B after Send: a small plank with a red FILED ticket, pinned on the menu board, fades after ~3 s */
  .br-filed { position:absolute; left:${U(300)}; bottom:${U(-52)}; z-index:3; transform:rotate(-1.4deg); display:none; align-items:center; gap:${U(14)}; padding:${U(10)} ${U(18)} ${U(10)} ${U(12)} !important; white-space:nowrap; transition:opacity .6s; }
  .br-filed.on { display:flex; }
  .br-filed .ticket { position:relative; background:#f4ecd6; color:#b23a2b; font:bold ${U(18)} var(--tr-sign); letter-spacing:${U(2)}; padding:${U(6)} ${U(12)}; border-radius:2px; transform:rotate(-4deg); text-shadow:none; box-shadow:0 ${U(3)} ${U(6)} rgba(0,0,0,.4); }
  .br-filed .ticket span { display:inline-block; border:${U(2.5)} solid #b23a2b; border-radius:${U(4)}; padding:0 ${U(8)}; opacity:.88; }
  .br-filed b { display:block; font-size:${U(22)}; } .br-filed small { font-size:${U(13)}; color:var(--tr-cream-dim); }
`;

let cssIn = false;
function injectCss() {
  if (cssIn) return; cssIn = true;
  const st = document.createElement('style'); st.id = 'br-css'; st.textContent = MENU_CSS + CLIP_CSS; document.head.appendChild(st);
}

// every program-made pointer-lock exit (the game's own look.free(), the final board...) is marked, so only the
// browser's Esc opens the menu
let programmaticExit = 0;
if (document.exitPointerLock && !document.exitPointerLock.__br) {
  const orig = document.exitPointerLock.bind(document);
  document.exitPointerLock = function () { programmaticExit = performance.now(); return orig(); };
  document.exitPointerLock.__br = true;
}

const hhmm = (d = new Date()) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

function browserInfo() {
  const ua = navigator.userAgent;
  const b = /Edg\/(\d+)/.exec(ua) ? `Edge ${RegExp.$1}` : /Chrome\/(\d+)/.exec(ua) ? `Chrome ${RegExp.$1}` : /Firefox\/(\d+)/.exec(ua) ? `Firefox ${RegExp.$1}` : /Version\/(\d+).*Safari/.exec(ua) ? `Safari ${RegExp.$1}` : 'unknown';
  const os = /Mac OS X/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Linux/.test(ua) ? 'Linux' : 'unknown';
  return { browser: b, os, userAgent: ua };
}

export function mountMenu(app, opts = {}) {
  const page = opts.page || 'play';
  const lobby = page === 'lobby';
  const help = opts.help || null;
  const net = opts.net ? (opts.net.state || opts.net) : null; // core/net.js keeps its live fields in net.state
  injectCss();
  useTrail(app.hud);
  const hud = app.hud;
  const root = document.createElement('div');
  root.className = 'br-root'; root.id = 'br-root';
  root.innerHTML = `<div class="br-dim"></div>
    <div class="tr-plank nails top br-mn" id="br-menu"><h2><span>Settings</span><span class="tr-small"><kbd>Esc</kbd> ${lobby ? 'close' : 'resume'}</span></h2><div class="rule"></div>
      <div class="cols"><div>
        <button class="br-mbtn primary" id="br-resume">${lobby ? 'Close' : 'Resume'}<kbd>Esc</kbd></button>
        <button class="br-mbtn" id="br-report"><span><span class="ic2">${BUG('#f6ead0', '#e4503a')}</span>Report a bug</span></button>
        ${help ? `<button class="br-mbtn" id="br-howto"><span><span class="ic2">?</span>How to play</span><kbd>H</kbd></button>` : ''}
        ${!lobby && opts.backToLobby ? `<div class="sep"></div><button class="br-mbtn quiet" id="br-leave">Back to the lobby</button>
          <div class="br-confirm" id="br-confirm"><b>Leave this game?</b><div class="row"><button class="yes" id="br-leave-yes">Leave</button><button class="no" id="br-leave-no">Stay</button></div></div>` : ''}
        <div class="live"><i></i>${lobby ? 'your party stays as it is' : 'the game keeps going for the others'}</div></div>
      <div class="tr-card br-sets"><h3><span>Your settings</span><span class="br-soon">coming soon</span></h3>
        <div class="br-srow" aria-disabled="true"><span class="nm">Mouse sensitivity</span><span class="track" style="--v:50%"></span><span class="val">1.0</span></div>
        <div class="br-srow" aria-disabled="true"><span class="nm">Camera distance</span><span class="track" style="--v:62%"></span><span class="val">6 m</span></div>
        <div class="br-srow" aria-disabled="true"><span class="nm">Sound</span><span class="track" style="--v:80%"></span><span class="val">80</span></div>
        <div class="hand">Nothing here works yet. More settings are coming soon.</div></div></div>
      <div class="tr-plank nails br-filed" id="br-filed"><div class="ticket"><span>FILED</span></div><div><b id="br-filed-n">Report saved</b><small>on the host's Mac · thanks!</small></div></div>
    </div>`;
  hud.appendChild(root);
  const $ = (id) => root.querySelector('#' + id);
  const menuEl = $('br-menu'), confirmEl = $('br-confirm'), filed = $('br-filed');

  let state = 'closed', shot = null, shotAt = null, openedAt = 0, filedT = null, lastN = null;
  const note = createClipboard(root, {
    onBack: () => showMenu(),
    onSent: (n, report) => { lastN = n; logEvent('report', { n }); showMenu(); stamp(n); api.lastReport = { n, report }; },
    collect,
  });

  function stamp(n) {
    clearTimeout(filedT);
    $('br-filed-n').textContent = `Report #${n} saved`;
    filed.style.opacity = '1'; filed.classList.add('on');
    filedT = setTimeout(() => { filed.style.opacity = '0'; filedT = setTimeout(() => filed.classList.remove('on'), 650); }, 3000);
  }

  function lobbyInfo() {
    const p = net && net.party;
    return { where: p ? `Lobby · party ${p.name} · ${(p.members || []).length} golfer${(p.members || []).length === 1 ? '' : 's'}` : 'Lobby · party list' };
  }
  function pageInfo() { if (!opts.info && lobby) return lobbyInfo(); try { return (opts.info && opts.info()) || {}; } catch (e) { console.warn('bug report: page info failed', e && e.message); return {}; } }
  function player() {
    const name = (net && net.name) || (() => { try { return sessionStorage.getItem('golf.name'); } catch { return null; } })() || 'Golfer';
    return { name, color: (net && net.color) || null, character: (net && net.character) || null, id: (net && net.id) || null };
  }
  function partyInfo() {
    const p = net && net.party;
    if (!p) return null;
    return { id: p.id, name: p.name, state: p.state, members: (p.members || []).map((m) => ({ name: m.name, color: m.color, host: !!m.host, ready: !!m.ready, ping: m.ping ?? null })) };
  }
  function collect() {
    const pi = pageInfo();
    const { where, caption, ...rest } = pi;
    return {
      version: GAME_VERSION, page, time: new Date().toISOString(), localTime: new Date().toString(),
      ...rest, where: where || null,
      player: player(), party: partyInfo(),
      client: { ...browserInfo(), screen: { w: screen.width, h: screen.height }, window: { w: innerWidth, h: innerHeight }, pixelRatio: devicePixelRatio, fps: Math.round(app.fps || 0) },
      net: net ? { ping: net.rttMs, jitter: net.jitterMs, fakeLag: net.fakeLag, fakeJitter: net.fakeJitter, serverLag: net.serverLag, serverJitter: net.serverJitter, connected: !!net.connected, id: net.id || null } : null,
      shotTakenAt: shotAt,
      events: recentEvents(30000),
    };
  }

  function setOpen(on) { hud.classList.toggle('br-open', on); }
  function showMenu() {
    note.close(); state = 'menu';
    menuEl.classList.add('on'); if (confirmEl) confirmEl.classList.remove('on');
    setOpen(true);
    if (document.activeElement && root.contains(document.activeElement)) document.activeElement.blur(); // Space must not press a button
  }
  function open(reason = 'esc') {
    if (state !== 'closed') return;
    // the picture: the 3D view from this moment, before the board covers it
    shot = captureShot(app); shotAt = new Date().toISOString();
    openedAt = performance.now();
    logEvent('menu', { open: reason });
    if (help && help.open) help.set(false);
    if (document.pointerLockElement) document.exitPointerLock();
    showMenu();
  }
  function close() {
    if (state === 'closed') return;
    note.close(); menuEl.classList.remove('on'); state = 'closed'; setOpen(false);
    if (document.activeElement && root.contains(document.activeElement)) document.activeElement.blur();
  }
  function openNote() {
    const pi = pageInfo(), pl = player();
    const lag = net && net.rttMs != null ? ` (${net.rttMs} ms)` : '';
    const fine = `<b>Sent with it:</b> this picture · ${lobby ? 'the lobby and your party' : `${pi.hole != null ? `hole ${esc(pi.hole)}, ` : ''}where you and your ball are, club &amp; strokes`} · the last 30 s of game events and errors · browser, screen &amp; lag${lag} · your name, <b>${esc(pl.name)}</b>. Saved only on the host's Mac; nothing leaves it.`;
    menuEl.classList.remove('on'); state = 'note';
    note.open({ shot, who: pl.name, where: pi.where || (lobby ? 'Lobby' : ''), caption: pi.caption || `${lobby ? 'lobby' : pi.hole != null ? `hole ${pi.hole}` : page} · ${hhmm()}`, fine });
  }

  $('br-resume').addEventListener('click', () => close());
  $('br-report').addEventListener('click', () => openNote());
  if ($('br-howto')) $('br-howto').addEventListener('click', () => { close(); help.set(true); });
  if ($('br-leave')) {
    $('br-leave').addEventListener('click', () => { confirmEl.classList.add('on'); });
    $('br-leave-no').addEventListener('click', () => { confirmEl.classList.remove('on'); });
    $('br-leave-yes').addEventListener('click', () => { logEvent('leave', { to: 'lobby' }); close(); opts.backToLobby(); });
  }
  // a click on the dim (outside the board) does nothing: Resume or Esc closes it

  // ---- Esc
  function onEsc(e) {
    if (state === 'note') { if (!note.sending) showMenu(); return true; }
    if (state === 'menu') {
      if (performance.now() - openedAt < 250) return true; // the same Esc that the lock loss already handled
      if (confirmEl && confirmEl.classList.contains('on')) { confirmEl.classList.remove('on'); return true; }
      close(); return true;
    }
    open('esc'); return false; // let this Esc reach the game too: it cancels the aim / frees a soft mouse lock
  }
  document.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement) return;
    if (performance.now() - programmaticExit < 500) return;
    if (document.hidden) return;
    open('lock-lost');
  });

  // ---- the guard: while open, game input never reaches the game (capture phase, before every island listener)
  const inRoot = (t) => t && t.nodeType === 1 && root.contains(t);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!e.repeat) { const handled = onEsc(e); if (handled) { e.preventDefault(); e.stopImmediatePropagation(); } }
      else if (state !== 'closed') e.stopImmediatePropagation();
      return;
    }
    if (state === 'closed') return;
    if (state === 'menu' && !e.repeat && !e.metaKey && !e.ctrlKey && (e.key === 'h' || e.key === 'H') && help) { e.preventDefault(); e.stopImmediatePropagation(); close(); help.set(true); return; }
    if (inRoot(e.target)) return; // typing in the note: it gets the key; the root stops it before the game's listeners
    if (e.key === 'Tab' && state === 'menu') return; // tab between the menu's buttons (the event's target becomes the root)
    e.preventDefault(); e.stopImmediatePropagation();
  }, true);
  for (const t of ['keypress']) window.addEventListener(t, (e) => { if (state !== 'closed' && !inRoot(e.target)) e.stopImmediatePropagation(); }, true);
  for (const t of ['mousedown', 'pointerdown', 'click', 'dblclick', 'contextmenu']) {
    window.addEventListener(t, (e) => {
      if (state === 'closed') return;
      if (inRoot(e.target)) return;
      e.stopImmediatePropagation(); if (t === 'contextmenu') e.preventDefault();
    }, true);
  }
  window.addEventListener('wheel', (e) => { if (state !== 'closed') { e.stopImmediatePropagation(); } }, { capture: true, passive: true });
  // keys and clicks inside the menu stop at the root, so the game's window listeners never see them
  // (keyup and mouseup still pass, so a key held when the menu opened is let go in the game too)
  for (const t of ['keydown', 'keypress', 'mousedown', 'pointerdown', 'click', 'wheel']) root.addEventListener(t, (e) => e.stopPropagation());

  const api = {
    get state() { return state; },
    get isOpen() { return state !== 'closed'; },
    get shot() { return shot; },
    open, close, openNote, showMenu,
    collect,
    lastReport: null,
    get lastN() { return lastN; },
  };
  app.expose && app.expose('menu', api);
  return api;
}

