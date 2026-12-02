// Feature 11: the swing's on-screen pieces, shared by the golfer island (04) and the play page (07), in the A2 trail
// sign look: the stroke trace card ("Your swing"), the result plank after each shot and the first-time "How to swing" tip.
//
//   const sh = createSwingHud(hud)
//   sh.update(dt, { addressing, swing, power })   every frame (addressing = addressing or swinging, not fly-over)
//   sh.hit(res)                 the swing was judged (the hit): keeps the trace up a moment, shows the title
//   sh.start()                  a new swing starts (hides the last result plank)
//   sh.result(title, sub, tone, secs?) the result plank (tone 'good' | 'bad' | ''); fades after a few seconds
//   sh.address()                stepping up to the ball: the first time ever (per browser) shows the swing tip
//   sh.traceRect()              the trace card's screen rectangle (canvas px) while it shows, else null: the 3D
//                               landing sign is moved out of it (owner fix: the sign never covers the trace)
//   HELP_LINE                   the help board line, [keys, text]
import { kbd } from '../../core/ui/trail.js';
import { SWING } from './swing.js';

const U = (n) => `calc(${n} * var(--tu))`;
// the trace card sits in a fixed spot: left side, between the stroke sign and the club sign (clear of the power rod,
// the side view and the middle of the screen where the landing ring and its sign are)
const CSS = `
  .sw-trace { left:${U(34)}; bottom:${U(222)}; width:${U(232)}; padding:${U(12)} ${U(14)} ${U(10)}; z-index:3; display:none; pointer-events:none; white-space:normal; }
  .sw-trace .hd { display:flex; white-space:nowrap; justify-content:space-between; font-size:${U(12)}; letter-spacing:.1em; text-transform:uppercase; color:var(--tr-cream-dim); }
  .sw-trace svg { display:block; width:100%; height:${U(170)}; margin:${U(6)} 0; background:rgba(20,10,4,.55); border-radius:${U(6)}; box-shadow:inset 0 0 0 ${U(2)} rgba(0,0,0,.45); }
  .sw-trace .st { display:flex; justify-content:space-between; gap:${U(6)}; }
  .sw-trace .st div { flex:1; text-align:center; font-size:${U(11)}; color:var(--tr-cream-dim); line-height:1.15; }
  .sw-trace .st b { display:block; font-size:${U(19)}; color:#bff0a0; }
  .sw-trace .st b.bad { color:#ffc09a; }
  .sw-result { left:50%; top:${U(150)}; transform:translateX(-50%) rotate(.5deg); text-align:center; padding:${U(8)} ${U(34)} ${U(10)}; z-index:3; display:none; pointer-events:none; }
  .sw-result b { display:block; font-size:${U(30)}; } .sw-result small { display:block; font-size:${U(17)}; opacity:.92; }
  .sw-result.good b { color:#bff0a0; } .sw-result.bad b { color:#ffc09a; }
  .sw-tip { left:50%; bottom:${U(230)}; transform:translateX(-50%) rotate(-.6deg); text-align:center; padding:${U(10)} ${U(30)}; z-index:3; display:none; pointer-events:none; white-space:normal; max-width:${U(560)}; }
  .sw-tip b { display:block; font-size:${U(24)}; margin-bottom:${U(4)}; } .sw-tip span { font-size:${U(17)}; }
`;
export const HELP_LINE = [kbd('Hold'), 'left button, pull the mouse back (power), push it forward smoothly and straight to hit · right-click cancels'];
const TIP_KEY = 'golf.swingTipSeen';

export function createSwingHud(hud) {
  if (!document.getElementById('sw-css')) {
    const st = document.createElement('style'); st.id = 'sw-css'; st.textContent = CSS; document.head.appendChild(st);
  }
  const card = document.createElement('div');
  card.className = 'tr-plank nails sw-trace'; card.id = 'sw-trace';
  card.innerHTML = `<div class="hd"><span>Your swing</span><span>mouse path</span></div>
    <svg viewBox="-100 -100 200 200" preserveAspectRatio="xMidYMid meet">
      <line x1="-95" y1="-60" x2="95" y2="-60" stroke="rgba(226,180,92,.55)" stroke-dasharray="6 5" stroke-width="2"/>
      <text x="-92" y="-66" fill="rgba(226,180,92,.8)" font-size="13">ball</text>
      <line x1="0" y1="-95" x2="0" y2="95" stroke="rgba(246,234,208,.18)" stroke-dasharray="4 4"/>
      <polyline id="sw-back" fill="none" stroke="#e2b45c" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
      <polyline id="sw-fwd" fill="none" stroke="#9fe07a" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>
    <div class="st"><div><b id="sw-pw">0%</b>backswing</div><div><b id="sw-ms">-</b>push</div><div><b id="sw-path">-</b>path</div></div>`;
  const res = document.createElement('div');
  res.className = 'tr-plank nails sw-result'; res.id = 'sw-result';
  res.innerHTML = '<b id="sw-res-t"></b><small id="sw-res-s"></small>';
  const tip = document.createElement('div');
  tip.className = 'tr-plank nails sw-tip'; tip.id = 'sw-tip';
  tip.innerHTML = '<b>How to swing</b><span>Hold the left button and pull the mouse back toward you for power, then push it forward, smooth and straight, to hit. Right-click cancels.</span>';
  hud.append(card, res, tip);
  const $ = (id) => card.querySelector('#' + id) || document.getElementById(id);
  const back = $('sw-back'), fwd = $('sw-fwd'), pw = $('sw-pw'), msEl = $('sw-ms'), pathEl = $('sw-path');
  const resT = document.getElementById('sw-res-t'), resS = document.getElementById('sw-res-s');
  let holdT = 0, resLeft = 0, tipLeft = 0, shown = false, lastRes = null;
  const sc = 150 / SWING.pullPx; // full pull fills the card
  const pts = (a) => a.map(([x, y]) => `${Math.max(-98, Math.min(98, x * sc)).toFixed(1)},${Math.max(-98, Math.min(98, y * sc - 60)).toFixed(1)}`).join(' ');
  const set = (e, v) => { if (e.textContent !== v) e.textContent = v; };

  const api = {
    update(dt, { addressing, swing, power }) {
      if (holdT > 0) holdT -= dt;
      const show = addressing || holdT > 0;
      if (show !== shown) { shown = show; card.style.display = show ? 'block' : 'none'; }
      if (show && (swing.swinging || holdT <= 0)) { // live while swinging; the last swing stays frozen a moment after the hit
        back.setAttribute('points', pts(swing.backPts)); fwd.setAttribute('points', pts(swing.fwdPts));
        set(pw, `${Math.round((swing.swinging ? swing.power : power) * 100)}%`);
        set(msEl, '-'); set(pathEl, '-'); msEl.className = pathEl.className = '';
      }
      if (resLeft > 0) { resLeft -= dt; if (resLeft <= 0) res.style.display = 'none'; }
      if (tipLeft > 0) { tipLeft -= dt; if (tipLeft <= 0) tip.style.display = 'none'; }
    },
    hit(r) {
      lastRes = r; holdT = 2.5;
      back.setAttribute('points', pts(r.backPts || [])); fwd.setAttribute('points', pts(r.fwdPts || []));
      set(pw, `${Math.round(r.power * 100)}%`);
      set(msEl, `${(r.ms / 1000).toFixed(2)} s`); msEl.className = r.tempo === 'smooth' ? '' : 'bad';
      set(pathEl, r.miss === 0 ? 'straight' : Math.abs(r.miss) < 0.3 ? (r.miss < 0 ? 'bit left' : 'bit right') : (r.miss < 0 ? 'left' : 'right'));
      pathEl.className = r.miss === 0 ? '' : 'bad';
      tip.style.display = 'none'; tipLeft = 0;
    },
    // a new swing starts: the last result plank goes (it would sit over the landing ring's sign)
    start() { res.style.display = 'none'; resLeft = 0; holdT = 0; },
    result(title, sub, tone, secs = 5) {
      set(resT, title); set(resS, sub || '');
      res.className = `tr-plank nails sw-result ${tone || ''}`; res.style.display = 'block'; resLeft = secs;
    },
    address() {
      let seen = false;
      try { seen = localStorage.getItem(TIP_KEY) === '1'; localStorage.setItem(TIP_KEY, '1'); } catch {}
      if (!seen) { tip.style.display = 'block'; tipLeft = 9; }
      lastRes = null; holdT = 0;
    },
    clearHold() { holdT = 0; lastRes = null; },
    traceRect() {
      if (!shown) return null;
      const r = card.getBoundingClientRect(), c = hud.getBoundingClientRect();
      return { left: r.left - c.left, top: r.top - c.top, right: r.right - c.left, bottom: r.bottom - c.top };
    },
    get tipShown() { return tip.style.display === 'block'; },
    get resultText() { return res.style.display === 'block' ? `${resT.textContent} / ${resS.textContent}` : ''; },
  };
  return api;
}
