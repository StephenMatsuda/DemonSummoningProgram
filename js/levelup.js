// Level-ups (Core Rules: Levelling, New skills for players; build spec: Level-ups).
//
// Player character, per level: 1 free stat point, 1 point round the loop St → Vi → Ma → Ag → Lu, then
// 1 of 3 offered skills: an active and a passive that fit what they already use, and a wildcard.
// A skill fits when it shares a damage type, an ailment or a buff stage with the character's skills or innate skill
// (not the basic attack). Offers come from the current tier and the one below (tier 1 from 1, 2 from 5, 3 from 10,
// 4 from 20), and the character's stats weight which kind of skill comes up (statCategories, weightedPick).
// Demons gain a level whenever their owner does, up to the owner's level: growth roll (+1 more on even
// levels) and the skills their list gives at that level.

import { PHYS, ELEMENTS, AILMENTS, AILMENT_ALIASES, BUFF_WORDS, HIDDEN_ELEMENTS } from './rules/constants.js';
import { slotsFor, maxHp, maxMp, rollGrowth, LOOP, innateOf, improvesDefense } from './model.js';
import { rollDie } from './engine/dice.js';

export function tierCap(level) {
  return level >= 20 ? 4 : level >= 10 ? 3 : level >= 5 ? 2 : 1;
}

// ---------- tags: what a skill "mentions" ----------

const WORD = w => new RegExp(`\\b${w}\\b`, 'i');
const ELEMENT_WORDS = ELEMENTS.filter(e => !HIDDEN_ELEMENTS.includes(e));
const AILMENT_WORDS = [...AILMENTS, 'Madness', ...Object.keys(AILMENT_ALIASES)];

/** Tags of one text: "el:Fire", "ail:Poison", "buff:Attack". */
export function tagsOfText(text) {
  const tags = new Set();
  if (!text) return tags;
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
  return tags;
}

export function tagsOfSkill(s) {
  // "Exists for Slash, Thrust, …" lists the whole family, not what this one skill does.
  const effect = (s.effectPart || s.effect || '').replace(/Exists for [^.|]*\.?/gi, '').replace(/Exists for the same elements\.?/gi, '');
  const tags = tagsOfText([s.name, effect, s.extra, s.damageText].filter(Boolean).join(' '));
  if (s.element) tags.add(`el:${s.element}`);
  if (s.inflicts) tags.add(`ail:${s.inflicts}`);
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
    'Light Life Aid', 'Life Aid', 'Light Mana Aid', 'Mana Aid', 'Victory Cry'],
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
  if (s.kind === 'ailment' || [...tags].some(t => t.startsWith('ail:')) || /instakill|dies outright|\bcrit/i.test(text)
    || (s.damage && ['Light', 'Dark'].includes(s.element))) out.add('Lu');
  if (/Pleroma$/.test(s.name)) { out.add('St'); out.add('Ma'); }
  for (const [stat, names] of Object.entries(STAT_EXTRAS)) if (names.includes(s.name)) out.add(stat);
  return out;
}

/**
 * Picks one skill, weighted by the character's stats: each stat's range equals its value, one roll across the
 * ranges picks a category, and the skill comes from that category. Categories with nothing to offer drop out;
 * a skill in no category can come up under any stat, so no option is ever impossible.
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
export function buildOffers(c, data, account, level = c.level) {
  const cap = tierCap(level);
  const known = new Set(c.skills.map(n => n.toLowerCase()));
  const tags = tagsOfCombatant(c, data);
  // Only the current tier and the one below (a late-game character is never offered Agi)
  const base = [...data.skills.values()].filter(s => !s.unique && !s.basicAttack && typeof s.tier === 'number'
    && s.tier <= cap && s.tier >= cap - 1 && !known.has(s.name.toLowerCase()) && hiddenOk(s, account)
    && (s.kind !== 'passive' || (familyCheck(c, s, data) !== null && improvesDefense(c, s, data))));
  const fits = s => [...tagsOfSkill(s)].some(t => tags.has(t));
  const active = weightedPick(base.filter(s => s.kind !== 'passive' && fits(s)), c.stats);
  const passive = weightedPick(base.filter(s => s.kind === 'passive' && fits(s) && s !== active), c.stats);
  const wild = weightedPick(base.filter(s => s !== active && s !== passive), c.stats);
  return [
    active && { slot: 'Fits your skills', name: active.name },
    passive && { slot: 'Passive that fits', name: passive.name },
    wild && { slot: 'Wildcard', name: wild.name },
  ].filter(Boolean);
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

/** Demon: +1 level with growth rolls; tries to learn that level's skills. Returns {growth, learned, waiting}. */
export function levelUpDemon(d, data) {
  const card = data.demons.get((d.demon || d.name).toLowerCase());
  const growth = [];
  const gains = withGrowth(d, data, () => {
    d.level += 1;
    const rolls = d.level % 2 === 0 ? 2 : 1;
    for (let i = 0; i < rolls; i++) {
      if (card?.growth?.length) { const g = rollGrowth(card); if (g.stat) { d.stats[g.stat]++; growth.push(g); } }
    }
  });
  const learned = [], waiting = [];
  for (const e of (card?.skillsByLevel || []).filter(x => x.level === d.level)) {
    const r = learnSkill(d, e.skill, data);
    if (r.done && !r.already) learned.push(r.replaced ? `${e.skill} (replaces ${r.replaced})` : e.skill);
    if (r.full) waiting.push(e.skill);
  }
  return { growth, learned, waiting, gains };
}

/** Demons that level with the owner this time: those below the owner's (new) level. */
export function demonsToLevel(account) {
  return account.demons.filter(d => d && d.level < account.character.level);
}
