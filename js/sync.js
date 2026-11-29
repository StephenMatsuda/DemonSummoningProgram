// Player sync: when the app opens, then about once a minute while it's open and online.
// A sync collects waiting commands, applies them one by one, acknowledges them, then uploads the save.
// Offline or failing? Nothing breaks: it simply tries again next time.

import { getCommands, ackCommands, uploadSave, mailboxReady } from './mailbox.js';
import { applyCommand } from './commands.js';
import { saveAccount, removeAccount } from './store.js';
import { SYNC_EVERY } from './config.js';

let timer = null, running = false;

export function startSync({ getAccount, data, onResult }) {
  stopSync();
  if (!mailboxReady()) return;
  const tick = async () => {
    const account = getAccount();
    if (!account || running || !navigator.onLine) return;
    running = true;
    try { const r = await syncOnce(account, data); if (r.changed || r.popups.length) onResult(r); }
    catch (e) { console.warn('Sync failed, will retry:', e.message); }
    finally { running = false; }
  };
  tick();
  timer = setInterval(tick, SYNC_EVERY);
  window.addEventListener('online', tick);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') tick(); });
}

export function stopSync() { if (timer) clearInterval(timer); timer = null; }

export async function syncOnce(account, data) {
  const { commands } = await getCommands(account.name);
  const done = new Set(account.doneCommands || []);
  const popups = [], log = [], ids = commands.map(c => c.id);
  let deleted = false;
  for (const c of commands) {
    if (done.has(c.id)) continue; // applied before, but the acknowledgement didn't arrive
    const r = applyCommand(account, c.command, data);
    popups.push(...r.popups); log.push(...r.log);
    done.add(c.id);
    if (r.deleted) { deleted = true; break; }
  }
  // The GM deleted this account: remove it here, clear its waiting commands, and upload nothing.
  if (deleted) {
    removeAccount(account.name);
    await ackCommands(account.name, ids).catch(() => {});
    return { changed: true, popups, log, deleted: true };
  }
  account.doneCommands = [...done].slice(-300);
  if (ids.length) saveAccount(account);
  if (ids.length) await ackCommands(account.name, ids);
  await uploadSave(account.name, account, account.version || 0);
  return { changed: ids.length > 0, popups, log };
}
