// Short plain-language summaries of skills for pick lists, e.g. "Low fire damage to one foe. Medium burn chance."
// The full rules text stays available next to it ("More").

import { reachOf } from './engine/reach.js';
import { skillExtras, elementalSecondary, passiveEffects } from './engine/effects.js';
import { PHYS } from './rules/constants.js';

const POWER = n => (n >= 6 ? 'Severe' : n >= 4 ? 'Heavy' : n >= 2 ? 'Medium' : 'Low');
const AILMENT_NOUN = { Burning: 'burn', Frozen: 'freeze', Shock: 'shock', Poison: 'poison', Sleep: 'sleep', Confusion: 'confusion', Charm: 'charm', Seal: 'seal', Mirage: 'mirage', Trapped: 'trap', Madness: 'madness' };
const CHANCE_WORD = b => (b > 0 ? 'High' : b < 0 ? 'Low' : 'Medium');
const DEBUFF = { Tarunda: 'attack', Rakunda: 'defense', Sukunda: 'accuracy and evasion' };
const BUFF_NOUN = { Attack: 'attack', Defense: 'defense', Accuracy: 'accuracy and evasion' };

function hitsRange(h) {
  if (!h || h.fixed) return h?.fixed > 1 ? `${h.fixed}` : null;
  let lo = 1 + (h.plus || 0), hi = h.die + (h.plus || 0);
  if (h.min) lo = Math.max(lo, h.min);
  if (h.max) hi = Math.min(hi, h.max);
  return lo === hi ? `${lo}` : `${lo}–${hi}`;
}

function elementWord(s) {
  if (!s.element) return '';
  if (PHYS.includes(s.element)) return `${s.element.toLowerCase()}${s.gun ? ' (gun)' : ''}`;
  return s.element.toLowerCase();
}

function targetPhrase(s, data = null) {
  const t = (s.target || '').toLowerCase();
  // AoE skills name their shape (Core Rules: Combat map) instead of "all foes"
  const shape = () => { const r = data ? reachOf(s, data).replace(/,\s*random foes inside$/i, '') : ''; return /^(Circle|Cone|Wide line|Radius)\b/.test(r) ? r : ''; };
  if (/random foe/.test(t)) { const sh = shape(); return sh ? `random foes in a ${sh}` : 'random foes'; }
  if (/all foes|foes within/.test(t)) { const sh = shape(); return sh ? `everyone in a ${sh}` : 'all foes'; }
  if (/all allies/.test(t)) return 'all allies';
  if (/ally/.test(t)) return 'one ally';
  if (/self/.test(t)) return 'yourself';
  if (/lowest hp/.test(t)) return 'the weakest on the field';
  return 'one foe';
}

export function summarize(s, data = null) {
  if (!s) return '';
  if (s.basicAttack) return 'Your basic attack: low damage of your weapon type. Costs nothing.';
  if (s.kind === 'passive') return passiveSummary(s);
  const x = skillExtras(s);
  const parts = [];
  if (s.damage && !x.flags.noDamage) {
    const range = hitsRange(s.hits);
    const el = elementWord(s);
    const power = POWER(s.damage.count);
    const tgt = targetPhrase(s, data);
    if (range && range !== '1') parts.push(`${range} ${power.toLowerCase()} ${el} hits${tgt.startsWith('random foes') ? `, each on a ${tgt.replace(/^random foes/, 'random foe')}` : ` on ${tgt}`}.`);
    else parts.push(`${power} ${el} damage to ${tgt}.`);
    if (x.flags.stStrike && !PHYS.includes(s.element)) parts.push('Uses St, so it can crit.');
  } else if (x.flags.dedicated || x.flags.dedicatedRandom || x.flags.dedicatedBoth) {
    const ails = x.flags.dedicatedBoth || (x.flags.dedicatedRandom ? ['Sleep, Confusion or Charm (d6)'] : [x.flags.dedicated]);
    const chance = /high chance/i.test(s.extra || '') || s.inflicts === 'Burning' ? 'High' : 'Medium';
    parts.push(`${chance} chance to inflict ${ails.map(a => (AILMENT_NOUN[a] || a).toLowerCase()).join(' and ')} on ${targetPhrase(s, data)}.`);
    if (s.inflicts === 'Burning') parts.push('Burns for 2d4 a round.');
    if (s.inflicts === 'Poison') parts.push('Poisons for d6s a round.');
  } else if (x.flags.mpDrain) {
    return `Drains ${x.flags.mpDrain.count}d${x.flags.mpDrain.size} + ${x.flags.mpDrain.stat} MP from one foe and gives it to you. Rolls to hit.`;
  } else if (s.heal) {
    const cure = /cure/i.test(s.effect || '') ? ' and cures its ailments' : '';
    if (s.heal.full) return `Heals ${targetPhrase(s) === 'all allies' || /every ally/i.test(s.effect) ? 'every ally on the field' : 'one ally'} to full HP${cure}.`;
    return `Heals ${/every ally/i.test(s.effect) ? 'every ally on the field' : 'one ally'} for ${s.heal.count}d${s.heal.size} + Ma${cure}.`;
  } else {
    const stage = /^(Attack|Defense|Accuracy and Evasion|All three) ([+−-])(\d) stages?/.exec(s.effect || '');
    if (stage) {
      const what = stage[1] === 'All three' ? 'attack, defense and accuracy/evasion' : stage[1].toLowerCase();
      const who = /all foes/i.test(s.target) ? 'all foes' : /all allies/i.test(s.target) ? 'all allies on the field' : /foe/i.test(s.target) ? 'one foe' : /self/i.test(s.target) ? 'yourself' : 'one ally';
      return `${stage[2] === '+' ? 'Raises' : 'Lowers'} the ${what} of ${who} by ${stage[3]} stage${stage[3] > 1 ? 's' : ''}.`;
    }
    return firstSentences(s.effect || s.extra || '', 2) || 'No description.';
  }
  for (const m of x.mods) {
    if (m.critRange) parts.push('High crit rate.');
    if (m.critRolls) parts.push('Crits hit extra hard.');
    if (m.critAlways) parts.push('Always crits.');
    if (m.toHit < 0) parts.push('Less accurate.');
    if (m.extraRolls) {
      const a = m.label.replace(/.*target /, '').replace(')', '');
      const adj = { Poison: 'poisoned', Charm: 'charmed', Sleep: 'sleeping', Confusion: 'confused', Mirage: 'blinded', Burning: 'burning', Frozen: 'frozen', Shock: 'shocked' }[a] || a.toLowerCase();
      parts.push(`Double dice against a ${adj} target.`);
    }
  }
  if (PHYS.includes(s.element) && s.element === 'Thrust' && !x.mods.some(m => m.critRange)) parts.push('High crit rate (Thrust).');
  if (x.flags.pierce) parts.push('Pierces resistances (not Repel).');
  if (['Light', 'Dark'].includes(s.element) && s.kind === 'magic' && s.damage) parts.push('Can kill outright on a weakness.');
  if (x.flags.deathRoll) parts.push(x.flags.deathRoll.natural ? 'Small chance to kill outright.' : 'Can kill outright (16+).');
  if (x.flags.lowHpDice) parts.push('Weaker below half HP.');
  if (/above half (your|the target's) hp/i.test(s.damageText || '')) parts.push(/target/i.test(s.damageText) ? 'Stronger the healthier the target.' : 'Stronger the healthier you are.');
  if (x.flags.drainHp) parts.push(x.flags.drainMp ? 'Drains HP and MP.' : 'Heals you for the damage.');
  if (x.flags.mpDrain) parts.push('Drains MP from the target.');
  if (x.flags.after) parts.push(`Gives you ${x.flags.after === 'charge' ? 'Charge' : 'Concentrate'} afterwards.`);
  const secs = [...x.secondary];
  const es = data ? elementalSecondary(s, data.rulesText || '') : null;
  if (es && !secs.some(y => y.ailment === es.ailment)) secs.push(es);
  for (const y of secs) {
    if (y.random) parts.push(`${CHANCE_WORD(y.bonus)} chance of a random ailment.`);
    else parts.push(`${CHANCE_WORD(y.bonus)} ${AILMENT_NOUN[y.ailment] || y.ailment.toLowerCase()} chance.`);
  }
  for (const n of x.notes) {
    const m = /^Also casts (\w+) on (the target|all foes)/.exec(n);
    if (m && DEBUFF[m[1]]) parts.push(`Also lowers ${m[2] === 'all foes' ? 'their' : 'its'} ${DEBUFF[m[1]]}.`);
    else if (/buffs/.test(n)) parts.push("Removes the targets' buffs.");
  }
  return [...new Set(parts)].join(' ');
}

function passiveSummary(s) {
  const p = passiveEffects(s);
  const name = s.name;
  let m;
  if ((m = /^(High )?(\w+) Pleroma$/.exec(name))) return `Adds ${m[1] ? 'half' : 'a quarter'} of the dice to ${m[2] === 'Heal' ? 'healing' : m[2] === 'Phys' ? 'physical damage (slash, thrust and bludgeon)' : `${m[2].toLowerCase()} damage`}.`;
  if (p.stats.hpPerLevel) return `Max HP +${p.stats.hpPerLevel === 1 ? '' : `${p.stats.hpPerLevel}× `}your level.`;
  if (p.stats.mpPerLevel) return `Max MP +${p.stats.mpPerLevel === 1 ? '' : `${p.stats.mpPerLevel}× `}your level.`;
  if (p.stats.poisonSteps) return `Your poison dice are ${p.stats.poisonSteps} size${p.stats.poisonSteps > 1 ? 's' : ''} bigger.`;
  const els = Object.entries(p.defense.elements);
  if (els.length) {
    const [aff] = els[0];
    const verb = { Resist: 'Resists', Null: 'Nulls', Repel: 'Repels', Drain: 'Drains' }[p.defense.elements[aff]];
    const list = els.length === 3 ? 'slash, thrust and bludgeon' : aff.toLowerCase();
    return `${verb} ${list}.`;
  }
  const ails = Object.entries(p.defense.ailments);
  if (ails.length) {
    const verb = ails[0][1] === 'Resist' ? 'Resists' : 'Immune to';
    return `${verb} ${ails.map(([a]) => AILMENT_NOUN[a] || a.toLowerCase()).join(', ').replace(/, ([^,]*)$/, ' and $1')}.`;
  }
  // Longest names first: "Rakunda" must not be read as "Raku".
  if ((m = /^Auto-(Tarunda|Rakunda|Sukunda|Mataru|Maraku|Masuku|Tarukaja|Rakukaja|Sukukaja|Taru|Raku|Suku)$/.exec(name))) {
    const kind = /taru|tarunda/i.test(m[1]) ? 'attack' : /raku|rakunda/i.test(m[1]) ? 'defense' : 'accuracy and evasion';
    const down = /nda$/.test(m[1]);
    const who = down ? 'every foe' : /^Ma/.test(m[1]) ? 'every ally' : 'yourself';
    return `${down ? 'Lowers' : 'Raises'} the ${kind} of ${who} by 1 stage when it first enters a fight.`;
  }
  for (const mod of p.mods) {
    if (mod.critRange) return `+${mod.critRange} crit range${/physical/.test(mod.label) ? ' on physical attacks' : ''}.`;
    if (mod.toHit) return `+${mod.toHit} to hit.`;
  }
  return firstSentences((s.effectPart && !/^[+\d]/.test(s.effectPart) ? s.effectPart : s.effect || '').replace(/Exists for [^.]*\.?/gi, ''), 2);
}

function firstSentences(t, n) {
  const parts = t.trim().split(/(?<=\.)\s+/).slice(0, n).join(' ');
  return parts && !/[.!?]$/.test(parts) ? `${parts}.` : parts;
}

/** The full rules text of a skill, for the "More" view. */
export function fullText(s, data = null) {
  const bits = [];
  if (s.damageText || s.damage) bits.push(`${s.damageText || s.damage.text}${s.hits && s.hits.text !== '1' ? ` · ${s.hits.text} hits` : ''}`);
  { const r = data ? reachOf(s, data) : ''; if (r) bits.push(`Reach: ${r}`); else if (s.target && !data) bits.push(`Target: ${s.target}`); }
  if (s.mp != null) bits.push(`${s.mp} MP`);
  if (s.extra) bits.push(s.extra);
  if (s.effect && !s.damage) bits.push(s.effect);
  return bits.join(' · ');
}

/** Text searched by pick lists: name, element, kind, rules text and summary. */
export function searchText(s, data) {
  // "Exists for Slash, Thrust, …" lists the whole family, so it's left out: "fire" shouldn't find Resist Ice.
  const effect = (s.effect || '').replace(/Exists for [^.|]*\.?/gi, '');
  return [s.name, s.element, s.kind, s.extra, effect, s.damageText, s.inflicts, summarize(s, data)].filter(Boolean).join(' ').toLowerCase();
}

/** Element words an innate is about, for search: Fiery Melody -> fire, Carpet Bolting -> elec. */
export function innateElementWords(inn) {
  const map = { Fiery: 'fire', Gusting: 'force wind', Thunderous: 'elec lightning', Blessed: 'light', Twilit: 'dark', Frigid: 'ice', Icy: 'ice' };
  const words = [map[inn.name.split(' ')[0]] || ''];
  const m = /^Your (\w+), (\w+) or (\w+) dice/.exec(inn.effect || '');
  if (m && inn.variantIndex != null) words.push([m[1], m[2], m[3]][inn.variantIndex].toLowerCase());
  return words.join(' ');
}
