// Level-ups (Core Rules: Levelling, New skills for players; build spec: Level-ups).
//
// Player character, per level: 1 free stat point, 1 point round the loop St → Vi → Ma → Ag → Lu, then
// 1 of 3 offered skills: an active and a passive that fit what they already use, and a wildcard.
// A skill fits when it shares a damage type, an ailment or a buff stage with the character's skills, innate
// or basic attack. Offers stay within the tier the level allows: tier 1 from 1, 2 from 5, 3 from 10, 4 from 20.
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
  if (c.attackType) tags.add(`el:${c.attackType}`);
  return tags;
}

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
    [/^(Counter|Retaliate)$/, 'Counter'], [/^(Light )?Life Aid$/, 'LifeAid'], [/^(Light )?Mana Aid$/, 'ManaAid'], [/^(Great )?Curse Siphon$/, 'CurseSiphon']];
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
  const base = [...data.skills.values()].filter(s => !s.unique && !s.basicAttack && typeof s.tier === 'number'
    && s.tier <= cap && !known.has(s.name.toLowerCase()) && hiddenOk(s, account)
    && (s.kind !== 'passive' || (familyCheck(c, s, data) !== null && improvesDefense(c, s, data))));
  const fits = s => [...tagsOfSkill(s)].some(t => tags.has(t));
  const active = pick(base.filter(s => s.kind !== 'passive' && fits(s)));
  const passive = pick(base.filter(s => s.kind === 'passive' && fits(s) && s !== active));
  const wild = pick(base.filter(s => s !== active && s !== passive));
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
