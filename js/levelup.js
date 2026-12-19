// Level-ups (Core Rules: Levelling, New skills for players; build spec: Level-ups).
//
// Player character, per level: 1 free stat point, 1 point round the loop St → Vi → Ma → Ag → Lu, then
// 1 of 3 offered skills: an active and a passive that fit what they already use, and a wildcard.
// A skill fits when it shares a damage type, an ailment or a buff stage with the character's skills or innate skill
// (not the basic attack). Offers come from the current tier and the one below (tier 1 from 1, 2 from 5, 3 from 10,
// 4 from 20), and the character's stats weight which kind of skill comes up (statCategories, weightedPick).
// Demons gain a level whenever their owner does, up to the owner's level: two growth rolls
// and the skills their list gives at that level.

import { PHYS, ELEMENTS, AILMENTS, AILMENT_ALIASES, BUFF_WORDS, HIDDEN_ELEMENTS, HIDDEN_AILMENTS } from './rules/constants.js';
import { slotsFor, maxHp, maxMp, rollGrowth, LOOP, innateOf, improvesDefense } from './model.js';
import { rollDie } from './engine/dice.js';
import { instakillChance } from './engine/effects.js';

export function tierCap(level) {
  return level >= 20 ? 4 : level >= 10 ? 3 : level >= 5 ? 2 : 1;
}

// ---------- tags: what a skill "mentions" ----------

const WORD = w => new RegExp(`\\b${w}\\b`, 'i');
const ELEMENT_WORDS = ELEMENTS.filter(e => !HIDDEN_ELEMENTS.includes(e));
const AILMENT_WORDS = [...AILMENTS, ...HIDDEN_AILMENTS, ...Object.keys(AILMENT_ALIASES)];

/** Tags of one text: "el:Fire", "ail:Poison", "buff:Attack". */
export function tagsOfText(text) {
  const tags = new Set();
  if (!text) return tags;
  text = text.replace(/\b(Palm|Blinding) Strike\b/g, ''); // skill names, not the damage type
  for (const e of [...ELEMENT_WORDS, ...HIDDEN_ELEMENTS]) if (WORD(e).test(text)) tags.add(`el:${e}`);
  if (WORD('Phys').test(text) || /\bphysical\b/i.test(text)) PHYS.forEach(p => tags.add(`el:${p}`));
  if (WORD('Gun').test(text)) tags.add('el:Thrust');
  for (const a of AILMENT_WORDS) if (WORD(a).test(text)) tags.add(`ail:${AILMENT_ALIASES[a] || a}`);
  // Buff stages: the -kaja/-nda skill names, or a stage change written out ("Attack +1 stage", "All three −1 stage")
  for (const [kind, words] of Object.entries(BUFF_WORDS)) {
    const names = words.filter(w => /ja$|da$/.test(w));
    if (names.some(w => new RegExp(`\\b${w}\\b`).test(text))) tags.add(`buff:${kind}`);
  }
  if (/\bAttack\b[^.]{0,25}\bstages?\b/.test(text)) tags.add('buff:Attack');
  if (/\bDefense\b[^.]{0,25}\bstages?\b/.test(text)) tags.add('buff:Defense');
  if (/\bAccuracy(?: and |\/)Evasion\b[^.]{0,25}\bstages?\b/.test(text)) tags.add('buff:Accuracy');
  if (/\bAll three\b[^.]{0,10}\bstage/.test(text) || /Attack, Defense and Accuracy/.test(text)) ['Attack', 'Defense', 'Accuracy'].forEach(k => tags.add(`buff:${k}`));
  // Playstyles (1 Dec): healing, taunting, counters, crits and weaknesses count as "fitting" too
  if (/\bheal|\bregain[^.]*\bHP\b|\brevive|\bcures?\b/i.test(text)) tags.add('style:heal');
  if (/the GM targets you|^Taunt\b/i.test(text)) tags.add('style:taunt');
  if (/\bhit back\b/i.test(text)) tags.add('style:counter');
  if (/\bcrit/i.test(text.replace(/can't crit|never crit[^.|]*/gi, ''))) tags.add('style:crit');
  if (/\bweak(ness|nesses)?\b|\breveals?\b/i.test(text.replace(/Weak becomes neutral/g, ''))) tags.add('style:weakness');
  return tags;
}

export function tagsOfSkill(s) {
  // "Exists for Slash, Thrust, …" lists the whole family, not what this one skill does.
  const effect = (s.effectPart || s.effect || '').replace(/Exists for [^.|]*\.?/gi, '').replace(/Exists for the same elements\.?/gi, '');
  const tags = tagsOfText([s.name, effect, s.extra, s.damageText].filter(Boolean).join(' '));
  if (s.element) tags.add(`el:${s.element}`);
  if (s.inflicts) tags.add(`ail:${s.inflicts}`);
  // Healing skills are healing; a damage skill that heals the user (Life Drain) is still an attack
  if (s.heal || /^(Dia|Media|Recarm|Samarecarm|Patra|Me Patra)/.test(s.name)) tags.add('style:heal');
  else if (s.damage) tags.delete('style:heal');
  // Every Thrust skill has +1 crit range (Skills tab)
  if (s.kind === 'physical' && s.element === 'Thrust') tags.add('style:crit');
  // Agi, Bufu and Zio spells carry Burning, Frozen and Shock
  if (s.kind === 'magic' && /magic skills/i.test(s.source) && !/more skills/i.test(s.source)) {
    const carried = { Fire: 'Burning', Ice: 'Frozen', Elec: 'Shock' }[s.element];
    if (carried) tags.add(`ail:${carried}`);
  }
  return tags;
}

export function tagsOfCombatant(c, data) {
  const tags = new Set();
  for (const n of c.skills) { const s = data.skills.get(n.toLowerCase()); if (s) tagsOfSkill(s).forEach(t => tags.add(t)); }
  const inn = innateOf(c, data);
  if (inn) tagsOfText(`${inn.name} ${inn.effect}`).forEach(t => tags.add(t));
  // The basic attack doesn't count towards what "fits" (update brief, 30 Nov)
  return tags;
}

// ---------- stat weighting: which stats a skill belongs to ----------

// Skills the table below doesn't catch by their effect, sorted by the GM (30 Nov)
const STAT_EXTRAS = {
  St: ['Charge', 'Power Stremma', 'Luster Candy', 'Debilitate'],
  Vi: ['Luster Candy', 'Debilitate', 'Phys Block', 'Fire Block', 'Ice Block', 'Elec Block', 'Force Block', 'Light Block', 'Dark Block',
    'Fire Wall', 'Ice Wall', 'Elec Wall', 'Force Wall', 'Light Wall', 'Dark Wall', 'Endure', 'Enduring Soul',
    'Light Life Aid', 'Life Aid', 'Light Mana Aid', 'Mana Aid', 'Victory Cry', 'Sturdy Stance'],
  Ag: ['Tetrakarn', 'Makarakarn', 'Tetraja', 'Tetra Break', 'Makara Break', 'Luster Candy', 'Debilitate', 'Port', 'Maport',
    'Beast Eye', 'Dragon Eye', 'Safeguard'],
  Ma: ['Concentrate', 'Mind Stremma', 'Luster Candy', 'Debilitate', 'Dekaja', 'Dekunda', 'Boon Boost', 'Boon Boost EX', 'Patra', 'Me Patra',
    'Fire Break', 'Ice Break', 'Elec Break', 'Force Break', 'Light Break', 'Dark Break'],
  Lu: ['Poison Adept', 'Poison Master', 'Curse Siphon', 'Great Curse Siphon'],
};

/**
 * The stat categories of a skill (update brief, 30 Nov). A skill can be in several:
 *   St  uses St for its attack; Attack buffs and debuffs      Vi  HP/MP raises, Resist/Null/Repel/Drain, Defense buffs/debuffs, taunts
 *   Ag  Tetrakarn and the like, Accuracy/Evasion buffs/debuffs, taunts
 *   Ma  scales with Ma; Attack buffs and debuffs; healing       Lu  can apply an ailment or instakill; mentions crits
 *   Pleroma counts for St and Ma.
 */
export function statCategories(s) {
  const out = new Set(), tags = tagsOfSkill(s);
  const text = `${s.effectPart || s.effect || ''} ${s.extra || ''}`, dmg = s.damageText || s.damage?.text || '';
  if (/\bSt\b/.test(dmg)) out.add('St');
  if (/\bMa\b/.test(dmg) || s.heal || /\bheal/i.test(text) || /^(Dia|Media|Recarm|Samarecarm)/.test(s.name)) out.add('Ma');
  if (tags.has('buff:Attack')) { out.add('St'); out.add('Ma'); }
  if (tags.has('buff:Defense') || /^(Resist|Null|Repel|Drain) /.test(s.name) || /^(Life|Mana) (Bonus|Gain|Surge)$/.test(s.name)) out.add('Vi');
  if (tags.has('buff:Accuracy')) out.add('Ag');
  if (/taunt/i.test(`${s.name} ${text}`)) { out.add('Vi'); out.add('Ag'); }
  // Instakill: its own "Instakill, … chance", or the Hama and Mudo spells (instakillChance)
  if (s.kind === 'ailment' || [...tags].some(t => t.startsWith('ail:')) || /instakill|dies outright|\bcrit/i.test(text)
    || (s.damage && s.kind !== 'passive' && instakillChance(s))) out.add('Lu');
  if (/Pleroma$/.test(s.name)) { out.add('St'); out.add('Ma'); }
  // Weakness implants belong to Vi (HP to push the roll), weakness readings to Ag (1 Dec)
  if (/kinesis$/.test(s.name)) out.add('Vi');
  if (/ Reading$/.test(s.name) || /\breveals the target's/i.test(text)) out.add('Ag');
  for (const [stat, names] of Object.entries(STAT_EXTRAS)) if (names.includes(s.name)) out.add(stat);
  // A skill no rule above sorts goes under St (Heavy Weight, Jian Qi and the like), so it isn't offered under every stat
  if (!out.size) out.add('St');
  return out;
}

/**
 * Picks one skill, weighted by the character's stats: each stat's range equals its value, one roll across the
 * ranges picks a category, and the skill comes from that category. Categories with nothing to offer drop out;
 * every skill sits in at least one category (St when nothing else fits), so no option is ever impossible.
 */
function weightedPick(list, stats) {
  if (!list.length) return null;
  const byStat = Object.fromEntries(STATS_ORDER.map(k => [k, []]));
  for (const s of list) { const cats = statCategories(s); for (const k of (cats.size ? cats : STATS_ORDER)) byStat[k].push(s); }
  const usable = STATS_ORDER.filter(k => byStat[k].length && (stats[k] || 0) > 0);
  if (!usable.length) return pick(list);
  let roll = rollDie(usable.reduce((n, k) => n + stats[k], 0));
  for (const k of usable) { if (roll <= stats[k]) return pick(byStat[k]); roll -= stats[k]; }
  return pick(list);
}
const STATS_ORDER = ['St', 'Vi', 'Ma', 'Ag', 'Lu'];

// ---------- passive families: a higher tier replaces a lower one ----------

/** {key, covers} for passives that come in tiers. Phys versions cover the three physical types. */
export function passiveFamily(name) {
  let m;
  if ((m = /^(Life|Mana) (Bonus|Gain|Surge)$/.exec(name))) return { keys: [`${m[1]}Boost`] };
  if ((m = /^(?:High )?(\w+) Pleroma$/.exec(name))) return { keys: m[1] === 'Phys' ? PHYS.map(p => `${p}Pleroma`) : [`${m[1]}Pleroma`] };
  if ((m = /^(Resist|Null|Repel|Drain) (\w+)$/.exec(name))) {
    const t = m[2];
    if (t === 'Phys') return { keys: PHYS.map(p => `${p}Def`) };
    return { keys: [`${t}Def`] };
  }
  const pairs = [[/^(Bloody|Murderous) Glee$/, 'Glee'], [/^(Beast|Dragon) Eye$/, 'Eye'], [/^(High )?Restore$/, 'Restore'],
    [/^Poison (Adept|Master)$/, 'PoisonDice'], [/^Boon Boost( EX)?$/, 'BoonBoost'], [/^Endur(e|ing Soul)$/, 'Endure'],
    [/^(Counter|Retaliate)$/, 'Counter'], [/^Heavy Weight (Powerhouse|Champion)$/, 'HeavyWeight'], [/^(Light )?Life Aid$/, 'LifeAid'], [/^(Light )?Mana Aid$/, 'ManaAid'], [/^(Great )?Curse Siphon$/, 'CurseSiphon'], [/^(Greater )?Martial Lore$/, 'MartialLore']];
  for (const [re, key] of pairs) if (re.test(name)) return { keys: [key] };
  return null;
}

function familyOverlap(a, b) {
  const fa = passiveFamily(a), fb = passiveFamily(b);
  return fa && fb && fa.keys.some(k => fb.keys.includes(k));
}

/** Known passives the candidate would replace (same family, lower tier) — or null if a known one is as good. */
function familyCheck(c, cand, data) {
  const replaces = [];
  for (const n of c.skills) {
    const s = data.skills.get(n.toLowerCase());
    if (!s || s.kind !== 'passive' || !familyOverlap(n, cand.name)) continue;
    const covers = passiveFamily(n).keys.length >= passiveFamily(cand.name).keys.length;
    if ((s.tier || 0) >= (cand.tier || 0) && covers) return null; // already as good
    if ((s.tier || 0) < (cand.tier || 0)) replaces.push(n);
  }
  return replaces;
}

// ---------- offers ----------

function hiddenOk(s, account) {
  if (!s.gmOnly) return true;
  const unlocked = account?.unlocked || {};
  return (s.element === 'Psy' && unlocked.Psy) || (s.element === 'Nuclear' && unlocked.Nuclear);
}

function pick(list) { return list.length ? list[rollDie(list.length) - 1] : null; }

/** The three offers for the character's next level. */
// Passives useful to anyone, the fallback for the passive slot: HP/MP raises, HP/MP regain, Auto buffs, Resist / Null
const UNIVERSAL_PASSIVE = /^((Life|Mana) (Bonus|Gain|Surge)|(Light )?(Life|Mana) Aid|Victory Cry|Auto-\w+|(Resist|Null) .+)$/;

export function buildOffers(c, data, account, level = c.level) {
  const cap = tierCap(level);
  const known = new Set(c.skills.map(n => n.toLowerCase()));
  const tags = tagsOfCombatant(c, data);
  const owned = c.skills.map(n => data.skills.get(n.toLowerCase())).filter(Boolean);
  // Only the current tier and the one below (a late-game character is never offered Agi)
  const base = [...data.skills.values()].filter(s => !s.unique && !s.basicAttack && typeof s.tier === 'number'
    && s.tier <= cap && s.tier >= cap - 1 && !known.has(s.name.toLowerCase()) && hiddenOk(s, account)
    && (s.kind !== 'passive' || (familyCheck(c, s, data) !== null && improvesDefense(c, s, data) && passiveUseful(c, s, owned))));
  const fits = s => {
    let own = [...tagsOfSkill(s)];
    // Resisting an ailment doesn't fit just because you inflict it
    if (/^(Resist|Null|Repel|Drain) /.test(s.name)) own = own.filter(t => !t.startsWith('ail:'));
    return own.some(t => tags.has(t));
  };
  // The fits slot: one 50% roll for a direct upgrade of a skill you own, when there is one
  const upgrades = base.filter(s => s.kind !== 'passive' && owned.some(o => isUpgrade(s, o)));
  const upgrade = upgrades.length && rollDie(2) === 1 ? weightedPick(upgrades, c.stats) : null;
  const active = upgrade || weightedPick(base.filter(s => s.kind !== 'passive' && fits(s)), c.stats);
  const fitting = base.filter(s => s.kind === 'passive' && fits(s) && s !== active);
  // Nothing fits (e.g. the one fitting Resist is an affinity the character already has): a passive anyone can use
  // instead (3 Dec): more HP or MP, getting them back, an Auto buff, or a Resist / Null. `base` already drops ones
  // that would do nothing (an affinity it already has, a Pleroma for an element it never uses).
  const universal = base.filter(s => s.kind === 'passive' && s !== active && UNIVERSAL_PASSIVE.test(s.name));
  const passive = weightedPick(fitting, c.stats) || weightedPick(universal, c.stats);
  const wild = weightedPick(base.filter(s => s !== active && s !== passive), c.stats);
  const upgraded = upgrade ? owned.find(o => isUpgrade(upgrade, o)) : null;
  return [
    active && { slot: upgraded ? `Upgrade of ${upgraded.name}` : 'Fits your skills', name: active.name },
    passive && { slot: fitting.includes(passive) ? 'Passive that fits' : 'Useful passive', name: passive.name },
    wild && { slot: 'Wildcard', name: wild.name },
  ].filter(Boolean);
}

// ---------- useless offers and direct upgrades (1 Dec) ----------

const single = s => targetClass(s) === 'foe';
function targetClass(s) {
  const t = `${s.target || ''} ${s.kind === 'recovery' ? s.effect || '' : ''}`.toLowerCase();
  if (/random/.test(t)) return 'random';
  if (/all foes|foes in|every foe|foes within/.test(t)) return 'foes';
  if (/all allies|every ally|allies within|allies on/.test(t)) return 'allies';
  if (/^self/.test(t.trim())) return 'self';
  if (/ally/.test(t)) return 'ally';
  return 'foe';
}

/**
 * Elements the character attacks with: its damaging skills and its basic attack, plus what its hits can turn into
 * (Jian Qi: FORCE, Divine Jian Qi: LIGHT, Absolute Wicker: DARK, Absolute Purity: LIGHT), whose Pleroma then counts.
 */
function attackElements(c, owned) {
  const els = new Set(owned.filter(s => s.damage || s.damageText).map(s => s.element).filter(Boolean));
  if (c.attackType) els.add(c.attackType);
  for (const s of owned) { const q = /can be used at range\. Used at range, the hit deals (\w+) damage/.exec(s.effect || ''); if (q) els.add(q[1]); }
  if (/^Absolute Wicker/.test(c.innate || '')) els.add('Dark');
  if (/^Absolute Purity/.test(c.innate || '')) els.add('Light');
  return els;
}

/** Passives that would do nothing for this character: Qi and Heavy Weight without the skills they change, Pleromas for elements it doesn't attack with. */
function passiveUseful(c, s, owned) {
  if (/Jian Qi$/.test(s.name)) return (c.attackType === 'Slash' && !c.gunAttack) || owned.some(o => o.kind === 'physical' && o.element === 'Slash' && ['foe', 'random'].includes(targetClass(o)));
  if (/^Heavy Weight /.test(s.name)) return owned.some(o => o.kind === 'physical' && o.element === 'Strike' && single(o));
  const pl = /^(?:High )?(\w+) Pleroma$/.exec(s.name);
  if (pl && pl[1] !== 'Heal') {
    const els = pl[1] === 'Phys' ? PHYS : [pl[1]];
    const mine = attackElements(c, owned);
    return els.some(e => mine.has(e));
  }
  return true;
}

const damageStat = s => s.damage?.stat || (/\bSt\b/.test(s.damageText || s.damage?.text || '') || s.stStrike ? 'St' : 'Ma');
const multiHit = s => !s.hits?.fixed || s.hits.fixed > 1;
const isImplant = s => /kinesis$/.test(s.name);
const implantElements = s => {
  const m = /rolled on the d20: ([^.|]+)/i.exec(s.effect || '') || /^Weakness to (\w+)/.exec(s.effect || '');
  if (/an element you pick/i.test(s.effect || '')) return null; // Pankinesis covers them all
  return m ? m[1].split(/,\s*|\s+or\s+/) : [];
};

/**
 * Whether `cand` is a direct upgrade of the owned skill `o`: a higher tier doing the same job.
 * Attacks: same kind, element, stat, target and single- or multi-hit (Agi → Agilao, Fire Raptorstrike → Fire Dracostrike).
 * Healing: same target. Implants: a higher one covering an element of the owned one (Pankinesis covers all).
 * Readings: any higher one. Anything else: same kind and target, keeping every tag of the owned skill (Taunt → Roar).
 */
export function isUpgrade(cand, o) {
  if (typeof cand.tier !== 'number' || typeof o.tier !== 'number' || cand.tier <= o.tier) return false;
  if (isImplant(o) || isImplant(cand)) {
    if (!isImplant(o) || !isImplant(cand)) return false;
    const ce = implantElements(cand), oe = implantElements(o);
    return ce === null || (oe !== null && ce.some(e => oe.includes(e)));
  }
  if (/ Reading$/.test(o.name) || / Reading$/.test(cand.name)) return / Reading$/.test(o.name) && / Reading$/.test(cand.name) && cand.kind === o.kind;
  const dmg = x => !!(x.damage || x.damageText);
  // Raptorstrike → Dracostrike → Tiamatstrike of one element is one line, even though the Tiamatstrike hits several times
  const strike = x => /(Raptor|Draco|Tiamat)strike$/.test(x.name);
  if (strike(o) && strike(cand)) return cand.element === o.element;
  if (dmg(o) || dmg(cand)) {
    return dmg(o) && dmg(cand) && cand.kind === o.kind && cand.element === o.element && damageStat(cand) === damageStat(o)
      && targetClass(cand) === targetClass(o) && multiHit(cand) === multiHit(o);
  }
  if (o.heal || cand.heal) return !!(o.heal && cand.heal) && targetClass(cand) === targetClass(o);
  if (cand.kind !== o.kind || targetClass(cand) !== targetClass(o)) return false;
  const ot = tagsOfSkill(o), ct = tagsOfSkill(cand);
  return ot.size > 0 && [...ot].every(t => ct.has(t));
}

// ---------- learning ----------

/**
 * Tries to learn a skill. A passive replaces a lower tier of its family in place.
 * Returns {done:true, replaced?} or {full:true} when the player has to pick a skill to replace.
 */
export function learnSkill(c, name, data, replaceName = null) {
  const s = data.skills.get(name.toLowerCase());
  if (!s) return { error: `Unknown skill ${name}` };
  if (c.skills.some(n => n.toLowerCase() === name.toLowerCase())) return { done: true, already: true };
  if (s.kind === 'passive') {
    const rep = familyCheck(c, s, data);
    if (rep && rep.length) {
      const i = c.skills.indexOf(rep[0]);
      c.skills[i] = s.name;
      c.skills = c.skills.filter(n => !rep.slice(1).includes(n));
      return { done: true, replaced: rep.join(', ') };
    }
  }
  if (replaceName) {
    const i = c.skills.indexOf(replaceName);
    if (i >= 0) { c.skills[i] = s.name; return { done: true, replaced: replaceName }; }
  }
  if (c.skills.length < slotsFor(c.level)) { c.skills.push(s.name); return { done: true }; }
  return { full: true };
}

// ---------- level steps ----------

/** Raises max HP/MP and adds the gain to current HP/MP. */
function withGrowth(c, data, fn) {
  const hp0 = maxHp(c, data), mp0 = maxMp(c, data);
  fn();
  const dh = maxHp(c, data) - hp0, dm = maxMp(c, data) - mp0;
  if (!c.down) c.hp = Math.min(maxHp(c, data), c.hp + Math.max(0, dh));
  c.mp = Math.min(maxMp(c, data), c.mp + Math.max(0, dm));
  return { hp: dh, mp: dm };
}

/** Character: +1 level, the free point and the loop point. Returns {loopStat, gains}. */
export function levelUpCharacter(c, freeStat, data) {
  const loopStat = LOOP[(c.loop || 0) % LOOP.length];
  const gains = withGrowth(c, data, () => {
    c.level += 1;
    c.stats[freeStat] += 1;
    c.stats[loopStat] += 1;
    c.loop = ((c.loop || 0) + 1) % LOOP.length;
  });
  return { loopStat, gains };
}

/**
 * Inspiring Leader (Orthrus): at each level-up the player may take 1 random skill instead of the one the list gives.
 * Drawn like a character's offers: the active or the passive slot at random, never the wildcard.
 */
export const hasInspiringLeader = d => (d.skills || []).some(n => n.toLowerCase() === 'inspiring leader');
function randomSkillFor(d, data, account) {
  const slots = buildOffers(d, data, account, d.level).filter(o => o.slot !== 'Wildcard');
  return pick(slots)?.name || null;
}

/**
 * Demon: +1 level with growth rolls; tries to learn that level's skills. Returns {growth, learned, waiting, offers}.
 * With Inspiring Leader nothing is learned here: `offers` holds the list skill and the random one to choose between
 * ({id, skill, alt}), for the New skill screen.
 */
export function levelUpDemon(d, data, account = null) {
  const card = data.demons.get((d.demon || d.name).toLowerCase());
  const growth = [];
  const gains = withGrowth(d, data, () => {
    d.level += 1;
    const rolls = 2;
    for (let i = 0; i < rolls; i++) {
      if (card?.growth?.length) { const g = rollGrowth(card); if (g.stat) { d.stats[g.stat]++; growth.push(g); } }
    }
  });
  const learned = [], waiting = [], offers = [];
  const entries = (card?.skillsByLevel || []).filter(x => x.level === d.level);
  if (hasInspiringLeader(d)) {
    let alt = randomSkillFor(d, data, account);
    if (entries.some(e => e.skill === alt)) alt = null;
    entries.forEach((e, i) => offers.push({ id: d.id, skill: e.skill, ...(i === 0 && alt ? { alt } : {}) }));
    if (!entries.length && alt) offers.push({ id: d.id, skill: alt });
  } else {
    for (const e of entries) {
      const r = learnSkill(d, e.skill, data);
      if (r.done && !r.already) learned.push(r.replaced ? `${e.skill} (replaces ${r.replaced})` : e.skill);
      if (r.full) waiting.push(e.skill);
    }
  }
  return { growth, learned, waiting, offers, gains };
}

/** Demons that level with the owner this time: those below the owner's (new) level. */
export function demonsToLevel(account) {
  return account.demons.filter(d => d && d.level < account.character.level);
}
