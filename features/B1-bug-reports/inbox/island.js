// Feature B1 (?island=reports): the host's bug inbox (mock-up art/look-dev/ui/bugreport/inbox.png). Reads
// GET /api/bug-reports, which the server only answers for localhost, so friends on the network see a locked sign.
// Pinned paper cards (picture, text, player, hole, time, category, a "mark done" tick) and a details panel with the
// data and the last 30 s of events. The tick and "Mark done" save done: true in the report (POST .../N/done).
import { useTrail, esc, WOOD_URL } from '../../../core/ui/trail.js';

const U = (n) => `calc(${n} * var(--tu))`;
const CSS = `
  .ib { position:absolute; inset:0; pointer-events:auto; background:linear-gradient(180deg,rgba(0,0,0,.18),rgba(0,0,0,.42)), url(${WOOD_URL}) 0 0/${U(700)} ${U(350)}; font-family:var(--tr-sign); color:var(--tr-cream); }
  .ib-head { position:absolute; left:${U(34)}; top:${U(24)}; right:${U(34)}; height:${U(86)}; display:flex; align-items:center; gap:${U(24)}; z-index:2; }
  .ib-head .tr-plank { position:relative; }
  .ib-title { padding:${U(10)} ${U(28)} !important; }
  .ib-title b { font-size:${U(36)}; display:block; line-height:1.1; } .ib-title span { font-size:${U(13)}; letter-spacing:${U(2)}; text-transform:uppercase; color:var(--tr-cream-dim); }
  .ib-filters { display:flex; gap:${U(8)}; }
  .ib-filters button { font:${U(18)} var(--tr-sign); padding:${U(8)} ${U(18)}; border:0; border-radius:${U(8)}; background:rgba(0,0,0,.35); box-shadow:inset 0 2px 4px rgba(0,0,0,.5); color:var(--tr-cream-dim); cursor:pointer; }
  .ib-filters button.on { background:var(--tr-cream); color:var(--tr-ink); box-shadow:0 ${U(3)} 0 #8a7650; }
  .ib-filters i { font-style:normal; opacity:.6; margin-left:${U(4)}; }
  .ib-head .where { margin-left:auto; font-size:${U(14)}; color:var(--tr-cream-dim); text-align:right; line-height:1.4; text-shadow:0 1px 0 rgba(0,0,0,.6); }
  .ib-head .where code { font:${U(14)} ui-monospace,Menlo,monospace; color:var(--tr-cream); background:rgba(0,0,0,.35); padding:${U(1)} ${U(6)}; border-radius:${U(4)}; }
  .ib-grid { position:absolute; left:${U(34)}; top:${U(126)}; bottom:${U(10)}; width:${U(990)}; overflow-y:auto; padding:${U(16)} ${U(16)} ${U(30)} ${U(4)}; display:grid; grid-template-columns:repeat(3, 1fr); gap:${U(30)} ${U(26)}; align-content:start; z-index:2; }
  .ic { position:relative; background:var(--tr-paper); color:var(--tr-ink); font-family:var(--tr-hand); padding:${U(12)} ${U(12)} ${U(10)}; border-radius:2px; cursor:pointer;
    box-shadow:0 ${U(8)} ${U(16)} rgba(20,10,4,.5), 0 0 0 1px rgba(120,90,50,.25); }
  .ic::before { content:""; position:absolute; left:50%; top:${U(-8)}; width:${U(15)}; height:${U(15)}; margin-left:${U(-7.5)}; border-radius:50%; background:radial-gradient(circle at 35% 35%,#ff8a70,#b8321e); box-shadow:0 ${U(3)} ${U(4)} rgba(0,0,0,.45); z-index:2; }
  .ic .pic { width:100%; aspect-ratio:16/8; background:#6d7a60 center/cover; display:block; box-shadow:0 0 0 1px rgba(0,0,0,.15); }
  .ic .pic.none { display:flex; align-items:center; justify-content:center; font:${U(16)} var(--tr-hand); color:rgba(43,28,18,.5); background:#e2d6b8; }
  .ic .num { position:absolute; left:${U(18)}; top:${U(18)}; font:bold ${U(13)} var(--tr-sign); background:rgba(43,28,18,.82); color:var(--tr-paper); padding:${U(2)} ${U(8)}; border-radius:${U(4)}; }
  .ic .txt { font-size:${U(18)}; line-height:1.25; margin:${U(8)} 0 ${U(6)}; height:2.5em; overflow:hidden; color:#1d3f7a; }
  .ic .meta { font:normal ${U(12.5)} var(--tr-sign); opacity:.7; display:flex; justify-content:space-between; gap:${U(6)}; align-items:center; }
  .ic .meta > span:first-child { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .ic .cat { font:normal ${U(12)} var(--tr-sign); border:1px solid rgba(43,28,18,.35); border-radius:${U(10)}; padding:0 ${U(7)}; white-space:nowrap; max-width:50%; overflow:hidden; text-overflow:ellipsis; }
  .ic .done { position:absolute; right:${U(20)}; top:${U(20)}; width:${U(28)}; height:${U(28)}; border:${U(2)} solid rgba(43,28,18,.6); border-radius:${U(5)}; background:rgba(244,236,214,.92); box-shadow:0 1px 3px rgba(0,0,0,.4); cursor:pointer; padding:0; }
  .ic.sel { outline:${U(3)} solid var(--tr-brass); outline-offset:${U(4)}; }
  .ic.isdone { opacity:.62; filter:saturate(.5); }
  .ic.isdone .done { border-color:#2f7a2a; }
  .ic.isdone .done::after { content:"✓"; position:absolute; left:${U(1)}; top:${U(-14)}; font-size:${U(34)}; color:#2f7a2a; font-family:var(--tr-hand); }
  .ic.isdone .txt { text-decoration:line-through; text-decoration-color:rgba(43,28,18,.45); }
  .ib-empty { grid-column:1 / -1; font:${U(26)} var(--tr-hand); color:var(--tr-cream); text-align:center; margin-top:${U(80)}; text-shadow:0 2px 0 rgba(0,0,0,.6); }
  .ib-detail { position:absolute !important; right:${U(34)}; top:${U(126)}; bottom:${U(16)}; width:${U(520)}; z-index:2; transform:rotate(.4deg); padding:${U(18)} ${U(22)} ${U(16)} !important; background-image:none !important; font-size:${U(15)}; display:flex; flex-direction:column; }
  .ib-detail h3 { font-size:${U(22)} !important; margin:0 0 ${U(8)} !important; }
  .ib-detail h3 small { font:normal ${U(13)} var(--tr-sign); opacity:.6; }
  .ib-detail .pic { width:100%; aspect-ratio:16/9; background:#6d7a60 center/contain no-repeat; display:block; box-shadow:0 0 0 1px rgba(0,0,0,.2); flex:0 0 auto; }
  .ib-detail .said { font-size:${U(20)}; color:#1d3f7a; margin:${U(10)} 0 ${U(8)}; line-height:1.3; max-height:4em; overflow:auto; flex:0 0 auto; }
  .ib-detail dl { display:grid; grid-template-columns:${U(64)} 1fr ${U(60)} 1fr; gap:${U(2)} ${U(8)}; margin:0 0 ${U(10)}; font:normal ${U(13)} var(--tr-sign); flex:0 0 auto; }
  .ib-detail dt { opacity:.55; text-transform:uppercase; letter-spacing:${U(1)}; font-size:${U(11)}; padding-top:${U(2)}; } .ib-detail dd { margin:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .ib-log { background:#2b1c12; color:#e9dcc0; font:${U(11.5)}/1.5 ui-monospace,Menlo,monospace; border-radius:${U(4)}; padding:${U(8)} ${U(10)}; flex:1 1 auto; min-height:${U(60)}; overflow:auto; white-space:pre-wrap; word-break:break-word; }
  .ib-log .t { color:#a89270; } .ib-log .e { color:#ff9c86; } .ib-log .w { color:#ffd27a; }
  .ib-detail .btns { display:flex; gap:${U(10)}; margin-top:${U(12)}; justify-content:flex-end; align-items:center; flex:0 0 auto; }
  .ib-detail .btns .path { margin-right:auto; font:${U(12)} ui-monospace,Menlo,monospace; opacity:.6; }
  .ib-detail .btns button { font-size:${U(17)}; }
  .ib-lock { position:absolute; left:50%; top:50%; transform:translate(-50%,-50%) rotate(-1deg); padding:${U(24)} ${U(40)} !important; text-align:center; white-space:normal; max-width:${U(640)}; }
  .ib-lock b { display:block; font-size:${U(32)}; margin-bottom:${U(8)}; } .ib-lock span { font-size:${U(18)}; color:var(--tr-cream-dim); }
`;

const when = (iso) => {
  if (!iso) return '';
  const d = new Date(iso), now = new Date();
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (d.toDateString() === now.toDateString()) return hm;
  const y = new Date(now); y.setDate(now.getDate() - 1);
  return d.toDateString() === y.toDateString() ? `Yesterday ${hm}` : `${d.toLocaleDateString()} ${hm}`;
};
const holeOf = (r) => (r.page === 'lobby' ? 'lobby' : r.hole != null ? `hole ${r.hole}` : r.page || '');
const secs = (ms) => `${ms <= 0 ? '−' : '+'}${Math.abs(ms / 1000).toFixed(1)}s`;

export default async function mount(app) {
  const { scene, camera, THREE } = app;
  scene.background = new THREE.Color(0x2a1a0e);
  camera.position.set(0, 2, 6); camera.lookAt(0, 0, 0);
  useTrail(app.hud);
  const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
  const root = document.createElement('div'); root.className = 'ib'; root.id = 'ib';
  app.hud.appendChild(root);

  const S = { reports: [], filter: 'all', sel: null, locked: false, error: null };
  async function load() {
    try {
      const r = await fetch('/api/bug-reports', { cache: 'no-store' });
      if (r.status === 403) { S.locked = true; render(); return; }
      if (!r.ok) throw new Error('status ' + r.status);
      const list = (await r.json()).reports || [];
      const key = list.map((x) => `${x.n}:${x.done}`).join(',');
      if (key === S.key && !S.error) return;
      S.key = key; S.reports = list;
      if (S.sel == null && S.reports.length) S.sel = S.reports[0].n;
      S.error = null;
    } catch (e) { S.error = String(e.message || e); }
    render();
  }
  async function setDone(n, done) {
    const r = S.reports.find((x) => x.n === n); if (!r) return;
    r.done = done; render();
    try { const res = await fetch(`/api/bug-reports/${n}/done`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ done }) }); if (!res.ok) throw new Error(); }
    catch { r.done = !done; render(); }
  }

  function card(r, i) {
    const pic = r.shot ? `<div class="pic" style="background-image:url('/api/bug-reports/${r.n}/shot.jpg')"></div>` : '<div class="pic none">no picture</div>';
    return `<div class="ic${r.n === S.sel ? ' sel' : ''}${r.done ? ' isdone' : ''}" data-n="${r.n}" style="transform:rotate(${[-1, 0.8, -0.4, 0.6, -0.8, 1][i % 6]}deg)">
      ${pic}<span class="num">#${r.n}</span><div class="txt">${esc(r.text)}</div><button class="done" data-done="${r.n}" title="${r.done ? 'Mark as new' : 'Mark done'}" aria-label="mark done"></button>
      <div class="meta"><span><b>${esc(r.player && r.player.name)}</b> · ${esc(holeOf(r))} · ${esc(when(r.time || r.receivedAt))}</span>${r.category ? `<span class="cat">${esc(r.category)}</span>` : ''}</div></div>`;
  }
  function detail(r) {
    if (!r) return '';
    const g = r.golfer || {}, b = r.ball || {}, c = r.client || {}, n = r.net || {}, p = r.party;
    const pos = (o) => (o && o.x != null ? `x ${o.x} y ${o.y} z ${o.z}` : '–');
    const rows = [
      ['Hole', r.page === 'lobby' ? 'lobby' : r.hole != null ? `${r.hole} · Par ${r.par ?? '?'}` : r.page],
      ['Stroke', r.stroke != null ? `${r.stroke} · ${r.club || '–'}` : '–'],
      ['Golfer', `${pos(g)}${g.state ? ' · ' + g.state : ''}`],
      ['Ball', b.x != null ? `${b.state}, ${b.speed} m/s · ${b.surface || '?'}` : '–'],
      ['Browser', `${c.browser || '?'} · ${c.os || '?'}`],
      ['Screen', c.window ? `${c.window.w}×${c.window.h} @${c.pixelRatio}x · ${c.fps} fps` : '–'],
      ['Lag', n && n.ping != null ? `${n.ping} ms · fake lag ${n.fakeLag ? n.fakeLag + ' ms' : 'off'}` : n && n.fakeLag ? `fake lag ${n.fakeLag} ms` : '–'],
      ['Party', p ? `${p.name} · ${(p.members || []).length}` : '–'],
    ];
    const log = (r.events || []).map((e) => {
      const cls = e.type === 'error' ? 'e' : e.type === 'warn' ? 'w' : '';
      const d = typeof e.data === 'string' ? e.data : e.data ? JSON.stringify(e.data) : '';
      return `<span class="t">${secs(e.t)}</span> <span class="${cls}">${esc(e.type)}${d ? ' ' + esc(d.length > 160 ? d.slice(0, 160) + '…' : d) : ''}</span>`;
    }).join('\n') || '<span class="t">no events</span>';
    return `<div class="tr-card ib-detail" id="ib-detail"><h3><span>#${r.n} · ${esc(r.player && r.player.name)}</span><small>${esc(when(r.time || r.receivedAt))}${r.category ? ' · ' + esc(r.category) : ''}</small></h3>
      ${r.shot ? `<div class="pic" style="background-image:url('/api/bug-reports/${r.n}/shot.jpg')"></div>` : ''}
      <div class="said">“${esc(r.text)}”</div>
      <dl>${rows.map(([k, v]) => `<dt>${k}</dt><dd title="${esc(v)}">${esc(v)}</dd>`).join('')}</dl>
      <div class="ib-log" id="ib-log">${log}</div>
      <div class="btns"><span class="path">${esc(r.folder || '')}</span><button class="tr-btn" id="ib-done">${r.done ? 'Mark as new' : 'Mark done ✓'}</button></div></div>`;
  }
  function render() {
    if (S.locked) {
      root.innerHTML = `<div class="tr-plank nails ib-lock"><b>Bug inbox</b><span>Only the host's Mac can open this page. Reports stay on that Mac.</span></div>`;
      return;
    }
    const nNew = S.reports.filter((r) => !r.done).length, nDone = S.reports.length - nNew;
    const shown = S.reports.filter((r) => (S.filter === 'new' ? !r.done : S.filter === 'done' ? r.done : true));
    const sel = S.reports.find((r) => r.n === S.sel) || null;
    const scroll = root.querySelector('.ib-grid') ? root.querySelector('.ib-grid').scrollTop : 0;
    root.innerHTML = `<div class="ib-head"><div class="tr-plank nails ib-title"><b>Bug inbox</b><span>Cozy Woods Golf · on this Mac</span></div>
      <div class="ib-filters">${[['new', 'New', nNew], ['done', 'Done', nDone], ['all', 'All', S.reports.length]].map(([k, l, c]) => `<button data-f="${k}" class="${S.filter === k ? 'on' : ''}">${l}<i>${c}</i></button>`).join('')}</div>
      <div class="where">Saved in <code>bug-reports/</code> next to the game<br>Only this Mac can open this page</div></div>
      <div class="ib-grid" id="ib-grid">${shown.map(card).join('') || `<div class="ib-empty">${S.error ? `Couldn't read the reports (${esc(S.error)})` : S.reports.length ? 'Nothing here.' : 'No bug reports yet.'}</div>`}</div>
      ${detail(sel)}`;
    root.querySelector('.ib-grid').scrollTop = scroll;
  }
  root.addEventListener('click', (e) => {
    const f = e.target.closest('[data-f]'); if (f) { S.filter = f.dataset.f; render(); return; }
    const d = e.target.closest('[data-done]'); if (d) { const n = +d.dataset.done; const r = S.reports.find((x) => x.n === n); setDone(n, !(r && r.done)); return; }
    if (e.target.closest('#ib-done')) { const r = S.reports.find((x) => x.n === S.sel); if (r) setDone(r.n, !r.done); return; }
    const c = e.target.closest('.ic'); if (c) { S.sel = +c.dataset.n; render(); }
  });
  await load();
  setInterval(load, 5000);
  app.expose('reports', { S, load, setDone });
}
