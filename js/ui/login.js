// Login / home screen (from the user's art): the sigil background scrolls slower than the page, a dark
// panel sits in the middle layer, and on top are the title, the name bar (its icon is Enter) and one
// green bar per character on this phone (bars.js: the styles loop after 4, and the green part is a
// window that shows the background straight through the panel).

import { mount, html, raw, esc } from './dom.js';
import { listAccounts } from '../store.js';
import { bar, watchBars } from './bars.js';

export const NAME_MAX = 32;

export function showLogin({ onOpen, onNew, onAdmin }) {
  const accounts = listAccounts();
  const render = (error = '') => {
    mount(html`
      <div class="screen home">
        <div class="home-bg" aria-hidden="true"></div>
        <div class="home-lower">
          <img class="home-title" src="images/boot/title.png" alt="Demon Summoning Program">
          <div class="home-input">
            <img class="home-input-art" src="images/home/name.webp" alt="">
            <img class="home-cursor" src="images/home/name-cursor.webp" alt="">
            <input id="login-name" maxlength="${NAME_MAX}" autocomplete="off" autocapitalize="words" placeholder="New summoner" aria-label="Your name">
            <button class="home-enter" data-act="go" aria-label="Enter"></button>
          </div>
          ${error ? raw(`<div class="error home-error">${esc(error)}</div>`) : ''}
          ${accounts.length ? raw(`<div class="bar-list home-bars" aria-label="On this phone">${accounts.map((n, i) => bar(i, `<span class="bar-name">${esc(n)}</span>`, `data-act="pick" data-name="${esc(n)}"`)).join('')}</div>`) : ''}
          <button class="gm-link" data-act="admin">GM</button>
        </div>
      </div>`, {
      go: () => submit(document.getElementById('login-name').value),
      pick: el => onOpen(el.dataset.name),
      admin: () => onAdmin(),
    });
    const input = document.getElementById('login-name');
    input.addEventListener('keydown', e => { if (e.key === 'Enter') submit(input.value); });
    watchBars();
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
