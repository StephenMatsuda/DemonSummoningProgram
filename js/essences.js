// Essences (Core Rules: Essence items). The essence names what it gives:
//   "Skill Essence: Agi"           anyone (player character or demon) learns that skill.
//   "Affinity Essence: Jack Frost" a player character takes that demon's affinities and ailment
//                                  affinities in place of their own, as in SMT V.
// Skill Essences may give Psy and Nuclear skills (learning one unlocks that element for the account).
// Affinity Essences leave Psy and Nuclear affinities out (GM Notes).
// Essences aren't sold: the GM gives them with /item.

import { HIDDEN_ELEMENTS, HIDDEN_AILMENTS, ELEMENTAL_AILMENTS } from './rules/constants.js';
import { learnSkill } from './levelup.js';
import { summarize } from './summary.js';

/** "Skill Essence: Agi" → {kind:'skill', target:'Agi', name}; {error} when the skill or demon is unknown. */
export function parseEssence(text, data) {
  const m = /^(Skill|Affinity) Essence:?\s+(.+)$/i.exec((text || '').trim());
  if (!m) return null;
  const kind = m[1].toLowerCase(), what = m[2].trim();
  if (kind === 'skill') {
    const s = data.skills.get(what.toLowerCase());
    if (!s) return { error: `Unknown skill "${what}".` };
    return { kind, target: s.name, name: `Skill Essence: ${s.name}` };
  }
  const d = data.demons.get(what.toLowerCase());
  if (!d) return { error: `Unknown demon "${what}".` };
  return { kind, target: d.name, name: `Affinity Essence: ${d.name}` };
}

/** The affinities an Affinity Essence of this demon gives (Psy, Nuclear and Madness left out). */
export function essenceAffinities(card) {
  const elements = {}, ailments = {};
  for (const [e, a] of Object.entries(card.affinities || {})) if (!HIDDEN_ELEMENTS.includes(e)) elements[e] = a;
  for (const [a, v] of Object.entries(card.ailments || {})) if (!HIDDEN_AILMENTS.includes(a)) ailments[a] = v;
  // Burning, Shock and Frozen come from Fire, Elec and Ice, as for the demon itself
  for (const [ail, el] of Object.entries(ELEMENTAL_AILMENTS)) {
    if (ailments[ail]) continue;
    const x = elements[el];
    if (['Null', 'Repel', 'Drain'].includes(x)) ailments[ail] = 'Null'; else if (x === 'Resist') ailments[ail] = 'Resist';
  }
  return { elements, ailments };
}

export function describeAffinities({ elements, ailments }) {
  const parts = Object.entries({ ...elements, ...ailments }).map(([k, v]) => `${v} ${k}`);
  return parts.length ? parts.join(' · ') : 'all neutral';
}

/** An essence as a bag item, or null when the name isn't an essence. */
export function essenceItem(data, name) {
  const p = parseEssence(name, data);
  if (!p || p.error) return null;
  // Just what it gives (the rules' general wording would only repeat the name)
  const effect = p.kind === 'affinity'
    ? `Gives ${p.target}'s affinities: ${describeAffinities(essenceAffinities(data.demons.get(p.target.toLowerCase())))}. They replace your current ones.`
    : `Gives ${p.target}. ${summarize(data.skills.get(p.target.toLowerCase()), data)} If the slots are full, it replaces a skill.`;
  return { name: p.name, effect, group: 'Essence', price: null, lootOnly: true, essence: p };
}

/** Any item by name: the rules' item tables, then essences. */
export function findItem(data, name) {
  return data.items.get(String(name).toLowerCase()) || essenceItem(data, name);
}

/**
 * Uses an essence on a combatant. {lines, blocked} — blocked: nothing happened, keep the item.
 * {full:true}: a Skill Essence and the slots are full; call again with replaceName.
 */
export function useEssence(item, target, data, replaceName = null) {
  const e = item.essence;
  if (e.kind === 'affinity') {
    if (target.kind !== 'character') return { blocked: true, lines: ['Only a player character can use an Affinity Essence.'] };
    const card = data.demons.get(e.target.toLowerCase());
    const got = essenceAffinities(card);
    target.baseAffinities = got.elements;
    target.baseAilments = got.ailments;
    return { lines: [`${target.name} now has ${card.name}'s affinities: ${describeAffinities(got)}.`] };
  }
  const r = learnSkill(target, e.target, data, replaceName);
  if (r.error) return { blocked: true, lines: [r.error] };
  if (r.already) return { blocked: true, lines: [`${target.name} already knows ${e.target}.`] };
  if (r.full) return { full: true, lines: [] };
  return { lines: [r.replaced ? `${target.name} learned ${e.target} (replaces ${r.replaced}).` : `${target.name} learned ${e.target}.`] };
}
