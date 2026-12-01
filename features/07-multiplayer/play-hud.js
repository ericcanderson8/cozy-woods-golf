// Feature 07 HUD (greybox, plain panels): hole / strokes / timer chips, prompts, the power bar, name tags over every
// golfer, a live mini scoreboard, and the full scoreboard between holes and at the end (the same data from the
// server on every screen). The D1 "trail signs" look comes with the art track, not here.
import * as THREE from 'three';
import { scoreName } from '../03-hole-flow/hole-flow.js';

const CSS = `
  .mp-top { position:absolute; left:50%; top:12px; transform:translateX(-50%); display:flex; gap:6px; }
  .mp-chip { background:rgba(29,35,41,.88); color:#fff; padding:6px 14px; border-radius:16px; font-size:15px; font-weight:600; white-space:nowrap; }
  .mp-chip b { font-size:19px; }
  .mp-chip.light { background:#fff; color:#1d2329; border:2px solid rgba(29,35,41,.88); }
  .mp-chip.timer { background:#c0392b; }
  .mp-chip:empty { display:none; }
  .mp-help { position:absolute; left:12px; top:12px; background:rgba(255,255,255,.88); padding:8px 12px; border-radius:6px; font-size:13px; line-height:1.5; max-width:270px; }
  .mp-mini { position:absolute; right:12px; top:12px; background:rgba(255,255,255,.9); border-radius:8px; padding:6px 8px; font-size:13px; min-width:190px; }
  .mp-mini table { border-collapse:collapse; width:100%; }
  .mp-mini td { padding:2px 4px; white-space:nowrap; }
  .mp-mini td.n { text-align:right; font-variant-numeric:tabular-nums; }
  .mp-dot { display:inline-block; width:11px; height:11px; border-radius:50%; vertical-align:-1px; margin-right:4px; border:1px solid rgba(0,0,0,.3); }
  .mp-prompt { position:absolute; left:50%; bottom:96px; transform:translateX(-50%); font-size:17px; font-weight:700; color:#fff; background:rgba(29,35,41,.8); padding:7px 16px; border-radius:10px; white-space:nowrap; }
  .mp-prompt:empty { display:none; }
  .mp-prompt kbd { background:#ffd21f; color:#1d2329; border-radius:5px; padding:1px 8px; font:inherit; }
  .mp-toast { position:absolute; left:50%; top:60px; transform:translateX(-50%); padding:10px 20px; border-radius:10px; font-size:20px; font-weight:800; opacity:0; transition:opacity .25s; color:#fff; text-align:center; }
  .mp-toast small { display:block; font-size:14px; font-weight:600; opacity:.9; }
  .mp-power { position:absolute; left:50%; bottom:30px; transform:translateX(-50%); width:340px; text-align:center; transition:opacity .12s; }
  .mp-power .bar { height:20px; background:rgba(29,35,41,.75); border:2px solid #fff; border-radius:11px; overflow:hidden; }
  .mp-power .fill { height:100%; width:0%; background:#ffd21f; }
  .mp-power .label { margin-top:4px; font-size:15px; font-weight:700; color:#1d2329; text-shadow:0 1px 0 #fff; }
  .mp-capture { position:absolute; left:50%; top:50%; transform:translate(-50%,-50%); background:rgba(29,35,41,.86); color:#fff; padding:14px 24px; border-radius:12px; font-size:18px; font-weight:700; text-align:center; }
  .mp-capture small { display:block; font-size:13px; font-weight:500; opacity:.85; margin-top:4px; }
  .mp-cross { position:absolute; left:50%; top:50%; width:6px; height:6px; margin:-3px 0 0 -3px; border-radius:50%; background:rgba(255,255,255,.85); box-shadow:0 0 0 1px rgba(29,35,41,.6); }
  .mp-tag { position:absolute; left:0; top:0; transform:translate(-50%,-100%); background:rgba(29,35,41,.82); color:#fff; border-radius:9px; padding:2px 8px 2px 6px; font-size:13px; font-weight:700; white-space:nowrap; display:none; }
  .mp-tag.me { background:#fff; color:#1d2329; border:2px solid #1d2329; }
  .mp-tag.away { opacity:.6; }
  .mp-marker { position:absolute; left:0; top:0; transform:translate(-50%,-50%); background:#fff; color:#1d2329; border:2px solid #1d2329; border-radius:10px; padding:2px 9px; font-size:13px; font-weight:800; white-space:nowrap; display:none; }
  .mp-board { position:absolute; inset:0; display:none; align-items:center; justify-content:center; background:rgba(29,35,41,.4); pointer-events:auto; }
  .mp-board .box { background:#fff; border-radius:14px; padding:18px 26px; min-width:420px; max-width:calc(100vw - 32px); box-shadow:0 10px 40px rgba(0,0,0,.3); text-align:center; }
  .mp-board h2 { margin:0 0 4px; font-size:28px; }
  .mp-board .sub { color:#4a535c; margin-bottom:10px; }
  .mp-board table { border-collapse:collapse; margin:0 auto; font-size:15px; }
  .mp-board th, .mp-board td { padding:5px 10px; border-bottom:1px solid #d0d5da; white-space:nowrap; }
  .mp-board th { font-size:12px; text-transform:uppercase; letter-spacing:.05em; color:#5f6a73; }
  .mp-board td.n { text-align:center; font-variant-numeric:tabular-nums; }
  .mp-board td.tot { font-weight:800; font-size:18px; }
  .mp-board .pen { color:#b23a2b; font-size:12px; }
  .mp-board button { margin-top:14px; padding:9px 18px; font:600 15px system-ui, sans-serif; border:1px solid #5f6a73; border-radius:6px; background:#d5dadf; cursor:pointer; }
  .mp-wait { position:absolute; left:50%; top:45%; transform:translate(-50%,-50%); background:#fff; padding:16px 26px; border-radius:12px; font-size:17px; text-align:center; pointer-events:auto; }
`;
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtM = (d) => `${d < 10 ? d.toFixed(1) : Math.round(d)} m`;

export function mountPlayHud(app, S, { backToLobby }) {
  const style = document.createElement('style'); style.textContent = CSS; document.head.appendChild(style);
  app.hud.insertAdjacentHTML('beforeend', `
    <div class="mp-help" id="mp-help"><b>Party game</b> (feature 07)<br>
      <b>Click</b> to capture the mouse · <b>Esc</b> frees it<br>
      <b>WASD</b> walk · <b>Shift</b> run · <b>Space</b> jump<br>
      <b>E</b> by your ball: address it · <b>1/2/3</b>: club · <b>scroll</b>: zoom<br>
      <b>Hold left button, pull back</b>, release to hit<br>
      <b>V</b> fly over · hold <b>Tab</b>: scoreboard</div>
    <div class="mp-top"><div class="mp-chip" id="mp-hole"></div><div class="mp-chip light" id="mp-strokes"></div><div class="mp-chip" id="mp-dist"></div><div class="mp-chip timer" id="mp-timer"></div></div>
    <div class="mp-mini" id="mp-mini"></div>
    <div class="mp-toast" id="mp-toast"></div>
    <div class="mp-cross" id="mp-cross"></div>
    <div class="mp-marker" id="mp-marker"></div>
    <div id="mp-tags"></div>
    <div class="mp-prompt" id="mp-prompt"></div>
    <div class="mp-power" id="mp-power" style="opacity:0"><div class="bar"><div class="fill" id="mp-fill"></div></div><div class="label" id="mp-label"></div></div>
    <div class="mp-capture" id="mp-capture">Click to play<small>the mouse looks around · Esc frees the cursor</small></div>
    <div class="mp-board" id="mp-board"><div class="box" id="mp-board-box"></div></div>
    <div class="mp-wait" id="mp-wait">Joining the game…</div>`);
  const $ = (id) => document.getElementById(id);
  const el = { hole: $('mp-hole'), strokes: $('mp-strokes'), dist: $('mp-dist'), timer: $('mp-timer'), mini: $('mp-mini'), toast: $('mp-toast'), cross: $('mp-cross'), marker: $('mp-marker'), tags: $('mp-tags'), prompt: $('mp-prompt'), power: $('mp-power'), fill: $('mp-fill'), label: $('mp-label'), capture: $('mp-capture'), board: $('mp-board'), box: $('mp-board-box'), wait: $('mp-wait') };
  el.box.addEventListener('click', (e) => { if (e.target.closest('#mp-lobby')) backToLobby(); });
  el.wait.addEventListener('click', (e) => { if (e.target.closest('#mp-lobby')) backToLobby(); });
  let toastT = 0, tabBoard = false, boardKey = '', miniKey = '';
  const tags = new Map();
  const v3 = new THREE.Vector3();

  function toast(text, sub, color, secs = 2.4) {
    el.toast.innerHTML = `${esc(text)}${sub ? `<small>${esc(sub)}</small>` : ''}`;
    el.toast.style.background = color; el.toast.style.opacity = '1'; toastT = secs;
  }
  function tagFor(p) {
    let t = tags.get(p.id);
    if (!t) { t = document.createElement('div'); t.className = 'mp-tag'; t.dataset.id = p.id; el.tags.appendChild(t); tags.set(p.id, t); }
    t.dataset.id = p.id;
    return t;
  }
  // just above this character's head (owner 2026-12-01: 2.15 m floated far above the shorter characters)
  const tagY = (p) => (p.golfer && p.golfer.userData.height ? p.golfer.userData.height : 1.85) + 0.3;
  function untag(p) { const t = tags.get(p.id); if (t) { t.remove(); tags.delete(p.id); } }

  function boardHtml(final) {
    const b = S.board; if (!b) return '';
    const hi = b.holes.length;
    const head = `<tr><th></th><th>Player</th>${b.holes.map((h, i) => `<th>${i + 1}<br><span style="font-weight:400">par ${h.par}</span></th>`).join('')}<th>Points</th></tr>`;
    const rows = b.rows.map((r, i) => `<tr data-id="${esc(r.id)}"><td class="n">${i + 1}</td><td style="text-align:left"><span class="mp-dot" style="background:${esc(r.color)}"></span><b>${esc(r.name)}</b>${r.id === S.me ? ' (you)' : ''}${r.away ? ' <span class="pen">away</span>' : ''}</td>${
      r.holes.slice(0, hi).map((h, k) => `<td class="n">${h ? `${h.strokes} <span style="color:#5f6a73">(${h.pts >= 0 ? '+' : ''}${h.pts})</span>${h.penalty ? '<div class="pen">not in: penalty</div>' : `<div style="font-size:11px;color:#5f6a73">${ordinal(h.place)} · ${scoreName(h.strokes, b.holes[k].par)}</div>`}` : '–'}</td>`).join('')
    }<td class="n tot">${r.total}</td></tr>`).join('');
    const holeNo = S.holeIndex + 1;
    const title = final ? `${b.rows[0] ? esc(b.rows[0].name) + ' wins!' : 'Final scores'}` : S.phase === 'scores' ? `Hole ${holeNo} done` : 'Scoreboard';
    const sub = final ? 'Final scores after the course' : S.phase === 'scores' ? `Next hole in <b id="mp-next">${Math.max(0, Math.ceil((S.phaseEnd - (window.game?.play?.net.serverTime() || Date.now())) / 1000))}</b> s` : 'Points: finish order 5/4/3/2/1 + strokes vs par (eagle +3, birdie +2, par +1, bogey 0, worse −1)';
    return `<h2 id="mp-board-title">${title}</h2><div class="sub">${sub}</div><table id="mp-board-table">${head}${rows}</table>${final ? '<button id="mp-lobby">Back to the lobby</button>' : ''}`;
  }
  const ordinal = (n) => (n === 1 ? '1st' : n === 2 ? '2nd' : n === 3 ? '3rd' : `${n}th`);

  function update(dt, f) {
    if (toastT > 0) { toastT -= dt; if (toastT <= 0) el.toast.style.opacity = '0'; }
    // waiting / no game
    if (S.phase === 'nogame') { el.wait.innerHTML = `${esc(S.error || 'No game here.')}<br><button id="mp-lobby" style="margin-top:10px">Go to the lobby</button>`; el.wait.style.display = 'block'; return; }
    el.wait.style.display = f ? 'none' : 'block';
    if (!f) return;
    const now = window.game.play.net.serverTime();
    const { flow, golfer, gc, look } = f;
    // board overlay
    const showBoard = S.phase === 'scores' || S.phase === 'final' || tabBoard;
    el.board.style.display = showBoard ? 'flex' : 'none';
    if (showBoard) {
      const html = boardHtml(S.phase === 'final');
      const key = html.replace(/<b id="mp-next">\d+<\/b>/, '');
      if (key !== boardKey || !el.box.innerHTML) { boardKey = key; el.box.innerHTML = html; }
      const nx = document.getElementById('mp-next');
      if (nx) nx.textContent = String(Math.max(0, Math.ceil((S.phaseEnd - now) / 1000)));
    }
    // chips
    el.hole.innerHTML = `Hole ${S.holeIndex + 1}/${S.board ? S.board.holes.length : '?'} <span style="opacity:.75">· Par ${flow.hole.par}</span>`;
    el.strokes.innerHTML = `Strokes <b>${f.strokes}</b>`;
    el.dist.textContent = S.serverStatus === 'sunk' ? 'In the hole' : `Ball ${fmtM(flow.distanceToCup())} from the cup`;
    const left = S.timerEnd && S.phase === 'playing' ? Math.max(0, Math.ceil((S.timerEnd - now) / 1000)) : null;
    el.timer.textContent = left !== null ? `${left} s left` : '';
    // mini scoreboard: total points, this hole's strokes, in or not
    if (S.board) {
      const rows = S.board.rows.map((r) => { const p = S.players.get(r.id); return `<tr><td><span class="mp-dot" style="background:${esc(r.color)}"></span>${esc(r.name)}${r.id === S.me ? ' ·you' : ''}${p && p.away ? ' (away)' : ''}</td><td class="n">${p ? p.strokes : ''}${p && p.stat === 'sunk' ? ' ✓' : ''}</td><td class="n"><b>${r.total}</b></td></tr>`; }).join('');
      const html = `<table id="mp-mini-table"><tr style="font-size:11px;color:#5f6a73"><td>Player</td><td class="n">Strokes</td><td class="n">Pts</td></tr>${rows}</table>`;
      if (html !== miniKey) { miniKey = html; el.mini.innerHTML = html; }
    }
    // name tags over every golfer
    // owner 2026-12-01: no tag over your own golfer; tags must not wobble when the camera turns, so project with
    // this frame's camera (its matrices are otherwise only refreshed at render time, one frame late)
    const W = app.canvas.clientWidth, H = app.canvas.clientHeight;
    app.camera.updateMatrixWorld();
    for (const p of S.players.values()) {
      const t = tags.get(p.id); if (!t) continue;
      const pos = p.golferPos;
      if (p.id === S.me || !pos || !p.golfer || !p.golfer.visible) { t.style.display = 'none'; continue; }
      v3.set(pos.x, pos.y + tagY(p), pos.z).project(app.camera);
      if (v3.z > 1 || v3.x < -1.1 || v3.x > 1.1 || v3.y < -1.1 || v3.y > 1.1) { t.style.display = 'none'; continue; }
      const away = p.away ? ` · away ${Math.max(0, Math.ceil((p.awayUntil - now) / 1000))} s` : '';
      const txt = `<span class="mp-dot" style="background:${esc(p.color)}"></span>${esc(p.name)}${away}`;
      if (t.innerHTML !== txt) t.innerHTML = txt;
      t.className = `mp-tag${p.id === S.me ? ' me' : ''}${p.away ? ' away' : ''}`;
      t.style.display = 'block'; t.style.left = `${((v3.x + 1) / 2 * W).toFixed(1)}px`; t.style.top = `${((1 - v3.y) / 2 * H).toFixed(1)}px`;
    }
    // my ball marker when it's far or off screen
    const b = f.bRender, dist = Math.hypot(b.x - f.gRender.x, b.z - f.gRender.z);
    v3.set(b.x, b.y + 0.2, b.z).project(app.camera);
    const off = v3.z > 1 || Math.abs(v3.x) > 1 || Math.abs(v3.y) > 1;
    const showM = S.serverStatus === 'playing' && golfer.state !== 'addressing' && golfer.state !== 'swinging' && (dist > 18 || off || f.flyover);
    el.marker.style.display = showM ? 'block' : 'none';
    if (showM) {
      let sx = (v3.x + 1) / 2 * W, sy = (1 - v3.y) / 2 * H;
      if (off) { let dx = sx - W / 2, dy = sy - H / 2; if (v3.z > 1) { dx = -dx; dy = -dy; } const k = Math.min((W / 2 - 60) / Math.abs(dx || 1e-6), (H / 2 - 40) / Math.abs(dy || 1e-6)); sx = W / 2 + dx * k; sy = H / 2 + dy * k; }
      el.marker.textContent = `Your ball ${fmtM(dist)}`; el.marker.style.left = `${sx}px`; el.marker.style.top = `${sy}px`;
    }
    // capture, cross, power
    el.capture.style.display = look.active || showBoard ? 'none' : 'block';
    el.cross.style.display = look.active && golfer.state !== 'addressing' && !f.flyover ? 'block' : 'none';
    const sset = flow.sim.surfaceSettings, kept = sset ? sset.powerKept : 1;
    if (golfer.state === 'addressing' || golfer.state === 'swinging') {
      const p = golfer.state === 'swinging' ? golfer.swing.power : golfer.power;
      el.power.style.opacity = '1';
      el.fill.style.width = `${Math.round(p * kept * 100)}%`;
      el.label.textContent = `Power ${Math.round(p * kept * 100)}% · ${gc.current.name}${p > 0 ? ' · ' + gc.estimate(p, kept) : ''}`;
    } else el.power.style.opacity = '0';
    let prompt = '';
    if (S.phase !== 'playing') prompt = '';
    else if (f.flyover) prompt = 'Fly-over: <kbd>V</kbd> or move to go back';
    else if (S.serverStatus === 'sunk') prompt = left !== null ? 'You are in! Waiting for the others…' : 'You are in!';
    else if (golfer.state === 'addressing') prompt = !look.active ? 'Click to capture the mouse, then aim' : f.pulling ? 'Pull back for power, release to hit (right-click cancels)' : 'Mouse turns the aim · hold left button and pull back';
    else if (golfer.state === 'swinging') prompt = '';
    else if (!flow.ball.atRest) prompt = gc.inFlight ? 'Ball in the air…' : 'Ball rolling…';
    else if (f.near) prompt = 'Press <kbd>E</kbd> to address the ball';
    else prompt = `Run to your ball: ${fmtM(Math.hypot(flow.ball.position.x - golfer.position.x, flow.ball.position.z - golfer.position.z))}`;
    if (el.prompt.innerHTML !== prompt) el.prompt.innerHTML = prompt;
  }

  return { toast, tagFor, untag, update, tagY, showBoard(on) { tabBoard = on; } };
}
