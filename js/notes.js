// A player's own notes: kept only on this phone, under their own key, apart from the save.
// The save is uploaded to the GM's mailbox (sync.js) and can be fetched and replaced by the GM (/get, /set); the
// notes are never part of it, so nothing here ever leaves the phone. Deleting a character keeps its notes: a
// character made again with the same name gets them back.
// A note: { id, title, text, updated (ISO time) }.

const KEY = name => `comp.notes.${String(name).toLowerCase()}`;

export function loadNotes(name) {
  try { const list = JSON.parse(localStorage.getItem(KEY(name)) || '[]'); return Array.isArray(list) ? list : []; } catch { return []; }
}

/** Writes the whole list. Returns false if the phone wouldn't store it (storage full or blocked). */
export function saveNotes(name, notes) {
  try { localStorage.setItem(KEY(name), JSON.stringify(notes)); return true; } catch { return false; }
}
