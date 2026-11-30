// Lobby DOM panel for feature 07a. Plain grey panel, no art. Re-renders from net.state on every network event.
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const CSS = `
#pl { position: fixed; left: 16px; top: 16px; bottom: 16px; width: 380px; max-width: calc(100vw - 32px); overflow: auto;
  background: #eef1f3; border: 2px solid #5f6a73; border-radius: 8px; padding: 14px 16px; box-sizing: border-box;
  pointer-events: auto; color: #1d2329; font: 14px/1.35 system-ui, sans-serif; }
#pl h1 { font-size: 20px; margin: 0 0 4px; }
#pl h2 { font-size: 13px; text-transform: uppercase; letter-spacing: .06em; color: #5f6a73; margin: 14px 0 6px; }
#pl .row { display: flex; gap: 6px; align-items: center; margin: 4px 0; }
#pl input[type=text], #pl input[type=number] { flex: 1; min-width: 0; padding: 6px 8px; border: 1px solid #8a949c; border-radius: 4px; font: inherit; background: #fff; }
#pl input[type=number] { width: 60px; flex: 0 0 60px; }
#pl button { padding: 6px 12px; border: 1px solid #5f6a73; border-radius: 4px; background: #d5dadf; font: inherit; cursor: pointer; }
#pl button:hover:not(:disabled) { background: #c3c9cf; }
#pl button:disabled { opacity: .45; cursor: default; }
#pl button.big { padding: 9px 16px; font-weight: 600; }
#pl button.on { background: #1d2329; color: #fff; }
#pl .sw { width: 22px; height: 22px; border-radius: 50%; border: 2px solid #fff; box-shadow: 0 0 0 1px #8a949c; cursor: pointer; padding: 0; }
#pl .sw.sel { box-shadow: 0 0 0 3px #1d2329; }
#pl .sw.taken { opacity: .25; cursor: default; }
#pl table { width: 100%; border-collapse: collapse; }
#pl td { padding: 5px 4px; border-bottom: 1px solid #d0d5da; vertical-align: middle; }
#pl .dot { display: inline-block; width: 14px; height: 14px; border-radius: 50%; vertical-align: -2px; }
#pl .tag { font-size: 11px; padding: 1px 5px; border-radius: 3px; background: #d5dadf; margin-left: 4px; }
#pl .ok { color: #1a7f37; font-weight: 600; }
#pl .muted { color: #6b757d; }
#pl .err { background: #f8d7da; border: 1px solid #c2414b; color: #7a1d24; border-radius: 4px; padding: 6px 8px; margin: 8px 0; }
#pl .note { background: #e0e5e9; border-radius: 4px; padding: 6px 8px; margin: 8px 0; }
#pl .empty { padding: 8px 0; color: #6b757d; }
#pl code { font-size: 12px; }
#pl .chars { display: flex; gap: 4px; align-items: center; margin: 2px 0 4px; }
#pl button.ch { padding: 1px 3px; width: 34px; height: 46px; background: #f3efe6; border: 2px solid transparent; border-radius: 6px; }
#pl button.ch img { width: 24px; height: 40px; object-fit: contain; display: block; }
#pl button.ch.sel { border-color: #1d2329; background: #fff; }
#pl .chsel { font-size: 12px; font-weight: 600; margin-left: 6px; }
#pl .chname { font-size: 11px; }
#pl #pl-members td { white-space: nowrap; padding-top: 3px; padding-bottom: 3px; }
#pl #pl-members button.pl-kick { padding: 2px 8px; font-size: 12px; }
#pl img.chicon { width: 10px; height: 18px; object-fit: contain; vertical-align: middle; margin-left: 2px; }
`;

const CHAR_NAMES = { rambler: 'The Rambler', puddle: 'Puddle', pro: 'The Pro', brock: 'Brock' };

export function mountLobbyUI(hud, net, { onChange, onGameStart } = {}) {
  const S = net.state;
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
    let html = `<h1>Party lobby</h1><div class="row">${status}</div>${err}${msg}`;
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
      html += `<h2>Party</h2><div class="row"><b id="pl-partyname" style="font-size:17px">${esc(p.name)}</b><span class="muted">${p.members.length}/${p.max}</span></div>
        <table id="pl-members">${p.members.map((m) => `<tr data-id="${esc(m.id)}">
          <td style="width:34px;white-space:nowrap"><span class="dot" style="background:${esc(m.color)}"></span>${m.character ? `<img class="chicon" src="/features/07a-party-lobby/portraits/${esc(m.character)}.png" title="${esc(CHAR_NAMES[m.character] || m.character)}" alt="">` : ''}</td>
          <td><b>${esc(m.name)}</b>${m.id === S.id ? '<span class="tag">you</span>' : ''}${m.host ? '<span class="tag">host</span>' : ''}</td>
          <td class="pl-ready">${m.ready ? '<span class="ok">ready</span>' : '<span class="muted">not ready</span>'}</td>
          <td class="pl-ping muted" style="text-align:right">@@PING@@</td>
          <td style="width:50px;text-align:right">${amHost && m.id !== S.id ? `<button class="pl-kick" data-id="${esc(m.id)}">Kick</button>` : ''}</td></tr>`).join('')}</table>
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
    return `<div class="chars" id="pl-chars">${chars.map((k) => `<button class="ch ${k === mine ? 'sel' : ''}" data-char="${k}" title="${CHAR_NAMES[k] || k}"><img src="/features/07a-party-lobby/portraits/${k}.png" alt="${CHAR_NAMES[k] || k}"></button>`).join('')}<span class="chsel">${CHAR_NAMES[mine] || mine}</span></div>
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
