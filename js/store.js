// Local save: each phone keeps its accounts and everything on them in local storage.
// Every read and write is guarded, so the app still runs if storage is blocked (then nothing is kept).

const KEY_LIST = 'comp.accounts';
const KEY_SAVE = name => `comp.save.${name.toLowerCase()}`;
const KEY_LAST = 'comp.last';
const KEY_BOOTED = 'comp.booted';

function get(key) { try { return localStorage.getItem(key); } catch { return null; } }
function set(key, value) { try { localStorage.setItem(key, value); return true; } catch { return false; } }

export function listAccounts() {
  try { return JSON.parse(get(KEY_LIST) || '[]'); } catch { return []; }
}

export function loadAccount(name) {
  try { return JSON.parse(get(KEY_SAVE(name)) || 'null'); } catch { return null; }
}

/** Saves the account and bumps its version number (used when uploading to the mailbox). */
export function saveAccount(account) {
  account.version = (account.version || 0) + 1;
  account.savedAt = new Date().toISOString();
  const ok = set(KEY_SAVE(account.name), JSON.stringify(account));
  const names = listAccounts();
  if (!names.some(n => n.toLowerCase() === account.name.toLowerCase())) { names.push(account.name); set(KEY_LIST, JSON.stringify(names)); }
  set(KEY_LAST, account.name);
  return ok;
}

/** Removes an account from this phone (the GM deleted it). */
export function removeAccount(name) {
  try { localStorage.removeItem(KEY_SAVE(name)); } catch { /* storage blocked */ }
  set(KEY_LIST, JSON.stringify(listAccounts().filter(n => n.toLowerCase() !== name.toLowerCase())));
  if ((get(KEY_LAST) || '').toLowerCase() === name.toLowerCase()) { try { localStorage.removeItem(KEY_LAST); } catch { /* blocked */ } }
}

export function lastAccount() { return get(KEY_LAST); }
export function hasBooted() { return get(KEY_BOOTED) === '1'; }
export function markBooted() { set(KEY_BOOTED, '1'); }

// The GM's own list of made-up unique skills. Kept on the GM's phone only; each one travels to a player inside the
// command that offers it, and the player's save keeps its own copy (account.customSkills).
const KEY_GM_SKILLS = 'comp.gmSkills';
const KEY_GM_WEAPONS = 'comp.gmWeapons';
export function loadGmSkills() { try { return JSON.parse((get(KEY_GM_SKILLS) || '[]').replace(/Bludgeon/g, 'Strike')); } catch { return []; } } // Bludgeon is Strike now
export function saveGmSkills(list) { return set(KEY_GM_SKILLS, JSON.stringify(list)); }
// Weapons the GM made up (weapon maker)
export function loadGmWeapons() { try { return JSON.parse(get(KEY_GM_WEAPONS) || '[]'); } catch { return []; } }
export function saveGmWeapons(list) { return set(KEY_GM_WEAPONS, JSON.stringify(list)); }
