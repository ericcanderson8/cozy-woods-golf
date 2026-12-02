// Feature 12: the wind sign (A2 trail-sign look). Browser only. Top right, under whatever already sits there (the
// golfer island's "Standing on" plank, the play page's mini scoreboard), never over it.
//   const sign = createWindSign(hud, { below: () => [elements] })
//   sign.update(sample, camYaw)   sample = windAt(...); camYaw = the camera's yaw (the arrow turns with the view)
//   sign.rect()                   its screen rectangle (HUD px) or null when hidden
//   sign.hide()
import { windArrowDeg } from './wind.js';

const U = (n) => `calc(${n} * var(--tu))`;
const CSS = `
  .wd-sign { right:${U(34)}; top:${U(30)}; display:none; align-items:center; gap:${U(12)}; padding:${U(8)} ${U(30)} ${U(8)} ${U(22)}; z-index:2; pointer-events:none; }
  .wd-sign .ar { position:relative; width:${U(44)}; height:${U(44)}; border-radius:50%; background:rgba(0,0,0,.32); box-shadow:inset 0 ${U(2)} ${U(4)} rgba(0,0,0,.55); flex:none; }
  .wd-sign .ar svg { position:absolute; inset:0; width:100%; height:100%; }
  .wd-sign .tx { display:flex; flex-direction:column; line-height:1.05; }
  .wd-sign .lb { font-size:${U(13)}; letter-spacing:.12em; text-transform:uppercase; color:var(--tr-cream-dim); }
  .wd-sign .kmh { font-size:${U(28)}; font-weight:bold; }
  .wd-sign .kmh small { font-size:.55em; font-weight:normal; margin-left:.2em; }
  .wd-sign .sh { font-size:${U(14)}; color:var(--tr-brass); font-style:italic; display:none; }
  .wd-sign.shifting .sh { display:block; }
`;
const ARROW = `<svg viewBox="-22 -22 44 44"><path d="M0 -15 L9 -2 L3.5 -2 L3.5 14 L-3.5 14 L-3.5 -2 L-9 -2 Z" fill="#f6ead0" stroke="#3a2414" stroke-width="1.6" stroke-linejoin="round"/></svg>`;

export function createWindSign(hud, opts = {}) {
  if (!document.getElementById('wd-css')) {
    const st = document.createElement('style'); st.id = 'wd-css'; st.textContent = CSS; document.head.appendChild(st);
  }
  const el = document.createElement('div');
  el.className = 'tr-plank nails wd-sign'; el.id = 'wd-sign';
  el.innerHTML = `<div class="ar" id="wd-arrow">${ARROW}</div><div class="tx"><span class="lb">Wind</span><span class="kmh" id="wd-kmh"></span><span class="sh">shifting…</span></div>`;
  hud.appendChild(el);
  const arrow = el.querySelector('svg'), kmhEl = el.querySelector('#wd-kmh');
  let shown = false, lastTop = -1, n = 0, kmhText = '', shifting = null, rot = 0;

  function place() {
    // under the lowest visible top-right sign (12 px gap); 30 mock-up px from the top when there is none
    const hr = hud.getBoundingClientRect();
    let top = 0;
    for (const b of (opts.below ? opts.below() : [])) {
      if (!b || !b.isConnected) continue;
      const r = b.getBoundingClientRect();
      if (r.width < 1 || r.height < 1 || getComputedStyle(b).display === 'none' || getComputedStyle(b).visibility === 'hidden') continue;
      if (r.right < hr.left + hr.width / 2) continue; // only things on the right half
      top = Math.max(top, r.bottom - hr.top + 12);
    }
    top = Math.round(top);
    if (top !== lastTop) { lastTop = top; el.style.top = top ? `${top}px` : ''; }
  }

  return {
    el,
    update(sample, camYaw) {
      if (!sample || !sample.on) { this.hide(); return; }
      if (!shown) { el.style.display = 'flex'; shown = true; n = 0; }
      if (n++ % 6 === 0) place(); // the signs above change rarely
      const t = `${Math.round(sample.kmh)}<small>km/h</small>`;
      if (t !== kmhText) { kmhText = t; kmhEl.innerHTML = t; }
      if (sample.shifting !== shifting) { shifting = sample.shifting; el.classList.toggle('shifting', !!shifting); }
      const r = windArrowDeg(sample, camYaw);
      if (Math.abs(r - rot) > 0.3) { rot = r; arrow.style.transform = `rotate(${r.toFixed(1)}deg)`; }
    },
    hide() { if (shown) { el.style.display = 'none'; shown = false; } },
    get arrowDeg() { return rot; },
    get shifting() { return !!shifting; },
    rect() {
      if (!shown) return null;
      const r = el.getBoundingClientRect(), h = hud.getBoundingClientRect();
      return { left: r.left - h.left, top: r.top - h.top, right: r.right - h.left, bottom: r.bottom - h.top };
    },
  };
}

// the camera's real yaw (whatever mode it is in), in the game's convention: forward = (-sin yaw, -cos yaw)
export function cameraYaw(camera, THREE) {
  const d = camera.getWorldDirection(new THREE.Vector3());
  return Math.atan2(-d.x, -d.z);
}
