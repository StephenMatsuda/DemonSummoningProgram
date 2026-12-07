// Start screen, version 3 (the user's red design, 2026-12-07). TEST ONLY: shown when the address ends in ?look=3;
// everyone else gets the normal start screen (login.js). Pieces from the user's sheets, placed where the sheets have
// them (positions below are in the sheets' own pixels, 1125 wide): the title with Moloch, the cracked glass with the
// GM button, the red Enter band, the black name field over it, and one red bar per character (the 3 styles repeat).
// A red/beige glitch runs behind the bars. Every button glows for a moment when pressed.
//
// The moving background (rain.js) shows behind everything, as on every screen.

import { mount, html, raw, esc } from './dom.js';
import { listAccounts } from '../store.js';
import { watchBars } from './bars.js';
import { NAME_MAX } from './login.js';

const SHEET_W = 1125;
const DIR = 'images/home/v3/';
// [left, top, right, bottom] in the sheets' pixels
const PIECES = {
  title: [31, 269, 1095, 774],
  glass: [413, 0, 1125, 696],
  band: [0, 918, 1125, 1217],
  field: [27, 869, 1094, 1066],      // moved from the pieces sheet to where the full sheet has it
};
const TAP = {
  gm: [745, 0, 1125, 290],           // the black GM shape in the glass
  enter: [700, 1050, 1125, 1215],    // the Enter arrow on the red band, below the field
  input: [190, 893, 1068, 1044],     // inside the black field, right of its arrow
};
// The 3 bar styles: picture box, where the name sits (x, and y as a share of the bar's height), and its tilt
const BARS = [
  { file: 'bar-1.webp', box: [0, 1130, 1107, 1410], nameX: 232, nameY: 0.5, tilt: 5.5 },
  { file: 'bar-2.webp', box: [0, 1335, 1097, 1573], nameX: 225, nameY: 0.5, tilt: 4 },
  { file: 'bar-3.webp', box: [0, 1561, 1091, 1814], nameX: 255, nameY: 0.46, tilt: 1.5 },
];
const STEP_AFTER = [205, 226, 226]; // how far the next bar starts below this one (sheet pixels), by style
const FLASH_MS = 220;               // how long a pressed button glows before it does its thing

const px = v => `calc(var(--u) * ${v})`; // sheet pixels → screen
const place = ([l, t, r, b]) => `left:${px(l)};top:${px(t)};width:${px(r - l)};height:${px(b - t)}`;

export const wantsV3 = () => new URLSearchParams(location.search).get('look') === '3';

/** Same job as showLogin (login.js), in the version 3 look. */
export function showLoginV3({ onOpen, onNew, onAdmin }) {
  const accounts = listAccounts();
  let gm = false;
  // bar positions: the 3 styles in turn, each starting where the last one's step ends
  let top = BARS[0].box[1];
  const bars = accounts.map((name, i) => {
    const s = BARS[i % 3], h = s.box[3] - s.box[1], at = top;
    top += STEP_AFTER[i % 3];
    return { name, s, box: [s.box[0], at, s.box[2], at + h] };
  });
  const barsTop = BARS[0].box[1], barsBottom = bars.length ? Math.max(...bars.map(b => b.box[3])) : barsTop;
  const stageH = Math.max(1700, barsBottom + 80);

  const render = (error = '') => {
    mount(html`
      <div class="screen v3home" style="--u: calc(min(100vw, 480px) / ${SHEET_W}); min-height: max(100vh, calc(var(--u) * ${stageH}))">
        ${raw(bars.length ? `<div class="v3-glitch" style="${place([0, barsTop - 10, SHEET_W, barsBottom + 10])}"><canvas></canvas></div>` : '')}
        <img class="v3-piece" src="${DIR}title.webp" alt="Demon Summoning Program" style="${raw(place(PIECES.title))}">
        <img class="v3-piece" src="${DIR}glass.webp" alt="" style="${raw(place(PIECES.glass))}">
        <button class="v3-tap v3-gm ${gm ? 'on' : ''}" data-act="admin" aria-label="${gm ? 'Back to names' : 'GM'}" style="${raw(place(TAP.gm))}"></button>
        <img class="v3-piece v3-band" src="${DIR}band.webp" alt="" style="${raw(place(PIECES.band))}">
        <button class="v3-tap v3-enter" data-act="go" aria-label="${gm ? 'Open the GM screen' : 'Enter'}" style="${raw(place(TAP.enter))}"></button>
        <img class="v3-piece v3-field" src="${DIR}field.webp" alt="" style="${raw(place(PIECES.field))}">
        ${raw(gm
          ? `<input id="login-name" class="v3-input" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="GM code" aria-label="GM code" style="${place(TAP.input)}">`
          : `<input id="login-name" class="v3-input" maxlength="${NAME_MAX}" autocomplete="off" autocapitalize="words" placeholder="New summoner" aria-label="Your name" style="${place(TAP.input)}">`)}
        ${error ? raw(`<div class="error v3-error" style="top:${px(PIECES.band[3] - 30)}">${esc(error)}</div>`) : ''}
        ${raw(bars.map(b => `<button class="v3-bar" data-act="pick" data-name="${esc(b.name)}" style="${place(b.box)}">
          <img src="${DIR}${b.s.file}" alt="">
          <span class="v3-name" style="left:${(b.s.nameX / (b.box[2] - b.box[0]) * 100).toFixed(2)}%;top:${(b.s.nameY * 100).toFixed(1)}%;transform:translateY(-50%) rotate(${b.s.tilt}deg)">${esc(b.name)}</span></button>`).join(''))}
      </div>`, {
      go: el => flash(el, () => submit(document.getElementById('login-name').value), document.querySelector('.v3-band')),
      pick: el => flash(el, () => onOpen(el.dataset.name)),
      admin: el => flash(el, () => { gm = !gm; render(); document.getElementById('login-name').focus(); }),
    });
    const input = document.getElementById('login-name');
    input.addEventListener('keydown', e => { if (e.key === 'Enter') submit(input.value); });
    watchBars();
    startGlitch();
  };

  // A pressed button glows for a moment, then acts (a second tap meanwhile does nothing)
  const flash = (el, then, also = null) => {
    if (el.classList.contains('flash')) return;
    el.classList.add('flash'); also?.classList.add('flash');
    setTimeout(() => { el.classList.remove('flash'); also?.classList.remove('flash'); then(); }, FLASH_MS);
  };

  const submit = async value => {
    if (gm) {
      const code = value.trim();
      if (!code) return render('Type the GM code first.');
      const problem = await onAdmin(code);
      if (problem) render(problem);
      return;
    }
    const name = value.trim().replace(/\s+/g, ' ');
    if (!name) return render('Type a name first.');
    if (name.length > NAME_MAX) return render(`Names can be up to ${NAME_MAX} letters.`);
    const known = accounts.find(n => n.toLowerCase() === name.toLowerCase());
    if (known) onOpen(known); else onNew(name);
  };
  document.body.classList.remove('sheet-open');
  render();
}

// ─── The glitch behind the bars: one video (loaded whole, so it also plays from the phone's stored copy), drawn
// stretched into the bar area's canvas. Off for people who ask their phone for less motion.
let video = null, raf = 0;
function startGlitch() {
  cancelAnimationFrame(raf);
  const c = document.querySelector('.v3-glitch canvas');
  if (!c || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const g = c.getContext('2d');
  const go = v => {
    v.play().catch(() => {});
    let last = -1;
    const draw = () => {
      if (!c.isConnected) return;
      raf = requestAnimationFrame(draw);
      if (v.paused && !document.hidden) v.play().catch(() => {});
      if (v.readyState < 2 || v.currentTime === last) return;
      last = v.currentTime;
      const w = Math.round(c.clientWidth * Math.min(2, devicePixelRatio || 1)), h = Math.round(c.clientHeight * Math.min(2, devicePixelRatio || 1));
      if (!w || !h) return;
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
      g.drawImage(v, 0, 0, w, h);
    };
    raf = requestAnimationFrame(draw);
  };
  if (video) return go(video);
  fetch(`${DIR}glitch-red.mp4`).then(r => r.blob()).then(blob => {
    video = Object.assign(document.createElement('video'), { muted: true, loop: true, playsInline: true });
    video.setAttribute('muted', ''); video.setAttribute('playsinline', '');
    video.src = URL.createObjectURL(blob);
    go(video);
  }).catch(() => {});
}
