// Skill maker (GM screen): the GM writes a unique skill in a short form, sees how the app reads it, saves it on their
// phone and gives it to a character or demon. The skill is written as a row of the matching Skills-tab table and read
// the normal way (addCustomSkill), so it behaves like the skills from the rules. A copy travels to the player inside
// the command that offers it (/addskill, then /skill), and the player's save keeps it.

import { mount, esc, dialog, toast } from './dom.js';
import { addCustomSkill, CUSTOM_KINDS } from '../rules/parse.js';
import { summarize } from '../summary.js';
import { loadGmSkills, saveGmSkills } from '../store.js';

const TARGETS = ['1 foe', 'All foes', 'A random foe per hit', '1 ally', 'All allies', 'Self', 'Lowest HP on the field'];
const blank = () => ({ name: '', forWho: '', kind: 'physical', type: 'Slash', target: '1 foe', dice: '', hits: '1', mp: '', extra: '', effect: '' });

export function showSkillMaker({ data, players, onBack, onGive }) {
  let list = loadGmSkills();
  let form = blank();
  let editing = null; // the saved name being edited, or null for a new one

  const kindWord = d => `${CUSTOM_KINDS[d.kind]?.label || d.kind} · ${d.type}`;
  const isAttack = () => form.kind !== 'other';

  /** How the app reads the skill as typed: {skill, error, warn[]} (made on a scratch copy, so nothing is saved yet). */
  const read = () => {
    const made = addCustomSkill({ skills: new Map() }, form);
    if (made.error) return { error: made.error, warn: [] };
    const s = made.skill, warn = [];
    if (isAttack() && !s.damage) warn.push('The damage isn\'t understood. Write it like 2d8 + St, or 1d4 per hit + Ma.');
    if (form.kind === 'physical' && s.damage && s.damage.stat === 'Ma') warn.push('A physical skill normally adds St.');
    if (form.kind === 'magic' && s.damage && s.damage.stat === 'St') warn.push('A magic skill normally adds Ma.');
    if (!/^\d+$/.test(String(form.mp).trim())) warn.push('No MP cost given: it will cost 0.');
    const k = form.name.trim().toLowerCase();
    if (data.skills.get(k) && !data.skills.get(k).custom) warn.push('A skill with this name already exists in the rules. Pick another name.');
    return { skill: s, warn };
  };

  const previewHtml = () => {
    const r = read();
    if (r.error) return `<div class="dim">${esc(r.error)}</div>`;
    return `<div class="small"><b>The app reads it as:</b> ${esc(summarize(r.skill, data))}</div>
      <div class="small dim">${esc(r.skill.target)} · ${esc(String(r.skill.mp ?? 0))} MP · unique${form.forWho.trim() ? ` to ${esc(form.forWho.trim())}` : ''}</div>
      ${r.warn.map(w => `<div class="small" style="color:#ff9cb2">${esc(w)}</div>`).join('')}`;
  };

  const sel = (key, opts, cur) => `<select class="field small" data-in="field" data-k="${key}">${opts.map(o => { const [v, l] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(l)}</option>`; }).join('')}</select>`;
  const txt = (key, label, ph, extra = '') => `<label class="small">${label}<input class="field small" data-in="field" data-k="${key}" value="${esc(form[key])}" placeholder="${esc(ph)}" autocomplete="off" ${extra}></label>`;

  const render = () => {
    const k = CUSTOM_KINDS[form.kind];
    mount(`<div class="screen admin">
      <div class="topbar"><h1>Skill maker</h1><button class="btn ghost" data-act="back">Back</button></div>
      <div class="note">Make a unique skill, save it here, then give it to a character or demon. It works like the skills in the rules.</div>
      <div class="col">${list.map((d, i) => `<div class="card"><div class="info"><div class="name">${esc(d.name)}</div>
          <div class="lvl">${esc(kindWord(d))}${d.forWho ? ` · ${esc(d.forWho)}` : ''}</div>
          <div class="row" style="gap:6px;margin-top:6px"><button class="btn mini" data-act="give" data-i="${i}">Give…</button><button class="btn mini" data-act="edit" data-i="${i}">Edit</button><button class="btn mini ghost" data-act="del" data-i="${i}">Delete</button></div></div></div>`).join('')
        || '<div class="note">No skills saved yet.</div>'}</div>
      <div class="panel col editor">
        <b class="mono">${editing ? `Editing ${esc(editing)}` : 'New skill'}</b>
        ${txt('name', 'Name', 'Skill name')}
        ${txt('forWho', 'Belongs to (optional)', 'A demon or character, just a label')}
        <label class="small">Kind ${sel('kind', Object.entries(CUSTOM_KINDS).map(([key, v]) => [key, v.label]), form.kind)}</label>
        <label class="small">${form.kind === 'physical' ? 'Damage type' : form.kind === 'magic' ? 'Element' : 'Type'} ${sel('type', k.types, form.type)}</label>
        ${txt('target', 'Reaches', '1 foe', 'list="skill-targets"')}<datalist id="skill-targets">${TARGETS.map(t => `<option value="${esc(t)}">`).join('')}</datalist>
        ${isAttack()
          ? `${txt('dice', 'Damage', form.kind === 'physical' ? '6d8 + St' : '4d8 + Ma')}
             ${txt('hits', 'Hits', '1, or d4, or d4 + 1')}
             ${txt('extra', 'Extra (optional)', '+2 crit range, Instakill medium chance, Pierce…')}`
          : `<label class="small">Effect<textarea class="field small" rows="3" data-in="field" data-k="effect" placeholder="${form.type === 'Almighty' ? '4d6 + Ma, also casts Sukunda on all foes' : form.type === 'Recovery' ? 'Heal 4d8 + Ma and cure all ailments' : 'Attack +1 stage'}">${esc(form.effect)}</textarea></label>`}
        ${txt('mp', 'MP cost', '12', 'inputmode="numeric"')}
        <div id="maker-preview" class="col" style="gap:4px">${previewHtml()}</div>
        <div class="row" style="gap:6px"><button class="btn primary" data-act="save">${editing ? 'Save changes' : 'Save skill'}</button>${editing ? '<button class="btn ghost" data-act="cancel">Cancel</button>' : ''}</div>
      </div></div>`, actions, { keepScroll: true });
  };

  const actions = {
    back: () => onBack(),
    field: el => {
      const key = el.dataset.k;
      form[key] = el.value;
      if (key === 'kind') { form.type = CUSTOM_KINDS[form.kind].types[0]; if (form.kind !== 'other') form.target = form.target || '1 foe'; render(); return; }
      if (key === 'type') { render(); return; }
      document.getElementById('maker-preview').innerHTML = previewHtml();
    },
    save: () => {
      form.name = form.name.trim();
      const r = read();
      if (r.error) { toast(r.error); return; }
      if (r.warn.some(w => /already exists in the rules/.test(w))) { toast('That name is taken by a skill in the rules.'); return; }
      const clash = list.findIndex(d => d.name.toLowerCase() === form.name.toLowerCase());
      const oldIdx = editing ? list.findIndex(d => d.name === editing) : -1;
      if (clash >= 0 && clash !== oldIdx) { toast('You already saved a skill with that name.'); return; }
      const made = addCustomSkill(data, form); // register it for this phone (the GM's /skill check needs it)
      if (made.error) { toast(made.error); return; }
      if (oldIdx >= 0) { if (editing.toLowerCase() !== form.name.toLowerCase()) data.skills.delete(editing.toLowerCase()); list[oldIdx] = { ...form }; }
      else list.push({ ...form });
      saveGmSkills(list);
      toast(`${form.name} saved.`);
      form = blank(); editing = null; render();
    },
    cancel: () => { form = blank(); editing = null; render(); },
    edit: el => { const d = list[+el.dataset.i]; form = { ...blank(), ...d }; editing = d.name; render(); window.scrollTo(0, document.body.scrollHeight); },
    del: async el => {
      const d = list[+el.dataset.i];
      const go = await dialog({ title: 'Delete skill?', body: `<p>Delete <b>${esc(d.name)}</b> from your list? Players who already have it keep it.</p>`, buttons: [{ label: 'Cancel', value: false }, { label: 'Delete', value: true, primary: true }] });
      if (!go) return;
      list.splice(+el.dataset.i, 1); data.skills.delete(d.name.toLowerCase()); saveGmSkills(list); render();
    },
    give: async el => {
      const d = list[+el.dataset.i];
      const pick = await dialog({
        title: `Give ${d.name}`,
        body: `<p class="small">Which player? Leave "Who" empty for their character, or type a demon's name.</p>
          <input id="give-player" class="field" list="give-players" placeholder="Player account" autocomplete="off"><datalist id="give-players">${players().map(p => `<option value="${esc(p)}">`).join('')}</datalist>
          <input id="give-who" class="field" style="margin-top:6px" placeholder="Who (optional): a demon's name" autocomplete="off">`,
        buttons: [{ label: 'Cancel', value: false }, { label: 'Give', value: true, primary: true }],
      });
      if (!pick) return;
      const player = (dialog.values['give-player'] || '').trim(), who = (dialog.values['give-who'] || '').trim();
      if (!player) { toast('Name the player.'); return; }
      onGive(`/skill "${player}" ${who ? `${who} ` : ''}${d.name}`);
    },
  };
  render();
}
