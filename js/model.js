// Characters and demons: what's stored in a save, and the values worked out from it.
//
// A combatant in the save:
//   { id, kind:'character'|'demon', name, demon (roster name, demons only), origin and boundDemon (character only; a Nahobino's own demon's name),
//     level, stats:{St,Vi,Ma,Ag,Lu}, hp, mp, skills:[names], innate, attackType, gunAttack,
//     baseAffinities:{Fire:'Weak'}, baseAilments:{Charm:'Resist'}, buffs:{Attack,Defense,Accuracy},
//     ailments:[], ongoing:{charge,concentrate,criticalEye,hygeianCup,taunt,tetrakarn,makarakarn},
//     down:false, loop:0 (character's stat loop position), image (character's picture) }

import { STATS, BAR_ELEMENTS, HIDDEN_ELEMENTS, CARD_AILMENTS, ELEMENTAL_AILMENTS } from './rules/constants.js';
import { passiveEffects } from './engine/effects.js';
import { getInnate } from './rules/parse.js';
import { rollDie } from './engine/dice.js';

export const LOOP = ['St', 'Vi', 'Ma', 'Ag', 'Lu'];

export function slotsFor(level) {
  return 5 + (level >= 8 ? 1 : 0) + (level >= 16 ? 1 : 0) + (level >= 24 ? 1 : 0);
}

export function skillObjects(c, data) {
  const own = (c.skills || []).map(n => data.skills.get(n.toLowerCase())).filter(Boolean);
  // The equipped weapon's skill: there while it is held, without a skill slot
  const w = weaponSkill(c, data);
  return w && !own.includes(w) ? [...own, w] : own;
}

// ---------- weapons (Core Rules: Weapons) ----------

// Templates that attack with their body (by origin and attack type; Mr. Black is an Animal with claws): that attack
// needs no bag space and is always there
const NATURAL = { fiend: { Strike: 'Fists' }, demon: { Slash: 'Claws' }, animal: { Thrust: 'Bite', Slash: 'Claws' } };
export const UNARMED = { name: 'Unarmed', type: 'Strike', gun: false, count: 1, size: 4, hits: { fixed: 1, text: '1' }, skill: null };
export const commonWeapon = (type, gun) => (gun ? 'Common Pistol' : { Slash: 'Common Sword', Thrust: 'Common Spear', Strike: 'Common Bat' }[type] || 'Common Bat');

export const equippedWeapon = (c, data) => (c.weapon ? data.weapons?.get(c.weapon.toLowerCase()) || null : null);
export function weaponSkill(c, data) {
  const w = equippedWeapon(c, data);
  return w?.skill ? data.skills.get(w.skill.toLowerCase()) || null : null;
}
/** What the basic attack rolls with: the weapon, unarmed, or null (natural attack or a demon: the Skills tab's Attack). */
export function attackWeapon(c, data) {
  if (c.kind !== 'character') return null;
  return equippedWeapon(c, data) || (c.natural || c.weapon === undefined ? null : UNARMED);
}

/** Gives a new or older character its weapon fields. Returns the Common weapon's name when it has to go into the bag. */
function armCharacter(c) {
  if (c.weapon !== undefined) return null;
  const label = !c.gunAttack && NATURAL[String(c.origin).toLowerCase()]?.[c.attackType];
  if (label) { c.natural = { type: c.attackType, label }; c.weapon = null; return null; }
  c.weapon = commonWeapon(c.attackType, c.gunAttack);
  return c.weapon;
}

/** Saves from before weapons: the character gets the Common weapon of its attack, in the bag and equipped. */
export function ensureWeapons(account, data) {
  const name = armCharacter(account.character);
  if (name) account.bag.items[name] = (account.bag.items[name] || 0) + 1;
  syncWeapon(account, data);
  return account;
}

/** The weapons in the bag, plus the natural attack: what the character can switch between. */
export function weaponChoices(account, data) {
  const carried = Object.keys(account.bag.items).filter(n => account.bag.items[n] > 0 && data.weapons?.has(n.toLowerCase())).sort((a, b) => a.localeCompare(b));
  return account.character.natural ? [null, ...carried] : carried;
}

/** Equips a carried weapon (null: the natural attack, or unarmed). The attack type follows the weapon. */
export function equipWeapon(account, data, name) {
  const c = account.character;
  const w = name ? data.weapons.get(name.toLowerCase()) : null;
  c.weapon = w ? w.name : null;
  c.attackType = w ? w.type : c.natural?.type || UNARMED.type;
  c.gunAttack = !!w?.gun;
}

/** A weapon that left the bag (or is unknown to this phone's rules) can't stay equipped. */
export function syncWeapon(account, data) {
  const c = account.character, choices = weaponChoices(account, data);
  const ok = c.weapon ? choices.includes(c.weapon) : c.natural || !choices.length;
  if (!ok) equipWeapon(account, data, choices[0] ?? null);
}
export function passivesOf(c, data) {
  return skillObjects(c, data).filter(s => s.kind === 'passive');
}

/** HP = 10 + Vi × 3 + Level × 4, MP = 5 + Ma × 2 + Level × 2, plus Life/Mana passives (highest only). */
export function maxHp(c, data) {
  const per = Math.max(0, ...passivesOf(c, data).map(p => passiveEffects(p).stats.hpPerLevel || 0));
  return 10 + c.stats.Vi * 3 + c.level * 4 + per * c.level;
}
export function maxMp(c, data) {
  const per = Math.max(0, ...passivesOf(c, data).map(p => passiveEffects(p).stats.mpPerLevel || 0));
  return 5 + c.stats.Ma * 2 + c.level * 2 + per * c.level;
}

const RANK = { Weak: 0, Neutral: 1, Resist: 2, Null: 3, Repel: 4, Drain: 5 };

/** Element affinities after defense passives. A passive sets the affinity unless the card's is already better. */
export function affinities(c, data) {
  const out = {};
  for (const e of [...BAR_ELEMENTS, ...HIDDEN_ELEMENTS]) out[e] = (c.baseAffinities || {})[e] || 'Neutral';
  for (const p of passivesOf(c, data)) {
    for (const [e, a] of Object.entries(passiveEffects(p).defense.elements)) {
      if (out[e] === 'Weak' || RANK[a] > RANK[out[e]]) out[e] = a;
    }
  }
  return out;
}

/** Ailment affinities: the card's six, Burning/Shock/Frozen from Fire/Elec/Ice, then passives. */
export function ailmentAffinities(c, data) {
  const out = {};
  const base = c.baseAilments || {};
  for (const a of CARD_AILMENTS) out[a] = base[a] || 'Neutral';
  const el = c.kind === 'demon' ? (c.baseAffinities || {}) : {};
  for (const [ail, element] of Object.entries(ELEMENTAL_AILMENTS)) {
    const e = el[element];
    out[ail] = base[ail] || (['Null', 'Repel', 'Drain'].includes(e) ? 'Null' : e === 'Resist' ? 'Resist' : 'Neutral');
  }
  for (const p of passivesOf(c, data)) {
    for (const [a, v] of Object.entries(passiveEffects(p).defense.ailments)) {
      const val = v === 'Resist' ? 'Resist' : 'Null';
      if (RANK[val] > RANK[out[a] || 'Neutral'] || out[a] === 'Weak') out[a] = val;
    }
  }
  return out;
}

/**
 * False for a Resist/Null/Repel/Drain passive that wouldn't change any of the combatant's affinities
 * (its card or earlier passives already cover it), so it's never offered. Other skills: true.
 */
export function improvesDefense(c, skill, data) {
  if (!/^(Resist|Null|Repel|Drain) /.test(skill.name)) return true;
  const { elements, ailments } = passiveEffects(skill).defense;
  if (!Object.keys(elements).length && !Object.keys(ailments).length) return true; // not understood: don't hide it
  const el = affinities(c, data), ail = ailmentAffinities(c, data);
  const better = (now, a) => now === 'Weak' || RANK[a] > RANK[now || 'Neutral'];
  return Object.entries(elements).some(([e, a]) => better(el[e], a))
    || Object.entries(ailments).some(([a, v]) => better(ail[a], v === 'Resist' ? 'Resist' : 'Null'));
}

export function innateOf(c, data) {
  if (!c.innate) return null;
  const found = getInnate(data, c.innate);
  if (found) return found;
  // A demon saved before its card's innate was renamed: it takes the card's innate (saved with the next change)
  const card = c.kind === 'demon' ? data.demons.get((c.demon || c.name).toLowerCase()) : null;
  const now = card?.innate ? getInnate(data, card.innate) : null;
  if (now) { c.innate = card.innate; return now; }
  return { name: c.innate, effect: '' };
}

export function newId() { return Math.random().toString(36).slice(2, 10); }

function freshState() {
  return { buffs: { Attack: 0, Defense: 0, Accuracy: 0 }, ailments: [], ongoing: {}, down: false };
}

/** A new player character from character creation. */
export function createCharacter({ name, origin, boundDemon, stats, weak, resists, skills, innate, attackType, gunAttack, level = 1, loop = 0 }, data) {
  const og = data.origins.get(origin.toLowerCase());
  const baseAffinities = {};
  if (weak) baseAffinities[weak] = 'Weak';
  for (const r of resists || []) baseAffinities[r] = 'Resist';
  const c = {
    id: newId(), kind: 'character', name, origin: og.origin || og.name, ...(boundDemon ? { boundDemon } : {}), level, stats: { ...stats },
    skills: skills.slice(0, slotsFor(level)), innate: innate || og.innate, attackType: attackType || og.attack, gunAttack: attackType ? !!gunAttack : og.gunAttack,
    baseAffinities, baseAilments: {}, loop, ...freshState(),
  };
  armCharacter(c);
  c.hp = maxHp(c, data); c.mp = maxMp(c, data);
  return c;
}

/** Rolls a demon's d20 growth table once and returns the stat it lands on. */
export function rollGrowth(d) {
  const r = rollDie(20);
  const g = d.growth.find(x => r >= x.from && r <= x.to);
  return { roll: r, stat: g ? g.stat : null };
}

/**
 * A demon from its card, at `level` (at least its card level). Levels above the card are grown with the
 * growth table (2 rolls a level). Skills: the named ones, or the latest it has learned
 * by that level that fit its slots.
 */
export function createDemon(data, demonName, level, namedSkills = null) {
  const d = data.demons.get(demonName.toLowerCase());
  if (!d) throw new Error(`Unknown demon: ${demonName}`);
  const lvl = Math.max(level || d.level, d.level);
  const stats = { ...d.stats };
  const growthLog = [];
  for (let L = d.level + 1; L <= lvl; L++) {
    for (let k = 0; k < 2; k++) { const g = rollGrowth(d); if (g.stat) { stats[g.stat]++; growthLog.push({ level: L, ...g }); } }
  }
  const learned = d.skillsByLevel.filter(e => e.level <= lvl).map(e => e.skill);
  const unique = [...new Set(learned)];
  const skills = namedSkills && namedSkills.length ? namedSkills : unique.slice(-slotsFor(lvl));
  const c = {
    id: newId(), kind: 'demon', name: d.name, demon: d.name, level: lvl, stats, skills,
    innate: d.innate, attackType: d.attack, gunAttack: false,
    baseAffinities: { ...d.affinities }, baseAilments: { ...d.ailments }, gmOnly: !!d.gmOnly, ...freshState(),
  };
  c.hp = maxHp(c, data); c.mp = maxMp(c, data);
  return { demon: c, growthLog };
}

/** A new account with its character. */
export function createAccount(name, character) {
  return {
    name, version: 0, character, demons: [null, null, null, null, null, null], slotsOpen: 2,
    bag: { capacity: 5, items: character.weapon ? { [character.weapon]: 1 } : {} }, macca: 0, field: 'character', unlocked: {}, inbox: [], doneCommands: [],
  };
}

export function bagCount(account) {
  return Object.values(account.bag.items).reduce((s, n) => s + (n > 0 ? n : 0), 0);
}

// GM mode (/gm): unlimited demons, and every item in the bag is endless (stored as 1, never used up).
/** "3/5", or "∞" for a GM-mode bag. */
export const bagLabel = account => (account.gm ? '∞' : `${bagCount(account)}/${account.bag.capacity}`);
/** How many of an item to show: the count, or ∞ in GM mode. */
export const itemCount = (account, n) => (account.gm ? '∞' : String(n));

/** Puts a new demon into the first open empty slot (GM mode: at the end, no limit). Returns false when every open slot is full. */
export function addDemon(account, demon) {
  if (account.gm) { account.demons.push(demon); account.slotsOpen = account.demons.length; return true; }
  const slot = account.demons.findIndex((d, i) => !d && i < account.slotsOpen);
  if (slot < 0) return false;
  account.demons[slot] = demon;
  return true;
}

/** Drops bag entries that aren't a positive count (NaN or 0). Returns whether anything changed. */
export function cleanBag(account) {
  let changed = false;
  for (const [k, n] of Object.entries(account.bag.items)) {
    if (!(n > 0) || !Number.isFinite(n)) { delete account.bag.items[k]; changed = true; }
    else if (!Number.isInteger(n)) { account.bag.items[k] = Math.floor(n); changed = true; }
  }
  return changed;
}

// Skills the rules renamed: a save that still has the old name gets the new one when the account is opened or
// replaced by /set, so the skill isn't lost. Old name (lowercase) → new name.
const RENAMED_SKILLS = { 'crimson moon sword art': 'Crimson Sword', 'roar': 'Fierce Roar' }; // 2026-12-04 shorter for level-up cards; Roar is Fierce Roar in SMT V (2026-12-18)
/**
 * The Bludgeon damage type is called Strike since 2026-12-19. Moves anything saved under the old name over (affinities,
 * attack type, skill names, made-up skills), in place. The player's own notes are left as written.
 */
export function renameOldElement(v) {
  const word = s => s.replace(/BLUDGEON/g, 'STRIKE').replace(/Bludgeon/g, 'Strike').replace(/bludgeon/g, 'strike');
  if (typeof v === 'string') return word(v);
  if (Array.isArray(v)) v.forEach((x, i) => { v[i] = renameOldElement(x); });
  else if (v && typeof v === 'object') {
    for (const k of Object.keys(v)) {
      if (k === 'notes') continue;
      const value = renameOldElement(v[k]), key = word(k);
      if (key !== k) delete v[k];
      v[key] = value;
    }
  }
  return v;
}

export function renameOldSkills(account) {
  renameOldElement(account);
  const fix = n => RENAMED_SKILLS[String(n).toLowerCase()] || n;
  for (const c of allCombatants(account)) if (Array.isArray(c.skills)) c.skills = c.skills.map(fix);
  for (const o of account.skillOffers || []) if (o.skill) o.skill = fix(o.skill);
  return account;
}

export function allCombatants(account) {
  return [account.character, ...account.demons.filter(Boolean)];
}

export function findCombatant(account, id) {
  return allCombatants(account).find(c => c.id === id) || null;
}

export function isGun(c) { return c.gunAttack; }
export { STATS };

/** Skill names with actions first and passives after, each group in learned order (character screen, replace lists). */
export function actionsFirst(names, data) {
  const passive = n => data.skills.get(String(n).toLowerCase())?.kind === 'passive';
  return [...names].sort((a, b) => passive(a) - passive(b));
}

/**
 * Older saves: a character whose named build now has a demon of its own (Edmund Graves: Nahobino with Puck) takes
 * that origin and demon. Returns true when something changed.
 */
export function catchUpNamedBuild(account, data) {
  const c = account?.character;
  if (!c || c.boundDemon) return false;
  const nt = [...data.origins.values()].find(o => o.named && o.boundDemon && o.name.toLowerCase() === (c.name || '').toLowerCase());
  if (!nt) return false;
  c.origin = nt.origin; c.boundDemon = nt.boundDemon;
  return true;
}
