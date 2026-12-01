// Shared on-screen look, decision 21 / feature A2: D1 "Trail signs & paper scorecard".
// One stylesheet plus small HTML helpers used by the play page (07), the golfer island (04 + 05b) and the lobby (07a).
// Everything is DOM/CSS: it is laid out once and only text, widths and a few positions change per frame.
//
//   useTrail(hudEl)        injects the stylesheet once and puts the scale class on the HUD overlay
//   esc(s)                 HTML-escape
//   tally(n)               stroke tally marks (groups of five, last mark struck through)
//   paperCard({...})       the pinned paper scorecard: title, right header, rows, footer
//   holeSign / strokeSign / banner / pinSign / powerRod / helpSign: markup for each sign (ids passed in)
//
// Sizes are in em; the HUD's font-size follows the window height (12 px at 720p, about 17 px at 1080p, 22 px at 1440p),
// so the whole HUD scales together and nothing leaves the screen at 1280x720.
// Fonts are system stacks only (nothing is downloaded): Rockwell/Georgia for signs, Noteworthy/Bradley Hand for the card.

export const SIGN_FONT = `Rockwell, "Rockwell Nova", "Roboto Slab", "Museo Slab", Georgia, "Times New Roman", serif`;
export const HAND_FONT = `Noteworthy, "Bradley Hand", "Segoe Print", "Comic Neue", "Comic Sans MS", "Chalkboard SE", cursive`;

export const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const TRAIL_CSS = `
  :root { --tr-plank:#9a6a3c; --tr-plank-dk:#6e4a2a; --tr-plank-lt:#b98550; --tr-ink:#3a2616; --tr-cream:#fbf2dc; --tr-paper:#f6ecd2;
    --tr-flag:#e4503a; --tr-leaf:#2f7a2a; --tr-sap:#ffe08a; --tr-sign:${SIGN_FONT}; --tr-hand:${HAND_FONT}; }
  .tr-hud { font-size:clamp(12px, 1.6667vh, 22px); font-family:var(--tr-sign); }
  .tr-hud * { box-sizing:border-box; }
  /* plank: layered stripes for grain, a darker lower edge and two nail heads */
  .tr-plank { position:absolute; border-radius:.7em; padding:.6em 1.5em; color:var(--tr-cream); font-family:var(--tr-sign);
    box-shadow:0 .33em 0 var(--tr-plank-dk), 0 .6em 1.2em rgba(40,20,5,.45);
    background:repeating-linear-gradient(176deg, rgba(255,255,255,.06) 0 3px, rgba(0,0,0,.05) 3px 7px, rgba(255,255,255,0) 7px 13px), linear-gradient(180deg, var(--tr-plank-lt), var(--tr-plank));
    text-shadow:0 2px 0 rgba(60,30,10,.55); white-space:nowrap; }
  .tr-plank.nails::before, .tr-plank.nails::after { content:""; position:absolute; top:50%; width:.55em; height:.55em; margin-top:-.27em; border-radius:50%; background:#5a3c22; box-shadow:inset 1px 1px 0 rgba(255,255,255,.25); }
  .tr-plank.nails::before { left:.55em } .tr-plank.nails::after { right:.55em }
  .tr-plank.rel { position:relative; }
  .tr-small { font-size:1.05em; letter-spacing:.14em; text-transform:uppercase; opacity:.85; }
  .tr-post { position:absolute; width:1.1em; background:linear-gradient(90deg,#6e4a2a,#8a5d34,#6e4a2a); border-radius:3px; }
  .tr-key { display:inline-block; min-width:1.6em; padding:0 .4em; border-radius:.35em; background:var(--tr-cream); color:var(--tr-ink); text-shadow:none; font-weight:bold; }

  /* hole sign (top left) and the stroke plank beside it */
  .tr-hole { left:2.4em; top:2em; width:17.8em; height:8em; padding:0; }
  .tr-hole .num { position:absolute; left:0; width:1.45em; text-align:center; top:0; font-size:5.4em; font-weight:bold; line-height:1.45em; }
  .tr-hole .meta { position:absolute; left:8em; top:1.4em; line-height:1.25; }
  .tr-hole .meta b { font-size:2em; display:block; }
  .tr-stroke { left:21.4em; top:3.3em; height:4em; display:flex; align-items:center; gap:1em; font-size:1em; padding:0 2.1em; }
  .tr-stroke b { font-size:1.9em; }
  .tr-ticks { display:flex; gap:.4em; align-items:center; }
  .tr-tick { width:.5em; height:1.85em; background:var(--tr-cream); border-radius:2px; box-shadow:0 2px 0 rgba(60,30,10,.5); transform:rotate(6deg); }
  .tr-tick.x { width:2.6em; height:.4em; margin-left:-2.8em; transform:rotate(-24deg); }
  .tr-ticks .more { font-size:1.3em; margin-left:.2em; }

  /* hanging banner for messages: two ropes and a plank, top centre */
  .tr-banner-wrap { position:absolute; left:50%; top:0; transform:translateX(-50%); width:min(40em, calc(100vw - 76em)); min-width:24em; height:8.6em; transition:opacity .25s; pointer-events:none; }
  .tr-rope { position:absolute; top:0; width:4px; height:4.1em; background:repeating-linear-gradient(180deg,#d9c08a 0 5px,#a88a52 5px 9px); }
  .tr-banner { left:0; right:0; top:3.7em; min-height:4.6em; text-align:center; font-size:1em; padding:.55em 2em; transform:rotate(-1.2deg); white-space:normal; }
  .tr-banner .msg { font-size:2em; line-height:1.2; display:block; }
  .tr-banner .sub { font-size:1.15em; opacity:.9; display:block; }
  .tr-banner em { font-style:normal; color:var(--tr-sap); }
  .tr-banner.bad em, .tr-banner.bad .msg { color:#ffd0c4; }

  /* flag distance: little arrow sign on a stake, projected over the flag */
  .tr-pin { position:absolute; left:0; top:0; transform:translate(-1.9em,-100%); display:none; pointer-events:none; }
  .tr-pin .tr-plank { position:relative; padding:.25em 1.1em .25em 1em; font-size:1.6em; border-radius:6px 22px 22px 6px; box-shadow:0 3px 0 var(--tr-plank-dk), 0 6px 12px rgba(40,20,5,.4); }
  .tr-pin .tr-plank::before { left:.3em } .tr-pin .tr-plank::after { display:none }
  .tr-pin .stake { position:relative; left:1.6em; width:.4em; height:2.2em; background:#6e4a2a; border-radius:2px; }

  /* wooden power rod with a sap-orange fill, the estimate tag and the hint above. It sits bottom right: while you
     address the ball the camera puts your golfer left of centre, so a rod there (as in the mock-up) would cover the legs */
  .tr-power { position:absolute; right:2.4em; bottom:2.9em; width:28.6em; height:4em; border-radius:2em; background:linear-gradient(180deg,#5a3c22,#7a5230);
    box-shadow:inset 0 4px 8px rgba(0,0,0,.45), 0 4px 0 #4a2f1a, 0 8px 16px rgba(40,20,5,.45); transition:opacity .12s; }
  .tr-power .fill { position:absolute; left:.57em; top:.57em; bottom:.57em; width:0; max-width:calc(100% - 1.14em); border-radius:1.4em; background:linear-gradient(180deg,#ffd27a,#f0962e 60%,#d86a22); box-shadow:inset 0 2px 0 rgba(255,255,255,.5); }
  .tr-power .fill.hot { background:linear-gradient(180deg,#ffb07a,#f06a2e 60%,#c84a1a); }
  .tr-power .notch { position:absolute; top:.43em; bottom:.43em; width:3px; background:rgba(251,242,220,.35); border-radius:2px; }
  .tr-power .cap { position:absolute; top:.2em; bottom:.2em; width:4px; background:#e4503a; border-radius:2px; display:none; }
  .tr-power .tag { position:absolute; right:-.4em; top:-3.4em; }
  .tr-power .tag .tr-plank { position:relative; padding:.15em 1em; font-size:1.45em; }
  .tr-power .tag:empty, .tr-power .tag .tr-plank:empty { display:none; }
  .tr-power .hint { position:absolute; left:1.3em; right:7.5em; top:-2.3em; font-size:1.2em; color:var(--tr-cream); text-shadow:0 2px 3px rgba(0,0,0,.75); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .tr-sr { position:absolute !important; width:1px; height:1px; overflow:hidden; clip:rect(0 0 0 0); white-space:nowrap; }

  /* prompt: a small plank in the power rod's place when the rod is down */
  .tr-prompt { left:14.6em; bottom:2.4em; font-size:1.3em; padding:.45em 1.3em; max-width:calc(50vw - 22em); white-space:normal; }
  .tr-prompt:empty { display:none; }
  .tr-prompt kbd, .tr-help kbd, .tr-capture kbd { font:inherit; font-weight:bold; background:var(--tr-cream); color:var(--tr-ink); text-shadow:none; border-radius:.3em; padding:0 .4em; }

  /* club sign (bottom left): the three clubs are its 1/2/3 keys */
  .tr-club { left:2.4em; bottom:2.4em; width:15.7em; height:10.7em; padding:0; }
  .tr-club .label { position:absolute; left:1.7em; top:1em; }
  .tr-club .name { position:absolute; left:.63em; top:1.05em; font-size:2.7em; font-weight:bold; }

  /* help: a sign that folds away (H) */
  .tr-help { left:2.4em; top:13.2em; font-size:1em; padding:.7em 1.4em .8em; line-height:1.55; white-space:normal; width:21em; pointer-events:auto; cursor:pointer; }
  .tr-help .t { font-size:1.2em; font-weight:bold; display:flex; justify-content:space-between; gap:1em; }
  .tr-help .body { margin-top:.3em; font-size:1.05em; }
  .tr-help.folded { width:auto; padding:.35em 1.2em; }
  .tr-help.folded .body { display:none; }

  /* "click to play": a sign in the middle */
  .tr-capture { left:50%; top:50%; transform:translate(-50%,-50%) rotate(-1deg); font-size:1em; text-align:center; padding:.8em 2.4em; pointer-events:none; }
  .tr-capture b { font-size:2.2em; display:block; }
  .tr-capture small { display:block; font-size:1.15em; opacity:.9; margin-top:.2em; }

  /* name tags over golfers: small planks in the player's colour */
  .tr-tag { position:absolute; left:0; top:0; transform:translate(-50%,-100%); padding:.15em .8em; border-radius:.45em; font-family:var(--tr-sign); font-size:1.05em; font-weight:bold; color:#fff;
    text-shadow:0 1px 0 rgba(0,0,0,.55); white-space:nowrap; display:none; box-shadow:0 .2em 0 rgba(40,20,5,.55), 0 .3em .6em rgba(0,0,0,.3);
    background:repeating-linear-gradient(176deg, rgba(255,255,255,.12) 0 2px, rgba(0,0,0,.06) 2px 5px, rgba(255,255,255,0) 5px 9px), var(--c, #9a6a3c); border:2px solid rgba(60,30,10,.55); }
  .tr-tag.me { border-color:var(--tr-cream); }
  .tr-tag.away { opacity:.6; filter:grayscale(.6); }
  .tr-marker { position:absolute; left:0; top:0; transform:translate(-50%,-50%); font-size:1.15em; padding:.15em .8em; border-radius:.5em; display:none; pointer-events:none; }

  /* paper scorecard pinned up */
  .tr-card { position:relative; background:var(--tr-paper); color:var(--tr-ink); font-family:var(--tr-hand); border-radius:3px; padding:1.5em 1.4em 1.2em;
    box-shadow:0 1em 2em rgba(30,15,5,.45), 0 0 0 1px rgba(120,90,50,.25);
    background-image:repeating-linear-gradient(180deg, transparent 0 2.35em, rgba(80,120,160,.25) 2.35em calc(2.35em + 1px)); background-position:0 4.2em; }
  .tr-card::before { content:""; position:absolute; left:50%; top:-.85em; width:1.6em; height:1.6em; margin-left:-.8em; border-radius:50%; background:radial-gradient(circle at 35% 35%,#ff8a70,#c23c26); box-shadow:0 3px 4px rgba(0,0,0,.4); }
  .tr-card h3, .tr-card h2 { margin:0 0 .3em; font-family:var(--tr-sign); letter-spacing:.05em; display:flex; justify-content:space-between; gap:1em; }
  .tr-card h3 { font-size:1.5em; } .tr-card h2 { font-size:2.2em; }
  .tr-card .sub { font-size:1.1em; opacity:.75; margin-bottom:.4em; }
  .tr-card table { width:100%; border-collapse:collapse; font-size:1.4em; }
  .tr-card td, .tr-card th { height:1.7em; padding:0 .3em; white-space:nowrap; }
  .tr-card th { font-family:var(--tr-sign); font-size:.65em; letter-spacing:.06em; text-transform:uppercase; opacity:.7; font-weight:normal; }
  .tr-card td.n, .tr-card th.n { text-align:center; } .tr-card td.p, .tr-card th.p { text-align:right; } .tr-card td.p { color:var(--tr-leaf); font-weight:bold; }
  .tr-card td.nm { max-width:9.5em; overflow:hidden; text-overflow:ellipsis; }
  .tr-card .you { font-size:.65em; opacity:.6; }
  .tr-card .pen { color:#b23a2b; font-size:.7em; }
  .tr-card .neg { color:#b23a2b; }
  .tr-card .dot { display:inline-block; width:.55em; height:.55em; border-radius:50%; margin-right:.3em; vertical-align:.08em; border:1px solid rgba(0,0,0,.35); }
  .tr-circle { display:inline-block; border:2px solid #c23c26; border-radius:50%; min-width:1.45em; height:1.45em; line-height:1.3em; margin:-.2em 0; text-align:center; }
  .tr-card .foot { font-size:1.05em; opacity:.7; margin-top:.4em; text-align:right; }
  .tr-card button, .tr-btn { font-family:var(--tr-sign); font-size:1.3em; color:var(--tr-cream); text-shadow:0 2px 0 rgba(60,30,10,.55); border:0; border-radius:.5em; padding:.45em 1.3em; cursor:pointer;
    background:linear-gradient(180deg, var(--tr-plank-lt), var(--tr-plank)); box-shadow:0 .25em 0 var(--tr-plank-dk), 0 .4em .8em rgba(40,20,5,.35); }
  .tr-card button:hover, .tr-btn:hover { filter:brightness(1.08); }
`;

let injected = false;
export function useTrail(hud) {
  if (!injected) { const st = document.createElement('style'); st.id = 'tr-css'; st.textContent = TRAIL_CSS; document.head.appendChild(st); injected = true; }
  if (hud) hud.classList.add('tr-hud');
}

/** stroke tally: a mark per stroke, every fifth struck across the four before it; more than 10 shows "+N" */
export function tally(n) {
  const shown = Math.min(n, 10);
  let h = '';
  for (let i = 1; i <= shown; i++) h += `<div class="tr-tick${i % 5 === 0 ? ' x' : ''}"></div>${i % 5 === 0 && i < shown ? '<span style="width:.5em"></span>' : ''}`;
  if (n > 10) h += `<span class="more">+${n - 10}</span>`;
  return h;
}

export const holeSign = (ids) => `<div class="tr-plank nails tr-hole" id="${ids.sign || ''}"><div class="num" id="${ids.num}"></div><div class="meta"><span class="tr-small" id="${ids.label || ''}">Hole</span><b id="${ids.par}"></b><span class="tr-small" id="${ids.len}"></span></div></div>`;
export const strokeSign = (ids) => `<div class="tr-plank nails tr-stroke" id="${ids.sign}"><span class="tr-small">Stroke</span><b id="${ids.n}">0</b><div class="tr-ticks" id="${ids.ticks}"></div></div>`;
export const banner = (id, inner) => `<div class="tr-banner-wrap" id="${id}" style="opacity:0"><div class="tr-rope" style="left:15%"></div><div class="tr-rope" style="right:15%"></div><div class="tr-plank nails tr-banner">${inner}</div></div>`;
export const pinSign = (id, textId) => `<div class="tr-pin" id="${id}"><div class="tr-plank nails"><span id="${textId}"></span></div><div class="stake"></div></div>`;
export const powerRod = (ids) => `<div class="tr-power" id="${ids.rod}" style="opacity:0"><div class="hint" id="${ids.hint}"></div>
  <div class="notch" style="left:25%"></div><div class="notch" style="left:50%"></div><div class="notch" style="left:75%"></div>
  <div class="fill" id="${ids.fill}"></div><div class="cap" id="${ids.cap || ''}"></div><div class="tag"><div class="tr-plank nails" id="${ids.tag}"></div></div>
  <div class="tr-sr" id="${ids.label}"></div></div>`;
export const helpSign = (id, title, lines) => `<div class="tr-plank tr-help folded" id="${id}"><div class="t"><span>${title}</span><span class="tr-small"><kbd>H</kbd> help</span></div><div class="body">${lines.join('<br>')}</div></div>`;

/** wire a help sign: H (and a click) folds / unfolds it; open on start for a few seconds isn't needed, it starts folded */
export function foldable(el) {
  const toggle = () => el.classList.toggle('folded');
  el.addEventListener('click', toggle);
  window.addEventListener('keydown', (e) => { if (e.key && e.key.toLowerCase() === 'h' && !e.repeat && !(e.target && /INPUT|TEXTAREA/.test(e.target.tagName))) toggle(); });
  return toggle;
}

/** a power value for the rod (0..1) to a width that respects the rod's inner padding */
export const rodWidth = (p) => `calc(${Math.max(0, Math.min(1, p)) * 100}% - ${(Math.max(0, Math.min(1, p)) * 1.14).toFixed(3)}em)`;
