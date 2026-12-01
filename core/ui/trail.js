// Shared on-screen look, decision 21 / feature A2: "Trail signs & paper scorecard", owner-approved v2 design A2
// (art/look-dev/ui/v2/A2.html + A2.png + A2-help.png). One stylesheet plus small HTML helpers used by the play page (07),
// the golfer island (04 + 05b) and the lobby (07a). Everything is DOM/CSS: it is laid out once and only text, widths and
// a few positions change per frame.
//
//   useTrail(hudEl)        injects the stylesheet once and puts the scale class on the HUD overlay
//   esc(s)                 HTML-escape
//   holeSign / strokeSign / banner / pinSign / powerRod / helpBoard: markup for each sign (ids passed in)
//   helpToggle(hud)        the "How to play" board: shown once at the start, closed by H or a click, H toggles it after
//   inkCentre(inkEl, boxEl) / refreshInk()   centre a text's measured glyph ink top-to-bottom in a box (owner)
//   flagTop(THREE)         a function (view) -> world y of the flagstick's top, for the arrow-shaped pin sign
//
// Sizes: --tu is one pixel of the 1600x900 mock-up (the HUD's font-size / 15: 12 px at 720p, 15 px at 900p, about
// 17 px at 1080p, 22 px at 1440p), so the A2 pieces use the mock-up's own numbers as calc(N * var(--tu)) and the whole
// HUD scales together; nothing leaves the screen at 1280x720. Pieces the mock-up doesn't show keep em sizes.
// Rule (owner): nothing on screen hangs from supports that would have to attach to something off-screen. The stroke
// sign stands on two posts under the hole sign; the banner, pin sign, scorecards and help board are free-standing.
// Fonts are system stacks only (nothing is downloaded): Rockwell/Georgia for signs, Noteworthy/Bradley Hand for the card.

export const SIGN_FONT = `Rockwell, "Rockwell Nova", "Roboto Slab", "Museo Slab", Georgia, "Times New Roman", serif`;
export const HAND_FONT = `Noteworthy, "Bradley Hand", "Segoe Print", "Comic Neue", "Comic Sans MS", "Chalkboard SE", cursive`;
// the medium-dark walnut texture (owner's pick), served from /core/ui/
export const WOOD_URL = new URL('./wood-walnut-mid.png', import.meta.url).href;

export const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const U = (n) => `calc(${n} * var(--tu))`;
export const TRAIL_CSS = `
  :root { --tr-cream:#f6ead0; --tr-cream-dim:#cdbb98; --tr-brass:#e2b45c; --tr-ink:#2b1c12; --tr-paper:#efe3c6; --tr-flag:#e4503a; --tr-leaf:#2f7a2a;
    --tr-plank:#5a3a22; --tr-plank-dk:#3a2414; --tr-plank-lt:#7a5232; --tr-sap:#e2b45c;
    --tr-sign:${SIGN_FONT}; --tr-hand:${HAND_FONT}; --tu:clamp(.8px, .111111vh, 1.466667px);
    --tr-wood:url("${WOOD_URL}");
    /* the plank finish from A2: baked grain + a top-lit bevel, an inset edge, a board thickness and a soft drop shadow */
    --tr-wood-bg:linear-gradient(180deg,rgba(255,225,180,.12),rgba(0,0,0,.10) 70%,rgba(0,0,0,.24)), var(--tr-wood) 0 0/${U(512)} ${U(256)};
    --tr-bevel:inset 0 ${U(2)} 0 rgba(255,214,160,.22), inset 0 ${U(-3)} 0 rgba(0,0,0,.45), inset 0 0 0 ${U(2)} rgba(20,10,4,.55), inset 0 0 ${U(18)} rgba(0,0,0,.35);
    --tr-lift:0 ${U(5)} 0 #3a2414, 0 ${U(10)} ${U(22)} rgba(0,0,0,.45); }
  .tr-hud { font-size:clamp(12px, 1.6667vh, 22px); font-family:var(--tr-sign); }
  .tr-hud * { box-sizing:border-box; }
  .tr-plank { position:absolute; border-radius:${U(9)}; padding:${U(10)} ${U(22)}; color:var(--tr-cream); font-family:var(--tr-sign);
    background:var(--tr-wood-bg); box-shadow:var(--tr-bevel), var(--tr-lift); text-shadow:0 ${U(2)} 0 rgba(0,0,0,.6); white-space:nowrap; }
  .tr-plank.nails::before, .tr-plank.nails::after { content:""; position:absolute; top:50%; width:${U(9)}; height:${U(9)}; margin-top:${U(-4.5)}; border-radius:50%;
    background:radial-gradient(circle at 35% 35%,#b9a27a,#6d5a3c 55%,#3a2c1a); box-shadow:0 1px 0 rgba(255,220,170,.2), 0 0 0 1px rgba(0,0,0,.5); }
  .tr-plank.nails::before { left:${U(9)} } .tr-plank.nails::after { right:${U(9)} }
  .tr-plank.nails.top::before, .tr-plank.nails.top::after { top:${U(14)} }
  .tr-plank.rel { position:relative; }
  .tr-post { position:absolute; width:${U(14)}; border-radius:${U(3)}; background:linear-gradient(90deg,#3a2414,#5e3e26,#3a2414); box-shadow:${U(2)} ${U(3)} ${U(6)} rgba(0,0,0,.4); }
  .tr-small { font-size:${U(14)}; letter-spacing:${U(2.5)}; text-transform:uppercase; color:var(--tr-cream-dim); }
  .tr-key { display:inline-block; min-width:1.6em; padding:0 .4em; border-radius:.35em; background:var(--tr-cream); color:var(--tr-ink); text-shadow:none; font-weight:bold; }
  /* ink centring (owner): JS measures the glyphs' ink and shifts .tr-ink so it sits with equal space above and below */
  .tr-ink { display:inline-block; }
  .tr-base { display:inline-block; width:0; height:0; vertical-align:baseline; }

  /* hole sign (top left): big number, HOLE, par and length */
  .tr-hole { left:${U(34)}; top:${U(28)}; width:${U(292)}; height:${U(112)}; padding:0; }
  .tr-hole .num { position:absolute; left:${U(26)}; top:0; height:100%; font-size:${U(80)}; font-weight:bold; line-height:${U(112)}; }
  .tr-hole .meta { position:absolute; left:${U(110)}; top:${U(20)}; line-height:1.22; }
  .tr-hole .meta b { font-size:${U(30)}; display:block; }
  .tr-post.p1 { left:${U(84)}; top:${U(134)}; height:${U(52)}; } .tr-post.p2 { left:${U(268)}; top:${U(134)}; height:${U(52)}; }
  /* stroke sign: a rounded plank reading STROKE, the number in a round sunken wooden badge; it stands on the two posts under the hole sign */
  .tr-stroke { left:${U(34)}; top:${U(178)}; width:${U(292)}; height:${U(92)}; padding:0 ${U(14)} 0 ${U(36)}; border-radius:${U(46)}; display:flex; align-items:center; justify-content:space-between; }
  .tr-stroke.nails::after { display:none; }
  .tr-stroke .lbl { font-size:${U(32)}; font-weight:bold; letter-spacing:${U(1)}; line-height:1; }
  .tr-badge { width:${U(70)}; height:${U(70)}; flex:0 0 auto; border-radius:50%; text-align:center; line-height:${U(70)}; font-size:${U(40)}; font-weight:bold;
    background:radial-gradient(circle at 50% 40%,rgba(0,0,0,.15),rgba(0,0,0,.45)), var(--tr-wood) ${U(40)} ${U(90)}/${U(512)} ${U(256)};
    box-shadow:inset 0 ${U(4)} ${U(8)} rgba(0,0,0,.65), inset 0 -1px 0 rgba(255,214,160,.15), 0 0 0 ${U(3)} rgba(30,16,8,.55), 0 1px 0 ${U(4)} rgba(255,214,160,.12); }

  /* banner for messages: a free-standing plank, top centre (no ropes or chains). It sits level with the hole sign, not
     at the mock-up's y = 176: the game camera puts the golfer's head about there at 1280x720 */
  .tr-banner-wrap { position:absolute; left:50%; top:${U(22)}; transform:translateX(-50%); width:min(${U(600)}, calc(100vw - ${U(2 * 352)})); min-width:${U(380)}; height:${U(120)}; transition:opacity .25s; pointer-events:none; }
  .tr-banner { left:0; right:0; top:${U(10)}; text-align:center; padding:${U(12)} ${U(30)} ${U(14)}; transform:rotate(-1.2deg); white-space:normal; }
  .tr-banner .msg { font-size:${U(32)}; line-height:1.2; display:block; }
  .tr-banner .sub { font-size:${U(17)}; color:var(--tr-cream-dim); display:block; margin-top:${U(3)}; }
  .tr-banner .sub:empty { display:none; }
  .tr-banner em { font-style:normal; color:var(--tr-brass); }
  .tr-banner.bad .msg, .tr-banner.bad em { color:#ffd0c4; }

  /* flag distance: an arrow-shaped plank floating just above the flag, its point aimed down at it (no stake) */
  .tr-pin { position:absolute; left:0; top:0; transform:translate(-50%,-100%); display:none; pointer-events:none;
    filter:drop-shadow(0 ${U(4)} 0 #3a2414) drop-shadow(0 ${U(8)} ${U(10)} rgba(0,0,0,.4)); }
  .tr-pin .arrow { position:relative; min-width:${U(118)}; height:${U(66)}; padding:${U(7)} ${U(16)} 0; text-align:center; font-size:${U(24)}; color:var(--tr-cream); text-shadow:0 ${U(2)} 0 rgba(0,0,0,.6); white-space:nowrap;
    clip-path:polygon(${U(8)} 0, calc(100% - ${U(8)}) 0, 100% ${U(8)}, 100% ${U(42)}, 50% 100%, 0 ${U(42)}, 0 ${U(8)});
    background:linear-gradient(180deg,rgba(255,225,180,.14),rgba(0,0,0,.2)), var(--tr-wood) 0 0/${U(512)} ${U(256)}; }
  .tr-pin .arrow::after { content:""; position:absolute; left:50%; top:${U(47)}; width:${U(7)}; height:${U(7)}; margin-left:${U(-3.5)}; border-radius:50%; background:radial-gradient(circle at 35% 35%,#b9a27a,#6d5a3c 55%,#3a2c1a); }
  .tr-pin .flagico { color:var(--tr-flag); }

  /* wooden power rod with a sap-orange fill, the estimate tag and the hint above. It sits bottom right: while you
     address the ball the camera puts your golfer left of centre, so a rod in the middle would cover the legs */
  .tr-power { position:absolute; right:${U(40)}; bottom:${U(44)}; width:${U(430)}; height:${U(58)}; border-radius:${U(29)}; transition:opacity .12s;
    background:linear-gradient(180deg,rgba(0,0,0,.35),rgba(0,0,0,.1)), var(--tr-wood) 0 0/${U(512)} ${U(256)};
    box-shadow:inset 0 ${U(5)} ${U(9)} rgba(0,0,0,.65), inset 0 0 0 ${U(2)} rgba(0,0,0,.5), 0 ${U(4)} 0 #1b0f08, 0 ${U(9)} ${U(18)} rgba(0,0,0,.45); }
  .tr-power .fill { position:absolute; left:${U(9)}; top:${U(9)}; bottom:${U(9)}; width:0; max-width:calc(100% - ${U(18)}); border-radius:${U(20)};
    background:linear-gradient(180deg,#ffd987,#f0962e 60%,#c8601c); box-shadow:inset 0 ${U(2)} 0 rgba(255,255,255,.5), 0 0 ${U(14)} rgba(255,170,60,.35); }
  .tr-power .fill.hot { background:linear-gradient(180deg,#ffb07a,#f06a2e 60%,#c84a1a); }
  .tr-power .notch { position:absolute; top:${U(7)}; bottom:${U(7)}; width:${U(3)}; background:rgba(246,234,208,.28); border-radius:2px; }
  .tr-power .cap { position:absolute; top:${U(3)}; bottom:${U(3)}; width:${U(4)}; background:#e4503a; border-radius:2px; display:none; }
  .tr-power .tag { position:absolute; right:${U(-4)}; top:${U(-50)}; }
  .tr-power .tag .tr-plank { position:relative; padding:${U(3)} ${U(26)}; font-size:${U(21)}; }
  .tr-power .tag:empty, .tr-power .tag .tr-plank:empty { display:none; }
  .tr-power .hint { position:absolute; left:${U(20)}; right:${U(150)}; top:${U(-34)}; font-size:${U(17)}; color:var(--tr-cream); text-shadow:0 ${U(2)} ${U(4)} rgba(0,0,0,.85); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .tr-sr { position:absolute !important; width:1px; height:1px; overflow:hidden; clip:rect(0 0 0 0); white-space:nowrap; }

  /* prompt: a small plank to the right of the club sign while the rod is down */
  .tr-prompt { left:14.6em; bottom:2.4em; font-size:1.3em; padding:.45em 1.3em; max-width:calc(50vw - 22em); white-space:normal; }
  .tr-prompt:empty { display:none; }
  /* owner 2026-12-01: things that follow the world (flag arrow, your-ball marker, name tags) pass UNDER the fixed signs */
  .tr-pin, .tr-marker, .gf-marker, .tr-tag, #mp-tags { z-index:1; }
  .tr-post { z-index:2; }
  .tr-hole, .tr-stroke, .tr-club, .tr-card, .tr-power, .tr-prompt, .tr-banner-wrap { z-index:3; }
  .tr-help-dim, .tr-help, .tr-capture, .mp-board, .gf-card { z-index:5; } /* full-screen boards stay on top of everything */
  .tr-prompt kbd, .tr-capture kbd { font:inherit; font-weight:bold; background:var(--tr-cream); color:var(--tr-ink); text-shadow:none; border-radius:.3em; padding:0 .4em; }

  /* club sign (bottom left): CLUB, the club's name and its 1/2/3 keys */
  .tr-club { left:${U(34)}; bottom:${U(34)}; width:${U(232)}; height:${U(158)}; padding:0; }
  .tr-club .label { position:absolute; left:${U(26)}; top:${U(16)}; }
  .tr-club .name { position:absolute; left:${U(26)}; top:${U(40)}; font-size:${U(38)}; font-weight:bold; }

  /* help: "How to play", a free-standing walnut board over a dimmed scene. Shown once at the start; H toggles it */
  .tr-help-dim { position:absolute; inset:0; background:radial-gradient(ellipse at 50% 50%,rgba(10,6,3,.35),rgba(10,6,3,.7)); display:none; pointer-events:none; }
  .tr-help { left:50%; top:50%; transform:translate(-50%,-48%); width:min(${U(760)}, calc(100vw - 2em)); padding:${U(28)} ${U(44)} ${U(26)}; white-space:normal; display:none; pointer-events:none; }
  .tr-help h2 { margin:0 0 ${U(4)}; font-size:${U(34)}; display:flex; justify-content:space-between; align-items:baseline; }
  .tr-help .rule { height:${U(2)}; background:linear-gradient(90deg,transparent,rgba(226,180,92,.6),transparent); margin:${U(10)} 0 ${U(14)}; }
  .tr-help dl { display:grid; grid-template-columns:auto 1fr; gap:${U(11)} ${U(18)}; margin:0; font-size:${U(19)}; align-items:center; }
  .tr-help dt { text-align:right; } .tr-help dd { margin:0; color:var(--tr-cream); }
  .tr-help kbd { font:bold ${U(16)} var(--tr-sign); background:var(--tr-cream); color:var(--tr-ink); border-radius:${U(5)}; padding:${U(2)} ${U(8)}; box-shadow:0 ${U(2)} 0 #8a7650; text-shadow:none; margin-left:${U(3)}; }
  .tr-help .foot { margin-top:${U(16)}; font-size:${U(15)}; color:var(--tr-cream-dim); text-align:center; }
  .tr-hud.tr-helpon .tr-help, .tr-hud.tr-helpon .tr-help-dim { display:block; }
  .tr-hud.tr-helpon .tr-banner-wrap, .tr-hud.tr-helpon .tr-power, .tr-hud.tr-helpon .tr-pin, .tr-hud.tr-helpon .tr-capture { visibility:hidden; }

  /* "click to play": a free-standing sign in the middle (hidden while the help board is up) */
  .tr-capture { left:50%; top:50%; transform:translate(-50%,-50%) rotate(-1deg); font-size:1em; text-align:center; padding:.8em 2.4em; pointer-events:none; }
  .tr-capture b { font-size:2.2em; display:block; }
  .tr-capture small { display:block; font-size:1.15em; color:var(--tr-cream-dim); margin-top:.2em; }

  /* name tags over golfers: small planks in the player's colour */
  .tr-tag { position:absolute; left:0; top:0; transform:translate(-50%,-100%); padding:.15em .8em; border-radius:.45em; font-family:var(--tr-sign); font-size:1.05em; font-weight:bold; color:#fff;
    text-shadow:0 1px 0 rgba(0,0,0,.55); white-space:nowrap; display:none; box-shadow:0 .2em 0 rgba(40,20,5,.55), 0 .3em .6em rgba(0,0,0,.3);
    background:repeating-linear-gradient(176deg, rgba(255,255,255,.12) 0 2px, rgba(0,0,0,.06) 2px 5px, rgba(255,255,255,0) 5px 9px), var(--c, #5a3a22); border:2px solid rgba(40,20,8,.6); }
  .tr-tag.me { border-color:var(--tr-cream); }
  .tr-tag.away { opacity:.6; filter:grayscale(.6); }
  .tr-marker { position:absolute; left:0; top:0; transform:translate(-50%,-50%); font-size:1.15em; padding:.15em .8em; border-radius:.5em; display:none; pointer-events:none; }

  /* the paper scorecard: pinned with a red pin, slightly tilted, a soft drop shadow, no board behind it */
  .tr-card { position:relative; background:var(--tr-paper); color:var(--tr-ink); font-family:var(--tr-hand); border-radius:2px; padding:1.5em 1.4em 1.2em;
    box-shadow:0 ${U(10)} ${U(22)} rgba(30,15,5,.45), 0 ${U(2)} ${U(4)} rgba(30,15,5,.3), 0 0 0 1px rgba(120,90,50,.25);
    background-image:repeating-linear-gradient(180deg, transparent 0 2.35em, rgba(80,120,160,.22) 2.35em calc(2.35em + 1px)); background-position:0 4.2em; }
  .tr-card::before { content:""; position:absolute; left:50%; top:${U(-9)}; width:${U(17)}; height:${U(17)}; margin-left:${U(-8.5)}; border-radius:50%; background:radial-gradient(circle at 35% 35%,#ff8a70,#b8321e); box-shadow:0 ${U(3)} ${U(4)} rgba(0,0,0,.45); }
  .tr-card h3, .tr-card h2 { margin:0 0 .3em; font-family:var(--tr-sign); font-weight:bold; display:flex; justify-content:space-between; gap:1em; }
  .tr-card h3 { font-size:1.3em; } .tr-card h2 { font-size:2.2em; }
  .tr-card .sub { font-size:1.1em; opacity:.75; margin-bottom:.4em; }
  .tr-card table { width:100%; border-collapse:collapse; font-size:1.4em; }
  .tr-card td, .tr-card th { height:1.7em; padding:0 .3em; white-space:nowrap; }
  .tr-card th { font-family:var(--tr-sign); font-size:.65em; letter-spacing:.06em; text-transform:uppercase; opacity:.7; font-weight:normal; }
  .tr-card td.n, .tr-card th.n { text-align:center; } .tr-card td.p, .tr-card th.p { text-align:right; } .tr-card td.p { color:var(--tr-leaf); font-weight:bold; }
  .tr-card td.nm { max-width:9.5em; overflow:hidden; text-overflow:ellipsis; }
  .tr-card .you { font-size:.65em; opacity:.6; }
  .tr-card .pen { color:#b23a2b; font-size:.7em; }
  .tr-card .neg { color:#b23a2b; }
  .tr-card .dot { display:inline-block; width:.5em; height:.5em; border-radius:50%; margin-right:.3em; vertical-align:.08em; border:1px solid rgba(0,0,0,.35); }
  .tr-circle { display:inline-block; border:2px solid #c23c26; border-radius:50%; min-width:1.35em; height:1.35em; line-height:1.2em; margin:-.2em 0; text-align:center; }
  .tr-card .foot { font-size:1.05em; opacity:.7; margin-top:.4em; text-align:right; }
  .tr-card button, .tr-btn { font-family:var(--tr-sign); font-size:1.3em; color:var(--tr-cream); text-shadow:0 2px 0 rgba(0,0,0,.6); border:0; border-radius:.5em; padding:.45em 1.3em; cursor:pointer;
    background:var(--tr-wood-bg); box-shadow:var(--tr-bevel), 0 .25em 0 #3a2414, 0 .4em .8em rgba(40,20,5,.35); }
  .tr-card button:hover, .tr-btn:hover { filter:brightness(1.12); }
`;

let injected = false;
export function useTrail(hud) {
  if (!injected) { const st = document.createElement('style'); st.id = 'tr-css'; st.textContent = TRAIL_CSS; document.head.appendChild(st); injected = true; }
  if (hud) hud.classList.add('tr-hud');
}

/** text with a baseline marker, wrapped so inkCentre can move it */
const inkSpan = (id, text = '', cls = '') => `<span class="tr-ink ${cls}"><span${id ? ` id="${id}"` : ''}>${text}</span><i class="tr-base"></i></span>`;

/** hole sign; the two posts it holds the stroke sign up with go first so they stand behind both planks */
export const holeSign = (ids) => `<div class="tr-post p1"></div><div class="tr-post p2"></div>
  <div class="tr-plank nails tr-hole" id="${ids.sign || ''}"><div class="num">${inkSpan(ids.num)}</div><div class="meta"><span class="tr-small" id="${ids.label || ''}">Hole</span><b id="${ids.par}"></b><span class="tr-small" id="${ids.len}"></span></div></div>`;
export const strokeSign = (ids) => `<div class="tr-plank nails tr-stroke" id="${ids.sign}">${inkSpan('', 'STROKE', 'lbl')}<div class="tr-badge">${inkSpan(ids.n, '0')}</div></div>`;
export const banner = (id, inner) => `<div class="tr-banner-wrap" id="${id}" style="opacity:0"><div class="tr-plank nails tr-banner">${inner}</div></div>`;
export const pinSign = (id, textId) => `<div class="tr-pin" id="${id}"><div class="arrow"><span class="flagico">&#9873;</span> <span id="${textId}"></span></div></div>`;
export const powerRod = (ids) => `<div class="tr-power" id="${ids.rod}" style="opacity:0"><div class="hint" id="${ids.hint}"></div>
  <div class="notch" style="left:25%"></div><div class="notch" style="left:50%"></div><div class="notch" style="left:75%"></div>
  <div class="fill" id="${ids.fill}"></div><div class="cap" id="${ids.cap || ''}"></div><div class="tag"><div class="tr-plank nails" id="${ids.tag}"></div></div>
  <div class="tr-sr" id="${ids.label}"></div></div>`;
/** the rod's distance tag: "~34 m" / "lands ~34 m" from the club estimate, shown as "≈ 34 m" as in the mock-up */
export const estTag = (s) => (s ? s.replace(/^lands /, '').replace(/^~\s*/, '≈ ') : '');

/** keycaps: k('W','A','S','D') */
export const kbd = (...keys) => keys.map((k) => `<kbd>${k}</kbd>`).join('');
/** the "How to play" board: rows are [keys html, text html] */
export const helpBoard = (id, rows) => `<div class="tr-help-dim" id="${id}-dim"></div>
  <div class="tr-plank nails top tr-help" id="${id}"><h2><span>How to play</span><span class="tr-small">${kbd('H')} close</span></h2><div class="rule"></div>
  <dl>${rows.map(([k, d]) => `<dt>${k}</dt><dd>${d}</dd>`).join('')}</dl>
  <div class="foot">Shown once at the start. ${kbd('H')} brings it back any time.</div></div>`;

/** wire the help board: open now (the start of the game); H toggles it; a click (to play) closes it */
export function helpToggle(hud) {
  const set = (on) => { hud.classList.toggle('tr-helpon', !!on); };
  set(true);
  window.addEventListener('keydown', (e) => {
    if (!e.key || e.key.toLowerCase() !== 'h' || e.repeat || (e.target && /INPUT|TEXTAREA/.test(e.target.tagName))) return;
    set(!hud.classList.contains('tr-helpon'));
  });
  window.addEventListener('mousedown', () => set(false), true);
  return { get open() { return hud.classList.contains('tr-helpon'); }, set };
}

// ---- ink centring (owner): the big hole number, the STROKE label and the badge digit sit with equal space above and
// below their glyph ink. canvas measureText gives the ink's ascent/descent above the baseline for whatever font the
// stack really resolves to (Rockwell, or Georgia's old-style figures on a fallback), and a zero-size marker gives the
// baseline on screen; the text is shifted by the difference. Re-run at load, when fonts change, on resize, and when
// the text changes (refreshInk()).
const INK = new Set();
let ctx2d = null, inkWired = false, inkRaf = 0;
function centreOne(it) {
  const { inkEl, boxEl } = it;
  if (!inkEl.isConnected) { INK.delete(it); return; }
  const text = inkEl.textContent.trim();
  inkEl.style.transform = '';
  const base = inkEl.querySelector('.tr-base');
  const b = boxEl.getBoundingClientRect();
  if (!text || !base || !b.height) return;
  const cs = getComputedStyle(inkEl);
  ctx2d = ctx2d || document.createElement('canvas').getContext('2d');
  ctx2d.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  const m = ctx2d.measureText(text);
  const baseY = base.getBoundingClientRect().bottom;
  const inkMid = baseY - (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2;
  const dy = b.top + b.height / 2 - inkMid;
  inkEl.style.transform = `translateY(${dy.toFixed(2)}px)`;
  inkEl.dataset.inkDy = dy.toFixed(2);
}
export function refreshInk() { for (const it of [...INK]) centreOne(it); }
const refreshSoon = () => { cancelAnimationFrame(inkRaf); inkRaf = requestAnimationFrame(refreshInk); };
/** keep inkEl's glyph ink centred top-to-bottom in boxEl */
export function inkCentre(inkEl, boxEl) {
  if (!inkEl || !boxEl) return;
  INK.add({ inkEl, boxEl });
  if (!inkWired) {
    inkWired = true;
    window.addEventListener('resize', refreshSoon);
    if (document.fonts) { document.fonts.addEventListener('loadingdone', refreshSoon); document.fonts.ready.then(refreshSoon); }
    new MutationObserver(refreshSoon).observe(document.head, { childList: true }); // a stylesheet that swaps the font
  }
  refreshSoon();
}
/** centre the hole number, the STROKE label and the badge digit of the signs under root */
export function inkSigns(root = document) {
  const hole = root.querySelector('.tr-hole'), stroke = root.querySelector('.tr-stroke');
  if (hole) inkCentre(hole.querySelector('.num .tr-ink'), hole);
  if (stroke) { inkCentre(stroke.querySelector('.lbl'), stroke); inkCentre(stroke.querySelector('.tr-badge .tr-ink'), stroke.querySelector('.tr-badge')); }
}

/** (view) -> world y of the top of the flagstick: the art flag (kit K13) once it is dressed, else the grey pole */
export function flagTop(THREE) {
  const box = new THREE.Box3();
  let forView = null, y = null, n = 0;
  return (view) => {
    if (view !== forView) { forView = view; y = null; n = 0; }
    if (y !== null) return y;
    const art = n++ % 30 === 0 ? view.group.getObjectByName('art-flag') : null; // the art layer dresses the hole a moment later
    if (art) { art.updateMatrixWorld(true); box.setFromObject(art); y = box.max.y; return y; }
    return view.pole.position.y + 1.3; // the grey 2.6 m pole (?art=0, or until the art flag is in)
  };
}

/** a power value for the rod (0..1) to a width that respects the rod's inner padding */
export const rodWidth = (p) => { const v = Math.max(0, Math.min(1, p)); return `calc(${v * 100}% - ${v * 18} * var(--tu))`; };
