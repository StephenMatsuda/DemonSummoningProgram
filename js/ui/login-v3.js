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
  title: [23, 269, 1102, 774],      // title-2 (2026-12-07: pointed right end)
  glass: [413, 0, 1125, 696],
  band: [0, 918, 1125, 1218],       // band-2
  field: [27, 869, 1094, 1066],      // moved from the pieces sheet to where the full sheet has it
};
const TAP = {
  gm: [745, 0, 1125, 290],           // the black GM shape in the glass
  enter: [700, 1050, 1125, 1215],    // the Enter arrow on the red band, below the field
  input: [190, 893, 1068, 1044],     // inside the black field, right of its arrow
};
// The 3 bar styles (second set, 2026-12-07: the red runs out to the screen edge): picture, glitch area (mask: the red
// body only, from where the red starts fading out to the right edge), picture box, where the name sits (x, and y as a
// share of the bar's height), the name's tilt, and the glitch's tilt (the angle of the bar's red body, in degrees)
const BARS = [
  // nameY: the middle of the bar's red body (measured at x 400), so the name sits centred in the red
  { file: 'bar-1b.webp', mask: 'bar-1b-glitch.webp', box: [0, 1130, 1125, 1414], nameX: 232, nameY: 0.395, tilt: 5.5, glitchTilt: 6.6 },
  { file: 'bar-2b.webp', mask: 'bar-2b-glitch.webp', box: [0, 1335, 1125, 1573], nameX: 225, nameY: 0.519, tilt: 4, glitchTilt: 2.9 },
  { file: 'bar-3b.webp', mask: 'bar-3b-glitch.webp', box: [0, 1561, 1125, 1814], nameX: 255, nameY: 0.413, tilt: 1.5, glitchTilt: 2.5 },
];
const STEP_AFTER = [205, 226, 205]; // how far the next bar starts below this one (sheet pixels), by style (3 → 1 closer, 2026-12-07)
// The name field's arrow (blinks like a terminal cursor): a black cover over it switches on and off
const CURSOR = [51, 894, 187, 1042];
const FLASH_MS = 220;               // how long a pressed button glows before it does its thing

const px = v => `calc(var(--u) * ${v})`; // sheet pixels → screen
const place = ([l, t, r, b]) => `left:${px(l)};top:${px(t)};width:${px(r - l)};height:${px(b - t)}`;

export const wantsV3 = () => new URLSearchParams(location.search).get('look') === '3';

/** A pressed button glows for a moment, then acts (a second tap meanwhile does nothing). Also used by party-v3.js. */
export function flash(el, then, also = null) {
  if (el.classList.contains('flash')) return;
  el.classList.add('flash'); also?.classList.add('flash');
  setTimeout(() => { el.classList.remove('flash'); also?.classList.remove('flash'); then(); }, FLASH_MS);
}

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
        <img class="v3-piece" src="${DIR}title-2.webp" alt="Demon Summoning Program" style="${raw(place(PIECES.title))}">
        <img class="v3-piece" src="${DIR}glass.webp" alt="" style="${raw(place(PIECES.glass))}">
        <button class="v3-tap v3-gm ${gm ? 'on' : ''}" data-act="admin" aria-label="${gm ? 'Back to names' : 'GM'}" style="${raw(place(TAP.gm))}"></button>
        <img class="v3-piece v3-band" src="${DIR}band-2.webp" alt="" style="${raw(place(PIECES.band))}">
        <button class="v3-tap v3-enter" data-act="go" aria-label="${gm ? 'Open the GM screen' : 'Enter'}" style="${raw(place(TAP.enter))}"></button>
        <img class="v3-piece v3-field" src="${DIR}field.webp" alt="" style="${raw(place(PIECES.field))}">
        <span class="v3-cursor" aria-hidden="true" style="${raw(place(CURSOR))}"></span>
        ${raw(gm
          ? `<input id="login-name" class="v3-input" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="GM code" aria-label="GM code" style="${place(TAP.input)}">`
          : `<input id="login-name" class="v3-input" maxlength="${NAME_MAX}" autocomplete="off" autocapitalize="words" placeholder="New summoner" aria-label="Your name" style="${place(TAP.input)}">`)}
        ${error ? raw(`<div class="v3-error" role="alert" style="${place(TAP.input)}">${esc(error)}</div>`) : ''}
        ${raw(bars.map((b, i) => `<button class="v3-bar" data-act="pick" data-name="${esc(b.name)}" style="${place(b.box)}">
          <span class="bar-win v3-win" aria-hidden="true" style="-webkit-mask-image:url(${DIR}${b.s.mask});mask-image:url(${DIR}${b.s.mask})"><canvas class="v3-glitch" data-band="${((i * 0.37) % 1).toFixed(2)}" data-tilt="${b.s.glitchTilt}"></canvas></span>
          <img src="${DIR}${b.s.file}" alt="">
          <span class="v3-name" style="left:${(b.s.nameX / (b.box[2] - b.box[0]) * 100).toFixed(2)}%;top:${(b.s.nameY * 100).toFixed(1)}%;transform:translateY(-50%) rotate(${b.s.tilt}deg)">${esc(b.name)}</span></button>`).join(''))}
      </div>`, {
      go: el => flash(el, () => submit(document.getElementById('login-name').value), document.querySelector('.v3-band')),
      pick: el => flash(el, () => onOpen(el.dataset.name)),
      admin: () => { gm = !gm; render(); document.getElementById('login-name').focus(); }, // no glow on GM (user, 2026-12-07)
    });
    const input = document.getElementById('login-name');
    input.addEventListener('keydown', e => { if (e.key === 'Enter') submit(input.value); });
    // A message shows inside the black field, in place of the grey hint, until the player types again
    const msg = document.querySelector('.v3-error'), hint = input.placeholder;
    if (msg) {
      input.placeholder = '';
      input.addEventListener('input', () => { msg.remove(); input.placeholder = hint; }, { once: true });
    }
    watchBars();
    startGlitch();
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

// ─── The glitch inside each bar: one video (loaded whole, so it also plays from the phone's stored copy); each bar's
// canvas draws its own horizontal band of it. The canvas sits in the bar's window (.bar-win, clipped to the bar's
// outline), over that window's copy of the moving background, blended with "screen": the video's dark parts drop
// away, so only red and beige streaks show, and nothing outside the bar's lines. Off with reduced motion.
let video = null, raf = 0;
function startGlitch() {
  cancelAnimationFrame(raf);
  const cs = [...document.querySelectorAll('.v3home canvas.v3-glitch')];
  if (!cs.length || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const parts = cs.map(c => ({ c, g: c.getContext('2d'), band: +c.dataset.band, tilt: (+c.dataset.tilt || 0) * Math.PI / 180 }));
  const go = v => {
    v.play().catch(() => {});
    let last = -1;
    const draw = () => {
      if (!cs[0].isConnected) return;
      raf = requestAnimationFrame(draw);
      if (v.paused && !document.hidden) v.play().catch(() => {});
      if (v.readyState < 2 || v.currentTime === last) return;
      last = v.currentTime;
      const dpr = Math.min(2, devicePixelRatio || 1), vw = v.videoWidth, vh = v.videoHeight;
      for (const p of parts) {
        const w = Math.round(p.c.clientWidth * dpr), h = Math.round(p.c.clientHeight * dpr);
        if (!w || !h) continue;
        if (p.c.width !== w || p.c.height !== h) { p.c.width = w; p.c.height = h; }
        // turned to the bar's angle: the drawn rectangle is grown so the turned picture still covers the whole canvas
        const cos = Math.cos(p.tilt), sin = Math.abs(Math.sin(p.tilt)), cw = w * cos + h * sin, ch = w * sin + h * cos;
        const sh = Math.min(vh, vw * ch / cw), sy = p.band * (vh - sh);
        p.g.setTransform(1, 0, 0, 1, w / 2, h / 2); p.g.rotate(p.tilt);
        p.g.drawImage(v, 0, sy, vw, sh, -cw / 2, -ch / 2, cw, ch);
      }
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
