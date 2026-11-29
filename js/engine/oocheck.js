// Out-of-combat checks (Core Rules, "Out-of-combat checks"): d20 + one stat vs 10 / 15 / 20 / 25.
// Only skills add to checks, and their bonuses stack:
//   crit range -> Lu; Life / Mana Bonus, Gain, Surge -> Vi / Ma; Resists -> the checks named below.
//   Null, Repel or Drain give +10 instead of +5. Affinities from a card or character creation add nothing.

import { passiveEffects } from './effects.js';
import { d20 } from './dice.js';

export const CHECK_TARGETS = [[10, 'easy'], [15, 'hard'], [20, 'very hard'], [25, 'heroic']];

const ELEMENT_TOPIC = {
  Slash: 'swords and blades', Thrust: 'spears, guns and arrows', Bludgeon: 'blunt weapons and brawling',
  Fire: 'fire', Ice: 'ice and cold', Elec: 'electricity and machines', Force: 'wind and weather',
  Light: 'holy things', Dark: 'curses and the dead', Psy: 'the mind', Nuclear: 'radiation',
};
const HAZARD = { Burning: 'heat', Shock: 'electric shocks', Frozen: 'cold' };

/**
 * Bonuses for a check with `stat`. Returns [{key, label, value, auto}] — auto ones always count,
 * the others are switches the player turns on ("About fire?").
 */
export function checkBonuses(c, data, stat) {
  const out = [];
  const passives = (c.skills || []).map(n => data.skills.get(n.toLowerCase())).filter(s => s && s.kind === 'passive');
  const add = (key, label, value, auto) => {
    const prev = out.find(o => o.key === key);
    if (prev) { prev.value += value; prev.label += ` + ${label.split(':')[0]}`; } else out.push({ key, label, value, auto });
  };
  for (const p of passives) {
    const e = passiveEffects(p);
    const size = v => (v === 'Resist' ? 5 : 10);
    if (stat === 'Lu') for (const m of e.mods) if (m.critRange) add(p.name, `${p.name}: +${m.critRange} crit range`, m.critRange, true);
    if (stat === 'Vi' && e.stats.hpPerLevel) add(p.name, p.name, e.stats.hpPerLevel, true);
    if (stat === 'Ma' && e.stats.mpPerLevel) add(p.name, p.name, e.stats.mpPerLevel, true);
    if (stat === 'Ma') for (const [el, v] of Object.entries(e.defense.elements)) add(`topic:${el}`, `About ${ELEMENT_TOPIC[el] || el} (${p.name})`, size(v), false);
    for (const [ail, v] of Object.entries(e.defense.ailments)) {
      const n = size(v);
      if (ail === 'Poison' && stat === 'Ma') add('topic:poison', `About poison (${p.name})`, n, false);
      if ((ail === 'Sleep' || ail === 'Mirage') && stat === 'Vi') add(`vi:${ail}`, `${p.name}`, n, true);
      if ((ail === 'Charm' || ail === 'Confusion') && stat === 'Ma') add('negotiation', `Negotiation (${p.name})`, n, false);
      if (ail === 'Seal' && stat === 'Ma') add(`ma:seal:${p.name}`, `${p.name}`, n, true);
      if (HAZARD[ail] && stat === 'Vi') add(`hazard:${ail}`, `Against ${HAZARD[ail]} (${p.name})`, n, false);
    }
  }
  if (stat === 'Lu' && c.ongoing?.criticalEye) add('criticalEye', 'Critical Eye (used up by this check)', 3, true);
  return out;
}

export function rollCheck(c, data, stat, on = {}) {
  const parts = [{ label: stat, value: c.stats[stat] }, ...checkBonuses(c, data, stat).filter(b => b.auto || on[b.key])];
  const natural = d20();
  const total = natural + parts.reduce((s, p) => s + p.value, 0);
  return { natural, total, parts, usedCriticalEye: parts.some(p => p.key === 'criticalEye') };
}
