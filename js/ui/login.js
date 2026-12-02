// Login / home screen (from the user's art): the sigil background scrolls slower than the page, a dark
// panel sits in the middle layer, and on top are the title, the name bar (its icon is Enter) and one
// green bar per character on this phone. The bar styles loop after 4. A bar's green part is a window:
// it shows the background straight through the panel, lined up with the background layer as it moves.

import { mount, html, raw, esc } from './dom.js';
import { listAccounts } from '../store.js';

export const NAME_MAX = 32;
const BAR_STYLES = 4;
const PARALLAX = 0.5; // the background moves at half the page's speed

export function showLogin({ onOpen, onNew, onAdmin }) {
  const accounts = listAccounts();
  const bar = (n, i) => {
    const s = (i % BAR_STYLES) + 1;
    return `<button class="home-bar s${s}" data-act="pick" data-name="${esc(n)}">
      <span class="home-win" aria-hidden="true"></span>
      <img class="home-bar-art" src="images/home/bar-${s}.webp" alt="">
      <span class="home-bar-name">${esc(n)}</span>
    </button>`;
  };
  const render = (error = '') => {
    mount(html`
      <div class="screen home">
        <div class="home-bg" aria-hidden="true"></div>
        <div class="home-mid" aria-hidden="true"></div>
        <div class="home-lower">
          <img class="home-title" src="images/boot/title.png" alt="Demon Summoning Program">
          <div class="home-input">
            <img class="home-input-art" src="images/home/name.webp" alt="">
            <img class="home-cursor" src="images/home/name-cursor.webp" alt="">
            <input id="login-name" maxlength="${NAME_MAX}" autocomplete="off" autocapitalize="words" placeholder="New summoner" aria-label="Your name">
            <button class="home-enter" data-act="go" aria-label="Enter"></button>
          </div>
          ${error ? raw(`<div class="error home-error">${esc(error)}</div>`) : ''}
          ${accounts.length ? raw(`<div class="home-bars" aria-label="On this phone">${accounts.map(bar).join('')}</div>`) : ''}
          <button class="gm-link" data-act="admin">GM</button>
        </div>
      </div>`, {
      go: () => submit(document.getElementById('login-name').value),
      pick: el => onOpen(el.dataset.name),
      admin: () => onAdmin(),
    });
    const input = document.getElementById('login-name');
    input.addEventListener('keydown', e => { if (e.key === 'Enter') submit(input.value); });
    parallax();
  };
  const submit = value => {
    const name = value.trim().replace(/\s+/g, ' ');
    if (!name) return render('Type a name first.');
    if (name.length > NAME_MAX) return render(`Names can be up to ${NAME_MAX} letters.`);
    const known = accounts.find(n => n.toLowerCase() === name.toLowerCase());
    if (known) onOpen(known); else onNew(name);
  };
  document.body.classList.remove('sheet-open'); // a sheet left open elsewhere would block scrolling here
  render();
}

// The background scrolls with the page; this pushes it back down by part of the scroll so it moves
// slower, and lines every bar's window up with it. If this never runs, the background still moves.
// Stops itself once the screen is gone.
let stopParallax = null;
const scrolled = () => window.scrollY || document.documentElement.scrollTop || document.body.scrollTop || 0;
function parallax() {
  if (stopParallax) stopParallax();
  const bg = document.querySelector('.home-bg');
  if (!bg) return;
  const wins = [...document.querySelectorAll('.home-win')];
  let queued = false;
  const update = () => {
    queued = false;
    if (!bg.isConnected) return stopParallax();
    bg.style.transform = `translate(-50%, ${scrolled() * (1 - PARALLAX)}px)`;
    const b = bg.getBoundingClientRect();
    const pos = wins.map(w => { const r = w.getBoundingClientRect(); return `0 0, ${b.left - r.left}px ${b.top - r.top}px`; });
    wins.forEach((w, i) => { w.style.backgroundSize = `100% 100%, ${b.width}px auto`; w.style.backgroundPosition = pos[i]; });
  };
  const onScroll = () => { if (!queued) { queued = true; requestAnimationFrame(update); } };
  document.addEventListener('scroll', onScroll, { passive: true, capture: true });
  window.addEventListener('resize', onScroll);
  stopParallax = () => {
    document.removeEventListener('scroll', onScroll, { capture: true });
    window.removeEventListener('resize', onScroll);
    stopParallax = null;
  };
  update();
  // Pictures change the layout as they load.
  document.querySelectorAll('.home img').forEach(img => { if (!img.complete) img.addEventListener('load', onScroll, { once: true }); });
}
