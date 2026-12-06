// Login / start screen, in the plain look of 1 December (the user's choice, 2026-12-06; the art version is in git as
// backup-new-ui-2026-12-06): Moloch and his circle over the moving background (rain.js), the title, the name field
// and Enter, one plain button per character on this phone, and a GM link that switches the field to the GM code.

import { mount, html, raw, esc } from './dom.js';
import { listAccounts } from '../store.js';
import { watchBars } from './bars.js';

export const NAME_MAX = 32;

/** onAdmin(code) opens the GM screen, or returns a message saying why it couldn't. */
export function showLogin({ onOpen, onNew, onAdmin }) {
  const accounts = listAccounts();
  let gm = false;
  const render = (error = '') => {
    mount(html`
      <div class="screen login">
        <img class="login-emblem" src="images/boot/emblem.png" alt="">
        <img class="brand" src="images/boot/title.png" alt="Demon Summoning Program">
        <div class="col">
          <label class="label" for="login-name">${gm ? 'GM code' : 'Your name'}</label>
          ${raw(gm
            ? '<input id="login-name" class="field" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="GM code">'
            : `<input id="login-name" class="field" maxlength="${NAME_MAX}" autocomplete="off" autocapitalize="words" placeholder="Name">`)}
          ${error ? raw(`<div class="error">${esc(error)}</div>`) : ''}
          <button class="btn primary" data-act="go">${gm ? 'Open the GM screen' : 'Enter'}</button>
        </div>
        ${!gm && accounts.length ? raw(html`<div class="col">
          <div class="label">On this phone</div>
          <div class="account-list">${raw(accounts.map(n => `<button class="btn" data-act="pick" data-name="${esc(n)}"><span>${esc(n)}</span><span class="dim">›</span></button>`).join(''))}</div>
        </div>`) : ''}
        <button class="gm-link" data-act="admin">${gm ? 'Back to names' : 'GM'}</button>
      </div>`, {
      go: () => submit(document.getElementById('login-name').value),
      pick: el => onOpen(el.dataset.name),
      admin: () => { gm = !gm; render(); document.getElementById('login-name').focus(); },
    });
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
