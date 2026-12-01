// Lobby DOM panel for feature 07a (restyled in feature A2, in the owner-approved A2 walnut). Re-renders from net.state on every network event.
import { useTrail } from '../../core/ui/trail.js';
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Feature A2 (#24): the lobby in the A2 "trail signs" look (core/ui/trail.js, the same walnut, bevel, nails and cream
// text as the in-game signs): a free-standing wooden board on the left holding the
// party list as planks, big character cards with the four portraits, a colour picker, and the members on a pinned
// paper card with ready ticks. Ids, classes and texts the tests read are unchanged.
const CSS = `
#pl { position: fixed; left: 1.2em; top: 1.2em; bottom: 1.2em; width: 36em; max-width: calc(100vw - 2.4em); overflow: auto;
  font-size: clamp(12px, 1.6667vh, 20px); padding: 1.2em 1.4em; box-sizing: border-box; pointer-events: auto; color: var(--tr-cream); font-family: var(--tr-sign); line-height: 1.35;
  border-radius: calc(12 * var(--tu)); box-shadow: var(--tr-bevel), var(--tr-lift);
  background: var(--tr-wood-bg);
  text-shadow: 0 2px 0 rgba(0,0,0,.6); scrollbar-color: #3a2414 transparent; }
/* nails in the board's top corners, as on the signs */
#pl::before, #pl::after { content: ""; position: absolute; top: calc(14 * var(--tu)); width: calc(9 * var(--tu)); height: calc(9 * var(--tu)); border-radius: 50%;
  background: radial-gradient(circle at 35% 35%,#b9a27a,#6d5a3c 55%,#3a2c1a); box-shadow: 0 1px 0 rgba(255,220,170,.2), 0 0 0 1px rgba(0,0,0,.5); }
#pl::before { left: calc(12 * var(--tu)); } #pl::after { right: calc(12 * var(--tu)); }
#pl * { box-sizing: border-box; }
#pl h1 { font-size: 2em; margin: 0 0 .1em; letter-spacing: .03em; }
#pl h2 { font-size: .95em; text-transform: uppercase; letter-spacing: .14em; color: var(--tr-cream-dim); margin: 1.1em 0 .45em; font-weight: normal; }
#pl .row { display: flex; gap: .45em; align-items: center; margin: .3em 0; flex-wrap: wrap; }
#pl input[type=text], #pl input[type=number] { flex: 1; min-width: 0; padding: .45em .6em; border: 0; border-radius: .4em; font: 1.05em var(--tr-hand);
  background: var(--tr-paper); color: var(--tr-ink); box-shadow: inset 0 2px 3px rgba(0,0,0,.25); text-shadow: none; }
#pl input[type=number] { width: 4.6em; flex: 0 0 4.6em; font-family: var(--tr-sign); }
#pl button { padding: .4em .9em; border: 0; border-radius: .45em; font: 1em var(--tr-sign); cursor: pointer; color: var(--tr-cream); text-shadow: 0 1px 0 rgba(0,0,0,.6);
  background: linear-gradient(180deg,rgba(122,82,48,.25),rgba(0,0,0,.2)), var(--tr-wood) 30% 60%/calc(512 * var(--tu)) calc(256 * var(--tu));
  box-shadow: inset 0 1px 0 rgba(255,214,160,.25), inset 0 0 0 1px rgba(20,10,4,.6), 0 .2em 0 #22140a, 0 .3em .6em rgba(0,0,0,.35); }
#pl button:hover:not(:disabled) { background: linear-gradient(180deg,rgba(138,93,52,.4),rgba(0,0,0,.05)), var(--tr-wood) 30% 60%/calc(512 * var(--tu)) calc(256 * var(--tu)); color: #fff; }
#pl button:disabled { opacity: .45; cursor: default; }
#pl button.big { padding: .6em 1.3em; font-size: 1.2em; font-weight: bold; }
/* #22: the Ready button keeps dark text on cream, also on hover */
#pl button.on, #pl button.on:hover:not(:disabled) { background: linear-gradient(180deg, #fffbe9, var(--tr-cream)); color: var(--tr-ink); text-shadow: none; box-shadow: 0 .2em 0 #b9a77e, 0 .3em .6em rgba(30,15,5,.3); }
#pl button.on:hover:not(:disabled) { background: linear-gradient(180deg, #fff, #f3e6c4); }
#pl #pl-start:not(:disabled) { background: linear-gradient(180deg, #6fbf45, #3f8a28); box-shadow: 0 .2em 0 #2a5c1a, 0 .3em .6em rgba(30,15,5,.3); }
#pl #pl-start:hover:not(:disabled) { background: linear-gradient(180deg, #7fd052, #4a9a30); color: #fff; }
#pl .sw { width: 2em; height: 2em; border-radius: 50%; border: 3px solid var(--tr-cream); box-shadow: 0 2px 0 rgba(40,20,5,.5); cursor: pointer; padding: 0; }
#pl .sw:hover:not(:disabled) { filter: brightness(1.1); }
#pl .sw.sel { box-shadow: 0 0 0 3px var(--tr-ink), 0 0 0 5px var(--tr-cream); }
#pl .sw.taken { opacity: .25; cursor: default; }
#pl table { width: 100%; border-collapse: collapse; }
#pl td { padding: .4em .3em; vertical-align: middle; }
#pl .dot { display: inline-block; width: .9em; height: .9em; border-radius: 50%; vertical-align: -.1em; border: 1px solid rgba(0,0,0,.35); }
#pl .tag { font-size: .7em; padding: .05em .45em; border-radius: .3em; background: rgba(60,30,10,.18); margin-left: .35em; font-family: var(--tr-sign); letter-spacing: .05em; text-transform: uppercase; vertical-align: .15em; }
#pl .ok { color: #a6dc7a; font-weight: bold; } /* light green on the walnut; the paper card keeps the dark leaf green */
#pl .pl-card .ok { color: #2f7a2a; }
#pl .ok::before { content: "✔ "; }
#pl .muted { opacity: .75; }
#pl .err { background: #f6d6cc; color: #7a1d14; border-radius: .4em; padding: .45em .6em; margin: .5em 0; text-shadow: none; font-family: var(--tr-hand); }
#pl .note { background: var(--tr-paper); color: var(--tr-ink); border-radius: .4em; padding: .45em .6em; margin: .5em 0; text-shadow: none; font-family: var(--tr-hand); }
#pl .empty { padding: .6em 0; opacity: .8; font-style: italic; }
#pl code { font-size: .85em; }
/* the party board: each party is a plank */
#pl #pl-list { border-collapse: separate; border-spacing: 0 .45em; }
#pl #pl-list td { background: linear-gradient(180deg,rgba(255,225,180,.14),rgba(0,0,0,.18)), var(--tr-wood) 0 40%/calc(512 * var(--tu)) calc(256 * var(--tu)); }
#pl #pl-list td:first-child { border-radius: .5em 0 0 .5em; padding-left: .8em; } #pl #pl-list td:last-child { border-radius: 0 .5em .5em 0; padding-right: .6em; }
#pl #pl-list tr td { box-shadow: inset 0 1px 0 rgba(255,214,160,.2), inset 0 -2px 0 rgba(0,0,0,.4), 0 .2em 0 #22140a; }
#pl #pl-list b { font-size: 1.15em; }
#pl #pl-list .muted { font-size: .85em; }
/* character picker: four big portrait cards */
#pl .chars { display: grid; grid-template-columns: repeat(4, 1fr); gap: .5em; margin: .2em 0 .5em; }
#pl button.ch { padding: .35em .2em .3em; height: auto; background: var(--tr-paper); color: var(--tr-ink); text-shadow: none; border: 3px solid transparent; border-radius: .6em;
  display: flex; flex-direction: column; align-items: center; gap: .2em; box-shadow: 0 .25em 0 #b9a77e, 0 .35em .6em rgba(30,15,5,.3); }
#pl button.ch:hover:not(:disabled) { background: #fffbe9; color: var(--tr-ink); }
#pl button.ch img { width: 100%; height: 5.6em; object-fit: contain; display: block; }
#pl button.ch .chname { font-size: .8em; font-family: var(--tr-sign); white-space: nowrap; }
#pl button.ch.sel { border-color: var(--tr-flag); background: #fffbe9; transform: translateY(-.15em); }
#pl #pl-colors { gap: .55em; margin: .5em 0; }
/* the members on a pinned paper card */
#pl .pl-card { margin: .7em 0 .3em; color: var(--tr-ink); text-shadow: none; padding: 1em 1em .5em; transform: rotate(-.8deg); }
#pl .pl-card h3 { font-size: 1.3em; }
#pl #pl-members td { white-space: nowrap; padding-top: 0; padding-bottom: 0; font-size: 1em; height: 1.55em; }
#pl #pl-members { table-layout: fixed; }
#pl #pl-members td:nth-child(1) { width: 2.7em !important; } #pl #pl-members td:nth-child(3) { width: 4.6em; } #pl #pl-members td:nth-child(4) { width: 3em; } #pl #pl-members td:nth-child(5) { width: 3em !important; }
#pl #pl-members td:nth-child(2) { overflow: hidden; text-overflow: ellipsis; }
#pl #pl-members td:nth-child(2) b { display: inline-block; max-width: 7.2em; overflow: hidden; text-overflow: ellipsis; vertical-align: bottom; }
#pl #pl-members .muted { opacity: .55; }
#pl #pl-members button.pl-kick { padding: .15em .6em; font-size: .75em; }
#pl img.chicon { width: 1.1em; height: 1.5em; object-fit: contain; vertical-align: middle; margin-left: .2em; }
#pl #pl-lagstate { font-size: .9em; }
/* inside a party the panel must fit 8 members + the latency test at 720p: smaller portrait cards */
#pl .pl-card ~ .chars button.ch img { height: 3.4em; }
#pl .pl-card ~ .chars { margin-bottom: .3em; }
#pl #pl-members .tag { font-size: .55em; padding: .05em .3em; }
#pl #pl-members .pl-ping { font-size: .75em; font-family: var(--tr-sign); }
#pl #pl-members .pl-ready { font-size: .9em; }
`;

const CHAR_NAMES = { rambler: 'The Rambler', puddle: 'Puddle', pro: 'The Pro', brock: 'Brock' };

export function mountLobbyUI(hud, net, { onChange, onGameStart } = {}) {
  const S = net.state;
  useTrail(hud);
  const style = document.createElement('style'); style.textContent = CSS; document.head.appendChild(style);
  const el = document.createElement('div'); el.id = 'pl'; hud.appendChild(el);
  let lastKey = '', note = null, noteUntil = 0, starting = null, editing = false;

  function flash(text, ms = 5000) { note = text; noteUntil = performance.now() + ms; render(); }
  function pingText(ms) { return ms == null ? '--' : ms + ' ms'; }

  function render() {
    // don't rebuild while the player is typing in a field, or the caret jumps
    const a = document.activeElement;
    if (a && el.contains(a) && a.tagName === 'INPUT') { editing = true; return; }
    editing = false;
    const p = S.party;
    const err = S.lastError ? `<div class="err" id="pl-err">${esc(S.lastError)}</div>` : '';
    const msg = note && performance.now() < noteUntil ? `<div class="note" id="pl-note">${esc(note)}</div>` : '';
    const status = S.connected ? `<span class="ok">online</span> · ping <b id="pl-myping"></b>` : '<span class="muted">connecting…</span>';
    let html = `<h1>Golf with friends</h1><div class="row">${status}</div>${err}${msg}`;
    if (starting) {
      html += `<div class="note" id="pl-starting">Game starting with ${starting.players.length} player(s)… loading the hole.</div>`;
    } else if (!p) {
      html += `<h2>You</h2>${youHtml(null)}
        <h2>Create a party</h2>
        <div class="row"><input type="text" id="pl-pname" maxlength="24" placeholder="${esc(S.name)}'s party"><button id="pl-create" class="big" ${S.connected ? '' : 'disabled'}>Create</button></div>
        <h2>Parties (${S.parties.length})</h2>${listHtml()}`;
    } else {
      const me = p.members.find((m) => m.id === S.id);
      const amHost = p.hostId === S.id;
      const allReady = p.members.every((m) => m.ready || m.host); // the host doesn't need to ready up
      html += `<div class="tr-card pl-card"><h3><b id="pl-partyname">${esc(p.name)}</b><span class="muted">${p.members.length}/${p.max}</span></h3>
        <table id="pl-members">${p.members.map((m) => `<tr data-id="${esc(m.id)}">
          <td style="width:34px;white-space:nowrap"><span class="dot" style="background:${esc(m.color)}"></span>${m.character ? `<img class="chicon" src="/features/07a-party-lobby/portraits/${esc(m.character)}.png" title="${esc(CHAR_NAMES[m.character] || m.character)}" alt="">` : ''}</td>
          <td><b>${esc(m.name)}</b>${m.id === S.id ? '<span class="tag">you</span>' : ''}${m.host ? '<span class="tag">host</span>' : ''}</td>
          <td class="pl-ready">${m.ready ? '<span class="ok">ready</span>' : '<span class="muted">not ready</span>'}</td>
          <td class="pl-ping muted" style="text-align:right">@@PING@@</td>
          <td style="width:3.5em;text-align:right">${amHost && m.id !== S.id ? `<button class="pl-kick" data-id="${esc(m.id)}">Kick</button>` : ''}</td></tr>`).join('')}</table></div>
        <h2>You</h2>${youHtml(p)}
        <div class="row" style="margin-top:12px">
          <button id="pl-ready" class="big ${me && me.ready ? 'on' : ''}">${me && me.ready ? 'Ready ✓' : 'Ready up'}</button>
          ${amHost ? `<button id="pl-start" class="big" ${allReady ? '' : 'disabled'} title="${allReady ? '' : 'Everyone else must be ready'}">Start</button>` : `<span class="muted">Waiting for the host to start</span>`}
          <span style="flex:1"></span><button id="pl-leave">Leave</button></div>
        ${amHost && !allReady ? '<div class="muted">Start unlocks when everyone else is ready.</div>' : ''}`;
    }
    html += `<h2>Latency test</h2>
      <div class="row"><span style="white-space:nowrap">Fake lag</span><input type="number" id="pl-lag" min="0" max="2000" step="10" value="${S.fakeLag}"><span style="white-space:nowrap">ms ±</span><input type="number" id="pl-jit" min="0" max="1000" step="10" value="${S.fakeJitter}"><button id="pl-lagapply">Apply</button></div>
      <div class="muted" id="pl-lagstate">${S.fakeLag || S.fakeJitter ? `This tab adds ${S.fakeLag} ms ± ${S.fakeJitter} ms each way.` : 'Off for this tab.'}${S.serverLag || S.serverJitter ? ` Server adds ${S.serverLag} ms ± ${S.serverJitter} ms.` : ''}</div>`;
    if (S.lan && S.lan.length) html += `<h2>Friends on your network</h2>${S.lan.map((u) => `<div><code>${esc(u)}/?island=party</code></div>`).join('')}`;
    // pings change every second: patch them in place instead of rebuilding (a rebuild under the mouse can eat a click)
    const pings = p ? p.members.map((m) => pingText(m.ping)) : [];
    if (html !== lastKey) { lastKey = html; let i = 0; el.innerHTML = html.replace(/@@PING@@/g, () => esc(pings[i++])); }
    else el.querySelectorAll('.pl-ping').forEach((td, i) => { if (td.textContent !== pings[i]) td.textContent = pings[i]; });
    const mp = el.querySelector('#pl-myping'); if (mp) mp.textContent = pingText(S.rttMs);
    onChange && onChange();
  }
  function youHtml(p) {
    const taken = new Set(p ? p.members.filter((m) => m.id !== S.id).map((m) => m.color) : []);
    const chars = (S.characters && S.characters.length ? S.characters : Object.keys(CHAR_NAMES));
    const mine = S.character || chars[0];
    return `<div class="chars" id="pl-chars">${chars.map((k) => `<button class="ch ${k === mine ? 'sel' : ''}" data-char="${k}" title="${CHAR_NAMES[k] || k}"><img src="/features/07a-party-lobby/portraits/${k}.png" alt=""><span class="chname">${CHAR_NAMES[k] || k}</span></button>`).join('')}</div>
      <div class="row"><input type="text" id="pl-name" maxlength="16" value="${esc(S.name)}"><button id="pl-rename">Rename</button></div>
      <div class="row" id="pl-colors">${(S.colors || []).map((c) => `<button class="sw ${c === S.color ? 'sel' : ''} ${taken.has(c) ? 'taken' : ''}" data-color="${c}" style="background:${c}" ${taken.has(c) ? 'disabled' : ''} title="${taken.has(c) ? 'taken' : c}"></button>`).join('')}</div>`;
  }
  function listHtml() {
    if (!S.parties.length) return '<div class="empty" id="pl-list">No parties yet. Create one!</div>';
    return `<table id="pl-list">${S.parties.map((q) => {
      const full = q.players >= q.max, ing = q.state !== 'lobby';
      return `<tr data-id="${esc(q.id)}"><td><b>${esc(q.name)}</b><div class="muted">host ${esc(q.host)}</div></td>
        <td class="muted">${q.players}/${q.max}${ing ? ' · playing' : ''}</td>
        <td style="text-align:right"><button class="pl-join" data-id="${esc(q.id)}" title="${full ? 'full' : ''}">${full ? 'Full' : ing ? 'Playing' : 'Join'}</button></td></tr>`;
    }).join('')}</table>`;
  }

  el.addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b || b.disabled) return;
    S.lastError = null;
    if (b.id === 'pl-create') {
      const v = el.querySelector('#pl-pname').value.trim();
      el.querySelector('#pl-pname').blur();
      const r = await net.createParty(v || `${S.name}'s party`);
      if (r.error) S.lastError = r.text || r.error;
    } else if (b.classList.contains('pl-join')) {
      const r = await net.joinParty(b.dataset.id);
      if (r.error) S.lastError = r.text || 'Could not join (' + r.error + ').';
    } else if (b.id === 'pl-leave') { await net.leaveParty(); net.listParties(); }
    else if (b.id === 'pl-ready') { const me = S.party && S.party.members.find((m) => m.id === S.id); net.ready(!(me && me.ready)); }
    else if (b.id === 'pl-start') net.startGame();
    else if (b.classList.contains('pl-kick')) net.kick(b.dataset.id);
    else if (b.id === 'pl-rename') { const i = el.querySelector('#pl-name'); net.setName(i.value); i.blur(); }
    else if (b.dataset.char) net.setCharacter(b.dataset.char);
    else if (b.dataset.color) net.setColor(b.dataset.color);
    else if (b.id === 'pl-lagapply') {
      const lag = +el.querySelector('#pl-lag').value || 0, jit = +el.querySelector('#pl-jit').value || 0;
      document.activeElement && document.activeElement.blur();
      net.setFakeLag(lag, jit); flash(lag || jit ? `Fake lag on: ${lag} ms ± ${jit} ms each way.` : 'Fake lag off.');
    }
    render();
  });
  el.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    if (e.target.id === 'pl-name') el.querySelector('#pl-rename').click();
    if (e.target.id === 'pl-pname') el.querySelector('#pl-create').click();
    if (e.target.id === 'pl-lag' || e.target.id === 'pl-jit') el.querySelector('#pl-lagapply').click();
  });
  el.addEventListener('focusout', () => setTimeout(() => { if (editing) render(); }, 0));

  net.on((m) => {
    if (m.t === 'pong') { // cheap live update of my ping without a rebuild
      const x = el.querySelector('#pl-myping'); if (x) x.textContent = pingText(S.rttMs);
      return;
    }
    if (m.t === 'peer_left' && m.why === 'disconnected') flash(`${m.name} disconnected.`, 3000);
    if (m.t === 'peer_left' && m.why === 'kicked') flash(`${m.name} was kicked.`, 3000);
    if (m.t === 'welcome' || m.t === 'connected' || m.t === 'disconnected') net.listParties();
    if (m.t === 'gameStart') { starting = m; onGameStart && onGameStart(m); }
    render();
  });
  if (S.connected) net.listParties();
  render();
  return { render, el };
}
