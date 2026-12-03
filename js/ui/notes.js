// Notes screen: the player's own notes (js/notes.js), stored only on this phone and never sent to the GM.
// The list shows the newest first; tapping one opens it to read and edit. Every keystroke is saved, and a new
// note left completely empty is dropped again when the player goes back.

import { mount, html, raw, esc, dialog, toast } from './dom.js';
import { loadNotes, saveNotes } from '../notes.js';
import { newId } from '../model.js';

export function showNotes({ name, onBack }) {
  let notes = loadNotes(name);
  let open = null; // id of the note being edited, or null for the list
  let warned = false;

  const store = () => { if (!saveNotes(name, notes) && !warned) { warned = true; toast('This phone won\'t store more notes right now.'); } };
  const byNewest = () => [...notes].sort((a, b) => (b.updated || '').localeCompare(a.updated || ''));
  const when = iso => { try { return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }); } catch { return ''; } };
  const firstLine = t => (t || '').split('\n').find(l => l.trim()) || '';

  const list = () => mount(html`
    <div class="screen notes">
      <div class="topbar"><button class="btn icon-btn ghost" data-act="back" aria-label="Back">‹</button><h1>Notes</h1><button class="art-btn new" data-act="add" aria-label="New note"></button></div>
      <div class="note dim" style="margin-bottom:12px">Only on this phone. The GM never sees them.</div>
      <div class="list">${raw(byNewest().map(n => `<button class="btn skill-option note-item" data-act="open" data-id="${esc(n.id)}">
        <span><b>${esc(n.title || firstLine(n.text) || 'Untitled')}</b>${n.text && n.title ? `<br><small>${esc(firstLine(n.text))}</small>` : ''}</span><small class="mono">${esc(when(n.updated))}</small></button>`).join('')
        || '<div class="note">No notes yet. Tap New to write one.</div>')}</div>
    </div>`, {
    back: () => onBack(),
    add: () => {
      const n = { id: newId(), title: '', text: '', updated: new Date().toISOString() };
      notes.push(n); open = n.id; edit(true);
    },
    open: el => { open = el.dataset.id; edit(false); },
  });

  const edit = isNew => {
    const n = notes.find(x => x.id === open);
    if (!n) { open = null; return list(); }
    mount(html`
      <div class="screen notes">
        <div class="topbar"><button class="btn icon-btn ghost" data-act="done" aria-label="Back to notes">‹</button><h1>${isNew ? 'New note' : 'Note'}</h1><button class="btn danger" data-act="remove">Delete</button></div>
        <input class="field note-title" placeholder="Title" maxlength="80" value="${n.title}" data-in="title" aria-label="Title">
        <textarea class="field note-text" placeholder="Write anything: people, places, clues, plans…" data-in="text" aria-label="Note">${n.text}</textarea>
      </div>`, {
      title: el => { n.title = el.value; n.updated = new Date().toISOString(); store(); },
      text: el => { n.text = el.value; n.updated = new Date().toISOString(); store(); },
      done: () => {
        if (!n.title.trim() && !n.text.trim()) { notes = notes.filter(x => x !== n); store(); }
        open = null; list();
      },
      remove: async () => {
        const empty = !n.title.trim() && !n.text.trim();
        const ok = empty || await dialog({ title: 'Delete this note?', body: `<p>"${esc(n.title || firstLine(n.text))}" is gone for good. There's no copy anywhere else.</p>`, buttons: [{ label: 'Cancel', value: false }, { label: 'Delete', value: true, primary: true }] });
        if (!ok) return;
        notes = notes.filter(x => x !== n); store(); open = null; list();
      },
    });
    if (isNew) document.querySelector('.note-title')?.focus();
  };

  list();
}
