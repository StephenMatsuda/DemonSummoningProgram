// Bars from the user's art: 4 slanted green bars with cream arrows, used in turn (the 5th looks like the
// 1st). A bar's green part is a window to the sigil background: it shows that picture as if it lay
// behind the page and moved at half the scroll speed. On the home screen that picture really is there
// (.home-bg); elsewhere only the windows show it, and only its binary part (bg-plain.webp, which repeats),
// so the sigil stays on the home screen. Used for one-line lists: characters, skills, bag items.
// Since 2026-12-06 the windows show the moving background (rain.js) instead; the pictures stay as a fallback.

import { startRain } from './rain.js';
const STYLES = 4;
const PARALLAX = 0.5; // the background moves at this part of the page's speed

/** A tappable bar. `body` is the HTML inside it; `attrs` are extra attributes (data-act etc.). */
export function bar(i, body, attrs = '', cls = '') {
  const s = (i % STYLES) + 1;
  return `<button class="dsp-bar s${s} ${cls}" ${attrs}>${parts(s)}<span class="bar-body">${body}</span></button>`;
}

/** A bar that does nothing when tapped, drawn faint (an empty skill slot). */
export function emptyBar(i, body) {
  const s = (i % STYLES) + 1;
  return `<div class="dsp-bar s${s} empty">${parts(s)}<span class="bar-body">${body}</span></div>`;
}

const parts = s => `<span class="bar-win" aria-hidden="true"></span><img class="bar-art" src="images/home/bar-${s}.webp" alt="">`;

/** The see-through inside of a panel from the user's art (.art-panel p1–p3 in app.css). */
export const PANEL_WIN = '<span class="bar-win panel-win" aria-hidden="true"></span>';

// Skill choices (creation, fusion, offers, the bag's replace list, level-up cards) are drawn on the user's three
// panels, looping in PANEL_ORDER down each list (3 > 1 > 2 > 3…, the user's pick on 2026-12-03; was 1 > 2 > 3).
// An item wrapped in .offer-wrap counts by its wrapper's place.
const PANEL_ITEMS = '.skill-option, .offer-card';
const PANEL_ORDER = [3, 1, 2];
/** Puts the looping panel art on every skill choice in `root` (called after each screen is drawn). */
export function loopPanels(root) {
  const seen = new Map(); // list -> how many choices so far
  for (const el of root.querySelectorAll(PANEL_ITEMS)) {
    if (el.classList.contains('art-panel')) continue;
    const item = el.parentElement?.classList.contains('offer-wrap') ? el.parentElement : el;
    const list = item.parentElement;
    const i = seen.get(list) || 0; seen.set(list, i + 1);
    const p = PANEL_ORDER[i % PANEL_ORDER.length];
    el.classList.add('art-panel', `p${p}`);
    // Panel 2's slanted top under panel 1's bottom edge leaves a wider visible gap than the other pairs (measured
    // ~13 px against ~10 and ~7): it moves up a little so the loop feels evenly spaced.
    if (i > 0 && p === 2) item.classList.add('panel-closer');
    el.insertAdjacentHTML('afterbegin', PANEL_WIN);
  }
}

/**
 * Lines every bar window on the page up with the background, now and as the page scrolls, and moves the
 * home screen's real background (.home-bg) along. Call after each render; stops once no bars are left.
 */
let stop = null;
export function watchBars() {
  startRain(); // the moving background behind every screen; each window gets its copy of it (rain.js)
  if (stop) stop();
  const bg = document.querySelector('.home-bg');
  const wins = [...document.querySelectorAll('.bar-win')];
  if (!wins.length && !bg) return;
  // Away from the home screen the windows show only the binary part, repeated (no sigil).
  wins.forEach(w => w.classList.toggle('plain', !bg));
  let queued = false;
  const scrolled = () => window.scrollY || document.documentElement.scrollTop || document.body.scrollTop || 0;
  const update = () => {
    queued = false;
    if (!(bg || wins[0]).isConnected) return stop?.();
    const y = scrolled();
    // The home background scrolls with the page; pushing it back down by half the scroll makes it move at half speed.
    if (bg) bg.style.transform = `translate(-50%, ${y * (1 - PARALLAX)}px)`;
    const app = document.getElementById('app').getBoundingClientRect();
    const top = -y * PARALLAX; // where the background's top is on screen
    const pos = wins.map(w => { const r = w.getBoundingClientRect(); return `0 0, ${app.left - r.left}px ${top - r.top}px`; });
    wins.forEach((w, i) => { w.style.backgroundSize = `100% 100%, ${app.width}px auto`; w.style.backgroundPosition = pos[i]; });
  };
  const onScroll = () => { if (!queued) { queued = true; requestAnimationFrame(update); } };
  document.addEventListener('scroll', onScroll, { passive: true, capture: true });
  window.addEventListener('resize', onScroll);
  stop = () => {
    document.removeEventListener('scroll', onScroll, { capture: true });
    window.removeEventListener('resize', onScroll);
    stop = null;
  };
  update();
  // Pictures change the layout as they load.
  document.querySelectorAll('#app img').forEach(img => { if (!img.complete) img.addEventListener('load', onScroll, { once: true }); });
}
