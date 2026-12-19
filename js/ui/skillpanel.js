// Skill panel: what to roll and against what, switches for things the app can't know, the target's
// Defense stages, a Use button that takes the MP and rolls everything, and the breakdown of the result.

import { reachOf } from '../engine/reach.js';
import { ownEffect, summarize } from '../summary.js';

/** The skill's rules text as written on the Skills tab, folded away: the summary and the steps say it in plain words. */
function rulesText_(skill) {
  const parts = [];
  if (skill.damageText || skill.damage) parts.push(`<div class="mono">${colorElements(skill.damageText || skill.damage.text)}${skill.hits && skill.hits.text !== '1' ? ` · ${esc(skill.hits.text)} hits` : ''}</div>`);
  if (skill.extra) parts.push(`<div>${colorElements(skill.extra)}</div>`);
  if (skill.effect && !skill.damage) parts.push(`<div>${colorElements(ownEffect(skill))}</div>`);
  return parts.length ? `<details class="rules-text"><summary class="note">Rules text</summary><div class="small">${parts.join('')}</div></details>` : '';
}
import { html, raw, esc, toast, colorElements, skillName as nameWithIcon } from './dom.js';
import { resolveSkill, withWeapon } from '../engine/resolve.js';
import { rollDie } from '../engine/dice.js';
import { innateEffects, passiveEffects, skillExtras } from '../engine/effects.js';
import { getInnate } from '../rules/parse.js';
import { maxHp, passivesOf, innateOf, allCombatants, attackWeapon } from '../model.js';
import { supportEffect, applySupport, changeHp, changeMp } from '../apply.js';

const cap = t => (t ? t.charAt(0).toUpperCase() + t.slice(1) : '');
// Support skills reach anyone on the field, so their target ("All foes", "1 ally") says more
function reachLine(skill, data, c) {
  const r = reachOf(skill, data, c);
  return r === 'Anyone on the field' && skill.target ? `${skill.target} (anyone on the field)` : r;
}

const AFFS = ['Weak', 'Neutral', 'Resist', 'Null', 'Repel', 'Drain'];
const TARGET_AILMENTS = ['Burning', 'Shock', 'Frozen', 'Sleep', 'Mirage', 'Poison', 'Charm', 'Confusion'];

let fieldModCache = null;
/** Every "while on the field, allies…" innate in the rules, as switches. */
function allFieldMods(data) {
  if (fieldModCache) return fieldModCache;
  const seen = new Map();
  const names = new Set([...data.demons.values()].filter(d => !d.gmOnly).map(d => d.innate).filter(Boolean));
  for (const n of names) {
    const inn = getInnate(data, n);
    for (const m of innateEffects(inn).fieldMods) if (!seen.has(m.source)) seen.set(m.source, m);
  }
  fieldModCache = [...seen.values()].sort((a, b) => a.source.localeCompare(b.source));
  return fieldModCache;
}

function attackerOf(c, data) {
  return {
    name: c.name, level: c.level, stats: c.stats, buffs: c.buffs, ailments: c.ailments, ongoing: c.ongoing,
    passives: passivesOf(c, data), innate: innateOf(c, data), hp: c.hp, maxHp: maxHp(c, data), attackType: c.attackType,
    gunAttack: !!c.gunAttack, weapon: attackWeapon(c, data),
  };
}

/** Passive switches (the Qi passives) that fit this skill. */
function passiveSwitches(c, data, skill, target) {
  const basicAttack = !!skill.basicAttack;
  const ctx = { skill, basicAttack, element: basicAttack ? c.attackType : skill.element, ranged: basicAttack ? !!c.gunAttack : !!skill.gun, target, attacker: c, heal: !!skill.heal };
  return passivesOf(c, data).flatMap(p => passiveEffects(p).mods).filter(m => m.kind === 'switch' && (!m.when || m.when(ctx)));
}

// The foe's Ag and Lu, remembered between skills while the app is open: the same foe usually takes several attacks.
const lastFoe = { ag: undefined, lu: undefined };

export function renderSkillPanel(el, { c, account, data, skillName, state, rulesText, onChange, onClose }) {
  const skill = skillName === 'Attack' ? data.skills.get('attack') : data.skills.get(skillName.toLowerCase());
  if (!skill) { el.innerHTML = `<div class="panel">Unknown skill: ${esc(skillName)}</div>`; return; }
  state.target ??= { affinity: 'Neutral', defense: 0, ailments: [], ailmentAffinity: 'Neutral', hpState: 'above', ag: lastFoe.ag, lu: lastFoe.lu };
  state.switches ??= {};
  state.ally ??= c.id;
  const t = state.target;
  const attacker = attackerOf(c, data);
  const own = innateEffects(innateOf(c, data));
  const isPassive = skill.kind === 'passive';
  // A unique skill can carry an ailment roll whatever its kind says (the skill maker's ailment picks)
  const xAil = skillExtras(skill).flags;
  const ailRolls = !!(xAil.dedicated || xAil.dedicatedRandom || xAil.dedicatedBoth);
  // A unique skill is read by what its text does, whatever kind it was filed under (an "Ailment" skill that lowers a stat)
  const sp = skill.custom ? supportEffect(skill) : null;
  const hasParts = !!sp && (Object.keys(sp.buffs).length > 0 || sp.clearBuffs || sp.clearDebuffs || sp.ongoing.length > 0 || sp.cure || sp.revive || sp.fullHeal || sp.wall || !!xAil.implant);
  const support = !skill.damage && !skill.heal && !ailRolls && (['support', 'recovery'].includes(skill.kind) || hasParts) && !/^Almighty\./.test(skill.effect || '');
  const offensive = !!skill.damage || (skill.kind === 'ailment' && !support) || ailRolls || /loses \d+d\d+ \+ Ma MP/.test(skill.effect || '') || /killed on a d20/.test(skill.extra || '');
  const heals = !!skill.heal;
  const effect = support ? supportEffect(skill) : null;
  const fieldMods = allFieldMods(data);
  const ownSwitches = own.mods.filter(m => m.kind === 'switch');
  const qiSwitches = isPassive ? [] : passiveSwitches(c, data, skill, t);
  const qiOn = qiSwitches.find(m => state.switches[`passive:${m.source}`]);
  const convertOn = ownSwitches.find(m => m.convertTo && state.switches[`innate:${m.source}`]);
  const party = allCombatants(account);

  const plan = isPassive ? null : resolveSkill({ skill, attacker, target: cleanTarget(t), switches: state.switches, fieldMods, rulesText, mode: 'plan' });
  const cost = plan ? plan.mpCost : 0;

  const shown = withWeapon(skill, attackWeapon(c, data)); // for the basic attack: what the weapon adds
  const header = html`
    <div class="row" style="justify-content:space-between;align-items:flex-start">
      <div><b class="mono">${raw(nameWithIcon(skill.basicAttack ? { ...skill, element: skill.element || c.attackType } : skill))}</b>
        <div class="note">${raw(colorElements([skill.basicAttack ? `${c.attackType || ''} basic attack${attackWeapon(c, data) ? ` (${attackWeapon(c, data).name})` : ''}` : cap(skill.kind), skill.element, typeof skill.tier === 'number' ? `tier ${skill.tier}` : skill.unique ? 'unique' : '', skill.mp != null ? `${cost} MP` : '', reachLine(skill, data, c)].filter(Boolean).join(' · ')))}</div></div>
      <button class="btn mini" data-close aria-label="Close">✕</button>
    </div>
    ${raw(`<div>${colorElements(summarize(isPassive ? skill : shown, data))}</div>`)}
    ${raw(rulesText_(isPassive ? skill : shown))}`;

  if (isPassive) {
    const pe = passiveEffects(skill);
    el.innerHTML = `<div class="panel col skill-panel">${header}<div class="note">${pe.reminder ? 'Always on. The app can\'t calculate this one, so keep it in mind at the table.' : 'Always on. The app applies it automatically.'}</div></div>`;
    el.querySelector('[data-close]').onclick = onClose;
    return;
  }

  const seg = (name, options, value, labels = options) => `<div class="seg">${options.map((o, i) => `<button class="${String(value) === String(o) ? 'on' : ''}" data-set="${name}" data-v="${o}">${labels[i]}</button>`).join('')}</div>`;
  const targetUi = offensive ? `
    <details class="targets" ${state.openTarget ? 'open' : ''}><summary class="label">Target</summary>
      <div class="col" style="margin-top:8px">
        ${skill.damage ? `<div><div class="note">Affinity to ${esc(qiOn ? qiOn.affinityAs : convertOn ? convertOn.convertTo : skill.element || c.attackType || 'this')}</div>${seg('affinity', AFFS, t.affinity, ['Weak', '—', 'Res', 'Null', 'Rpl', 'Drn'])}</div>
        <div><div class="note">Target's Defense stages</div>${seg('defense', [-2, -1, 0, 1, 2], t.defense, ['−2', '−1', '0', '+1', '+2'])}</div>` : ''}
        ${skill.kind === 'ailment' || /secondary|chance/i.test(shown.extra || '') || ['Fire', 'Ice', 'Elec'].includes(skill.element) ? `<div><div class="note">Target's affinity to the ailment</div>${seg('ailmentAffinity', ['Weak', 'Neutral', 'Resist', 'Null'], t.ailmentAffinity, ['Weak', '—', 'Res', 'Null'])}</div>` : ''}
        <div><div class="note">Target has</div><div class="chips">${TARGET_AILMENTS.map(a => `<button class="chip ${t.ailments.includes(a) ? 'on' : ''}" data-tail="${a}">${a}</button>`).join('')}</div></div>
        ${/target's hp/i.test(skill.damageText || '') ? `<div><div class="note">Target's HP</div>${seg('hpState', ['below', 'above', 'full'], t.hpState, ['≤ half', '> half', 'full'])}</div>` : ''}
      </div></details>` : '';

  // Random weakness implants (Skills tab): pick the element for the top band, and HP to add to the d20
  const imp = skillExtras(skill).flags.implant;
  const implantUi = imp?.random ? `
    <div class="col"><div class="note">Top of the d20: the element you want</div>
      <div class="seg">${imp.elements.map(e => `<button class="${(state.switches.implantTop || imp.elements[imp.elements.length - 1]) === e ? 'on' : ''}" data-itop="${e}">${colorElements(e)}</button>`).join('')}</div>
      <label class="note">HP to sacrifice: +1 on the d20 each, and you keep at least 1 HP
        <input class="field small" type="number" inputmode="numeric" min="0" max="${Math.max(0, c.hp - 1)}" data-ihp value="${state.switches.implantHp || 0}"></label></div>` : '';

  // The foe's Ag and Lu, always in view: they turn the to-hit, crit and ailment steps into exact numbers and odds
  const foeUi = offensive ? `
    <div class="foe-stats"><span class="label">Foe</span>
      <label class="note">Ag <input class="field tiny" type="number" inputmode="numeric" data-num="ag" value="${t.ag ?? ''}" placeholder="?"></label>
      <label class="note">Lu <input class="field tiny" type="number" inputmode="numeric" data-num="lu" value="${t.lu ?? ''}" placeholder="?"></label>
      <span class="note dim">${t.ag == null || t.lu == null ? 'Fill in for exact odds' : 'Kept for your next skill'}</span></div>` : '';

  // Damage type: skills and innates that change it (Jian Qi, Divine Jian Qi, Absolute Wicker, Absolute Purity) as a visible choice
  const baseType = skill.basicAttack ? c.attackType : skill.element;
  const typeOptions = [
    ...qiSwitches.filter(m => m.affinityAs).map(m => ({ key: `passive:${m.source}`, el: m.affinityAs, src: `${m.source}, at range` })),
    ...ownSwitches.filter(m => m.convertTo && (skill.kind === 'physical' || skill.basicAttack)).map(m => ({ key: `innate:${m.source}`, el: m.convertTo, src: m.source })),
  ];
  const typeOn = typeOptions.find(o => state.switches[o.key]);
  const typeUi = typeOptions.length ? `
    <div><div class="label">Damage type</div><div class="seg type-pick">
      <button class="${typeOn ? '' : 'on'}" data-type="">${colorElements((baseType || '').toUpperCase())}<small>normal</small></button>
      ${typeOptions.map(o => `<button class="${typeOn === o ? 'on' : ''}" data-type="${esc(o.key)}">${colorElements(o.el.toUpperCase())}<small>${esc(o.src)}</small></button>`).join('')}
    </div></div>` : '';

  const otherQi = qiSwitches.filter(m => !m.affinityAs);
  const otherOwn = ownSwitches.filter(m => !m.convertTo);
  const relevantField = fieldMods.filter(m => offensive || heals || support);
  const switchesUi = (otherOwn.length || relevantField.length || otherQi.length) ? `
    <details class="targets" ${state.openSwitches ? 'open' : ''}><summary class="label">Situational</summary><div class="list" style="margin-top:8px">
      ${otherQi.map(m => switchRow(`passive:${m.source}`, `${esc(m.label)} <span class="dim">(${esc(m.source)})</span>`, state.switches)).join('')}
      ${otherOwn.map(m => switchRow(`innate:${m.source}`, `${m.label}${m.count ? '' : ''} <span class="dim">(${esc(m.source)})</span>`, state.switches, m.count)).join('')}
      ${relevantField.map(m => switchRow(`field:${m.source}`, esc(m.label), state.switches)).join('')}
    </div></details>` : '';

  const allyUi = (heals || (support && !effect.self && !effect.foe)) && !effect?.allAllies && !skillExtras(skill).flags.sacrificeAll ? `
    <div><div class="note">Who gets it</div><div class="chips">${party.map(p => `<button class="chip ${state.ally === p.id ? 'on' : ''}" data-ally="${p.id}">${esc(p.name)}</button>`).join('')}<button class="chip ${state.ally === 'other' ? 'on' : ''}" data-ally="other">Someone else</button></div></div>` : '';

  // What to roll: numbered steps in plain words, in the order they happen at the table
  const reference = plan.reference.length ? `<div class="reference"><div class="label">What to roll</div><ol class="roll-steps">${plan.reference.map(r => `<li>${colorElements(r)}</li>`).join('')}</ol></div>` : '';
  const enough = c.mp >= cost;

  // Rainbow Feathers: after a roll that landed, a button per weakness, crit or extra-damage hit (the app usually can't know the affinity).
  const wmp = own.flags.weaknessMp;
  const landed = state.result ? state.result.hits.filter(h => h.hit !== false).length : 0;
  const weakLeft = wmp && state.result && landed ? (wmp.perHit ? landed : 1) - (state.result.weakTaps || 0) : 0;
  const weakUi = weakLeft > 0 ? `<button class="btn" data-weak>Weakness, crit or extra damage: +${wmp.count}d${wmp.size} MP${wmp.perHit && landed > 1 ? ` (tap once per such hit, ${weakLeft} left)` : ''}</button>` : '';

  // Dice stay at the table: Use only spends the MP and applies what needs no dice. The app rolls only if asked.
  const xf = skillExtras(skill).flags;
  const hasDice = !!skill.damage || (skill.heal && !skill.heal.full) || (skill.kind === 'ailment' && !support) || ailRolls || !!imp?.random || !!xf.mpDrain || !!xf.deathRoll;
  const ok = enough && !c.down ? '' : 'disabled';
  const healEntry = state.result?.healEntry ? `
    <div class="row heal-entry"><label class="note grow">Healed for (dice + Ma)<input class="field small" type="number" inputmode="numeric" data-healed placeholder="?"></label>
      <button class="btn" data-apply-heal>Apply</button></div>` : '';
  el.innerHTML = `<div class="panel col skill-panel">${header}${foeUi}${typeUi}${reference}${targetUi}${implantUi}${switchesUi}${allyUi}
    <button class="btn primary" data-use ${ok}>Use${cost ? ` (−${cost} MP)` : ''}${hasDice ? ' · I roll' : ''}</button>
    ${hasDice ? `<button class="btn ghost small" data-use-roll ${ok}>Use and roll for me</button>` : ''}
    ${!enough ? `<div class="error">Not enough MP (${c.mp}/${cost}).</div>` : ''}${c.down ? '<div class="error">Down: can\'t act.</div>' : ''}
    ${state.result ? resultHtml(state.result) : ''}${healEntry}${weakUi}</div>`;

  // ---- wiring
  el.querySelector('[data-close]').onclick = onClose;
  el.querySelectorAll('[data-set]').forEach(b => b.onclick = () => { const k = b.dataset.set; t[k] = ['defense'].includes(k) ? +b.dataset.v : b.dataset.v; state.openTarget = true; rerender(); });
  el.querySelectorAll('[data-num]').forEach(i => i.onchange = () => { const v = i.value === '' ? undefined : +i.value; t[i.dataset.num] = v; lastFoe[i.dataset.num] = v; rerender(); });
  el.querySelectorAll('[data-type]').forEach(b => b.onclick = () => { for (const o of typeOptions) delete state.switches[o.key]; if (b.dataset.type) state.switches[b.dataset.type] = true; rerender(); });
  el.querySelectorAll('[data-tail]').forEach(b => b.onclick = () => { const a = b.dataset.tail; t.ailments = t.ailments.includes(a) ? t.ailments.filter(x => x !== a) : [...t.ailments, a]; state.openTarget = true; rerender(); });
  el.querySelectorAll('[data-sw]').forEach(i => i.onchange = () => {
    // Only one Qi applies to an attack: turning one on turns the others off.
    if (i.checked && qiSwitches.some(m => `passive:${m.source}` === i.dataset.sw)) for (const m of qiSwitches) delete state.switches[`passive:${m.source}`];
    state.switches[i.dataset.sw] = i.type === 'number' ? +i.value : i.checked; state.openSwitches = true; rerender();
  });
  const weak = el.querySelector('[data-weak]');
  if (weak) weak.onclick = () => {
    const r = state.result;
    const roll = Array.from({ length: wmp.count }, () => rollDie(wmp.size)).reduce((a, b) => a + b, 0);
    const before = c.mp;
    changeMp(c, roll, data);
    r.weakTaps = (r.weakTaps || 0) + 1;
    r.lines.push({ group: 'After', label: `${own.source || innateOf(c, data).name}: ${wmp.count}d${wmp.size} MP (weakness hit)`, value: roll });
    r.applied = [...(r.applied || []), `${c.name}: MP ${before} → ${c.mp}${c.mp - before < roll ? ' (max MP)' : ''}`];
    if (own.reminder && !r.notes.includes(own.reminder)) r.notes.push(own.reminder);
    onChange();
  };
  el.querySelectorAll('[data-ally]').forEach(b => b.onclick = () => { state.ally = b.dataset.ally; rerender(); });
  el.querySelectorAll('[data-itop]').forEach(b => b.onclick = () => { state.switches.implantTop = b.dataset.itop; rerender(); });
  const ihp = el.querySelector('[data-ihp]');
  if (ihp) ihp.onchange = () => { state.switches.implantHp = Math.max(0, Math.min(c.hp - 1, Math.floor(+ihp.value || 0))); rerender(); };
  const use = el.querySelector('[data-use]');
  if (use) use.onclick = () => doUse(false);
  const useRoll = el.querySelector('[data-use-roll]');
  if (useRoll) useRoll.onclick = () => doUse(true);
  const applyHeal = el.querySelector('[data-apply-heal]');
  if (applyHeal) applyHeal.onclick = () => {
    const v = Math.floor(+el.querySelector('[data-healed]').value);
    if (!(v > 0)) return toast('Type what you rolled, Ma included.');
    const r = state.result;
    for (const id of r.healEntry) {
      const p = party.find(x => x.id === id); if (!p) continue;
      if (p.down) { r.applied.push(`${p.name} is down: healing doesn't revive.`); continue; }
      const before = p.hp; changeHp(p, v, data); r.applied.push(`${p.name}: HP ${before} → ${p.hp}`);
    }
    delete r.healEntry;
    onChange();
  };
  if (state.result) el.querySelector('.result')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

  function rerender() { renderSkillPanel(el, { c, account, data, skillName, state, rulesText, onChange, onClose }); }

  /**
   * Use the skill. `roll` false (the default button): the player rolls real dice, so the app only spends the MP and
   * applies what needs no dice (buffs, Charge used up, HP sacrificed, a fixed implant's mark); healing waits for the
   * number they rolled. `roll` true: the app rolls everything, as before.
   */
  function doUse(roll) {
    if (c.mp < cost) return toast('Not enough MP.');
    const resolved = resolveSkill({ skill, attacker: attackerOf(c, data), target: cleanTarget(t), switches: state.switches, fieldMods, rulesText, mode: 'roll' });
    const res = roll ? resolved : {
      ...resolved, manual: true, hits: [], damage: null, heal: resolved.heal?.full ? resolved.heal : null, ailments: [], lines: [], implant: null,
      post: resolved.post.filter(p => p.clear || p.set || p.loseHp || p.buff),
      notes: hasDice ? ['Roll at the table with the steps above.'] : [],
    };
    if (!roll) {
      if (resolved.post.some(p => p.healHp || p.gainMp)) res.notes.push('If it hits, add what it drains to your HP or MP with the + buttons above.');
      if (own.flags.markOnImplant && imp?.random) res.notes.push(`${innateOf(c, data).name}: tap Mark under Conditions and set the element you rolled.`);
      if (own.flags.weaknessMp && skill.damage) res.notes.push(`${innateOf(c, data).name}: for each hit that strikes a weakness, crits or deals extra damage, roll ${own.flags.weaknessMp.count}d${own.flags.weaknessMp.size} and add it to your MP.`);
    }
    c.mp -= res.mpCost;
    const applied = [];
    // After-effects on the user
    for (const p of res.post) {
      if (p.clear) delete c.ongoing[p.clear];
      // A weapon's buff: on the user, or on everyone of ours
      if (p.buff) for (const who of (p.all ? party : [c])) applied.push(...applySupport(who, { buffs: { [p.buff]: 1 }, ongoing: [] }, data));
      if (p.set) { c.ongoing[p.set] = true; applied.push(`${c.name}: ${p.set === 'charge' ? 'Charge' : 'Concentrate'}`); }
      if (p.gainMp) { changeMp(c, p.gainMp, data); applied.push(`${c.name} regains ${p.gainMp} MP${p.source ? ` (${p.source})` : ''}`); }
      if (p.healHp) { changeHp(c, p.healHp, data); applied.push(`${c.name} heals ${p.healHp} HP`); }
      if (p.loseHp) { const before = c.hp; c.hp = Math.max(1, c.hp - p.loseHp); applied.push(`${c.name}: HP ${before} → ${c.hp} (sacrificed)`); delete state.switches.implantHp; }
    }
    // Marked for Ruin: a landed implant marks its element for the user's next attack of it
    const implanted = res.implant?.element || (imp && !imp.random && !imp.pick ? imp.elements[0] : null);
    if (implanted && own.flags.markOnImplant) { c.ongoing.marked = implanted; applied.push(`${c.name}: next ${implanted} attack rolls its dice one extra time (${innateOf(c, data).name})`); }
    // Healing and support land on the chosen ally (or on everyone of ours, for all-allies skills)
    const targets = effect?.allAllies || xf.sacrificeAll ? [c] : state.ally === 'other' ? [] : [party.find(p => p.id === state.ally) || c];
    // Rolled at the table: the player types the total healed, then it goes on the chosen ally
    let healEntry = null;
    if (!roll && skill.heal && !skill.heal.full) {
      if (state.ally === 'other') res.notes.push('Tell them how much you healed.');
      else healEntry = targets.map(p => p.id);
    }
    if (res.heal) {
      for (const p of targets) {
        if (p.down) { applied.push(`${p.name} is down: healing doesn't revive.`); continue; }
        if (res.heal.full) { const before = p.hp; p.hp = maxHp(p, data); applied.push(`${p.name}: HP ${before} → ${p.hp}`); }
        else { const before = p.hp; changeHp(p, res.heal.total, data); applied.push(`${p.name}: HP ${before} → ${p.hp}`); }
      }
      if (state.ally === 'other') applied.push(`Tell them: heal ${res.heal.full ? 'to full HP' : res.heal.total}.`);
    }
    // A healing skill can do more than heal: cure ailments, raise stats, set up the next attack (Diamrita, or a unique skill
    // from the skill maker). The heal itself is done above, so it isn't repeated.
    if (heals && !xf.sacrificeAll) {
      const more = { ...supportEffect(skill), fullHeal: false };
      if (more.cure || more.revive || more.clearDebuffs || more.clearBuffs || more.wall || more.ongoing.length || Object.keys(more.buffs).length) {
        for (const p of (more.self ? [c] : targets)) applied.push(...applySupport(p, more, data));
      }
    }
    if (support && effect) {
      if (effect.foe) applied.push('Lands on the foe side: the GM tracks it.'); // a debuff on a foe is not put on our own combatant
      else {
        const who = effect.self ? [c] : targets;
        for (const p of who) applied.push(...applySupport(p, effect, data));
        if (state.ally === 'other' && !effect.self) applied.push('Tell the other player what it does; their phone tracks it.');
      }
    }
    // Crucifixion: the user drops to 0 HP; a demon's own character switches in and gets the same heal and cleanse.
    if (xf.sacrificeAll) {
      const cleanse = { buffs: {}, ongoing: [], cure: true, clearDebuffs: true };
      applied.push(...applySupport(c, cleanse, data));
      const me = account.character;
      if (me && c !== me && !me.down) {
        const before = me.hp; me.hp = maxHp(me, data);
        applied.push(`${me.name}: HP ${before} → ${me.hp}`, ...applySupport(me, cleanse, data));
      }
      const before = c.hp; changeHp(c, -c.hp, data);
      applied.push(`${c.name}: HP ${before} → 0 (sacrificed)`);
      res.notes.push(`${me && c !== me ? `Switch ${me.name} in now. ` : ''}Tell the others: their combatant on the field is healed to full and cured.`);
    }
    // Expert Pizza Carrier: a turn without damage earns the stage at its end (a miss counts as no damage).
    const endTurn = own.flags.endTurnNoDamage;
    if (endTurn && (!res.damage || res.damage.total === 0 || ['Repel', 'Drain'].includes(res.damage.affinity))) {
      res.notes.push(`${innateOf(c, data).name}: if you deal no damage this turn, tap "End of turn, no damage" under your innate when the turn ends (+${endTurn.stages} ${endTurn.kind === 'Accuracy' ? 'Acc/Eva' : endTurn.kind} stage).`);
    }
    if (!roll) applied.unshift(`${c.name}: MP ${c.mp + res.mpCost} → ${c.mp}`);
    state.result = { ...res, applied, healEntry };
    onChange();
  }
}

function switchRow(key, labelHtml, switches, count) {
  if (count) return `<label class="switch"><input type="number" min="0" max="${count}" class="field tiny" data-sw="${esc(key)}" value="${switches[key] || 0}"> ${labelHtml}</label>`;
  return `<label class="switch"><input type="checkbox" data-sw="${esc(key)}" ${switches[key] ? 'checked' : ''}> ${labelHtml}</label>`;
}

function cleanTarget(t) {
  const out = { ...t };
  if (out.ag === undefined || Number.isNaN(out.ag)) delete out.ag;
  if (out.lu === undefined || Number.isNaN(out.lu)) delete out.lu;
  return out;
}

function resultHtml(r) {
  const parts = [];
  if (r.hits.length) {
    parts.push(`<div class="hits">${r.hits.map((h, i) => `<div class="hit ${h.hit === false ? 'miss' : ''}">
      <span class="mono">${r.hits.length > 1 ? `Hit ${i + 1}: ` : ''}d20 <b>${h.natural}</b> → ${h.total}</span>
      <span>${h.hit === false ? 'MISS' : h.hit === null ? 'compare' : 'HIT'}${h.crit ? ' · CRIT' : ''}${h.instakill ? ' · INSTAKILL' : ''}</span>
      ${h.diceText ? `<span class="dim mono small">${esc(h.diceText)}: ${h.dice.map(d => d.value).join(' + ')}</span>` : ''}</div>`).join('')}</div>`);
  }
  if (r.damage) parts.push(`<div class="big">${r.damage.total}<small> ${colorElements(r.damage.element || '')} damage${r.damage.affinity && r.damage.affinity !== 'Neutral' ? ` (${esc(r.damage.affinity)})` : ''}</small></div>`);
  else if (r.hits.length && r.hits.every(h => h.hit === false)) parts.push('<div class="big">Miss</div>');
  if (r.heal) parts.push(`<div class="big">${r.heal.full ? 'Full' : r.heal.total}<small> HP healed</small></div>`);
  if (r.lines.length) parts.push(`<div class="breakdown">${r.lines.map(l => `<div><span>${colorElements(l.label, { keepNames: true })}</span><b>${colorElements(String(l.value))}</b></div>`).join('')}</div>`);
  for (const a of r.ailments) {
    const verdict = a.landed === true ? 'lands' : a.landed === false ? "doesn't land" : 'compare';
    parts.push(`<div class="ailment-line"><b>${esc(a.ailment)}</b>${a.picked ? ` (d6 ${a.picked})` : ''}: ${a.natural != null ? `d20 ${a.natural} → ${a.total}${a.vs != null ? ` vs ${a.vs}` : ' vs 10 + target Lu'}` : ''} <b>${verdict}</b>${a.why ? ` <span class="dim">${esc(a.why)}</span>` : ''}${a.dot && a.landed !== false ? `<div class="dim small">${esc(a.dot)}</div>` : ''}</div>`);
  }
  for (const n of r.notes) parts.push(`<div class="note">${colorElements(n)}</div>`);
  for (const a of r.applied || []) parts.push(`<div class="applied">✓ ${esc(a)}</div>`);
  return `<div class="result">${parts.join('')}</div>`;
}
