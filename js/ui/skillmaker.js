// Skill maker (GM screen): the GM writes a unique skill in a short form, sees how the app reads it, saves it on their
// phone and gives it to a character or demon. The skill is written as a row of the matching Skills-tab table and read
// the normal way (addCustomSkill), so it behaves like the skills from the rules. A copy travels to the player inside
// the command that offers it (/addskill, then /skill), and the player's save keeps it.
//
// Extras are picked from the effects the engine already understands (engine/effects.js: skillExtras). Their wording
// is written for the GM automatically and can be edited; the engine reads the final text, so edited wording is what counts.

import { mount, esc, dialog, toast } from './dom.js';
import { addCustomSkill, CUSTOM_KINDS, CUSTOM_SHAPES, shapeIsSized, customShapeText } from '../rules/parse.js';
import { STATS, PHYS, AILMENTS, HIDDEN_AILMENTS, ELEMENTAL_AILMENTS } from '../rules/constants.js';
import { summarize } from '../summary.js';
import { skillExtras } from '../engine/effects.js';
import { reachOf } from '../engine/reach.js';
import { loadGmSkills, saveGmSkills } from '../store.js';

const TARGETS = ['1 foe', 'All foes', 'A random foe per hit', '1 ally', 'All allies', 'Self', 'Lowest HP on the field'];
const ALL_AILMENTS = [...AILMENTS, ...HIDDEN_AILMENTS];
const CHANCES = ['low', 'medium', 'high'];

// Extras without odds. f = the little inputs each one needs; text = the wording the engine reads.
const EXTRAS = {
  crit: { label: 'Crit range up', f: ['n'], def: { n: '2' }, text: s => `+${s.n || 1} crit range` },
  tohit: { label: 'Harder to hit with', f: ['n'], def: { n: '5' }, text: s => `−${s.n || 1} to hit` },
  crit3: { label: 'Crits roll the dice three times', f: [], text: () => 'Crits roll the dice three times' },
  always: { label: 'Always crits', f: [], text: () => 'Always crits' },
  cancrit: { label: 'Can crit', f: [], text: () => 'Can crit' },
  pierce: { label: 'Pierce (ignores Resist, Null and Drain)', f: [], text: () => 'Pierce' },
  twice: { label: 'Dice rolled twice if the target has…', f: ['ailment'], def: { ailment: 'Sleep' }, text: s => `Dice rolled twice if the target is ${s.ailment}` },
  lowhp: { label: 'Fewer dice while you are below half HP', f: ['dice'], def: { count: '2', size: '8' }, text: s => `Only ${s.count || 1}d${s.size || 8} while you're below half HP` },
  casts: { label: 'Also casts another skill', f: ['skill', 'who'], def: { skill: 'Rakunda', who: 'the target' }, text: s => `Also casts ${s.skill || 'Rakunda'} on ${s.who === 'all foes' ? 'all foes' : 'the target'}` },
  after: { label: 'Afterwards you get Charge or Concentrate', f: ['buff'], def: { buff: 'Charge' }, text: s => `Afterwards you get ${s.buff}` },
  strip: { label: "Removes the targets' buffs", f: [], text: () => "Removes the targets' buffs" },
  drainhp: { label: 'You heal the damage dealt', f: [], text: () => 'You heal that much HP' },
  drainboth: { label: 'Damage drained as both HP and MP', f: [], text: () => 'Drained as both HP and MP' },
  mpdrain: { label: 'Target loses MP and you regain it', f: ['dice', 'stat'], def: { count: '1', size: '6', stat: 'Ma' }, text: s => `The target loses ${s.count || 1}d${s.size || 6} + ${s.stat || 'Ma'} MP and you regain that much` },
  nodmg: { label: 'Deals no HP damage', f: [], text: () => 'Deals no HP damage' },
  reads: { label: 'Reveals the target’s affinities', f: ['reads'], def: { reads: 'weaknesses' }, text: s => `Reveals the target's ${s.reads === 'whole affinity chart' ? 'whole affinity chart' : 'weaknesses'}` },
  nat20: { label: 'Natural 20 kills outright', f: [], text: () => 'Separate d20: on a natural 20 the target dies outright' },
};
// Extras with odds: the chance word is low, medium or high
const ODDS = {
  instakill: { label: 'Instakill', f: ['chance'], def: { chance: 'medium' }, text: s => `Instakill, ${s.chance} chance` },
  randomail: { label: 'Random ailment from a list', f: ['chance', 'list'], def: { chance: 'medium', list: ['Poison', 'Sleep', 'Confusion', 'Charm', 'Seal', 'Mirage'] },
    text: s => {
      const l = ALL_AILMENTS.filter(a => (s.list || []).includes(a));
      if (l.length < 2) return l.length ? `Secondary ${l[0]}, ${s.chance} chance` : '';
      return `Secondary ailment, ${s.chance} chance. Roll d${l.length} for which: ${l.map((a, i) => `${i + 1} ${a}`).join(' · ')}`;
    } },
  secondary: { label: 'Ailment on the target', f: ['ailment', 'chance', 'adice'], def: { ailment: 'Confusion', chance: 'medium', adice: '' },
    text: s => {
      const dice = /^\d+d\d+$/i.test((s.adice || '').trim()) ? ` (${s.adice.trim()})` : '';
      // Burning, Shock and Frozen are written without "Secondary", as the rules do
      return ELEMENTAL_AILMENTS[s.ailment] ? `${s.ailment}${dice}, ${s.chance} chance` : `Secondary ${s.ailment}${dice}, ${s.chance} chance`;
    } },
};

const blankSlot = () => ({ k: '' });
const blank = () => ({
  name: '', forWho: '', kind: 'attack', type: 'Slash', stat: 'St', rolls: 'physical', target: '1 foe',
  shapeType: 'Melee', shapeSize: '2', shapeRandom: false, shapeTouched: false,
  dCount: '2', dSize: '8', perHit: false, dice: '', hits: '1', mp: '',
  extras: [blankSlot(), blankSlot(), blankSlot()], chances: [blankSlot(), blankSlot()], extra: '', extraManual: false, effect: '',
});

/** Where the shape starts for a new skill, until the GM picks one. */
function defaultShape(f) {
  const t = f.target;
  if (f.kind === 'other') return /ally|self/i.test(t) || f.type !== 'Ailment' ? { shapeType: 'Support, ignores the map' } : { shapeType: 'Ranged' };
  if (/all foes/i.test(t)) return { shapeType: 'All foes' };
  if (/random/i.test(t)) return { shapeType: PHYS.includes(f.type) && f.rolls === 'physical' ? 'Radius' : 'Circle', shapeSize: '2', shapeRandom: true };
  return { shapeType: PHYS.includes(f.type) && f.rolls === 'physical' ? 'Melee' : 'Ranged' };
}

const buildDice = f => `${parseInt(f.dCount, 10) || 1}d${parseInt(f.dSize, 10) || 8}${f.perHit ? ' per hit' : ''} + ${f.stat}`;
const composeExtra = f => [...f.extras.filter(s => EXTRAS[s.k]).map(s => EXTRAS[s.k].text(s)), ...f.chances.filter(s => ODDS[s.k]).map(s => ODDS[s.k].text(s))].join(', ');
/** The saved shape of the form: the derived texts are filled in. */
const defOf = f => ({ ...f, dice: f.kind === 'attack' ? buildDice(f) : '', shape: customShapeText(f) });

export function showSkillMaker({ data, players, onBack, onGive }) {
  let list = loadGmSkills();
  let form = blank();
  let editing = null; // the saved name being edited, or null for a new one
  const isAttack = () => form.kind === 'attack';
  const kindWord = d => (d.kind === 'other' ? d.type : `${d.type} attack`);

  /** How the app reads the skill as typed: {skill, error, warn[], scratch} (made on a scratch copy, so nothing is saved yet). */
  const read = () => {
    const scratch = { skills: new Map(), shapes: new Map() };
    const made = addCustomSkill(scratch, defOf(form));
    if (made.error) return { error: made.error, warn: [] };
    const s = made.skill, warn = [];
    if (isAttack() && !s.damage) warn.push("The damage isn't understood. Check the dice.");
    if (isAttack() && s.hits?.unclear) warn.push(`The hits aren't understood: "${form.hits}". Write 3, d4, 2d6, d4 + 1, or d4, max 3.`);
    if (!/^\d+$/.test(String(form.mp).trim())) warn.push('No MP cost given: it will cost 0.');
    const k = form.name.trim().toLowerCase();
    if (data.skills.get(k) && !data.skills.get(k).custom) warn.push('A skill with this name already exists in the rules. Pick another name.');
    if (isAttack() && form.chances.filter(c => (c.k === 'secondary' && !ELEMENTAL_AILMENTS[c.ailment]) || (c.k === 'randomail' && c.list?.length)).length > 1) warn.push('Only one secondary ailment is applied automatically. Handle the other at the table.');
    if (isAttack() && form.extra.trim() && !recognised(s).length) warn.push("The app doesn't apply this extra text by itself. You'd handle it at the table.");
    return { skill: s, warn, scratch };
  };

  /** What the engine will apply by itself from the extras. */
  const recognised = s => {
    const x = skillExtras(s), out = [];
    out.push(...x.mods.map(m => m.label));
    const names = { pierce: 'Pierce', stStrike: 'Rolls like a physical hit', drainHp: 'Heals you', drainMp: 'Drains MP', noDamage: 'No HP damage', deathRoll: 'Death roll', implant: 'Weakness implant' };
    for (const [k, v] of Object.entries(x.flags)) { if (!v) continue; out.push(k === 'instakill' ? `Instakill (${v} chance)` : k === 'reads' ? `Reveals ${v === 'chart' ? 'the whole chart' : 'weaknesses'}` : names[k] || k); }
    out.push(...x.secondary.map(c => `${c.ailment || 'Random ailment'} on the target`));
    out.push(...x.notes);
    return out;
  };

  const previewHtml = () => {
    const r = read();
    if (r.error) return `<div class="dim">${esc(r.error)}</div>`;
    const reach = reachOf(r.skill, r.scratch) || '';
    const got = isAttack() ? recognised(r.skill) : [];
    return `<div class="small"><b>The app reads it as:</b> ${esc(summarize(r.skill, r.scratch))}</div>
      <div class="small dim">${esc(r.skill.target)}${reach ? ` · ${esc(reach)}` : ''} · ${esc(String(r.skill.mp ?? 0))} MP · unique${form.forWho.trim() ? ` to ${esc(form.forWho.trim())}` : ''}</div>
      ${got.length ? `<div class="small dim">Applied automatically: ${esc(got.join('; '))}</div>` : ''}
      ${r.warn.map(w => `<div class="small" style="color:#ff9cb2">${esc(w)}</div>`).join('')}`;
  };

  const sel = (attrs, opts, cur) => `<select class="field small" ${attrs}>${opts.map(o => { const [v, l] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(l)}</option>`; }).join('')}</select>`;
  const fsel = (key, opts, cur) => sel(`data-in="field" data-k="${key}"`, opts, cur);
  const txt = (key, label, ph, extra = '') => `<label class="small">${label}<input class="field small" data-in="field" data-k="${key}" value="${esc(form[key])}" placeholder="${esc(ph)}" autocomplete="off" ${extra}></label>`;

  // One extras slot: a pick list plus the little inputs that pick needs
  const slotHtml = (g, i) => {
    const s = form[g][i], cat = g === 'extras' ? EXTRAS : ODDS, c = cat[s.k];
    const at = p => `data-in="slot" data-g="${g}" data-i="${i}" data-p="${p}"`;
    const input = (p, w, ph) => `<input class="field tiny" style="width:${w}px" ${at(p)} value="${esc(s[p] ?? '')}" placeholder="${ph}" autocomplete="off">`;
    const fields = (c?.f || []).map(f => ({
      n: input('n', 56, 'N'),
      ailment: sel(at('ailment'), ALL_AILMENTS, s.ailment),
      chance: sel(at('chance'), CHANCES.map(x => [x, `${x} chance`]), s.chance),
      adice: input('adice', 70, 'dice, e.g. 2d4'),
      skill: `<input class="field tiny" style="width:110px" list="maker-skills" ${at('skill')} value="${esc(s.skill ?? '')}" autocomplete="off">`,
      who: sel(at('who'), [['the target', 'on the target'], ['all foes', 'on all foes']], s.who),
      buff: sel(at('buff'), ['Charge', 'Concentrate'], s.buff),
      dice: `${input('count', 46, 'N')} d ${input('size', 46, 'size')}`,
      stat: sel(at('stat'), STATS, s.stat),
      list: `<div class="row" style="gap:4px 10px;flex-wrap:wrap">${ALL_AILMENTS.map(a => `<label class="small"><input type="checkbox" ${at('list')} value="${a}" ${(s.list || []).includes(a) ? 'checked' : ''}> ${a}</label>`).join('')}</div>`,
      reads: sel(at('reads'), ['weaknesses', 'whole affinity chart'], s.reads),
    }[f])).join(' ');
    return `<div class="row" style="gap:6px;flex-wrap:wrap;align-items:center">${sel(at('k'), [['', '— none —'], ...Object.entries(cat).map(([k, v]) => [k, v.label])], s.k)} ${fields}</div>`;
  };

  const render = () => {
    const k = CUSTOM_KINDS[form.kind];
    const sized = shapeIsSized(form.shapeType);
    const supportNames = [...data.skills.values()].filter(s => s.kind === 'support' && !s.unique).map(s => s.name).sort();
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
        <label class="small">Kind ${fsel('kind', Object.entries(CUSTOM_KINDS).map(([key, v]) => [key, v.label]), form.kind)}</label>
        <label class="small">${isAttack() ? 'Element or damage type' : 'Type'} ${fsel('type', k.types, form.type)}</label>
        <label class="small">Targets ${fsel('target', TARGETS, form.target)}</label>
        <div class="row" style="gap:6px;align-items:end;flex-wrap:wrap">
          <label class="small" style="flex:1">Reach on the map ${fsel('shapeType', CUSTOM_SHAPES, form.shapeType)}</label>
          ${sized ? `<label class="small">Size <input class="field tiny" data-in="field" data-k="shapeSize" value="${esc(form.shapeSize)}" inputmode="numeric"></label>
            <label class="small"><input type="checkbox" data-in="field" data-k="shapeRandom" ${form.shapeRandom ? 'checked' : ''}> random foes inside</label>` : ''}
        </div>
        ${isAttack() ? `
          <div class="row" style="gap:6px;align-items:end;flex-wrap:wrap">
            <label class="small">Dice <input class="field tiny" data-in="field" data-k="dCount" value="${esc(form.dCount)}" inputmode="numeric"></label>
            <label class="small">Sides <input class="field tiny" data-in="field" data-k="dSize" value="${esc(form.dSize)}" inputmode="numeric"></label>
            <label class="small">Adds ${fsel('stat', STATS, form.stat)}</label>
            <label class="small">Rolls like ${fsel('rolls', [['physical', 'Physical (can crit)'], ['magic', 'Magic']], form.rolls)}</label>
            <label class="small"><input type="checkbox" data-in="field" data-k="perHit" ${form.perHit ? 'checked' : ''}> per hit</label>
          </div>
          <div id="dmg-line" class="small dim">${dmgLine()}</div>
          ${txt('hits', 'Hits', '1, 3, d4, 2d6, d4 + 1, d4 max 3')}
          <div class="small"><b>Extras</b></div>
          <datalist id="maker-skills">${supportNames.map(n => `<option value="${esc(n)}">`).join('')}</datalist>
          ${form.extras.map((_, i) => slotHtml('extras', i)).join('')}
          <button class="btn mini" data-act="addExtra">+ Add extra</button>
          <div class="small"><b>Extras with odds</b></div>
          ${form.chances.map((_, i) => slotHtml('chances', i)).join('')}
          <button class="btn mini" data-act="addChance">+ Add one with odds</button>
          <label class="small">Description of the extras (you can change it)<textarea id="extra-text" class="field small" rows="2" data-in="extraText" placeholder="Written for you from the picks above">${esc(form.extra)}</textarea></label>
          <div id="extra-note" class="small dim">${extraNote()}</div>`
        : `<label class="small">Effect<textarea class="field small" rows="3" data-in="field" data-k="effect" placeholder="${form.type === 'Recovery' ? 'Heal 4d8 + Ma and cure all ailments' : form.type === 'Ailment' ? 'Tries Sleep and Mirage on every foe, rolled separately' : 'Attack +1 stage'}">${esc(form.effect)}</textarea></label>`}
        ${txt('mp', 'MP cost', '12', 'inputmode="numeric"')}
        <div id="maker-preview" class="col" style="gap:4px">${previewHtml()}</div>
        <div class="row" style="gap:6px"><button class="btn primary" data-act="save">${editing ? 'Save changes' : 'Save skill'}</button>${editing ? '<button class="btn ghost" data-act="cancel">Cancel</button>' : ''}</div>
      </div></div>`, actions, { keepScroll: true });
  };

  const dmgLine = () => `Damage: ${esc(buildDice(form))}${form.rolls === 'physical' && !PHYS.includes(form.type) ? ' (an element rolled like a physical hit, like the strikes)' : form.rolls === 'magic' && PHYS.includes(form.type) ? ' (a physical type cast as magic)' : ''}`;
  const extraNote = () => form.extraManual
    ? 'Edited by hand, so the picks no longer rewrite it. <button class="btn mini" data-act="rebuild">Write it from the picks again</button>'
    : 'Written from the picks. Type in it to take over; the app reads whatever it says here.';

  /** Something small changed: refresh the written description (unless edited by hand) and the preview, without losing focus. */
  const refresh = () => {
    if (isAttack() && !form.extraManual) { form.extra = composeExtra(form); const t = document.getElementById('extra-text'); if (t) t.value = form.extra; }
    document.getElementById('maker-preview').innerHTML = previewHtml();
    const dl = document.getElementById('dmg-line'); if (dl) dl.innerHTML = dmgLine();
    const n = document.getElementById('extra-note'); if (n) n.innerHTML = extraNote();
  };

  const actions = {
    back: () => onBack(),
    field: el => {
      const key = el.dataset.k;
      form[key] = el.type === 'checkbox' ? el.checked : el.value;
      if (key === 'kind') {
        form.type = CUSTOM_KINDS[form.kind].types[0];
        if (form.kind === 'attack') { form.type = 'Slash'; form.stat = 'St'; form.rolls = 'physical'; }
      }
      if (key === 'type' && isAttack()) { form.stat = PHYS.includes(form.type) ? 'St' : 'Ma'; form.rolls = PHYS.includes(form.type) ? 'physical' : 'magic'; }
      if (key === 'shapeType') form.shapeTouched = true;
      if (['kind', 'type', 'target', 'rolls'].includes(key) && !form.shapeTouched) Object.assign(form, defaultShape(form));
      if (['kind', 'type', 'target', 'shapeType', 'stat', 'rolls'].includes(key)) { render(); return; }
      refresh();
    },
    slot: el => {
      const s = form[el.dataset.g][+el.dataset.i], p = el.dataset.p;
      if (p === 'list') s.list = el.checked ? [...(s.list || []), el.value] : (s.list || []).filter(a => a !== el.value);
      else s[p] = el.value;
      if (p === 'k') {
        const cat = el.dataset.g === 'extras' ? EXTRAS : ODDS;
        for (const key of Object.keys(s)) if (key !== 'k') delete s[key];
        Object.assign(s, cat[s.k]?.def || {});
        if (!form.extraManual) form.extra = composeExtra(form);
        render(); return;
      }
      refresh();
    },
    extraText: el => { form.extra = el.value; form.extraManual = true; document.getElementById('maker-preview').innerHTML = previewHtml(); document.getElementById('extra-note').innerHTML = extraNote(); },
    rebuild: () => { form.extraManual = false; form.extra = composeExtra(form); render(); },
    addExtra: () => { form.extras.push(blankSlot()); render(); },
    addChance: () => { form.chances.push(blankSlot()); render(); },
    save: () => {
      form.name = form.name.trim();
      const r = read();
      if (r.error) { toast(r.error); return; }
      if (r.warn.some(w => /already exists in the rules/.test(w))) { toast('That name is taken by a skill in the rules.'); return; }
      const clash = list.findIndex(d => d.name.toLowerCase() === form.name.toLowerCase());
      const oldIdx = editing ? list.findIndex(d => d.name === editing) : -1;
      if (clash >= 0 && clash !== oldIdx) { toast('You already saved a skill with that name.'); return; }
      const def = defOf(form);
      const made = addCustomSkill(data, def); // register it for this phone (the GM's /skill check needs it)
      if (made.error) { toast(made.error); return; }
      if (oldIdx >= 0) {
        if (editing.toLowerCase() !== form.name.toLowerCase()) { data.skills.delete(editing.toLowerCase()); data.shapes?.delete(editing.toLowerCase()); }
        list[oldIdx] = def;
      } else list.push(def);
      saveGmSkills(list);
      toast(`${form.name} saved.`);
      form = blank(); editing = null; render();
    },
    cancel: () => { form = blank(); editing = null; render(); },
    edit: el => {
      const d = list[+el.dataset.i];
      form = { ...blank(), ...d, shapeTouched: true };
      // Skills saved before the maker had these: fill the gaps
      if (d.kind === 'physical' || d.kind === 'magic') { form.kind = 'attack'; form.stat = d.kind === 'physical' ? 'St' : 'Ma'; }
      if (!d.rolls) form.rolls = form.stat === 'St' ? 'physical' : 'magic'; // saved before "Rolls like" existed
      const m = /^(\d+)d(\d+)( per hit)?/.exec(d.dice || '');
      if (m) { form.dCount = m[1]; form.dSize = m[2]; form.perHit = !!m[3]; }
      form.extras = (d.extras?.length ? d.extras : form.extras).map(x => ({ ...x }));
      form.chances = (d.chances?.length ? d.chances : form.chances).map(x => ({ ...x }));
      if (!d.extras && d.extra) form.extraManual = true; // older text with no picks behind it
      editing = d.name; render(); window.scrollTo(0, document.body.scrollHeight);
    },
    del: async el => {
      const d = list[+el.dataset.i];
      const go = await dialog({ title: 'Delete skill?', body: `<p>Delete <b>${esc(d.name)}</b> from your list? Players who already have it keep it.</p>`, buttons: [{ label: 'Cancel', value: false }, { label: 'Delete', value: true, primary: true }] });
      if (!go) return;
      list.splice(+el.dataset.i, 1); data.skills.delete(d.name.toLowerCase()); data.shapes?.delete(d.name.toLowerCase()); saveGmSkills(list); render();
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
