// Admin screen: a file for every character (as of each player's latest upload) and a command terminal
// along the bottom. Commands are checked before sending and wait in the mailbox until the phone collects them.

import { mount, html, raw, esc, dialog, toast } from './dom.js';
import { listPlayers, postCommand, deleteAccount } from '../mailbox.js';
import { parseCommand, HELP, aimAtDemon } from '../commands.js';
import { maxHp, maxMp, bagLabel, itemCount } from '../model.js';
import { loadGmSkills, loadGmWeapons } from '../store.js';
import { registerCustomSkills, registerCustomWeapons } from '../rules/parse.js';
import { showSkillMaker } from './skillmaker.js';
import { showWeaponMaker } from './weaponmaker.js';

export function showAdmin({ data, adminCode, onExit }) {
  registerCustomSkills(data, loadGmSkills()); // the GM's own made-up skills, so /skill accepts them
  registerCustomWeapons(data, loadGmWeapons()); // and weapons, so /item accepts them
  const view = { players: [], saves: {}, open: null, log: [], loading: true, editor: null, history: [], hIdx: -1 };
  const print = (text, cls = '') => { view.log.push({ text, cls }); if (view.log.length > 200) view.log.shift(); };

  const load = async () => {
    view.loading = true; render();
    try {
      const { players } = await listPlayers(adminCode);
      view.players = players.map(p => ({ ...p, save: safeParse(p.save) })).sort((a, b) => a.name.localeCompare(b.name));
      view.saves = Object.fromEntries(view.players.filter(p => p.save).map(p => [p.name, p.save]));
    } catch (e) { print(`Couldn't load the players: ${e.message}`, 'err'); }
    view.loading = false; render();
  };

  const file = p => {
    const s = p.save;
    if (!s) return `<div class="card"><div class="info"><div class="name">${esc(p.name)}</div><div class="lvl">No save uploaded yet</div></div></div>`;
    const c = s.character;
    const open = view.open === p.name;
    const demons = s.demons.filter(Boolean);
    return `<div class="admin-file ${open ? 'open' : ''}">
      <button class="card" data-act="open" data-n="${esc(p.name)}">
        <div class="info"><div class="name">${esc(p.name)} <span class="dim">· ${esc(c.name)} Lv ${c.level}</span></div>
        <div class="lvl">HP ${c.hp}/${maxHp(c, data)} · MP ${c.mp}/${maxMp(c, data)} · ${demons.length} demon${demons.length === 1 ? '' : 's'} · ${s.macca} Macca</div>
        <div class="lvl">Synced ${ago(p.lastSync)} · save v${p.version}${s.pendingLevels ? ` · ${s.pendingLevels} level-up waiting` : ''}</div></div>
      </button>
      ${open ? `<div class="panel col admin-detail">
        <div class="mono small">${esc(c.origin)}${c.boundDemon ? ` (${esc(c.boundDemon)})` : ''} · St ${c.stats.St} Vi ${c.stats.Vi} Ma ${c.stats.Ma} Ag ${c.stats.Ag} Lu ${c.stats.Lu}</div>
        <div class="small"><b>Skills:</b> ${esc(c.skills.join(', '))}</div>
        ${c.ailments.length ? `<div class="small"><b>Ailments:</b> ${esc(c.ailments.join(', '))}</div>` : ''}
        ${demons.map(d => `<div class="small"><b>${esc(d.name)}</b> Lv ${d.level} · HP ${d.hp}/${maxHp(d, data)} · MP ${d.mp}/${maxMp(d, data)}${d.down ? ' · DOWN' : ''}<br><span class="dim">${esc(d.skills.join(', '))}</span></div>`).join('')}
        <div class="small"><b>Bag</b> ${bagLabel(s)}: ${esc(Object.entries(s.bag.items).map(([k, v]) => `${k} ×${itemCount(s, v)}`).join(', ') || 'empty')}</div>
        <div class="small"><b>Demon slots open:</b> ${s.gm ? '∞ (GM mode)' : `${s.slotsOpen}/6`}${Object.keys(s.unlocked || {}).length ? ` · <b>Unlocked:</b> ${esc(Object.keys(s.unlocked).join(', '))}` : ''}</div>
      </div>` : ''}
    </div>`;
  };

  const render = () => {
    mount(html`
      <div class="screen admin">
        <div class="topbar"><h1>GM</h1><button class="btn" data-act="skills">Skills</button><button class="btn" data-act="weapons">Weapons</button><button class="btn" data-act="refresh">Refresh</button><button class="btn ghost" data-act="exit">Exit</button></div>
        ${view.loading ? raw('<div class="note">Loading the mailbox…</div>') : ''}
        <div class="col">${raw(view.players.map(file).join('') || (view.loading ? '' : '<div class="note">No players have synced yet.</div>'))}</div>
        ${view.editor ? raw(editorHtml()) : ''}
        <div class="terminal">
          <div class="term-log" id="term-log">${raw(view.log.map(l => `<div class="${l.cls}">${esc(l.text)}</div>`).join('') || '<div class="dim">Type /help for the commands.</div>')}</div>
          <div class="term-in"><input id="term-input" class="field" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder='/level "Name" 1'><button class="btn primary" data-act="send">Send</button></div>
        </div>
      </div>`, actions, { keepScroll: true });
    const logEl = document.getElementById('term-log'); logEl.scrollTop = logEl.scrollHeight;
    const input = document.getElementById('term-input');
    input.value = view.draft || '';
    input.onkeydown = e => {
      if (e.key === 'Enter') { e.preventDefault(); send(input.value); }
      if (e.key === 'ArrowUp' && view.history.length) { view.hIdx = Math.min(view.history.length - 1, view.hIdx + 1); input.value = view.history[view.history.length - 1 - view.hIdx]; e.preventDefault(); }
      if (e.key === 'ArrowDown') { view.hIdx = Math.max(-1, view.hIdx - 1); input.value = view.hIdx < 0 ? '' : view.history[view.history.length - 1 - view.hIdx]; e.preventDefault(); }
    };
  };

  const editorHtml = () => `<div class="panel col editor">
    <div class="row" style="justify-content:space-between"><b class="mono">Editing ${esc(view.editor.player)} (save v${view.editor.version})</b><button class="btn mini" data-act="closeEditor">✕</button></div>
    <div class="note">Change anything, then send it back. The player's phone replaces its whole save with this copy at the next sync.</div>
    <textarea id="editor-text" class="field" spellcheck="false" rows="16">${esc(JSON.stringify(view.editor.save, null, 2))}</textarea>
    <button class="btn primary" data-act="sendSet">Send with /set</button></div>`;

  const send = async text => {
    text = (text || '').trim();
    if (!text) return;
    view.history.push(text); view.hIdx = -1;
    print(`> ${text}`, 'cmd');
    view.draft = '';
    const p = parseCommand(text, data, { players: view.players.map(x => x.name), saves: view.saves });
    if (!p.ok) { print(p.error, 'err'); view.draft = text; render(); document.getElementById('term-input')?.focus(); return; }
    const { name, player, args } = p.cmd;
    if (name === 'help') { for (const [c, d] of HELP) print(`${c} — ${d}`); render(); return; }
    if (args.both) {
      // The character and one of the demons share this name: ask which one is meant
      const pick = await dialog({
        title: 'Character or demon?',
        body: `<p>${esc(player)}'s character and one of their demons are both called <b>${esc(args.both)}</b>. Who is this for?</p>`,
        buttons: [{ label: 'Cancel', value: null }, { label: 'Demon', value: 'demon' }, { label: 'Character', value: 'character', primary: true }],
      });
      if (!pick) { print('Cancelled.'); view.draft = text; render(); return; }
      if (pick === 'demon') { text = aimAtDemon(text, args.both); print(`> ${text}`, 'cmd'); }
    }
    if (name === 'players') { for (const x of view.players) print(`${x.name} · ${x.save ? `${x.save.character.name} Lv ${x.save.character.level}` : 'no save'} · synced ${ago(x.lastSync)}`); render(); return; }
    if (name === 'get') {
      const pl = view.players.find(x => x.name === player);
      if (!pl?.save) { print(`${player} hasn't uploaded a save yet.`, 'err'); render(); return; }
      view.editor = { player, version: pl.version, save: structuredClone(pl.save) };
      print(`Opened ${player}'s save (v${pl.version}) in the editor.`);
      render(); return;
    }
    if (name === 'fusion') {
      // Rule warnings don't stop it (update brief): the GM decides
      if (args.warn) print(`Warning: ${args.warn}`, 'err');
      try {
        // The givers lose their demons first, so the receiver's slot is free when the new demon arrives
        for (const s of args.sources) await postCommand(adminCode, s.player, `/remove "${s.player}" ${s.demon?.name || s.name}`);
        await postCommand(adminCode, args.to, `/fusiondemon "${args.to}" ${args.demon} ${args.level}${args.inherit.length ? ` | ${args.inherit.join(', ')}` : ''}`);
        print(`Fusion sent: ${args.sources.map(s => `${s.player}'s ${s.demon?.name || s.name}`).join(' + ')} → ${args.demon} (level ${args.level}) for ${args.to}. ${args.inherit.length ? `${args.to} picks from ${args.inherit.length} skill${args.inherit.length === 1 ? '' : 's'} to inherit.` : 'Nothing to inherit.'}`, 'ok');
        document.getElementById('term-input').value = '';
      } catch (e) { print(`Couldn't send: ${e.message}`, 'err'); view.draft = text; }
      render(); return;
    }
    if (name === 'deleteaccount') {
      const pl = view.players.find(x => x.name === player);
      const c = pl?.save?.character;
      const who = c ? `${esc(player)} (${esc(c.name)}, Lv ${c.level})` : esc(player);
      const go = await dialog({
        title: 'Delete account?',
        body: `<p>Delete <b>${who}</b>?</p><p>It disappears from this list now and from the player's phone at its next sync. A copy stays in the Deleted tab of your mailbox sheet.</p>`,
        buttons: [{ label: 'Cancel', value: false }, { label: 'Delete', value: true, primary: true }],
      });
      if (!go) { print('Cancelled.'); render(); return; }
      try {
        await deleteAccount(adminCode, player, c?.id || '');
        print(`Deleted ${player}. Their phone removes it at its next sync.`, 'ok');
        if (view.open === player) view.open = null;
        await load();
      } catch (e) {
        print(/unknown action/i.test(e.message) ? "Couldn't delete: the mailbox script is an older version. Update it first (SETUP-MAILBOX.md, \"Updating the script\")." : `Couldn't delete: ${e.message}`, 'err');
        render();
      }
      return;
    }
    if (args.warn) print(`Note: ${args.warn}`);
    try {
      // A skill made in the skill maker isn't in the rules, so the player's phone gets its definition first
      const made = name === 'skill' ? data.skills.get(args.skill.toLowerCase()) : null;
      const def = made?.custom ? loadGmSkills().find(d => d.name.toLowerCase() === made.name.toLowerCase()) : null;
      if (def) await postCommand(adminCode, player, `/addskill "${player}" ${JSON.stringify(def)}`);
      // The same for a weapon made in the weapon maker, and for a made-up skill that weapon gives
      const weapon = name === 'item' ? loadGmWeapons().find(d => d.name.toLowerCase() === String(args.item).toLowerCase()) : null;
      if (weapon) {
        const own = loadGmSkills().find(d => d.name.toLowerCase() === String(weapon.skill || '').toLowerCase());
        if (own) await postCommand(adminCode, player, `/addskill "${player}" ${JSON.stringify(own)}`);
        await postCommand(adminCode, player, `/addweapon "${player}" ${JSON.stringify(weapon)}`);
      }
      await postCommand(adminCode, player, text);
      print(`Queued for ${player}. It arrives at their next sync.`, 'ok');
      document.getElementById('term-input').value = '';
    } catch (e) { print(`Couldn't send: ${e.message}`, 'err'); view.draft = text; }
    render();
  };

  const actions = {
    exit: () => onExit(),
    refresh: () => load(),
    weapons: () => showWeaponMaker({
      data, players: () => view.players.map(p => p.name),
      onBack: () => render(),
      onGive: text => { render(); send(text); },
    }),
    skills: () => showSkillMaker({
      data, players: () => view.players.map(p => p.name),
      onBack: () => render(),
      onGive: text => { render(); send(text); },
    }),
    open: el => { view.open = view.open === el.dataset.n ? null : el.dataset.n; render(); },
    send: () => send(document.getElementById('term-input').value),
    closeEditor: () => { view.editor = null; render(); },
    sendSet: async () => {
      let edited;
      try { edited = JSON.parse(document.getElementById('editor-text').value); } catch (e) { toast(`That isn't valid JSON: ${e.message}`); return; }
      // Warn when the copy being edited is older than the player's latest upload
      try {
        const { players } = await listPlayers(adminCode);
        const now = players.find(x => x.name === view.editor.player);
        if (now && +now.version > +view.editor.version) {
          const go = await dialog({ title: 'Newer save on the phone', body: `<p>${esc(view.editor.player)} uploaded v${now.version} after you opened v${view.editor.version}. Sending replaces their newer save.</p>`, buttons: [{ label: 'Cancel', value: false }, { label: 'Send anyway', value: true, primary: true }] });
          if (!go) return;
        }
      } catch { /* offline: send anyway */ }
      await send(`/set "${view.editor.player}" ${JSON.stringify(edited)}`);
      view.editor = null; render();
    },
  };
  render();
  load();
}

function safeParse(s) { try { return typeof s === 'string' ? JSON.parse(s) : s; } catch { return null; } }
function ago(iso) {
  if (!iso) return 'never';
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 90) return 'just now';
  if (s < 5400) return `${Math.round(s / 60)} min ago`;
  if (s < 129600) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} days ago`;
}
