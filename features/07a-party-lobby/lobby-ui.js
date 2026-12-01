// Lobby DOM for feature 07a. Feature A3 (owner-approved mock-up A "Clubhouse lawn", art/look-dev/ui/lobby/A.html):
// a game-menu layout over the 3D lobby stage (features/A3-lobby-stage/stage.js): a top-bar plank (title, Parties tab,
// your name, ping badge), name planks over each golfer, the party board bottom left, the Locker bottom right, the
// party board on the right, paper slips for notes and errors and a "Teeing off…" banner. No "dev" circle (owner):
// the latency test only shows with ?dev=1. Re-renders from net.state on every network event; every id, class and
// data- attribute the tests use is kept (#pl-members rows are the name planks over the golfers).
import { useTrail, esc } from '../../core/ui/trail.js';
import { seatList, placeLabels } from '../A3-lobby-stage/stage.js';

const U = (n) => `calc(${n} * var(--tu))`;
const CSS = `
#pl { position: fixed; inset: 0; pointer-events: none; color: var(--tr-cream); font-family: var(--tr-sign); line-height: 1.3; }
#pl > *, #pl .tag, #pl .tag * { pointer-events: auto; }
#pl button { font: inherit; cursor: pointer; }
#pl .wbtn { border: 0; border-radius: ${U(8)}; padding: ${U(8)} ${U(18)}; font-family: var(--tr-sign); font-size: ${U(17)}; color: var(--tr-cream);
  text-shadow: 0 1px 0 rgba(0,0,0,.6); background: linear-gradient(180deg,rgba(122,82,48,.25),rgba(0,0,0,.2)), var(--tr-wood) 30% 60%/${U(512)} ${U(256)};
  box-shadow: inset 0 1px 0 rgba(255,214,160,.25), inset 0 0 0 1px rgba(20,10,4,.6), 0 ${U(3)} 0 #22140a, 0 ${U(5)} ${U(10)} rgba(0,0,0,.35); white-space: nowrap; }
#pl .wbtn:hover:not(:disabled) { color: #fff; filter: brightness(1.12); }
#pl .wbtn.sm { font-size: ${U(13)}; padding: ${U(5)} ${U(11)}; }
#pl .wbtn:disabled { opacity: .45; cursor: default; }
#pl .tab.on, #pl .tab.on:hover:not(:disabled) { background: linear-gradient(180deg,#fffbe9,var(--tr-cream)); color: var(--tr-ink); text-shadow: none; box-shadow: 0 ${U(3)} 0 #b9a77e; }
#pl input.paper { border: 0; border-radius: ${U(7)}; padding: ${U(7)} ${U(10)}; font: ${U(18)} var(--tr-hand); width: ${U(190)};
  background: var(--tr-paper); color: var(--tr-ink); box-shadow: inset 0 2px 3px rgba(0,0,0,.25); }
#pl input.num { width: ${U(64)}; font-family: var(--tr-sign); font-size: ${U(15)}; }
/* ---- top bar: one long plank */
#pl .topbar { left: 0; right: 0; top: 0; height: ${U(72)}; border-radius: 0 0 ${U(10)} ${U(10)}; display: flex; align-items: center; gap: ${U(16)}; padding: 0 ${U(28)}; }
#pl .title { font-size: ${U(30)}; font-weight: bold; letter-spacing: ${U(.5)}; white-space: nowrap; }
#pl .title small { display: block; font-size: ${U(12)}; letter-spacing: ${U(3)}; color: var(--tr-cream-dim); font-weight: normal; text-transform: uppercase; margin-top: ${U(-2)}; }
#pl .tabs { display: flex; gap: ${U(8)}; margin-left: ${U(20)}; }
#pl .namebox { display: flex; align-items: center; gap: ${U(8)}; margin-left: auto; }
#pl .namebox label { font-size: ${U(12)}; letter-spacing: ${U(2.5)}; text-transform: uppercase; color: var(--tr-cream-dim); white-space: nowrap; }
#pl .round { width: ${U(50)}; height: ${U(50)}; border-radius: 50%; display: grid; place-items: center; flex: 0 0 auto; border: 0; color: var(--tr-cream); font-family: var(--tr-sign);
  background: radial-gradient(circle at 50% 40%,rgba(0,0,0,.05),rgba(0,0,0,.4)), var(--tr-wood) 40% 70%/${U(512)} ${U(256)};
  box-shadow: inset 0 2px 0 rgba(255,214,160,.2), inset 0 0 0 2px rgba(20,10,4,.6), 0 ${U(3)} 0 #22140a, 0 ${U(6)} ${U(10)} rgba(0,0,0,.4); text-shadow: 0 1px 0 rgba(0,0,0,.6); }
#pl .round.ping { font-size: ${U(11)}; line-height: 1.05; text-align: center; }
#pl .round.ping .live { color: #a6dc7a; display: block; }
#pl .round.ping .off { color: #ffc9b8; display: block; font-size: ${U(9)}; }
#pl #pl-myping { font-size: ${U(17)}; font-weight: bold; display: block; }
#pl #pl-myping small { display: block; font-size: ${U(11)}; font-weight: normal; }
/* ---- name planks over the golfers (#pl-members rows) */
#pl table.tags, #pl table.tags > tbody { display: contents; }
#pl .tag { position: absolute; left: -999px; top: 0; transform: translate(-50%, -100%); display: grid; grid-template-columns: auto auto auto; align-items: center; isolation: isolate; white-space: nowrap;
  padding: ${U(5)} ${U(14)} 0; font-size: ${U(19)}; font-weight: bold; color: var(--tr-cream); text-shadow: 0 2px 0 rgba(0,0,0,.6); }
#pl .tag > td { padding: 0; display: block; grid-row: 1; }
#pl .tag > td:nth-child(1) { grid-column: 1; } #pl .tag > td.nm { grid-column: 2; margin-left: ${U(8)}; } #pl .tag > td.kcell { grid-column: 3; margin-left: ${U(8)}; }
#pl .tag::before { content: ""; grid-row: 1; grid-column: 1 / -1; z-index: -1; align-self: stretch; margin: ${U(-5)} ${U(-14)}; border-radius: ${U(8)};
  background: var(--tr-wood-bg); box-shadow: var(--tr-bevel), 0 ${U(3)} 0 #3a2414, 0 ${U(6)} ${U(12)} rgba(0,0,0,.4); }
#pl .tag .nm { display: flex; align-items: center; gap: ${U(8)}; }
#pl .tag .nm b { max-width: 11em; overflow: hidden; text-overflow: ellipsis; }
#pl .tag .dot { display: block; width: ${U(12)}; height: ${U(12)}; border-radius: 50%; border: 2px solid var(--tr-cream); }
#pl .tag .chip { font-size: ${U(10)}; padding: ${U(2)} ${U(6)}; border-radius: ${U(4)}; background: rgba(246,234,208,.18); letter-spacing: ${U(1)}; text-transform: uppercase; font-weight: normal; }
#pl .tag .chip.host { background: var(--tr-brass); color: var(--tr-ink); text-shadow: none; }
#pl .tag .kick { font-size: ${U(11)}; padding: ${U(2)} ${U(8)}; }
#pl .tag .kcell:empty { display: none; }
#pl .tag > td.state { grid-row: 2; grid-column: 1 / -1; justify-self: center; margin-top: ${U(10)}; font-size: ${U(15)}; font-weight: normal; text-shadow: 0 1px 2px rgba(0,0,0,.9), 0 0 6px rgba(0,0,0,.5); }
#pl .tag .state .ok { color: #b9f08a; text-transform: capitalize; } #pl .tag .state .ok::before { content: "✔ "; }
#pl .tag .state .no { color: #ffc9b8; display: inline-block; } #pl .tag .state .no::first-letter { text-transform: uppercase; }
#pl .tag .state .pl-ping { color: var(--tr-cream); opacity: .85; margin-left: ${U(8)}; font-size: .85em; }
#pl .tag.you { font-size: ${U(22)}; }
#pl .tag.you::before { background: linear-gradient(180deg,#fffbe9,var(--tr-cream)); box-shadow: 0 ${U(3)} 0 #b9a77e, 0 ${U(6)} ${U(12)} rgba(0,0,0,.35); }
#pl .tag.you > td:not(.state) { color: var(--tr-ink); text-shadow: none; }
#pl .tag.you .dot { border-color: var(--tr-ink); }
#pl .tag.you .chip { background: rgba(43,28,18,.12); }
#pl .tag.you .chip.host { background: var(--tr-brass); }
#pl .tag.back { font-size: ${U(16)}; padding: ${U(4)} ${U(10)} 0; }
#pl .tag.back > td.nm, #pl .tag.back > td.kcell { margin-left: ${U(5)}; }
#pl .tag.back::before { margin: ${U(-4)} ${U(-10)}; }
#pl .tag.back > td.state { font-size: ${U(13.5)}; margin-top: ${U(6)}; }
#pl .tag.back .dot { width: ${U(9)}; height: ${U(9)}; }
/* empty slot: a round wooden "+" with a hint */
#pl .plus { position: absolute; left: -999px; transform: translate(-50%, -50%); text-align: center; pointer-events: none; }
#pl .plus .round { margin: 0 auto; font-size: ${U(30)}; font-weight: bold; width: ${U(46)}; height: ${U(46)}; opacity: .92; }
#pl .plus .hint { margin-top: ${U(6)}; font-size: ${U(13)}; color: var(--tr-cream); text-shadow: 0 1px 2px rgba(0,0,0,.9), 0 0 8px rgba(0,0,0,.6); white-space: nowrap; }
/* ---- bottom left: the party board */
#pl .modeboard { left: ${U(34)}; bottom: ${U(34)}; width: ${U(372)}; padding: ${U(26)} ${U(24)} ${U(22)}; border-radius: ${U(12)}; white-space: normal; }
#pl .modeboard .k { font-size: ${U(13)}; letter-spacing: ${U(3)}; text-transform: uppercase; color: var(--tr-cream-dim); }
#pl .modeboard h2 { margin: ${U(2)} 0 ${U(4)}; font-size: ${U(30)}; line-height: 1.1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#pl .modeboard .meta { display: flex; justify-content: space-between; font-size: ${U(16)}; color: var(--tr-cream-dim); margin-bottom: ${U(14)}; }
#pl .modeboard .meta b { color: var(--tr-cream); }
#pl .cta { display: block; width: 100%; border: 0; border-radius: ${U(12)}; padding: ${U(16)} 0 ${U(14)}; font-family: var(--tr-sign); font-weight: bold; font-size: ${U(40)}; letter-spacing: ${U(3)};
  color: var(--tr-ink); background: linear-gradient(180deg,#fffbe9,var(--tr-cream)); box-shadow: 0 ${U(6)} 0 #b9a77e, 0 ${U(10)} ${U(18)} rgba(20,10,4,.45); text-shadow: none; }
#pl .cta small { display: block; font-size: ${U(13)}; letter-spacing: ${U(2)}; font-weight: normal; opacity: .7; margin-top: ${U(2)}; }
#pl .cta:hover:not(:disabled) { background: linear-gradient(180deg,#fff,#f3e6c4); }
#pl .cta.go { background: linear-gradient(180deg,#7fd052,#3f8a28); color: #fff; text-shadow: 0 2px 0 rgba(0,0,0,.35); box-shadow: 0 ${U(6)} 0 #2a5c1a, 0 ${U(10)} ${U(18)} rgba(20,10,4,.45); }
#pl .cta.go:hover:not(:disabled) { background: linear-gradient(180deg,#8fdc62,#4a9a30); }
#pl .cta.on, #pl .cta.on:hover:not(:disabled) { background: linear-gradient(180deg,#e9f7c8,#c8e79a); color: var(--tr-ink); }
#pl .cta:disabled { filter: grayscale(.5) brightness(.85); cursor: default; }
#pl .cta + .cta { margin-top: ${U(14)}; }
#pl .cta.sm2 { font-size: ${U(22)}; padding: ${U(10)} 0 ${U(9)}; } #pl .cta.sm2 small { display: none; }
#pl .modeboard .row { display: flex; gap: ${U(10)}; align-items: center; margin-top: ${U(14)}; }
#pl .modeboard .row .hint { flex: 1; font-size: ${U(14)}; color: var(--tr-cream-dim); line-height: 1.25; }
#pl .modeboard input.paper { flex: 1; width: auto; }
/* ---- bottom right: the locker (character + colour) */
#pl .locker { right: ${U(34)}; bottom: ${U(34)}; padding: ${U(16)} ${U(20)}; border-radius: ${U(12)}; white-space: normal; width: max(${U(430)}, 400px); }
#pl .locker .k { font-size: ${U(13)}; letter-spacing: ${U(3)}; text-transform: uppercase; color: var(--tr-cream-dim); display: flex; justify-content: space-between; align-items: baseline; }
#pl .locker .k b { color: var(--tr-cream); letter-spacing: ${U(1)}; text-transform: none; font-size: ${U(16)}; }
#pl .chars { display: grid; grid-template-columns: repeat(4, 1fr); gap: ${U(10)}; margin: ${U(10)} 0 ${U(12)}; }
#pl .ch { border: ${U(3)} solid transparent; border-radius: ${U(10)}; background: var(--tr-paper); padding: ${U(6)} ${U(4)} ${U(4)}; display: flex; flex-direction: column; align-items: center;
  box-shadow: 0 ${U(4)} 0 #b9a77e, 0 ${U(6)} ${U(10)} rgba(30,15,5,.3); color: var(--tr-ink); }
#pl .ch:hover { background: #fffbe9; }
#pl .ch img { height: max(${U(66)}, 58px); width: 100%; object-fit: contain; }
#pl .ch span { font-size: ${U(12)}; font-family: var(--tr-sign); white-space: nowrap; }
#pl .ch.sel { border-color: var(--tr-flag); background: #fffbe9; transform: translateY(${U(-4)}); }
#pl .sws { display: flex; gap: ${U(10)}; justify-content: space-between; }
#pl .sw { width: ${U(36)}; height: ${U(36)}; border-radius: 50%; border: ${U(3)} solid var(--tr-cream); box-shadow: 0 2px 0 rgba(40,20,5,.5); padding: 0; }
#pl .sw.sel { box-shadow: 0 0 0 ${U(3)} var(--tr-ink), 0 0 0 ${U(5)} var(--tr-cream); }
#pl .sw.taken { opacity: .25; cursor: default; }
/* ---- party board (opens from the Parties tab) */
#pl .board { right: ${U(34)}; top: ${U(100)}; width: max(${U(430)}, 400px); max-height: calc(100vh - ${U(100)} - ${U(34)} - ${U(250)}); overflow: auto; padding: ${U(22)} ${U(20)} ${U(20)}; border-radius: ${U(12)}; white-space: normal; scrollbar-color: #3a2414 transparent; }
#pl .board.withdev { top: ${U(232)}; max-height: calc(100vh - ${U(232)} - ${U(34)} - ${U(250)}); }
#pl .board .head { display: flex; justify-content: space-between; align-items: center; margin-bottom: ${U(10)}; }
#pl .board h3 { margin: 0; font-size: ${U(24)}; }
#pl .board .k { font-size: ${U(13)}; letter-spacing: ${U(3)}; text-transform: uppercase; color: var(--tr-cream-dim); margin: ${U(14)} 0 ${U(6)}; }
#pl #pl-list { width: 100%; border-collapse: separate; border-spacing: 0 ${U(8)}; }
#pl #pl-list td { padding: ${U(8)} ${U(6)}; vertical-align: middle; background: linear-gradient(180deg,rgba(255,225,180,.14),rgba(0,0,0,.18)), var(--tr-wood) 0 40%/${U(512)} ${U(256)};
  box-shadow: inset 0 1px 0 rgba(255,214,160,.2), inset 0 -2px 0 rgba(0,0,0,.4), 0 ${U(3)} 0 #22140a; }
#pl #pl-list td:first-child { border-radius: ${U(8)} 0 0 ${U(8)}; padding-left: ${U(14)}; } #pl #pl-list td:last-child { border-radius: 0 ${U(8)} ${U(8)} 0; padding-right: ${U(10)}; text-align: right; }
#pl #pl-list .nm b { font-size: ${U(18)}; display: block; max-width: ${U(220)}; overflow: hidden; text-overflow: ellipsis; } #pl #pl-list .nm span { font-size: ${U(13)}; color: var(--tr-cream-dim); }
#pl #pl-list .ct { font-size: ${U(15)}; color: var(--tr-cream-dim); white-space: nowrap; }
#pl .board .empty { font-style: italic; color: var(--tr-cream-dim); font-size: ${U(16)}; padding: ${U(6)} 0; }
#pl .board .lan { font-size: ${U(13)}; color: var(--tr-cream-dim); } #pl .board .lan code { color: var(--tr-cream); }
/* ---- latency test: only with ?dev=1 */
#pl .devp { right: ${U(34)}; top: ${U(100)}; width: max(${U(430)}, 400px); padding: ${U(14)} ${U(16)}; border-radius: ${U(10)}; white-space: normal; font-size: ${U(15)}; }
#pl .devp[hidden] { display: none; }
#pl .devp .k { font-size: ${U(12)}; letter-spacing: ${U(3)}; text-transform: uppercase; color: var(--tr-cream-dim); margin-bottom: ${U(8)}; }
#pl .devp .row { display: flex; gap: ${U(6)}; align-items: center; white-space: nowrap; }
#pl .devp .st { margin-top: ${U(6)}; font-size: ${U(13)}; color: var(--tr-cream-dim); }
/* ---- note / error slips and the starting banner */
#pl .slips { position: absolute; left: 50%; top: ${U(88)}; transform: translateX(-50%); display: flex; flex-direction: column; gap: ${U(6)}; align-items: center; pointer-events: none; z-index: 2; }
#pl .slip { font-family: var(--tr-hand); font-size: ${U(18)}; padding: ${U(6)} ${U(16)}; border-radius: ${U(4)}; background: var(--tr-paper); color: var(--tr-ink); box-shadow: 0 ${U(4)} ${U(10)} rgba(30,15,5,.4); transform: rotate(-1deg); max-width: 60vw; }
#pl .slip.err { background: #f6d6cc; color: #7a1d14; }
#pl .starting { left: 50%; top: 81%; transform: translate(-50%,-50%) rotate(-1.2deg); padding: ${U(18)} ${U(40)}; text-align: center; white-space: nowrap; z-index: 3; }
#pl .starting b { display: block; font-size: ${U(36)}; } #pl .starting span { font-size: ${U(18)}; color: var(--tr-cream-dim); }
`;

const CHAR_NAMES = { rambler: 'The Rambler', puddle: 'Puddle', pro: 'The Pro', brock: 'Brock' };
const PANELS = '.board, .devp:not([hidden]), .modeboard, .locker, .topbar';
// tags stay under the top bar plank
const labelOpts = () => { const t = document.querySelector('#pl .topbar'); return { avoid: PANELS, overlay: '.board', minTop: t ? t.getBoundingClientRect().bottom + 4 : 0 }; };

export function mountLobbyUI(hud, net, { onChange, onGameStart, stage = null, dev = false } = {}) {
  const S = net.state;
  useTrail(hud);
  const style = document.createElement('style'); style.textContent = CSS; document.head.appendChild(style);
  const el = document.createElement('div'); el.id = 'pl'; hud.appendChild(el);
  let lastKey = '', note = null, noteUntil = 0, starting = null, editing = false, boardOpen = null, wasInParty = null, noteTimer = 0;

  function flash(text, ms = 5000) { note = text; noteUntil = performance.now() + ms; clearTimeout(noteTimer); noteTimer = setTimeout(render, ms + 50); render(); }
  const pingText = (ms) => (ms == null ? '--' : ms + ' ms');
  const myPingHtml = () => (S.rttMs == null ? '--' : `${S.rttMs}<small> ms</small>`);

  function render() {
    // don't rebuild while the player is typing in a field, or the caret jumps
    const a = document.activeElement;
    if (a && el.contains(a) && a.tagName === 'INPUT') { editing = true; return; }
    editing = false;
    const p = S.party;
    if (wasInParty !== !!p) { boardOpen = null; wasInParty = !!p; } // the board opens by itself when you are not in a party
    const open = boardOpen == null ? !p : boardOpen;
    const meM = p && p.members.find((m) => m.id === S.id);
    const amHost = !!p && p.hostId === S.id;
    const allReady = !!p && p.members.every((m) => m.ready || m.host); // the host doesn't need to ready up
    const nReady = p ? p.members.filter((m) => m.ready).length : 0;
    const chars = S.characters && S.characters.length ? S.characters : Object.keys(CHAR_NAMES);
    const mine = S.character || chars[0];
    const taken = new Set(p ? p.members.filter((m) => m.id !== S.id).map((m) => m.color) : []);

    // top bar
    let h = `<div class="tr-plank topbar">
      <div class="title">Cozy Woods Golf<small>Golf with friends</small></div>
      <div class="tabs"><button class="wbtn tab ${open ? 'on' : ''}" id="pl-tab-parties">Parties (${S.parties.length})</button></div>
      <div class="namebox"><label for="pl-name">Your name</label><input class="paper" type="text" id="pl-name" maxlength="16" value="${esc(S.name)}"><button class="wbtn sm" id="pl-rename">Rename</button></div>
      <div class="round ping" title="${S.connected ? 'online' : 'connecting…'}"><span>${S.connected ? '<span class="live">online</span>' : '<span class="off">connecting</span>'}<span id="pl-myping">${myPingHtml()}</span></span></div>
    </div>`;
    // slips
    const err = S.lastError ? `<div class="slip err" id="pl-err">${esc(S.lastError)}</div>` : '';
    const msg = note && performance.now() < noteUntil ? `<div class="slip" id="pl-note">${esc(note)}</div>` : '';
    h += `<div class="slips">${err}${msg}</div>`;
    // party board, bottom left
    if (!p) {
      h += `<div class="tr-plank nails top modeboard">
        <div class="k">Not in a party</div><h2>Solo on the lawn</h2>
        <div class="meta"><span>Make one, or join from <b>Parties</b></span></div>
        <div class="row" style="margin:0 0 ${U(12)}"><input class="paper" type="text" id="pl-pname" maxlength="24" placeholder="${esc(S.name)}'s party"></div>
        <button class="cta go" id="pl-create" ${S.connected ? '' : 'disabled'}>CREATE<small>a party · up to 8 golfers</small></button></div>`;
    } else {
      const rdy = !!(meM && meM.ready);
      const readyBtn = `<button class="cta ${rdy ? 'on' : ''}${amHost ? ' sm2' : ''}" id="pl-ready">${rdy ? 'READY ✓' : 'READY UP'}<small>${rdy ? 'click to stand down' : 'tell the host you are set'}</small></button>`;
      const startBtn = amHost ? `<button class="cta go" id="pl-start" ${allReady ? '' : 'disabled'} title="${allReady ? '' : 'Everyone else must be ready'}">START<small>${allReady ? 'tee off on hole 1' : 'unlocks when everyone else is ready'}</small></button>` : '';
      h += `<div class="tr-plank nails top modeboard">
        <div class="k">Party</div><h2 id="pl-partyname">${esc(p.name)}</h2>
        <div class="meta"><span><b>${p.members.length}</b>/${p.max} golfers</span><span><b>${nReady}</b> ready</span></div>
        ${startBtn}${readyBtn}
        <div class="row"><span class="hint">${amHost ? 'You are the host.' : 'Waiting for the host to start.'}</span><button class="wbtn sm" id="pl-leave">Leave</button></div></div>`;
    }
    // locker, bottom right
    h += `<div class="tr-plank nails top locker"><div class="k"><span>Locker</span><b>${esc(CHAR_NAMES[mine] || mine)}</b></div>
      <div class="chars" id="pl-chars">${chars.map((k) => `<button class="ch ${k === mine ? 'sel' : ''}" data-char="${esc(k)}" title="${esc(CHAR_NAMES[k] || k)}"><img src="/features/07a-party-lobby/portraits/${esc(k)}.png" alt=""><span class="chname">${esc(CHAR_NAMES[k] || k)}</span></button>`).join('')}</div>
      <div class="sws" id="pl-colors">${(S.colors || []).map((c) => `<button class="sw ${c === S.color ? 'sel' : ''} ${taken.has(c) ? 'taken' : ''}" data-color="${esc(c)}" style="background:${esc(c)}" ${taken.has(c) ? 'disabled' : ''} title="${taken.has(c) ? 'taken' : esc(c)}"></button>`).join('')}</div></div>`;
    // latency test (dev only: kept in the page, hidden, so tests and ?dev=1 can use it)
    h += `<div class="tr-plank nails top devp" ${dev ? '' : 'hidden'}><div class="k">Latency test · dev</div>
      <div class="row">Fake lag <input class="paper num" type="number" id="pl-lag" min="0" max="2000" step="10" value="${S.fakeLag}"> ms ± <input class="paper num" type="number" id="pl-jit" min="0" max="1000" step="10" value="${S.fakeJitter}"><button class="wbtn sm" id="pl-lagapply">Apply</button></div>
      <div class="st" id="pl-lagstate">${S.fakeLag || S.fakeJitter ? `This tab adds ${S.fakeLag} ms ± ${S.fakeJitter} ms each way.` : 'Off for this tab.'}${S.serverLag || S.serverJitter ? ` Server adds ${S.serverLag} ms ± ${S.serverJitter} ms.` : ''}</div></div>`;
    // the party board (Parties tab)
    if (open) {
      h += `<div class="tr-plank nails top board ${dev ? 'withdev' : ''}">
        <div class="head"><h3>Party board</h3><button class="wbtn sm" id="pl-board-close">Close</button></div>
        ${p ? '' : '<div class="k" style="margin-top:0">Parties near the clubhouse</div>'}
        ${listHtml(!!p)}
        ${S.lan && S.lan.length ? `<div class="k">Friends on your network</div>${S.lan.map((u) => `<div class="lan"><code>${esc(u)}</code></div>`).join('')}` : ''}</div>`;
    }
    if (starting) h += `<div class="tr-plank nails starting" id="pl-starting"><b>Teeing off…</b><span>Game starting with ${starting.players.length} player(s)… loading the hole.</span></div>`;
    // name planks and "+" spots over the stage (positioned every frame by placeLabels)
    const seats = seatList(S);
    const tags = [];
    h += seats.map((m, i) => (m && m.empty ? `<div class="plus" data-slot="${i}"><div class="round">+</div><div class="hint">${p ? 'Open spot · join from Parties' : 'Create a party to fill'}</div></div>` : '')).join('');
    seats.forEach((m, i) => {
      if (!m || m.empty) return;
      tags.push(`<tr class="tag ${m.you ? 'you' : ''} ${i >= 4 ? 'back' : ''}" data-id="${esc(m.id)}" data-slot="${i}">
        <td><span class="dot" style="background:${esc(m.color)}"></span></td>
        <td class="nm"><b>${esc(m.name)}</b>${m.you ? '<span class="chip">you</span>' : ''}${m.host ? '<span class="chip host">host</span>' : ''}${m.away ? '<span class="chip">away</span>' : ''}</td>
        <td class="kcell">${amHost && !m.you ? `<button class="wbtn sm kick pl-kick" data-id="${esc(m.id)}">Kick</button>` : ''}</td>
        ${p ? `<td class="state"><span class="pl-ready">${m.ready ? '<span class="ok">ready</span>' : '<span class="no">not ready</span>'}</span><span class="pl-ping">@@PING@@</span></td>` : ''}</tr>`);
    });
    h += `<table class="tags" id="${p ? 'pl-members' : 'pl-solo'}"><tbody>${tags.join('')}</tbody></table>`;

    // pings change every second: patch them in place instead of rebuilding (a rebuild under the mouse can eat a click)
    const pings = seats.filter((m) => m && !m.empty).map((m) => pingText(m.ping));
    if (h !== lastKey) {
      lastKey = h; let i = 0;
      el.innerHTML = h.replace(/@@PING@@/g, () => esc(pings[i++]));
      if (stage) placeLabels(el, stage.anchors, labelOpts());
    } else el.querySelectorAll('.pl-ping').forEach((td, i) => { if (td.textContent !== pings[i]) td.textContent = pings[i]; });
    const mp = el.querySelector('#pl-myping'); if (mp && mp.textContent !== pingText(S.rttMs)) mp.innerHTML = myPingHtml();
    if (stage) stage.setPlayers(seats);
    onChange && onChange(seats);
  }
  function listHtml(inParty) {
    if (!S.parties.length) return '<div class="empty" id="pl-list">No parties yet. Create one!</div>';
    // open parties first (newest on top), then full ones, then those playing: the board is short on small screens
    const rank = (q) => (q.state !== 'lobby' ? 2 : q.players >= q.max ? 1 : 0);
    const list = S.parties.map((q, i) => [q, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || b[1] - a[1]).map((x) => x[0]);
    return `<table id="pl-list"><tbody>${list.map((q) => {
      const full = q.players >= q.max, ing = q.state !== 'lobby';
      const mineQ = inParty && S.party && S.party.id === q.id;
      return `<tr data-id="${esc(q.id)}"><td class="nm"><b>${esc(q.name)}</b><span>host ${esc(q.host)}</span></td>
        <td class="ct">${q.players}/${q.max}${ing ? ' · playing' : ''}</td>
        <td><button class="wbtn sm pl-join" data-id="${esc(q.id)}" title="${full ? 'full' : ''}" ${inParty ? 'disabled' : ''}>${mineQ ? 'Yours' : full ? 'Full' : ing ? 'Playing' : 'Join'}</button></td></tr>`;
    }).join('')}</tbody></table>`;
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
    else if (b.id === 'pl-tab-parties' || b.id === 'pl-board-close') { boardOpen = !(boardOpen == null ? !S.party : boardOpen); if (boardOpen) net.listParties(); }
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
  if (stage) stage.onFrame((A) => placeLabels(el, A, labelOpts()));

  net.on((m) => {
    if (m.t === 'pong') { // cheap live update of my ping without a rebuild
      const x = el.querySelector('#pl-myping'); if (x) x.innerHTML = myPingHtml();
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
