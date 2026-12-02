// Feature 07 HUD in the owner-approved A2 "trail signs & paper scorecard" look (decision 21, feature A2; shared pieces in
// core/ui/trail.js): hole sign with the stroke sign standing under it (top left), a free-standing banner for messages
// and the hole timer (top centre), an arrow-shaped pin sign floating over the flag, the club sign (05b, bottom left),
// the wooden power rod, plank name tags over the other golfers, the pinned paper mini scoreboard (top right), paper
// scorecards for the end of a hole, the Tab board and the final board, and the "How to play" board (start of the game, H).
// It is all DOM/CSS: built once, then only text / widths / tag positions change per frame (and only when they differ).
import * as THREE from 'three';
import { scoreName } from '../03-hole-flow/hole-flow.js';
import { useTrail, esc, holeSign, strokeSign, banner, pinSign, powerRod, helpBoard, helpToggle, kbd, inkSigns, refreshInk, flagTop, estTag, rodWidth } from '../../core/ui/trail.js';
import { HELP_LINE as SWING_HELP } from '../11-swing-tempo/swing-hud.js'; // feature 11: the swing's help line
import { HELP_TEXT as WIND_HELP } from '../12-wind/wind.js'; // feature 12: the wind's help line

const CSS = `
  .mp-mini { position:absolute; right:calc(34 * var(--tu)); top:calc(30 * var(--tu)); width:21em; font-size:1em; transform:rotate(.8deg); padding:1em 1.1em .7em; }
  .mp-mini table { font-size:1.2em; }
  .mp-mini td { height:1.55em; }
  .mp-mini.hide { display:none; }
  .mp-cross { position:absolute; left:50%; top:50%; width:6px; height:6px; margin:-3px 0 0 -3px; border-radius:50%; background:rgba(251,242,220,.9); box-shadow:0 0 0 1px rgba(60,30,10,.7); }
  .mp-board { position:absolute; inset:0; display:none; align-items:center; justify-content:center; background:rgba(40,22,8,.35); pointer-events:auto; }
  .mp-board.end { background:none; pointer-events:none; align-items:flex-start; justify-content:flex-end; }
  .mp-board .tr-card { max-width:calc(100vw - 2em); transform:rotate(-.6deg); }
  .mp-board.end .tr-card { margin:calc(30 * var(--tu)) calc(34 * var(--tu)) 0 0; width:26em; transform:rotate(.8deg); pointer-events:auto; }
  .mp-board .tr-card table { font-size:1.35em; }
  .mp-board td.hn { line-height:1.05; font-size:1em; }
  .mp-board td.hn small { display:block; margin-top:.25em; font-size:.55em; opacity:.7; font-family:var(--tr-sign); }
  .mp-board td.tot { font-size:1.2em; }
  .mp-board .lob { text-align:center; margin-top:.8em; }
  .mp-wait { left:50%; top:45%; transform:translate(-50%,-50%); font-size:1.4em; text-align:center; pointer-events:auto; white-space:normal; padding:.8em 2em; }
  .mp-wait button { margin-top:.6em; }
  .tr-hud.mp-final > :not(#mp-board) { visibility:hidden !important; }
`;
const PIN_GAP = 4; // px between the pin sign's tip and the top of the flagstick
const fmtM = (d) => `${d < 10 ? d.toFixed(1) : Math.round(d)} m`;
const ordinal = (n) => (n === 1 ? '1st' : n === 2 ? '2nd' : n === 3 ? '3rd' : `${n}th`);
const signed = (n) => `${n >= 0 ? '+' : '−'}${Math.abs(n)}`;

export function mountPlayHud(app, S, { backToLobby }) {
  useTrail(app.hud);
  const style = document.createElement('style'); style.textContent = CSS; document.head.appendChild(style);
  app.hud.insertAdjacentHTML('beforeend', `
    ${holeSign({ num: 'mp-hole', label: 'mp-holeof', par: 'mp-par', len: 'mp-len' })}
    ${strokeSign({ sign: 'mp-strokes', n: 'mp-strokes-n' })}
    ${banner('mp-toast', '<span class="msg" id="mp-msg"></span><span class="sub"><span id="mp-sub"></span><span id="mp-timer"></span></span>')}
    ${pinSign('mp-pin', 'mp-dist')}
    <div class="tr-card mp-mini" id="mp-mini"></div>
    <div class="mp-cross" id="mp-cross"></div>
    <div class="tr-plank tr-marker" id="mp-marker"></div>
    <div id="mp-tags"></div>
    <div class="tr-plank nails tr-prompt" id="mp-prompt"></div>
    ${powerRod({ rod: 'mp-power', hint: 'mp-hint', fill: 'mp-fill', tag: 'mp-est', label: 'mp-label' })}
    <div class="tr-plank tr-capture" id="mp-capture"><b>Click to play</b><small>the mouse looks around · Esc for settings</small></div>
    <div class="mp-board" id="mp-board"><div class="tr-card" id="mp-board-box"></div></div>
    <div class="tr-plank nails mp-wait" id="mp-wait">Joining the game…</div>
    ${helpBoard('mp-help', [
      [kbd('Click'), 'capture the mouse to look around'],
      [kbd('W', 'A', 'S', 'D'), `walk · ${kbd('Shift')} run · ${kbd('Space')} jump`],
      [kbd('E'), 'by your ball: address it (the right club is picked)'],
      [kbd('1', '2', '3'), 'putter, chipper, driver · scroll zooms'],
      SWING_HELP,
      [kbd('Wind'), WIND_HELP], // feature 12
      [kbd('V', 'Tab'), 'fly over the hole · hold Tab for the scoreboard'],
      [kbd('Esc'), 'settings &amp; report a bug']])}`); // B1: the Esc menu
  const $ = (id) => document.getElementById(id);
  const el = {
    hole: $('mp-hole'), holeOf: $('mp-holeof'), par: $('mp-par'), len: $('mp-len'), strokes: $('mp-strokes-n'),
    dist: $('mp-dist'), pin: $('mp-pin'), timer: $('mp-timer'), mini: $('mp-mini'), toast: $('mp-toast'), msg: $('mp-msg'), sub: $('mp-sub'),
    bannerPlank: $('mp-toast').querySelector('.tr-banner'), cross: $('mp-cross'), marker: $('mp-marker'), tags: $('mp-tags'), prompt: $('mp-prompt'),
    power: $('mp-power'), fill: $('mp-fill'), label: $('mp-label'), est: $('mp-est'), hint: $('mp-hint'), capture: $('mp-capture'),
    board: $('mp-board'), box: $('mp-board-box'), wait: $('mp-wait'), help: $('mp-help'),
  };
  const help = helpToggle(app.hud); // shown once at the start of the game; H toggles it; a click to play closes it
  inkSigns(app.hud);
  const topOfFlag = flagTop(THREE);
  el.box.addEventListener('click', (e) => { if (e.target.closest('#mp-lobby')) backToLobby(); });
  el.wait.addEventListener('click', (e) => { if (e.target.closest('#mp-lobby')) backToLobby(); });
  let toastT = 0, tabBoard = false, boardKey = '', miniKey = '', lead = null, leadHole = -1, lastHole = -1, strokesShown = -1, bannerKey = '';
  const tags = new Map();
  const v3 = new THREE.Vector3();
  const set = (node, prop, v) => { if (node[prop] !== v) node[prop] = v; };

  // name: a player's name at the start of text, drawn in brass as in the mock-up ("<em>Mia</em> holed out!")
  function toast(text, sub, color, secs = 2.4, name = null) {
    if (name && text.startsWith(name)) el.msg.innerHTML = `<em>${esc(name)}</em>${esc(text.slice(name.length))}`; else el.msg.textContent = text;
    el.sub.textContent = sub || '';
    el.bannerPlank.classList.toggle('bad', /c0392b|b23a2b/i.test(color || ''));
    toastT = secs;
  }
  /** the first player in this hole, for the banner while the timer runs ("Mia holed out!" / "42 s to finish the hole") */
  function firstIn(name) { lead = name; leadHole = S.holeIndex; }
  function tagFor(p) {
    let t = tags.get(p.id);
    if (!t) { t = document.createElement('div'); t.className = 'mp-tag tr-tag'; t.dataset.id = p.id; el.tags.appendChild(t); tags.set(p.id, t); }
    t.dataset.id = p.id;
    return t;
  }
  // just above this character's head (owner 2026-12-01: 2.15 m floated far above the shorter characters)
  const tagY = (p) => (p.golfer && p.golfer.userData.height ? p.golfer.userData.height : 1.85) + 0.3;
  function untag(p) { const t = tags.get(p.id); if (t) { t.remove(); tags.delete(p.id); } }

  // best (lowest) strokes in a list, circled on the card; null when nobody has a score yet
  const bestOf = (vals) => { const v = vals.filter((x) => x != null); return v.length ? Math.min(...v) : null; };
  const nameCell = (r) => `<span class="dot" style="background:${esc(r.color)}"></span>${esc(r.name)}${r.id === S.me ? ' <span class="you">(you)</span>' : ''}${r.away ? ' <span class="pen">away</span>' : ''}`;

  function endCardHtml() {
    const b = S.board; const k = S.holeIndex, par = b.holes[k] ? b.holes[k].par : '';
    const rows = b.rows.map((r) => ({ r, h: r.holes[k] })).sort((x, y) => (y.h ? y.h.pts : -99) - (x.h ? x.h.pts : -99) || (x.h ? x.h.strokes : 99) - (y.h ? y.h.strokes : 99));
    const best = bestOf(rows.map(({ h }) => (h && !h.penalty ? h.strokes : null)));
    const secs = Math.max(0, Math.ceil((S.phaseEnd - (window.game?.play?.net.serverTime() || Date.now())) / 1000));
    return `<h3 id="mp-board-title"><span>Hole ${k + 1} · Par ${par}</span><span>pts</span></h3>
      <table id="mp-board-table">${rows.map(({ r, h }) => `<tr data-id="${esc(r.id)}"><td class="nm">${nameCell(r)}</td>
        <td class="n">${h ? (h.strokes === best && !h.penalty ? `<span class="tr-circle">${h.strokes}</span>` : h.strokes) : '–'}${h && h.penalty ? '<div class="pen">not in: penalty</div>' : ''}</td>
        <td class="p${h && h.pts < 0 ? ' neg' : ''}">${h ? signed(h.pts) : ''}</td><td class="n" style="font-size:.75em;opacity:.7">${r.total}</td></tr>`).join('')}</table>
      <div class="foot">order + strokes · next hole in <b id="mp-next">${secs}</b> s</div>`;
  }
  function boardHtml(final) {
    const b = S.board; if (!b) return '';
    const hi = b.holes.length;
    const best = b.holes.map((_, k) => bestOf(b.rows.map((r) => (r.holes[k] && !r.holes[k].penalty ? r.holes[k].strokes : null))));
    const head = `<tr><th></th><th style="text-align:left">Player</th>${b.holes.map((h, i) => `<th class="n">${i + 1}<br>par ${h.par}</th>`).join('')}<th class="p">pts</th></tr>`;
    const rows = b.rows.map((r, i) => `<tr data-id="${esc(r.id)}"><td class="n">${i + 1}</td><td class="nm">${nameCell(r)}</td>${
      r.holes.slice(0, hi).map((h, k) => `<td class="n hn">${h ? `${h.strokes === best[k] && !h.penalty ? `<span class="tr-circle">${h.strokes}</span>` : h.strokes}<small>${h.penalty ? '<span class="pen">not in: penalty</span>' : `${ordinal(h.place)} · ${scoreName(h.strokes, b.holes[k].par)}`} · ${signed(h.pts)}</small>` : '–'}</td>`).join('')
    }<td class="p tot">${r.total}</td></tr>`).join('');
    const title = final ? `${b.rows[0] ? esc(b.rows[0].name) + ' wins!' : 'Final scores'}` : 'Scorecard';
    const sub = final ? 'Final scores after the course' : 'Points: finish order 5/4/3/2/1 + strokes vs par (eagle +3, birdie +2, par +1, bogey 0, worse −1)';
    return `<h2 id="mp-board-title">${title}</h2><div class="sub">${sub}</div><table id="mp-board-table">${head}${rows}</table>${final ? '<div class="lob"><button id="mp-lobby">Back to the lobby</button></div>' : ''}`;
  }

  function update(dt, f) {
    if (toastT > 0) toastT -= dt;
    // waiting / no game
    if (S.phase === 'nogame') { el.wait.innerHTML = `${esc(S.error || 'No game here.')}<br><button class="tr-btn" id="mp-lobby">Go to the lobby</button>`; el.wait.style.display = 'block'; return; }
    el.wait.style.display = f ? 'none' : 'block';
    if (!f) return;
    const now = window.game.play.net.serverTime();
    const { flow, golfer, gc, look } = f;
    if (S.holeIndex !== lastHole) {
      lastHole = S.holeIndex;
      const h = flow.hole, len = h.tee && h.cup ? Math.hypot(h.cup[0] - h.tee[0], h.cup[1] - h.tee[1]) : 0;
      el.hole.textContent = String(S.holeIndex + 1);
      el.holeOf.textContent = S.board ? `Hole ${S.holeIndex + 1}/${S.board.holes.length}` : 'Hole';
      el.par.textContent = `Par ${h.par}`; el.len.textContent = len ? `${Math.round(len)} m` : '';
      refreshInk();
    }
    // board overlay: the end-of-hole card pins up on the right; Tab and the final board are a big card in the middle
    const final = S.phase === 'final', ending = S.phase === 'scores' && !tabBoard;
    const showBoard = S.phase === 'scores' || final || tabBoard;
    el.board.style.display = showBoard ? 'flex' : 'none';
    el.board.classList.toggle('end', ending);
    app.hud.classList.toggle('mp-final', final);
    el.mini.classList.toggle('hide', ending);
    if (showBoard && S.board) {
      const html = ending ? endCardHtml() : boardHtml(final);
      const key = html.replace(/<b id="mp-next">\d+<\/b>/, '');
      if (key !== boardKey || !el.box.innerHTML) { boardKey = key; el.box.innerHTML = html; }
      const nx = document.getElementById('mp-next');
      if (nx) set(nx, 'textContent', String(Math.max(0, Math.ceil((S.phaseEnd - now) / 1000))));
    }
    // stroke sign: the number in the badge (its ink re-centred when it changes)
    if (f.strokes !== strokesShown) { strokesShown = f.strokes; el.strokes.textContent = String(f.strokes); refreshInk(); }
    // banner: a message for a moment, or the hole timer once someone is in ("Mia holed out!" / "30 s to finish the hole")
    const left = S.timerEnd && S.phase === 'playing' ? Math.max(0, Math.ceil((S.timerEnd - now) / 1000)) : null;
    set(el.timer, 'textContent', left !== null ? `${left} s to finish the hole` : '');
    if (leadHole !== S.holeIndex) lead = null;
    let bk;
    if (toastT > 0) bk = 'toast';
    else if (left !== null && S.serverStatus !== 'sunk') {
      bk = 'timer';
      const html = lead && lead !== 'You' ? `<em>${esc(lead)}</em> holed out!` : lead === 'You' ? 'You holed out!' : 'Someone holed out!';
      if (el.msg.innerHTML !== html) el.msg.innerHTML = html;
      set(el.sub, 'textContent', '');
    }
    else if (left !== null) { bk = 'timer'; set(el.msg, 'textContent', 'You are in!'); set(el.sub, 'textContent', ''); }
    else bk = '';
    set(el.timer.style, 'display', bk === 'timer' ? '' : 'none');
    if (bk === 'timer') el.bannerPlank.classList.remove('bad');
    if (bk !== bannerKey) { bannerKey = bk; el.toast.style.opacity = bk && S.phase === 'playing' ? '1' : '0'; }
    if (bk && S.phase !== 'playing' && el.toast.style.opacity !== '0') el.toast.style.opacity = '0';
    // mini scoreboard: total points, this hole's strokes (best circled), in or not
    if (S.board) {
      const st = S.board.rows.map((r) => S.players.get(r.id)).map((p) => (p && p.stat === 'sunk' ? p.strokes : null));
      const best = bestOf(st);
      const rows = S.board.rows.map((r) => { const p = S.players.get(r.id); const s = p ? p.strokes : '';
        return `<tr><td class="nm"><span class="dot" style="background:${esc(r.color)}"></span>${esc(r.name)}${r.id === S.me ? ' <span class="you">·you</span>' : ''}${p && p.away ? ' <span class="pen">(away)</span>' : ''}</td><td class="n">${p && p.stat === 'sunk' && s === best ? `<span class="tr-circle">${s}</span>` : s}${p && p.stat === 'sunk' ? ' ✓' : ''}</td><td class="p">${r.total}</td></tr>`; }).join('');
      const html = `<h3><span>Hole ${S.holeIndex + 1}</span><span>pts</span></h3><table id="mp-mini-table">${rows}</table>`;
      if (html !== miniKey) { miniKey = html; el.mini.innerHTML = html; }
    }
    // name tags over the OTHER golfers: small planks in the player's colour
    // owner 2026-12-01: no tag over your own golfer; tags must not wobble when the camera turns, so project with
    // this frame's camera (its matrices are otherwise only refreshed at render time, one frame late)
    const W = app.canvas.clientWidth, H = app.canvas.clientHeight;
    app.camera.updateMatrixWorld();
    for (const p of S.players.values()) {
      const t = tags.get(p.id); if (!t) continue;
      const pos = p.golferPos;
      if (p.id === S.me || !pos || !p.golfer || !p.golfer.visible || final) { t.style.display = 'none'; continue; }
      v3.set(pos.x, pos.y + tagY(p), pos.z).project(app.camera);
      if (v3.z > 1 || v3.x < -1.1 || v3.x > 1.1 || v3.y < -1.1 || v3.y > 1.1) { t.style.display = 'none'; continue; }
      const away = p.away ? ` · away ${Math.max(0, Math.ceil((p.awayUntil - now) / 1000))} s` : '';
      const txt = `${esc(p.name)}${away}`;
      if (t.innerHTML !== txt) t.innerHTML = txt;
      set(t, 'className', `mp-tag tr-tag${p.id === S.me ? ' me' : ''}${p.away ? ' away' : ''}`);
      if (t.style.getPropertyValue('--c') !== p.color) t.style.setProperty('--c', p.color);
      t.style.display = 'block'; t.style.left = `${((v3.x + 1) / 2 * W).toFixed(1)}px`; t.style.top = `${((1 - v3.y) / 2 * H).toFixed(1)}px`;
    }
    // pin sign: an arrow-shaped plank floating just above the flag, its tip on the projected top of the flagstick
    // (replaces the 3D distance sprite); hidden when the flag is off-screen or behind the camera
    set(el.dist, 'textContent', S.serverStatus === 'sunk' ? 'In!' : fmtM(flow.distanceToCup()));
    if (f.view) {
      f.view.label.visible = false;
      const lp = f.view.label.position;
      v3.set(lp.x, topOfFlag(f.view), lp.z).project(app.camera);
      const onScreen = v3.z < 1 && v3.z > -1 && Math.abs(v3.x) < 1 && Math.abs(v3.y) < 1 && !f.flyover;
      set(el.pin.style, 'display', onScreen ? 'block' : 'none');
      if (onScreen) { el.pin.style.left = `${((v3.x + 1) / 2 * W).toFixed(1)}px`; el.pin.style.top = `${((1 - v3.y) / 2 * H - PIN_GAP).toFixed(1)}px`; }
    } else set(el.pin.style, 'display', 'none');
    // my ball marker when it's far or off screen
    const b = f.bRender, dist = Math.hypot(b.x - f.gRender.x, b.z - f.gRender.z);
    v3.set(b.x, b.y + 0.2, b.z).project(app.camera);
    const off = v3.z > 1 || Math.abs(v3.x) > 1 || Math.abs(v3.y) > 1;
    const showM = S.serverStatus === 'playing' && golfer.state !== 'addressing' && golfer.state !== 'swinging' && (dist > 18 || off || f.flyover);
    el.marker.style.display = showM ? 'block' : 'none';
    if (showM) {
      let sx = (v3.x + 1) / 2 * W, sy = (1 - v3.y) / 2 * H;
      if (off) { let dx = sx - W / 2, dy = sy - H / 2; if (v3.z > 1) { dx = -dx; dy = -dy; } const k = Math.min((W / 2 - 80) / Math.abs(dx || 1e-6), (H / 2 - 60) / Math.abs(dy || 1e-6)); sx = W / 2 + dx * k; sy = H / 2 + dy * k; }
      set(el.marker, 'textContent', `Your ball ${fmtM(dist)}`); el.marker.style.left = `${sx}px`; el.marker.style.top = `${sy}px`;
    }
    // capture, cross, power rod
    el.capture.style.display = look.active || showBoard ? 'none' : 'block';
    el.cross.style.display = look.active && golfer.state !== 'addressing' && !f.flyover ? 'block' : 'none';
    const sset = flow.sim.surfaceSettings, kept = sset ? sset.powerKept : 1;
    const aiming = golfer.state === 'addressing' || golfer.state === 'swinging';
    if (aiming) {
      const p = golfer.state === 'swinging' ? golfer.swing.power : golfer.power;
      const est = p > 0 ? gc.estimate(p, kept) : '';
      el.power.style.opacity = '1';
      el.fill.style.width = rodWidth(p * kept);
      set(el.est, 'textContent', estTag(est));
      set(el.label, 'textContent', `Power ${Math.round(p * kept * 100)}% · ${gc.current.name}${est ? ' · ' + est : ''}`);
      set(el.hint, 'textContent', golfer.state === 'swinging' ? '' : !look.active ? 'Click to capture the mouse, then aim' : f.swingPhase === 'back' ? 'Pull back… then push forward' : f.swingPhase === 'fwd' ? 'Push!' : 'Hold the left button, pull back, push forward');
    } else el.power.style.opacity = '0';
    let prompt = '';
    if (S.phase !== 'playing' || aiming) prompt = '';
    else if (f.flyover) prompt = 'Fly-over: <kbd>V</kbd> or move to go back';
    else if (S.serverStatus === 'sunk') prompt = left !== null ? 'You are in! Waiting for the others…' : 'You are in!';
    // owner 2026-12-01: no "ball in the air / rolling" sign; only "Ball moving…" when you are within E range of it
    else if (!flow.ball.atRest) prompt = Math.hypot(flow.ball.position.x - golfer.position.x, flow.ball.position.z - golfer.position.z) <= golfer.tuning.addressReach ? 'Ball moving…' : '';
    else if (f.near) prompt = 'Press <kbd>E</kbd> to address the ball';
    if (el.prompt.innerHTML !== prompt) el.prompt.innerHTML = prompt;
  }

  return { toast, firstIn, tagFor, untag, update, tagY, help, showBoard(on) { tabBoard = on; } };
}
