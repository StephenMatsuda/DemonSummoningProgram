// Short plain-language summaries of skills for pick lists, e.g. "Low fire damage to one foe. Medium burn chance."
// The full rules text stays available next to it ("More").

import { reachOf } from './engine/reach.js';
import { skillExtras, elementalSecondary, passiveEffects, instakillChance } from './engine/effects.js';
import { PHYS } from './rules/constants.js';

const POWER = n => (n >= 6 ? 'Severe' : n >= 4 ? 'Heavy' : n >= 2 ? 'Medium' : 'Low');
const AILMENT_NOUN = { Burning: 'burn', Frozen: 'freeze', Shock: 'shock', Poison: 'poison', Sleep: 'sleep', Confusion: 'confusion', Charm: 'charm', Seal: 'seal', Mirage: 'mirage', Trapped: 'trap', Madness: 'madness', Cancer: 'cancer' };
const CHANCE_WORD = b => (b > 0 ? 'High' : b < 0 ? 'Low' : 'Medium');
const DEBUFF = { Tarunda: 'attack', Rakunda: 'defense', Sukunda: 'accuracy and evasion' };
const BUFF_NOUN = { Attack: 'attack', Defense: 'defense', Accuracy: 'accuracy and evasion' };

function hitsRange(h) {
  if (!h || h.fixed) return h?.fixed > 1 ? `${h.fixed}` : null;
  const n = h.count || 1;
  let lo = n + (h.plus || 0), hi = n * h.die + (h.plus || 0);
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
  if (/line of sight/.test(t)) return 'everyone who can see you, your own allies too';
  // "Everyone in a circle 9" (Fat Man): allies and the user too; "Foes in a circle 3"
  const area = /^(everyone|foes) in an? (circle|cone|wide line|radius) (\d+)$/.exec(t);
  if (area) return area[1] === 'everyone' ? `everyone in a ${area[2]} ${area[3]}, your allies and you too` : `every foe in a ${area[2]} ${area[3]}`;
  return 'one foe';
}

/** "Raises one ally's attack by 1 stage and lowers one ally's defense by 1 stage." for every stage clause, or ''. */
function stageSentence(s, text) {
  const whose = /all foes/i.test(s.target) ? "every foe's" : /all allies/i.test(s.target) ? "every ally's" : /foe/i.test(s.target) ? "one foe's" : /self/i.test(s.target) ? 'your' : "one ally's";
  const groups = [];
  for (const c of (text || '').matchAll(/\b(Attack|Defense|Accuracy and Evasion|All three) ([+−-])(\d) stages?/g)) {
    const verb = c[2] === '+' ? 'raises' : 'lowers';
    const item = `${c[1] === 'All three' ? 'attack, defense and accuracy/evasion' : c[1].toLowerCase()} by ${c[3]} stage${c[3] > 1 ? 's' : ''}`;
    const last = groups[groups.length - 1];
    if (last && last.verb === verb) last.items.push(item); else groups.push({ verb, items: [item] });
  }
  const all = groups.map(g => `${g.verb} ${whose} ${g.items.join(' and ')}`).join(' and ');
  return all ? `${all[0].toUpperCase()}${all.slice(1)}.` : '';
}

export function summarize(s, data = null) {
  if (!s) return '';
  if (s.basicAttack) return `Your basic attack: low damage of your weapon type. Costs nothing.${s.extra && /also casts|secondary|chance|heal that much|drained|afterwards/i.test(s.extra) ? ` ${s.extra.replace(/\.$/, '')}.` : ''}`;
  if (s.kind === 'passive') return passiveSummary(s);
  const x = skillExtras(s);
  const parts = [];
  if (s.damage && !x.flags.noDamage) {
    const range = hitsRange(s.hits);
    const el = elementWord(s);
    // Single hits say their tier's word (physical skills roll more dice than their tier's magic); multi-hits the size of each hit
    const single = !range || range === '1';
    const power = single && typeof s.tier === 'number' ? ['Low', 'Medium', 'Heavy', 'Severe'][s.tier - 1] : POWER(s.damage.count);
    const tgt = targetPhrase(s, data);
    if (range && range !== '1') parts.push(`${range} ${power.toLowerCase()} ${el} hits${tgt.startsWith('random foes') ? `, each on a ${tgt.replace(/^random foes/, 'random foe')}` : ` on ${tgt}`}.`);
    else parts.push(`${power} ${el} damage to ${tgt}.`);
    if (s.damage.stat && !['St', 'Ma'].includes(s.damage.stat)) parts.push(`Adds ${s.damage.stat} to the damage${x.flags.stStrike || s.kind === 'physical' ? ', and it can crit' : ''}.`);
    else if (x.flags.stStrike && !PHYS.includes(s.element)) parts.push('Uses St, so it can crit.');
  } else if (x.flags.dedicated || x.flags.dedicatedRandom || x.flags.dedicatedBoth) {
    const uniq = x.flags.dedicatedRandom ? [...new Set(x.flags.dedicatedRandom)] : [];
    const ails = x.flags.dedicatedBoth || (x.flags.dedicatedRandom ? [`${uniq.slice(0, -1).join(', ')}${uniq.length > 1 ? ' or ' : ''}${uniq[uniq.length - 1]} (d${x.flags.dedicatedRandom.length})`] : [x.flags.dedicated]);
    const said = /(low|medium|high) chance/i.exec(`${s.extra || ''} ${s.effect || ''}`);
    const chance = said ? said[1][0].toUpperCase() + said[1].slice(1).toLowerCase() : /high chance/i.test(s.extra || '') || s.inflicts === 'Burning' ? 'High' : 'Medium';
    parts.push(`${chance} chance to inflict ${ails.map(a => (AILMENT_NOUN[a] || a).toLowerCase()).join(' and ')} on ${targetPhrase(s, data)}.`);
    const dd = x.flags.dedicatedDice;
    if (s.inflicts === 'Burning') parts.push('Burns for 2d4 a round.');
    if (s.inflicts === 'Poison') parts.push('Poisons for d6s a round.');
    if (dd && x.flags.dedicated === 'Burning') parts.push(`Burns for ${dd.count}d${dd.size} a round.`);
    if (dd && x.flags.dedicated === 'Poison') parts.push(`Poisons for ${dd.count}d${dd.size} a round.`);
  } else if (x.flags.mpDrain) {
    return `Drains ${x.flags.mpDrain.count}d${x.flags.mpDrain.size} + ${x.flags.mpDrain.stat} MP from one foe and gives it to you. Rolls to hit.`;
  } else if (s.heal) {
    const cure = /cure/i.test(s.effect || '') ? ' and cures its ailments' : '';
    if (x.flags.sacrificeAll) return 'Heals every ally on the field to full HP and cures ailments and debuffs. You drop to 0 HP and your character switches in.';
    const whom = /every ally/i.test(s.effect) ? 'every ally on the field' : /^heal yourself/i.test(s.effect) ? 'you' : 'one ally';
    if (s.heal.full) return `Heals ${targetPhrase(s) === 'all allies' || /every ally/i.test(s.effect) ? 'every ally on the field' : whom} to full HP${cure}.`;
    return `Heals ${whom} for ${s.heal.count}d${s.heal.size} + ${s.heal.stat || 'Ma'}${cure}.`;
  } else if (x.flags.implant) {
    const imp = x.flags.implant;
    const els = imp.elements.map(e => e.toLowerCase()).join(', ').replace(/, ([^,]*)$/, ' or $1');
    const span = imp.lasting ? 'for every hit of it until the end of the current round' : 'for the next hit of it';
    const not = imp.overNull ? 'Not Repel or Drain.' : 'Not Null, Repel or Drain.';
    const who = imp.area ? (s.custom ? 'every foe it reaches' : 'every foe in a circle 3') : 'one foe';
    const what = imp.pick ? (imp.elements.length < 9 ? `${els}, whichever you pick,` : 'an element you pick,') : `${els}${imp.random ? ' (rolled on the d20, sacrifice HP to push it)' : ''}`;
    // A unique skill can change stats as well
    const also = stageSentence(s, s.effect);
    return `Makes ${who} Weak to ${what} ${span}. ${not}${also ? ` ${also}` : ''}`;
  } else {
    if (/^(Attack|Defense|Accuracy and Evasion|All three) ([+−-])(\d) stages?/.test(s.effect || '')) return stageSentence(s, s.effect);
    return asStatement(firstSentences(ownEffect(s) || s.extra || '', 2), s) || 'No description.';
  }
  for (const m of x.mods) {
    if (m.critRange) parts.push('High crit rate.');
    if (m.critRolls) parts.push('Crits hit extra hard.');
    if (m.critAlways) parts.push('Always crits.');
    if (m.toHit < 0) parts.push('Less accurate.');
    if (m.extraRolls) {
      const a = m.label.replace(/.*target /, '').replace(')', '');
      const adj = { Poison: 'poisoned', Charm: 'charmed', Sleep: 'sleeping', Confusion: 'confused', Mirage: 'blinded', Burning: 'burning', Frozen: 'frozen', Shock: 'shocked' }[a] || a.toLowerCase();
      parts.push(`Double dice against a ${adj} target${/\(extra damage\)/i.test(s.extra || '') ? ', counting as a weakness hit for Press Turn' : ''}.`);
    }
  }
  if (s.kind === 'physical' && s.element === 'Thrust' && !x.mods.some(m => m.critRange)) parts.push('High crit rate (Thrust).');
  // The conjured weapons: magic that can crit, but without Thrust's bigger crit range (Skills tab)
  if (s.kind === 'magic' && PHYS.includes(s.element) && /can crit/i.test(s.extra || '')) parts.push('Magic attack (uses Ma) that can crit.');
  if (x.flags.pierce) parts.push('Pierces resistances (not Repel).');
  const kill = s.damage ? instakillChance(s, x) : null;
  if (kill) parts.push(`Can kill outright on a weakness (${kill} chance).`);
  if (x.flags.deathRoll) parts.push(x.flags.deathRoll.natural ? 'Small chance to kill outright.' : 'Can kill outright (16+).');
  if (x.flags.lowHpDice) parts.push('Weaker below half HP.');
  if (/above half (your|the target's) hp/i.test(s.damageText || '')) parts.push(/target/i.test(s.damageText) ? 'Stronger the healthier the target.' : 'Stronger the healthier you are.');
  if (x.flags.drainHp) parts.push(x.flags.drainMp ? 'Drains HP and MP.' : 'Heals you for the damage.');
  if (x.flags.mpDrain) parts.push('Drains MP from the target.');
  if (x.flags.reads) parts.push(x.flags.reads === 'weaknesses' ? 'On a hit, reveals its weaknesses.' : 'On a hit, reveals its whole affinity chart.');
  if (x.flags.after) parts.push(`Gives you ${x.flags.after === 'charge' ? 'Charge' : 'Concentrate'} afterwards.`);
  // Hammer of Justice, Mania Bullet: a one-time weakness (Metaphor)
  { const w = /counts as Weak to (.+?) for the next/i.exec(s.extra || ''); if (w) parts.push(`Leaves it Weak to ${w[1].toLowerCase()} for the next hit.`); }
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
  if ((m = /^(High )?(\w+) Pleroma$/.exec(name))) return `Adds ${m[1] ? 'half' : 'a quarter'} of the dice's highest roll to ${m[2] === 'Heal' ? 'healing' : m[2] === 'Phys' ? 'physical damage (slash, thrust and strike)' : `${m[2].toLowerCase()} damage`}.`;
  if (p.stats.hpPerLevel) return `Max HP + ${p.stats.hpPerLevel === 1 ? '' : `${p.stats.hpPerLevel} × `}your level.`;
  if (p.stats.mpPerLevel) return `Max MP + ${p.stats.mpPerLevel === 1 ? '' : `${p.stats.mpPerLevel} × `}your level.`;
  if (p.stats.poisonSteps) return `Your poison dice are ${p.stats.poisonSteps} size${p.stats.poisonSteps > 1 ? 's' : ''} bigger.`;
  const els = Object.entries(p.defense.elements);
  if (els.length) {
    const [aff] = els[0];
    const verb = { Resist: 'Resists', Null: 'Nulls', Repel: 'Repels', Drain: 'Drains' }[p.defense.elements[aff]];
    const list = els.length === 3 ? 'slash, thrust and strike' : aff.toLowerCase();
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
    const whose = down ? "every foe's" : /^Ma/.test(m[1]) ? "every ally's" : 'your';
    return `${down ? 'Lowers' : 'Raises'} ${whose} ${kind} by 1 stage the first time you enter the field in a fight.`;
  }
  for (const mod of p.mods) {
    if (mod.critRange) return `+${mod.critRange} crit range${/physical/.test(mod.label) ? ' on physical attacks' : ''}.`;
    if (mod.toHit) return `+${mod.toHit} to hit.`;
  }
  return asStatement(firstSentences(ownEffect(s), 2), s);
}

// The rules write some effects as orders ("Cure all ailments on 1 ally"); the summaries describe what the skill does.
const VERB_S = { Heal: 'Heals', Cure: 'Cures', Revive: 'Revives', Remove: 'Removes' };
function asStatement(t, s) {
  if (!t) return t;
  t = t.replace(/^(Heal|Cure|Revive|Remove)\b/, v => VERB_S[v]).replace(/^(Regain|Teleport)\b/, v => `You ${v.toLowerCase()}`).replace(/\bon 1 ally\b/, 'on one ally');
  // "Remove all buffs" doesn't say whose: the target does
  if (/^Removes all (de)?buffs\.?$/.test(t)) {
    const who = /all foes/i.test(s.target || '') ? 'every foe' : /all allies/i.test(s.target || '') ? 'every ally on the field' : /foe/i.test(s.target || '') ? 'one foe' : 'one ally';
    t = `${t.replace(/\.$/, '')} from ${who}.`;
  }
  return t;
}

const AFF_WORDS = ['Resist', 'Null', 'Repel', 'Drain'];
const AILMENT_GROUP = /^(Elemental|Mental|Detrimental)$/;

/**
 * The rules text of one skill. Rows that describe a family ("Fire / Ice / … Break", "Resist [Element]",
 * "Heal Pleroma / High Heal Pleroma") speak of "that element" or "¼ or ½": this names the one skill's own
 * element, ailment or number, and drops the "Exists for …" list.
 */
export function ownEffect(s) {
  let t = (s.effect || '').replace(/\s*Exists for [^.|]*\.?/gi, '').trim();
  if (!t) return '';
  const words = s.name.split(/\s+/);
  const aff = AFF_WORDS.includes(words[0]) ? words[0] : null;
  const subject = aff ? words.slice(1).join(' ') : words[0];
  // Resist / Null / Repel / Drain [Element] or Phys
  if (aff && /^Gives you that affinity/.test(t)) {
    if (subject === 'Phys') t = t.replace(/^Gives you that affinity for Slash, Thrust and Strike together, and/, `Your Slash, Thrust and Strike affinities become ${aff}. It`);
    else t = t.replace(/^Gives you that affinity/, `Your ${subject} affinity becomes ${aff}`);
  }
  if (aff && AILMENT_GROUP.test(subject)) t = t.replace(/any ailment of that group/, `any ${subject.toLowerCase()} ailment`).replace(/No ailment of that group/, `No ${subject.toLowerCase()} ailment`);
  else if (aff) t = t.replace(/[Tt]hat ailment/g, subject.toLowerCase());
  if (/ Pleroma$/.test(s.name) && s.element) t = t.replace(/dice the skill rolled/, `dice a ${s.element} skill rolled`);
  // Only family members named after their element ("Fire Block", "Ice Break"); Lost Wall picks one when cast
  const named = s.element || (/^(Fire|Ice|Elec|Force|Light|Dark|Psy|Nuclear|Slash|Thrust|Strike|Almighty)$/.test(words[0]) ? words[0] : null);
  if (named) t = t.replace(/every hit of that element/, `every ${named} hit`).replace(/that element/g, named);
  // "¼ or ½", "1 or 2 sizes": the one that belongs to this skill of the pair
  if (s.variantIndex != null) t = t.replace(/(¼|\d) or (½|\d)(?= )/, (all, a, b) => [a, b][s.variantIndex] ?? all);
  // "Max HP + Level / + 2 × Level / + 3 × Level": the second and third keep the head
  if (s.variantIndex != null && s.effectPart && s.effectPart !== s.effect && (s.effect || '').includes(' / ')) {
    const head = /^(.*?)\s*\+/.exec(t.split(' / ')[0]);
    t = /^\+/.test(s.effectPart) && head ? `${head[1]} ${s.effectPart}` : s.effectPart;
  }
  return firstUpper(t.replace(/\b1 sizes\b/, '1 size'));
}

const firstUpper = t => t.charAt(0).toUpperCase() + t.slice(1);

function firstSentences(t, n) {
  const parts = t.trim().split(/(?<=\.)\s+/).slice(0, n).join(' ');
  return parts && !/[.!?]$/.test(parts) ? `${parts}.` : parts;
}

/** The full rules text of a skill, for the "More" view. */
export function fullText(s, data = null) {
  const bits = [];
  if (s.damageText || s.damage) bits.push(`${s.damageText || s.damage.text}${s.hits && s.hits.text !== '1' ? ` · ${s.hits.text} hits` : ''}`);
  { const r = data ? reachOf(s, data) : ''; if (r) bits.push(`Reach: ${r}`); if (s.target && (!r || r === 'Anyone on the field')) bits.push(`Target: ${s.target}`); }
  if (s.mp != null) bits.push(`${s.mp} MP`);
  if (s.extra) bits.push(s.extra);
  if (s.effect && !s.damage) bits.push(ownEffect(s));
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
