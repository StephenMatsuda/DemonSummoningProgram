// Login: just a name. A known name on this phone opens its save, a new name starts character creation.

import { mount, html, raw, esc } from './dom.js';
import { listAccounts } from '../store.js';

export const NAME_MAX = 32;

export function showLogin({ onOpen, onNew, onAdmin }) {
  const accounts = listAccounts();
  const render = (error = '') => mount(html`
    <div class="screen login">
      <img class="brand" src="images/boot/title.png" alt="Devil Summoning Program">
      <div class="col">
        <label class="label" for="login-name">Your name</label>
        <input id="login-name" class="field" maxlength="${NAME_MAX}" autocomplete="off" autocapitalize="words" placeholder="Name">
        ${error ? raw(`<div class="error">${esc(error)}</div>`) : ''}
        <button class="btn primary" data-act="go">Enter</button>
      </div>
      ${accounts.length ? raw(html`<div class="col">
        <div class="label">On this phone</div>
        <div class="account-list">${raw(accounts.map(n => `<button class="btn" data-act="pick" data-name="${esc(n)}"><span>${esc(n)}</span><span class="dim">›</span></button>`).join(''))}</div>
      </div>`) : ''}
      <button class="gm-link" data-act="admin">GM</button>
    </div>`, {
    go: () => submit(document.getElementById('login-name').value),
    pick: el => onOpen(el.dataset.name),
    admin: () => onAdmin(),
  });
  const submit = value => {
    const name = value.trim().replace(/\s+/g, ' ');
    if (!name) return render('Type a name first.');
    if (name.length > NAME_MAX) return render(`Names can be up to ${NAME_MAX} letters.`);
    const known = accounts.find(n => n.toLowerCase() === name.toLowerCase());
    if (known) onOpen(known); else onNew(name);
  };
  render();
  const input = document.getElementById('login-name');
  input.addEventListener('keydown', e => { if (e.key === 'Enter') submit(input.value); });
}
