// Out-of-combat checks (Core Rules, "Out-of-combat checks"): d20 + one stat against a number the GM sets (5 to 40); the app shows only the roll and its modifiers.
// Only skills add to checks, and their bonuses stack:
//   every action skill: +1 per tier (+5 for a unique skill) to each stat it is offered under at level-up;
//   crit range -> Lu; Life / Mana Bonus, Gain, Surge -> Vi / Ma; Resists -> the checks named below
//   (Null, Repel or Drain give +10 instead of +5); other passives -> PASSIVE_CHECKS below.
//   Affinities from a card or character creation add nothing.
// Two kinds of bonus: "auto" ones always count; the others are switches the player turns on when the check is about
// that topic ("About fire?"). Bonuses with the same key add up into one line that names every skill behind it.

import { passiveEffects } from './effects.js';
import { d20 } from './dice.js';
import { statCategories } from '../levelup.js';

const ELEMENT_TOPIC = {
  Slash: 'swords and blades', Thrust: 'spears, guns and arrows', Bludgeon: 'blunt weapons and brawling',
  Fire: 'fire', Ice: 'ice and cold', Elec: 'electricity and machines', Force: 'wind and weather',
  Light: 'holy things', Dark: 'curses and the dead', Psy: 'the mind', Nuclear: 'radiation', Almighty: 'raw magic',
};
const HAZARD = { Burning: 'heat', Shock: 'electric shocks', Frozen: 'cold' };

// Passives whose benefit isn't read from their effect (decided 2026-12-03). The usual sizes: a bonus to every check
// with a stat is about +1 per tier; a bonus only on one topic is +5 (tier 1-2) or +10 (tier 3-4), like Resist / Null.
//   [stat, value]                 always counts
//   [stat, value, key, topic]     a switch: "topic" is what the check has to be about; always in steps of +5
const topic = el => [`topic:${el}`, `About ${ELEMENT_TOPIC[el]}`];
const MEDICINE = ['topic:medicine', 'About medicine'];
const PASSIVE_CHECKS = {
  'Auto-Tarukaja': [['St', 1]], 'Auto-Rakukaja': [['Vi', 1]], 'Auto-Sukukaja': [['Ag', 1]],
  'Auto-Mataru': [['St', 2]], 'Auto-Maraku': [['Vi', 2]], 'Auto-Masuku': [['Ag', 2]],
  'Auto-Tarunda': [['Ma', 5, 'intimidate', 'Intimidating someone']], 'Auto-Rakunda': [['Ma', 5, 'intimidate', 'Intimidating someone']],
  'Auto-Sukunda': [['Ma', 5, 'intimidate', 'Intimidating someone']],
  'Light Life Aid': [['Ma', 5, ...MEDICINE]], 'Light Mana Aid': [['Ma', 5, ...MEDICINE]], 'Life Aid': [['Ma', 5, ...MEDICINE]],
  'Mana Aid': [['Ma', 5, ...MEDICINE]], 'Victory Cry': [['Ma', 10, ...MEDICINE]],
  'Heal Pleroma': [['Ma', 5, ...MEDICINE]], 'High Heal Pleroma': [['Ma', 10, ...MEDICINE]],
  'Restore': [['Lu', 2]], 'High Restore': [['Lu', 3]],
  'Endure': [['Vi', 2]], 'Enduring Soul': [['Vi', 4]],
  'Counter': [['Ag', 5, 'react', 'Reacting fast (ambushes, catching something)']], 'Retaliate': [['Ag', 10, 'react', 'Reacting fast (ambushes, catching something)']],
  'Critical Zealot': [['Lu', 3]], 'Abyssal Mask': [['Vi', 3]], 'Dodge Master': [['Ag', 3]], 'Sturdy Stance': [['Vi', 5]],
  'Martial Lore': [['St', 2], ['Ma', 5, 'topic:weapons', 'About weapons']], 'Greater Martial Lore': [['St', 3], ['Ma', 10, 'topic:weapons', 'About weapons']],
  'Poison Adept': [['Ma', 5, 'topic:poison', 'About poison']], 'Poison Master': [['Ma', 10, 'topic:poison', 'About poison']],
  'Curse Siphon': [['Vi', 5, 'vi:curses', 'Against curses and sickness']], 'Great Curse Siphon': [['Vi', 10, 'vi:curses', 'Against curses and sickness']],
  'Boon Boost': [['Lu', 2]], 'Boon Boost EX': [['Lu', 3]],
  'Jian Qi': [['Ma', 5, ...topic('Slash')]], 'Divine Jian Qi': [['Ma', 5, ...topic('Slash')], ['Ma', 5, ...topic('Light')]],
  'Heavy Weight Powerhouse': [['St', 2]], 'Heavy Weight Champion': [['St', 3]],
  'Beast Eye': [['Ag', 5, 'aim', 'Aiming and throwing']], 'Dragon Eye': [['Ag', 10, 'aim', 'Aiming and throwing']],
  'Auto Tarot Reading': [['Ma', 5, 'topic:demons', 'About demons']], 'Auto Feng Shui Reading': [['Ma', 10, 'topic:demons', 'About demons']],
  'Safeguard': [['Ag', 3]],
};
// Pleromas: +5 (High +10) on Ma checks about their element; Phys covers all three weapon types
for (const el of Object.keys(ELEMENT_TOPIC)) {
  PASSIVE_CHECKS[`${el} Pleroma`] = [['Ma', 5, ...topic(el)]];
  PASSIVE_CHECKS[`High ${el} Pleroma`] = [['Ma', 10, ...topic(el)]];
}
PASSIVE_CHECKS['Phys Pleroma'] = ['Slash', 'Thrust', 'Bludgeon'].map(el => ['Ma', 5, ...topic(el)]);
PASSIVE_CHECKS['High Phys Pleroma'] = ['Slash', 'Thrust', 'Bludgeon'].map(el => ['Ma', 10, ...topic(el)]);

/**
 * Bonuses for a check with `stat`. Returns [{key, label, value, auto}] — auto ones always count,
 * the others are switches the player turns on ("About fire?").
 */
export function checkBonuses(c, data, stat) {
  const out = [];
  const owned = (c.skills || []).map(n => data.skills.get(n.toLowerCase())).filter(Boolean);
  const passives = owned.filter(s => s.kind === 'passive');
  // `base` is the line's text, `source` the skill behind it; the same key from several skills adds up into one line
  const add = (key, base, source, value, auto) => {
    let o = out.find(x => x.key === key);
    if (!o) { o = { key, base, sources: [], value: 0, auto }; out.push(o); }
    o.value += value;
    if (source) o.sources.push(source);
  };
  // Action skills (decided 2026-12-03): +1 per tier to every stat the skill sits under for level-up offers
  // (statCategories), +5 for a unique skill. All of them add up into one line.
  const worth = s => (s.unique || s.tier === 'unique' ? 5 : s.tier); // a unique skill is +5 whatever its tier (Fat Man is tier 4)
  for (const s of owned) {
    if (s.kind === 'passive' || !(typeof s.tier === 'number' || s.tier === 'unique' || s.unique) || !statCategories(s).has(stat)) continue;
    add('actions', 'Action skills', `${s.name} +${worth(s)}`, worth(s), true);
  }
  for (const p of passives) {
    const e = passiveEffects(p);
    const size = v => (v === 'Resist' ? 5 : 10);
    if (stat === 'Lu') for (const m of e.mods) if (m.critRange) add(`crit:${p.name}`, `${p.name}: +${m.critRange} crit range`, '', m.critRange, true);
    if (stat === 'Vi' && e.stats.hpPerLevel) add(p.name, p.name, '', e.stats.hpPerLevel, true);
    if (stat === 'Ma' && e.stats.mpPerLevel) add(p.name, p.name, '', e.stats.mpPerLevel, true);
    if (stat === 'Ma') for (const [el, v] of Object.entries(e.defense.elements)) add(...topic(el), p.name, size(v), false);
    for (const [ail, v] of Object.entries(e.defense.ailments)) {
      const n = size(v);
      if (ail === 'Poison' && stat === 'Ma') add('topic:poison', 'About poison', p.name, n, false);
      if ((ail === 'Sleep' || ail === 'Mirage') && stat === 'Vi') add(`vi:${ail}:${p.name}`, p.name, '', n, true);
      if ((ail === 'Charm' || ail === 'Confusion') && stat === 'Ma') add('negotiation', 'Negotiation', p.name, n, false);
      if (ail === 'Seal' && stat === 'Ma') add(`ma:seal:${p.name}`, p.name, '', n, true);
      if (HAZARD[ail] && stat === 'Vi') add(`hazard:${ail}`, `Against ${HAZARD[ail]}`, p.name, n, false);
    }
    for (const [st, value, key, about] of PASSIVE_CHECKS[p.name] || []) {
      if (st !== stat) continue;
      if (key) add(key, about, p.name, value, false);
      else add(`passive:${p.name}`, p.name, '', value, true);
    }
  }
  if (stat === 'Lu' && c.ongoing?.criticalEye) add('criticalEye', 'Critical Eye (used up by this check)', '', 3, true);
  return out.map(({ key, base, sources, value, auto }) => ({
    key, value, auto,
    label: sources.length ? `${base} (${key === 'actions' ? sources.join(', ') : sources.join(' + ')})` : base,
  }));
}

export function rollCheck(c, data, stat, on = {}) {
  const parts = [{ label: stat, value: c.stats[stat] }, ...checkBonuses(c, data, stat).filter(b => b.auto || on[b.key])];
  const natural = d20();
  const total = natural + parts.reduce((s, p) => s + p.value, 0);
  return { natural, total, parts, usedCriticalEye: parts.some(p => p.key === 'criticalEye') };
}
