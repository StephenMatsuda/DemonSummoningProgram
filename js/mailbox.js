// Talks to the mailbox: a Google Sheet with an Apps Script web app on top (see mailbox/Code.gs).
// Endpoints: getCommands, ackCommands, uploadSave (players); listPlayers, postCommand, checkAdmin, deleteAccount (admin).
// All calls are JSON over HTTPS. A 'local' mailbox keeps the same data in this browser, for testing.

import { MAILBOX_URL } from './config.js';

export const mailboxReady = () => !!MAILBOX_URL;

export async function call(action, params = {}) {
  if (!MAILBOX_URL) throw new Error('No mailbox set up');
  if (MAILBOX_URL === 'local') return localCall(action, params);
  // text/plain avoids the browser's CORS pre-check, which Apps Script can't answer.
  const r = await fetch(MAILBOX_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action, ...params }) });
  if (!r.ok) throw new Error(`Mailbox answered ${r.status}`);
  const res = await r.json();
  if (res.error) throw new Error(res.error);
  return res;
}

export const getCommands = player => call('getCommands', { player });
export const checkName = (player, characterId) => call('checkName', { player, characterId });
export const ackCommands = (player, ids) => call('ackCommands', { player, ids });
export const uploadSave = (player, save, version) => call('uploadSave', { player, save: JSON.stringify(save), version });
export const listPlayers = adminCode => call('listPlayers', { adminCode });
export const postCommand = (adminCode, player, command) => call('postCommand', { adminCode, player, command });
export const checkAdmin = adminCode => call('checkAdmin', { adminCode });
export const deleteAccount = (adminCode, player, characterId) => call('deleteAccount', { adminCode, player, characterId });

// ---------- local test mailbox (same browser only) ----------

const LS = { players: 'mock.players', commands: 'mock.commands' };
const read = k => { try { return JSON.parse(localStorage.getItem(k) || '[]'); } catch { return []; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full or blocked */ } };
const LOCAL_ADMIN = 'test';

async function localCall(action, p) {
  await new Promise(r => setTimeout(r, 60));
  const players = read(LS.players), commands = read(LS.commands);
  const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
  const admin = () => { if (p.adminCode !== LOCAL_ADMIN) throw new Error('Wrong admin code'); };
  switch (action) {
    case 'checkName': {
      const row = players.find(r => same(r.name, p.player));
      let id = ''; try { id = JSON.parse(row?.save || 'null')?.character?.id || ''; } catch { /* unreadable */ }
      const gmSet = commands.some(c => same(c.player, p.player) && c.status === 'waiting' && /^\/set\s/i.test(c.command));
      return { taken: !gmSet && !!id && !!p.characterId && id !== p.characterId };
    }
    case 'getCommands':
      return { commands: commands.filter(c => same(c.player, p.player) && c.status === 'waiting') };
    case 'ackCommands':
      for (const c of commands) if (p.ids.includes(c.id)) { c.status = 'delivered'; c.delivered = new Date().toISOString(); }
      write(LS.commands, commands); return { ok: true };
    case 'uploadSave': {
      let charId = ''; try { charId = JSON.parse(p.save).character.id || ''; } catch { /* unreadable */ }
      const blocked = commands.some(c => same(c.player, p.player) && c.status === 'waiting' && (m => m && (!m[1] || m[1] === charId))(/^\/deleteaccount\s+"[^"]*"\s*([\w-]*)/i.exec(c.command)));
      if (blocked) return { ok: true };
      const row = players.find(r => same(r.name, p.player));
      { let id = ''; try { id = JSON.parse(row?.save || 'null')?.character?.id || ''; } catch { /* unreadable */ } if (id && charId && id !== charId) throw new Error('Name taken'); }
      const v = { name: p.player, lastSync: new Date().toISOString(), version: p.version, save: p.save };
      if (row) Object.assign(row, v); else players.push(v);
      write(LS.players, players); return { ok: true };
    }
    case 'listPlayers': admin(); return { players };
    case 'checkAdmin': admin(); return { ok: true };
    case 'postCommand': {
      admin();
      const c = { id: Math.random().toString(36).slice(2, 12), time: new Date().toISOString(), player: p.player, command: p.command, status: 'waiting', delivered: '' };
      commands.push(c); write(LS.commands, commands); return { ok: true, id: c.id };
    }
    case 'deleteAccount': {
      admin();
      const id = String(p.characterId || '').replace(/[^\w-]/g, '');
      const c = { id: Math.random().toString(36).slice(2, 12), time: new Date().toISOString(), player: p.player, command: `/deleteaccount "${p.player}"${id ? ` ${id}` : ''}`, status: 'waiting', delivered: '' };
      commands.push(c); write(LS.commands, commands);
      const i = players.findIndex(r => same(r.name, p.player));
      if (i >= 0) { const deleted = read('mock.deleted'); deleted.push({ ...players[i], deletedAt: new Date().toISOString() }); write('mock.deleted', deleted); players.splice(i, 1); write(LS.players, players); }
      return { ok: true, id: c.id, moved: i >= 0 };
    }
    default: throw new Error(`Unknown action ${action}`);
  }
}
