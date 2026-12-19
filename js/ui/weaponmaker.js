// Weapon maker (GM screen): the GM makes a weapon, saves it on their phone and gives it to a player like an item
// (/item). The definition travels with it (/addweapon), and the player's save keeps it. Core Rules: Weapons.

import { mount, esc, dialog, toast, colorElements } from './dom.js';
import { addCustomWeapon, CUSTOM_SHAPES, shapeIsSized, WEAPON_BUFFS, WEAPON_DEBUFFS } from '../rules/parse.js';
import { ELEMENTS, AILMENTS, HIDDEN_AILMENTS } from '../rules/constants.js';
import { loadGmWeapons, saveGmWeapons } from '../store.js';

// A weapon reaches like a skill does; "ignores the map" is for support skills only
const SHAPES = CUSTOM_SHAPES.filter(s => !/ignores/.test(s));
const blank = () => ({ name: '', type: 'Slash', gun: false, dCount: '1', dSize: '8', attacks: '1', skill: '', shapeType: 'Melee', shapeSize: '2', shapeRandom: false,
  ailment: '', chance: 'medium', ailmentDice: '', drain: '', buffs: [], debuffs: [] });
// What each buff and debuff does, next to its name
const STAGE = { Tarukaja: 'Attack +1', Rakukaja: 'Defense +1', Sukukaja: 'Acc/Eva +1', Matarukaja: 'Attack +1, all allies', Marakukaja: 'Defense +1, all allies',
  Masukukaja: 'Acc/Eva +1, all allies', Charge: 'next physical attack doubled', Concentrate: 'next magic attack doubled',
  Tarunda: 'Attack −1', Rakunda: 'Defense −1', Sukunda: 'Acc/Eva −1', Debilitate: 'all three −1' };

export function showWeaponMaker({ data, players, onBack, onGive }) {
  let list = loadGmWeapons();
  let form = blank();
  let editing = null; // the saved name being edited, or null for a new one

  /** How the app reads the weapon as typed (on a scratch copy, so nothing is saved yet). */
  const read = () => {
    const scratch = { weapons: new Map(), items: new Map(), skills: data.skills };
    const name = form.name.trim().toLowerCase();
    const taken = (data.items.has(name) && !data.weapons.get(name)?.custom);
    if (taken) return { error: `"${form.name.trim()}" is already in the rules.` };
    return addCustomWeapon(scratch, form);
  };

  const previewHtml = () => {
    const r = read();
    if (r.error) return `<div class="small dim">${esc(r.error)}</div>`;
    return `<div class="small"><b>The app reads it as:</b> ${colorElements(dataLine(r.weapon))}</div>`;
  };

  const dataLine = w => `${w.type}${w.gun ? ' (gun)' : ''} · ${w.shape} · ${w.count}d${w.size} + St${w.hits.fixed === 1 ? '' : ` · ${w.hits.text} attacks`}${w.skill ? ` · gives ${w.skill}` : ''}${w.extra ? ` · ${w.extra}` : ''} · 1 bag space`;

  const pick = (key, options) => `<select class="field small" data-in="field" data-k="${key}">${options.map(([v, l]) => `<option value="${esc(v)}" ${v === form[key] ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  const boxes = (key, names) => `<div class="row" style="gap:4px 12px;flex-wrap:wrap">${names.map(n => `<label class="small"><input type="checkbox" data-in="many" data-k="${key}" value="${n}" ${form[key].includes(n) ? 'checked' : ''}> ${n} <span class="dim">(${STAGE[n]})</span></label>`).join('')}</div>`;

  const txt = (key, label, ph, extra = '') => `<label class="small">${label}<input class="field small" data-in="field" data-k="${key}" value="${esc(form[key])}" placeholder="${esc(ph)}" autocomplete="off" ${extra}></label>`;

  const render = () => {
    const skills = [...data.skills.values()].filter(s => !s.basicAttack).map(s => s.name).sort();
    mount(`<div class="screen admin">
      <div class="topbar"><h1>Weapon maker</h1><button class="btn ghost" data-act="back">Back</button></div>
      <div class="note">Make a weapon, save it here, then give it to a player. It takes 1 bag space. The common and fine weapons from the rules can be given with /item.</div>
      <div class="col">${list.map((d, i) => `<div class="card"><div class="info"><div class="name">${esc(d.name)}</div>
          <div class="lvl">${colorElements(`${d.type}${d.gun ? ' (gun)' : ''} · ${data.weapons.get(d.name.toLowerCase())?.shape || ''} · ${d.dCount}d${d.dSize} + St${d.skill ? ` · ${d.skill}` : ''}`)}</div>
          <div class="row" style="gap:6px;margin-top:6px"><button class="btn mini" data-act="give" data-i="${i}">Give…</button><button class="btn mini" data-act="edit" data-i="${i}">Edit</button><button class="btn mini ghost" data-act="del" data-i="${i}">Delete</button></div></div></div>`).join('')
        || '<div class="note">No weapons saved yet.</div>'}</div>
      <div class="panel col editor">
        <b class="mono">${editing ? `Editing ${esc(editing)}` : 'New weapon'}</b>
        ${txt('name', 'Name', 'Weapon name')}
        <label class="small">Damage type or element ${pick('type', ELEMENTS.map(e => [e, e]))}</label>
        <label class="small"><input type="checkbox" data-in="field" data-k="gun" ${form.gun ? 'checked' : ''}> A gun</label>
        <div class="row" style="gap:6px;align-items:end;flex-wrap:wrap">
          <label class="small" style="flex:1">Reach on the map <select class="field small" data-in="field" data-k="shapeType">${SHAPES.map(s => `<option ${s === form.shapeType ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
          ${shapeIsSized(form.shapeType) ? `<label class="small">Size <input class="field tiny" data-in="field" data-k="shapeSize" value="${esc(form.shapeSize)}" inputmode="numeric"></label>
            <label class="small"><input type="checkbox" data-in="field" data-k="shapeRandom" ${form.shapeRandom ? 'checked' : ''}> random foes inside</label>` : ''}
        </div>
        <div class="row" style="gap:6px;align-items:end">
          <label class="small">Dice <input class="field tiny" data-in="field" data-k="dCount" value="${esc(form.dCount)}" inputmode="numeric"></label>
          <label class="small">Sides <input class="field tiny" data-in="field" data-k="dSize" value="${esc(form.dSize)}" inputmode="numeric"></label>
          <span class="note">+ St</span>
        </div>
        ${txt('attacks', 'Attacks per use', '1, 3, d4, d4 max 3')}
        <datalist id="weapon-skills">${skills.map(n => `<option value="${esc(n)}">`).join('')}</datalist>
        ${txt('skill', 'Skill it gives (optional)', 'Start typing a skill name', 'list="weapon-skills"')}
        <div class="small"><b>On hit</b></div>
        <div class="row" style="gap:6px;align-items:end;flex-wrap:wrap">
          <label class="small" style="flex:1">Ailment ${pick('ailment', [['', '— none —'], ...[...AILMENTS, ...HIDDEN_AILMENTS].map(a => [a, a])])}</label>
          <label class="small">Chance ${pick('chance', [['low', 'low'], ['medium', 'medium'], ['high', 'high']])}</label>
          <label class="small">Damage dice <input class="field tiny" style="width:80px" data-in="field" data-k="ailmentDice" value="${esc(form.ailmentDice)}" placeholder="2d4"></label>
        </div>
        <label class="small">Drain ${pick('drain', [['', '— none —'], ['hp', 'You heal the damage dealt'], ['both', 'Damage drained as HP and MP']])}</label>
        <div class="small"><b>Debuffs on the target</b></div>
        ${boxes('debuffs', WEAPON_DEBUFFS)}
        <div class="small"><b>Buffs with every attack</b></div>
        ${boxes('buffs', WEAPON_BUFFS)}
        <div id="weapon-preview">${previewHtml()}</div>
        <div class="row" style="gap:6px"><button class="btn primary" data-act="save">${editing ? 'Save changes' : 'Save weapon'}</button>${editing ? '<button class="btn ghost" data-act="cancel">Cancel</button>' : ''}</div>
      </div></div>`, actions, { keepScroll: true });
  };

  const actions = {
    back: () => onBack(),
    field: el => {
      const k = el.dataset.k;
      form[k] = el.type === 'checkbox' ? el.checked : el.value;
      // A gun reaches far: swap the plain Melee / Ranged with it, keep a chosen shape
      if (k === 'gun' && (form.shapeType === 'Melee' || form.shapeType === 'Ranged')) form.shapeType = form.gun ? 'Ranged' : 'Melee';
      if (k === 'gun' || k === 'shapeType') { render(); return; }
      document.getElementById('weapon-preview').innerHTML = previewHtml();
    },
    many: el => {
      const k = el.dataset.k;
      form[k] = el.checked ? [...form[k], el.value] : form[k].filter(x => x !== el.value);
      document.getElementById('weapon-preview').innerHTML = previewHtml();
    },
    save: () => {
      form.name = form.name.trim();
      const r = read();
      if (r.error) { toast(r.error); return; }
      const clash = list.findIndex(d => d.name.toLowerCase() === form.name.toLowerCase());
      const oldIdx = editing ? list.findIndex(d => d.name === editing) : -1;
      if (clash >= 0 && clash !== oldIdx) { toast('You already saved a weapon with that name.'); return; }
      const def = { ...form, buffs: [...form.buffs], debuffs: [...form.debuffs] };
      if (oldIdx >= 0 && editing.toLowerCase() !== form.name.toLowerCase()) { data.weapons.delete(editing.toLowerCase()); data.items.delete(editing.toLowerCase()); }
      const made = addCustomWeapon(data, def); // register it for this phone, so /item accepts it
      if (made.error) { toast(made.error); return; }
      if (oldIdx >= 0) list[oldIdx] = def; else list.push(def);
      saveGmWeapons(list);
      toast(`${form.name} saved.`);
      form = blank(); editing = null; render();
    },
    cancel: () => { form = blank(); editing = null; render(); },
    edit: el => { const d = list[+el.dataset.i]; form = { ...blank(), ...d, buffs: [...(d.buffs || [])], debuffs: [...(d.debuffs || [])] }; editing = d.name; render(); window.scrollTo(0, document.body.scrollHeight); },
    del: async el => {
      const d = list[+el.dataset.i];
      const go = await dialog({ title: 'Delete weapon?', body: `<p>Delete <b>${esc(d.name)}</b> from your list? Players who already have it keep it.</p>`, buttons: [{ label: 'Cancel', value: false }, { label: 'Delete', value: true, primary: true }] });
      if (!go) return;
      list.splice(+el.dataset.i, 1); data.weapons.delete(d.name.toLowerCase()); data.items.delete(d.name.toLowerCase()); saveGmWeapons(list); render();
    },
    give: async el => {
      const d = list[+el.dataset.i];
      const pick = await dialog({
        title: `Give ${d.name}`,
        body: `<p class="small">Which player? It goes into their bag, if there is room.</p>
          <input id="give-player" class="field" list="give-players" placeholder="Player account" autocomplete="off"><datalist id="give-players">${players().map(p => `<option value="${esc(p)}">`).join('')}</datalist>`,
        buttons: [{ label: 'Cancel', value: false }, { label: 'Give', value: true, primary: true }],
      });
      if (!pick) return;
      const player = (dialog.values['give-player'] || '').trim();
      if (!player) { toast('Name the player.'); return; }
      onGive(`/item "${player}" ${d.name}`);
    },
  };
  render();
}
