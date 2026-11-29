// Small helpers for building screens without a framework.

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ESC[c]);

/** Tagged template that escapes interpolated values unless they're marked safe with raw(). */
export function html(strings, ...values) {
  return strings.reduce((out, s, i) => out + s + (i < values.length ? fmt(values[i]) : ''), '');
}
function fmt(v) {
  if (v == null || v === false) return '';
  if (Array.isArray(v)) return v.map(fmt).join('');
  if (v && v.__raw) return v.html;
  return esc(v);
}
export const raw = h => ({ __raw: true, html: h });

/** Renders a screen into #app and wires click handlers declared as data-act="name". */
export function mount(markup, actions = {}, { keepScroll = false } = {}) {
  const app = document.getElementById('app');
  const y = window.scrollY;
  app.innerHTML = markup;
  app.onclick = e => {
    const el = e.target.closest('[data-act]');
    if (!el || !app.contains(el)) return;
    const fn = actions[el.dataset.act];
    if (fn) { e.preventDefault(); fn(el, e); }
  };
  app.oninput = e => { const el = e.target.closest('[data-in]'); if (el && actions[el.dataset.in]) actions[el.dataset.in](el, e); };
  window.scrollTo(0, keepScroll ? y : 0);
  return app;
}

export function toast(text, ms = 2600) {
  const t = document.createElement('div');
  t.className = 'toast'; t.textContent = text;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), ms);
}

/** A simple modal. Buttons: [{label, value, primary}]. Resolves with the chosen value. */
export function dialog({ title, body, buttons = [{ label: 'OK', value: true, primary: true }] }) {
  return new Promise(resolve => {
    const back = document.createElement('div');
    back.className = 'modal-back';
    back.innerHTML = html`<div class="modal" role="dialog" aria-modal="true"><h2>${title}</h2><div>${raw(body)}</div>
      <div class="footer-actions">${raw(buttons.map((b, i) => `<button class="btn ${b.primary ? 'primary' : ''}" data-i="${i}">${esc(b.label)}</button>`).join(''))}</div></div>`;
    const finish = i => {
      // Keep what was typed: the fields are gone once the dialog closes.
      dialog.values = {};
      back.querySelectorAll('input, textarea').forEach(f => { if (f.id) dialog.values[f.id] = f.value; });
      back.remove(); resolve(buttons[i].value);
    };
    back.onclick = e => { const b = e.target.closest('[data-i]'); if (b) finish(+b.dataset.i); };
    back.onkeydown = e => { if (e.key === 'Enter' && e.target.matches('input')) { const p = buttons.findIndex(b => b.primary); if (p >= 0) finish(p); } };
    document.body.appendChild(back);
    back.querySelector('input')?.focus();
  });
}
dialog.values = {};

/** Placeholder picture: the name's initials on a gradient. */
export function placeholderPic(name, cls = 'pic') {
  const initials = (name || '?').split(/[\s-]+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
  return `<div class="${cls} ph" aria-hidden="true">${esc(initials)}</div>`;
}

/** File name for a demon or element image: lowercase, spaces to hyphens (see Image-Files.md). */
export const imageName = name => name.toLowerCase().replace(/\s+/g, '-');

/** Picture for a demon: its image file if present, else the placeholder initials underneath. */
export function demonPic(name, cls = 'pic') {
  const initials = (name || '?').split(/[\s-]+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
  return `<div class="${cls} ph" aria-hidden="true">${esc(initials)}<img class="ph-img" src="images/demons/${imageName(name)}.png" alt="" style="visibility:hidden" onload="this.style.visibility='visible'" onerror="this.remove()"></div>`;
}

/** The player's own picture (a data URL they added), else the placeholder. */
export function characterPic(c, cls = 'pic') {
  if (c.image) return `<img class="${cls}" src="${esc(c.image)}" alt="">`;
  return placeholderPic(c.name, cls);
}
