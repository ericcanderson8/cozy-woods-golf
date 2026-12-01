// Feature B1: the bug report note, option B "the wooden clipboard" (owner pick; mock-up art/look-dev/ui/bugreport/,
// B-note.png, B-thanks.png, A-error.png). The Esc menu (core/ui/menu.js) opens it; nothing else needs to call this.
//   captureShot(app)                  render once and grab the 3D canvas as a ~1280 px wide JPEG data URL (or null)
//   createClipboard(root, opts)       the clipboard; opts: { onBack(), onSent(n, report), collect() -> report data }
//     .open({ shot, who, where, caption, fine })  .close()  .el  .isOpen
//   sendReport(report, shot)          POST /api/bug-report -> { n }
//   BUG(ink, red)                     the little ink ladybird
import { esc } from './trail.js';

export const BUG = (c = '#2b1c12', red = '#c23c26') => `<svg class="bug" viewBox="0 0 24 24" aria-hidden="true"><g fill="none" stroke="${c}" stroke-width="1.6" stroke-linecap="round">
  <path d="M8 5 6 2M16 5l2-3M5 11H2M22 11h-3M5 16l-3 2M19 16l3 2M6 21l-2 2M18 21l2 2"/></g>
  <ellipse cx="12" cy="14" rx="7" ry="8" fill="${red}" stroke="${c}" stroke-width="1.6"/><circle cx="12" cy="6.5" r="3.2" fill="${c}"/>
  <path d="M12 6.5v15.5" stroke="${c}" stroke-width="1.4"/><circle cx="9" cy="12" r="1.3" fill="${c}"/><circle cx="15" cy="16" r="1.3" fill="${c}"/><circle cx="9.3" cy="17.5" r="1" fill="${c}"/></svg>`;

export const CATEGORIES = ['Ball / physics', 'Golfer / controls', 'Camera', 'Looks', 'Multiplayer', 'Other'];
const DRAFT_KEY = 'golf.bugDraft';
const MAX_CHARS = 500;
const U = (n) => `calc(${n} * var(--tu))`;

export const CLIP_CSS = `
  .br-clip { position:absolute; left:50%; top:52%; transform:translate(-50%,-50%) rotate(-.8deg); width:min(${U(900)}, calc(100vw - 2em)); z-index:7; border-radius:${U(18)};
    padding:${U(58)} ${U(30)} ${U(24)}; background:var(--tr-wood-bg); box-shadow:var(--tr-bevel), 0 ${U(7)} 0 #2a190d, 0 ${U(18)} ${U(40)} rgba(0,0,0,.55); font-family:var(--tr-sign); display:none; }
  .br-clip.on { display:block; }
  .br-clip .clamp { position:absolute; left:50%; top:${U(-22)}; width:${U(250)}; height:${U(70)}; margin-left:${U(-125)}; border-radius:${U(14)} ${U(14)} ${U(8)} ${U(8)}; z-index:3;
    background:linear-gradient(180deg,#eadfbe,#b9a678 35%,#8f7c50 70%,#6d5c38); box-shadow:inset 0 ${U(2)} 0 rgba(255,255,255,.6), inset 0 ${U(-3)} 0 rgba(0,0,0,.3), 0 ${U(5)} ${U(8)} rgba(0,0,0,.45); }
  .br-clip .clamp::before { content:""; position:absolute; left:50%; top:${U(10)}; width:${U(60)}; height:${U(18)}; margin-left:${U(-30)}; border-radius:${U(9)}; background:#3a2c1a; box-shadow:inset 0 ${U(3)} ${U(4)} rgba(0,0,0,.6), 0 1px 0 rgba(255,255,255,.5); }
  .br-clip .clamp::after { content:"Cozy Woods · Bug log"; position:absolute; left:0; right:0; bottom:${U(9)}; text-align:center; font:bold ${U(12)} var(--tr-sign); letter-spacing:${U(2)}; text-transform:uppercase; color:#4a3a20; text-shadow:0 1px 0 rgba(255,255,255,.4); }
  .br-clip kbd { font:bold ${U(12)} var(--tr-sign); background:var(--tr-ink); color:var(--tr-paper); border-radius:${U(4)}; padding:${U(1)} ${U(6)}; letter-spacing:0; }
  .br-sheet { position:relative; background:#f4ecd6; color:var(--tr-ink); font-family:var(--tr-hand); border-radius:${U(3)}; padding:${U(22)} ${U(30)} ${U(16)} ${U(300)}; min-height:${U(420)};
    box-shadow:0 ${U(3)} ${U(6)} rgba(0,0,0,.35), 0 0 0 1px rgba(120,90,50,.3);
    background-image:linear-gradient(90deg, transparent ${U(278)}, rgba(200,70,60,.4) ${U(278)}, rgba(200,70,60,.4) ${U(280)}, transparent ${U(280)}); }
  .br-sheet .stamp-title { font:bold ${U(30)} var(--tr-sign); margin:0 0 ${U(10)}; display:flex; justify-content:space-between; align-items:baseline; }
  .br-sheet .stamp-title small { font:normal ${U(13)} var(--tr-sign); letter-spacing:${U(1.5)}; text-transform:uppercase; opacity:.55; }
  .br-ledger { display:grid; grid-template-columns:${U(84)} 1fr; row-gap:${U(2)}; font-size:${U(20)}; margin:0 0 ${U(10)}; }
  .br-ledger dt { font:normal ${U(13)} var(--tr-sign); text-transform:uppercase; letter-spacing:${U(1.5)}; opacity:.55; padding-top:${U(6)}; }
  .br-ledger dd { margin:0; border-bottom:1px solid rgba(80,120,160,.3); color:#1d3f7a; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .br-lbl { font:bold ${U(19)} var(--tr-sign); margin:0 0 ${U(6)}; display:flex; justify-content:space-between; align-items:baseline; }
  .br-lbl small { font:normal ${U(13)} var(--tr-sign); opacity:.55; letter-spacing:${U(.5)}; }
  .br-lbl small.full { color:#b23a2b; opacity:.9; }
  .br-write { display:block; width:100%; height:${U(118)}; resize:none; border:0; outline:0; margin:0; padding:0 ${U(2)}; font:${U(23)}/${U(37)} var(--tr-hand); color:#1d3f7a; caret-color:#1d3f7a;
    background:repeating-linear-gradient(180deg, transparent 0 ${U(35.5)}, rgba(80,120,160,.38) ${U(35.5)} ${U(37)}); background-attachment:local; }
  .br-write::placeholder { color:rgba(43,28,18,.38); }
  .br-write.need { background-color:rgba(228,80,58,.08); box-shadow:0 0 0 ${U(2)} rgba(178,58,43,.5); }
  .br-checks { display:grid; grid-template-columns:repeat(3, auto); gap:${U(2)} ${U(18)}; font-size:${U(19)}; justify-content:start; margin-top:${U(2)}; }
  .br-checks label { position:relative; cursor:pointer; user-select:none; white-space:nowrap; }
  .br-checks input { position:absolute; opacity:0; width:1px; height:1px; }
  .br-checks span::before { content:""; display:inline-block; width:${U(15)}; height:${U(15)}; border:${U(1.6)} solid rgba(43,28,18,.6); margin-right:${U(7)}; vertical-align:${U(-1)}; border-radius:2px; }
  .br-checks span { position:relative; }
  .br-checks input:checked + span { color:#1d3f7a; }
  .br-checks input:checked + span::after { content:"✓"; position:absolute; left:${U(-1)}; top:${U(-12)}; font-size:${U(30)}; color:#c23c26; transform:rotate(-8deg); }
  .br-checks input:focus-visible + span { outline:${U(2)} dashed rgba(178,58,43,.6); outline-offset:${U(2)}; }
  .br-fine { font:normal ${U(12.5)} var(--tr-sign); line-height:1.45; opacity:.7; margin-top:${U(12)}; padding-top:${U(8)}; border-top:1px dashed rgba(43,28,18,.3); }
  .br-fine b { font-weight:bold; }
  .br-pol { position:absolute; left:${U(-24)}; top:${U(40)}; width:${U(290)}; transform:rotate(-5deg); background:#fdfbf4; padding:${U(12)} ${U(12)} ${U(48)}; z-index:2;
    box-shadow:0 ${U(10)} ${U(20)} rgba(20,10,4,.5), 0 0 0 1px rgba(120,90,50,.2); }
  .br-pol .img { width:100%; aspect-ratio:1/1; background:#7a8a6a center/cover; display:block; filter:saturate(1.08) sepia(.08); }
  .br-pol.out .img { filter:grayscale(1) blur(2px); opacity:.35; }
  .br-pol .out-x { position:absolute; left:${U(12)}; right:${U(12)}; top:${U(12)}; aspect-ratio:1/1; display:none; align-items:center; justify-content:center; font:${U(24)} var(--tr-hand); color:#7c1f12; }
  .br-pol.out .out-x { display:flex; }
  .br-pol .cap { position:absolute; left:0; right:0; bottom:${U(10)}; text-align:center; font:${U(21)} var(--tr-hand); color:#1d3f7a; }
  .br-pol .tape { position:absolute; top:${U(-14)}; left:${U(90)}; width:${U(100)}; height:${U(28)}; transform:rotate(-4deg); background:linear-gradient(180deg,rgba(255,246,214,.78),rgba(236,220,178,.78)); box-shadow:0 1px 2px rgba(0,0,0,.15); }
  .br-pol-note { position:absolute; left:${U(54)}; top:${U(470)}; width:${U(220)}; z-index:2; font:normal ${U(13)} var(--tr-sign); color:#3a2c1a; opacity:.7; line-height:1.4; }
  .br-pol-note u { text-decoration-style:dotted; cursor:pointer; }
  .br-clip .btns { display:flex; gap:${U(12)}; align-items:center; justify-content:flex-end; margin-top:${U(18)}; }
  .br-clip .btns .tr-btn { font-size:${U(21)}; }
  .br-clip .btns .tr-btn small { font-size:.6em; opacity:.75; margin-left:.4em; }
  .br-clip .btns .tr-btn[disabled] { opacity:.6; cursor:wait; }
  .br-clip .ghost { box-shadow:none; font:normal ${U(21)} var(--tr-sign); background:none; border:0; color:var(--tr-cream); opacity:.85; text-shadow:0 ${U(2)} 0 rgba(0,0,0,.6); padding:${U(8)} ${U(10)}; cursor:pointer; }
  .br-clip .ghost kbd { margin-left:${U(6)}; }
  .br-clip .live { position:absolute; left:${U(32)}; bottom:${U(36)}; font:normal ${U(14)} var(--tr-sign); color:var(--tr-cream-dim); text-shadow:0 1px 0 rgba(0,0,0,.6); }
  .br-clip .live i { display:inline-block; width:${U(8)}; height:${U(8)}; border-radius:50%; background:#6fd05f; margin-right:${U(7)}; vertical-align:${U(1)}; box-shadow:0 0 ${U(6)} #6fd05f; }
  .br-err { position:absolute; left:${U(18)}; bottom:${U(-34)}; transform:rotate(-2.2deg); background:#ffe3d6; color:#7c1f12; font-family:var(--tr-hand); font-size:${U(21)}; z-index:4;
    padding:${U(10)} ${U(22)} ${U(10)} ${U(40)}; border-radius:2px; box-shadow:0 ${U(8)} ${U(16)} rgba(40,10,5,.4), 0 0 0 1px rgba(150,60,40,.3); max-width:${U(520)}; line-height:1.25; display:none; }
  .br-err.on { display:block; }
  .br-err::before { content:""; position:absolute; left:${U(13)}; top:${U(16)}; width:${U(15)}; height:${U(15)}; border-radius:50%; background:radial-gradient(circle at 35% 35%,#ff8a70,#b8321e); box-shadow:0 ${U(3)} ${U(4)} rgba(0,0,0,.45); }
  .br-err small { display:block; font:normal ${U(13.5)} var(--tr-sign); color:#7c1f12; opacity:.85; margin-top:${U(3)}; }
  /* narrow or short screens: the clipboard keeps inside the view */
  @media (max-height: 760px) { .br-clip { top:50%; } }
`;

/** the 3D view only, from the moment Esc opens the menu: render once and copy in the same task (no preserveDrawingBuffer) */
export function captureShot(app, maxW = 1280) {
  try {
    const cv = app.canvas;
    if (!cv || !cv.width || !cv.height) return null;
    app.renderer.render(app.scene, app.camera);
    const w = Math.min(maxW, cv.width), h = Math.round(cv.height * (w / cv.width));
    const c2 = document.createElement('canvas'); c2.width = w; c2.height = h;
    c2.getContext('2d').drawImage(cv, 0, 0, w, h);
    return c2.toDataURL('image/jpeg', 0.82);
  } catch (e) { console.warn('bug report: could not take the picture', e && e.message); return null; }
}

export async function sendReport(report, shot) {
  const r = await fetch('/api/bug-report', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ report, shot: shot || null }) });
  if (!r.ok) throw new Error(`host answered ${r.status}`);
  return r.json();
}

const loadDraft = () => { try { return JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null'); } catch { return null; } };
const saveDraft = (d) => { try { if (d) localStorage.setItem(DRAFT_KEY, JSON.stringify(d)); else localStorage.removeItem(DRAFT_KEY); } catch { /* blocked */ } };

export function createClipboard(root, { onBack, onSent, collect }) {
  const el = document.createElement('div');
  el.className = 'br-clip'; el.id = 'br-note';
  el.innerHTML = `<div class="clamp"></div>
    <div class="br-pol" id="br-pol"><div class="tape"></div><div class="img" id="br-shot"></div><div class="out-x">no picture</div><div class="cap" id="br-cap"></div></div>
    <div class="br-sheet">
      <div class="stamp-title"><span>Bug report</span><small><kbd>Esc</kbd> cancel</small></div>
      <dl class="br-ledger"><dt>Who</dt><dd id="br-who"></dd><dt>Where</dt><dd id="br-where"></dd></dl>
      <div class="br-lbl"><label for="br-text">What went wrong?</label><small id="br-count">0 / ${MAX_CHARS}</small></div>
      <textarea class="br-write" id="br-text" maxlength="${MAX_CHARS}" placeholder="Say what happened in a sentence or two…" spellcheck="true"></textarea>
      <div class="br-lbl" style="margin-top:${U(10)}">What kind? <small>optional</small></div>
      <div class="br-checks" id="br-checks">${CATEGORIES.map((c) => `<label><input type="checkbox" value="${esc(c)}"><span>${esc(c)}</span></label>`).join('')}</div>
      <div class="br-fine" id="br-fine"></div>
    </div>
    <div class="br-pol-note">Taken when you pressed Esc.<br><u id="br-noshot" role="button" tabindex="0">Leave the picture out</u></div>
    <div class="live"><i></i>the game keeps going for the others</div>
    <div class="btns"><button class="ghost" id="br-back">Back<kbd>Esc</kbd></button><button class="tr-btn" id="br-send">Send<small>⌘↵</small></button></div>
    <div class="br-err" id="br-err">Couldn't send: the host isn't answering.<small>Your note is kept. Check the host's game is still running, then press Try again.</small></div>`;
  root.appendChild(el);
  const $ = (id) => el.querySelector('#' + id);
  const text = $('br-text'), count = $('br-count'), send = $('br-send'), err = $('br-err'), pol = $('br-pol'), leave = $('br-noshot');
  const boxes = [...el.querySelectorAll('.br-checks input')];
  let shot = null, leaveOut = false, sending = false, isOpen = false;

  const cats = () => boxes.filter((b) => b.checked).map((b) => b.value);
  const draft = () => saveDraft(text.value || cats().length ? { text: text.value, cats: cats() } : null);
  const counter = () => { count.textContent = `${text.value.length} / ${MAX_CHARS}`; count.classList.toggle('full', text.value.length >= MAX_CHARS); };
  text.addEventListener('input', () => { counter(); text.classList.remove('need'); draft(); });
  boxes.forEach((b) => b.addEventListener('change', draft));
  const setLeave = (v) => { leaveOut = v; pol.classList.toggle('out', v); leave.textContent = v ? 'Put the picture back' : 'Leave the picture out'; };
  leave.addEventListener('click', () => setLeave(!leaveOut));
  leave.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setLeave(!leaveOut); } });
  $('br-back').addEventListener('click', () => onBack());
  send.addEventListener('click', () => doSend());
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); doSend(); }
  });

  async function doSend() {
    if (sending) return;
    const t = text.value.trim();
    if (!t) { text.classList.add('need'); text.focus(); return; }
    sending = true; send.disabled = true; send.firstChild.textContent = 'Sending…';
    const report = { ...collect(), text: t, category: cats().join(', ') || null, categories: cats(), pictureLeftOut: leaveOut };
    try {
      const r = await sendReport(report, leaveOut ? null : shot);
      saveDraft(null);
      text.value = ''; boxes.forEach((b) => { b.checked = false; }); counter();
      err.classList.remove('on'); send.firstChild.textContent = 'Send';
      onSent(r.n, report);
    } catch (e) {
      console.warn('bug report: send failed', e && e.message);
      draft();
      err.classList.add('on'); send.firstChild.textContent = 'Try again';
    } finally { sending = false; send.disabled = false; }
  }

  return {
    el,
    get isOpen() { return isOpen; },
    get sending() { return sending; },
    open({ shot: s, who, where, caption, fine }) {
      shot = s || null; setLeave(false);
      $('br-shot').style.backgroundImage = shot ? `url("${shot}")` : 'none';
      $('br-cap').textContent = caption || '';
      $('br-who').textContent = who || ''; $('br-where').textContent = where || '';
      $('br-fine').innerHTML = fine || '';
      const d = loadDraft();
      if (d && !text.value) { text.value = String(d.text || '').slice(0, MAX_CHARS); boxes.forEach((b) => { b.checked = (d.cats || []).includes(b.value); }); }
      counter();
      const failed = err.classList.contains('on');
      send.firstChild.textContent = failed ? 'Try again' : 'Send';
      el.classList.add('on'); isOpen = true;
      setTimeout(() => text.focus(), 0);
    },
    close() { el.classList.remove('on'); isOpen = false; if (document.activeElement && el.contains(document.activeElement)) document.activeElement.blur(); },
    get text() { return text.value; },
  };
}
