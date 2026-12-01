(function () {
// Split-flap display for the stroke counter (mock-up). Each tile is four halves:
//   .up   static top half, shows the NEXT glyph (revealed when the flap falls)
//   .dn   static bottom half, shows the CURRENT glyph (covered when the flap lands)
//   .fold top half of the CURRENT glyph, falls 0 -> -90deg about its bottom edge
//   .land bottom half of the NEXT glyph, swings 90 -> 0deg about its top edge
// Jumping several values flips through each one in between, like a real board.
// Usage (classic script, works from file:// too): const f = SplitFlap.splitFlap(el, { tiles: 2 }); f.set(3);  ?still in the page URL turns the demo loop off.
const STYLE = `
.sf { display:inline-flex; gap:var(--sf-gap,.12em); perspective:6em; }
.sf-tile { position:relative; width:var(--sf-w,.78em); height:var(--sf-h,1.12em); font-family:var(--sf-font,"DIN Condensed","Avenir Next Condensed","Arial Narrow",Impact,sans-serif);
  font-weight:bold; color:var(--sf-ink,#f4ead2); line-height:var(--sf-h,1.12em); text-align:center; border-radius:.07em;
  box-shadow:0 .04em 0 rgba(0,0,0,.6), 0 .08em .14em rgba(0,0,0,.55); }
.sf-half { position:absolute; left:0; right:0; height:50%; overflow:hidden; background:var(--sf-bg,#1b1a19); backface-visibility:hidden; }
.sf-half span { position:absolute; left:0; right:0; height:200%; padding-top:var(--sf-nudge,.06em); box-sizing:border-box; }
.sf-half.t { top:0; border-radius:.07em .07em 0 0; background:linear-gradient(180deg,var(--sf-bg-t,#262422),var(--sf-bg,#1b1a19)); }
.sf-half.b { bottom:0; border-radius:0 0 .07em .07em; background:linear-gradient(180deg,var(--sf-bg-b,#161514),var(--sf-bg,#1b1a19)); }
.sf-half.t span { top:0; } .sf-half.b span { top:-100%; }
/* the hinge: a dark seam with a thin highlight under it, and two pins at the sides */
.sf-tile::after { content:""; position:absolute; left:0; right:0; top:50%; height:.035em; margin-top:-.0175em; background:#050505; box-shadow:0 1px 0 rgba(255,255,255,.08); z-index:5; }
.sf-tile::before { content:""; position:absolute; left:-.05em; right:-.05em; top:50%; height:.09em; margin-top:-.045em; z-index:6;
  background:radial-gradient(circle at .045em 50%, #8a8070 0 .035em, transparent .04em), radial-gradient(circle at calc(100% - .045em) 50%, #8a8070 0 .035em, transparent .04em); }
.sf-fold { transform-origin:50% 100%; z-index:3; animation:sf-fold var(--sf-t,.16s) ease-in forwards; }
.sf-land { transform-origin:50% 0; z-index:4; transform:rotateX(90deg); animation:sf-land var(--sf-t,.16s) ease-out var(--sf-t,.16s) forwards; }
.sf-fold::after, .sf-land::after { content:""; position:absolute; inset:0; pointer-events:none; }
.sf-fold::after { animation:sf-shade var(--sf-t,.16s) ease-in forwards; background:#000; opacity:0; }
.sf-land::after { animation:sf-unshade var(--sf-t,.16s) ease-out var(--sf-t,.16s) forwards; background:#000; opacity:.6; }
@keyframes sf-fold { to { transform:rotateX(-90deg); } }
@keyframes sf-land { from { transform:rotateX(90deg); } to { transform:rotateX(0deg); } }
@keyframes sf-shade { to { opacity:.55; } }
@keyframes sf-unshade { to { opacity:0; } }
`;
let styled = false;
function splitFlap(el, { tiles = 2, value = 1, blank = ' ' } = {}) {
  if (!styled) { const s = document.createElement('style'); s.textContent = STYLE; document.head.appendChild(s); styled = true; }
  el.classList.add('sf');
  const fmt = (n) => String(n).padStart(tiles, blank).slice(-tiles).split('');
  const cells = [];
  for (let i = 0; i < tiles; i++) {
    const t = document.createElement('div'); t.className = 'sf-tile';
    t.innerHTML = `<div class="sf-half t up"><span></span></div><div class="sf-half b dn"><span></span></div>`;
    el.appendChild(t); cells.push({ t, ch: ' ' });
  }
  const draw = (c, ch) => { c.t.querySelector('.up span').textContent = ch; c.t.querySelector('.dn span').textContent = ch; c.ch = ch; };
  let cur = value; fmt(value).forEach((ch, i) => draw(cells[i], ch));
  const flipCell = (c, ch) => new Promise((res) => {
    if (c.ch === ch) return res();
    const old = c.ch;
    c.t.querySelector('.up span').textContent = ch;          // next top waits underneath
    const fold = document.createElement('div'); fold.className = 'sf-half t sf-fold'; fold.innerHTML = `<span>${old}</span>`;
    const land = document.createElement('div'); land.className = 'sf-half b sf-land'; land.innerHTML = `<span>${ch}</span>`;
    c.t.append(fold, land);
    land.addEventListener('animationend', (e) => { if (e.animationName !== 'sf-land') return; draw(c, ch); fold.remove(); land.remove(); res(); });
  });
  const flipTo = async (n) => { const chars = fmt(n); await Promise.all(cells.map((c, i) => flipCell(c, chars[i]))); };
  let queue = Promise.resolve();
  return {
    get value() { return cur; },
    set(n) { // step through each value in between
      const from = cur; cur = n;
      queue = queue.then(async () => { const step = n >= from ? 1 : -1; for (let v = from + step; step > 0 ? v <= n : v >= n; v += step) await flipTo(v); });
      return queue;
    },
    snap(n) { cur = n; fmt(n).forEach((ch, i) => draw(cells[i], ch)); },
  };
}

/** demo loop for the mock-ups: 1 -> 2 -> 3 -> (reset) ... unless ?still; ?n=K shows a fixed stroke */
function demo(flaps, { start = 1, end = 3, every = 1400 } = {}) {
  const q = new URLSearchParams(location.search);
  const fixed = q.has('n') ? +q.get('n') : 2;
  flaps.forEach((f) => f.snap(q.has('still') ? fixed : start));
  if (q.has('still')) return;
  let v = start;
  setInterval(() => { v = v >= end ? start : v + 1; flaps.forEach((f) => (v === start ? f.snap(v) : f.set(v))); }, every);
}

window.SplitFlap = { splitFlap, demo };
})();
