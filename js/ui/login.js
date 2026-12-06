// Login / home screen (from the user's art): the sigil background scrolls slower than the page, a dark
// panel sits in the middle layer, and on top are the title, the black name field (its box is Enter),
// one green bar per character on this phone (bars.js: the styles loop after 4, and the green part is a
// window that shows the background straight through the panel), and the GM button.
// The GM button switches the black field to the GM code and back.

import { mount, html, raw, esc } from './dom.js';
import { listAccounts, loadAccount } from '../store.js';
import { bar, watchBars } from './bars.js';
import { startRain } from './rain.js';

export const NAME_MAX = 32;

/** onAdmin(code) opens the GM screen, or returns a message saying why it couldn't. */
export function showLogin({ onOpen, onNew, onAdmin }) {
  const accounts = listAccounts();
  let gm = false;
  const render = (error = '') => {
    mount(html`
      <div class="screen home">
        <div class="home-bg" aria-hidden="true"><img class="home-emblem" src="images/boot/emblem.png" alt=""></div>
        <button class="home-gm ${gm ? 'on' : ''}" data-act="admin" aria-label="${gm ? 'Back to names' : 'GM'}" aria-pressed="${gm}"><img src="images/ui/gm.webp" alt=""></button>
        <div class="home-lower">
          <img class="home-title" src="images/boot/title.png" alt="Demon Summoning Program">
          <div class="home-input">
            <img class="home-input-art" src="images/home/name-field.webp" alt="">
            <img class="home-cursor" src="images/home/name-cursor.webp" alt="">
            ${raw(gm
              ? '<input id="login-name" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="GM code" aria-label="GM code">'
              : `<input id="login-name" maxlength="${NAME_MAX}" autocomplete="off" autocapitalize="words" placeholder="New summoner" aria-label="Your name">`)}
            <button class="home-enter" data-act="go" aria-label="${gm ? 'Open the GM screen' : 'Enter'}"><img src="images/ui/enter.webp" alt=""></button>
          </div>
          ${error ? raw(`<div class="error home-error">${esc(error)}</div>`) : ''}
          ${accounts.length ? raw(`<div class="bar-list home-bars" aria-label="On this phone">${accounts.map((n, i) => bar(i, `<span class="bar-name">${esc(n)}</span>`, `data-act="pick" data-name="${esc(n)}"`)).join('')}</div>`) : ''}
        </div>
      </div>`, {
      go: () => submit(document.getElementById('login-name').value),
      // A tap freezes the rain in that bar and lights it blue for a moment before the character opens (user, 2026-12-04)
      pick: el => {
        if (el.classList.contains('pressed')) return;
        el.classList.add('pressed');
        setTimeout(() => onOpen(el.dataset.name), 200);
      },
      admin: () => { gm = !gm; render(); document.getElementById('login-name').focus(); },
    });
    // the circles follow the origins of the characters saved on this phone
    startRain(document.querySelector('.home-bg'), { origins: accounts.map(n => loadAccount(n)?.character?.origin).filter(Boolean) });
    const input = document.getElementById('login-name');
    input.addEventListener('keydown', e => { if (e.key === 'Enter') submit(input.value); });
    watchBars();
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
  document.body.classList.remove('sheet-open'); // a sheet left open elsewhere would block scrolling here
  render();
}
