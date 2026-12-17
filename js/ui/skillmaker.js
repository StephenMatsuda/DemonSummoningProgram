// Skill maker (GM screen): the GM writes a unique skill in a short form, sees how the app reads it, saves it on their
// phone and gives it to a character or demon. The skill is written as a row of the matching Skills-tab table and read
// the normal way (addCustomSkill), so it behaves like the skills from the rules. A copy travels to the player inside
// the command that offers it (/addskill, then /skill), and the player's save keeps it.
//
// Extras are picked from the effects the engine already understands (engine/effects.js: skillExtras). Their wording
// is written for the GM automatically and can be edited; the engine reads the final text, so edited wording is what counts.

import { mount, esc, dialog, toast } from './dom.js';
import { addCustomSkill, CUSTOM_KINDS, CUSTOM_SHAPES, shapeIsSized, customShapeText } from '../rules/parse.js';
import { STATS, PHYS, AILMENTS, HIDDEN_AILMENTS, ELEMENTAL_AILMENTS } from '../rules/constants.js';
import { summarize } from '../summary.js';
import { skillExtras } from '../engine/effects.js';
import { supportEffect, ONGOING_LABEL } from '../apply.js';
import { reachOf } from '../engine/reach.js';
import { loadGmSkills, saveGmSkills } from '../store.js';

const TARGETS = ['1 foe', 'All foes', 'A random foe per hit', '1 ally', 'All allies', 'Self', 'Lowest HP on the field'];
const ALL_AILMENTS = [...AILMENTS, ...HIDDEN_AILMENTS];
const CHANCES = ['low', 'medium', 'high'];

const WEAK_ELEMS = [...PHYS, 'Fire', 'Ice', 'Elec', 'Force', 'Light', 'Dark', 'Psy', 'Nuclear'];
const WEAK_PICKS = ['weak', 'weakrand', 'weakpick'];
const andList = (l, word = 'and') => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} ${word} ${l[l.length - 1]}`);
/** How long an implanted weakness holds, and whether it beats a Null (Pankinesis and Lost Wall wording). */
const weakTail = s => `${s.last === 'round' ? '. It lasts for every hit of that element until the end of the current round' : ''}${s.onnull === 'yes' ? '. It works on a Null too: the Null becomes Weak' : ''}`;
const elemsOf = s => WEAK_ELEMS.filter(e => (s.list || []).includes(e));

// Extras without odds. f = the little inputs each one needs; text = the wording the engine reads.
const EXTRAS = {
  crit: { label: 'Crit range up', f: ['n'], def: { n: '2' }, text: s => `+${s.n || 1} crit range` },
  tohit: { label: 'Harder to hit with', f: ['n'], def: { n: '5' }, text: s => `−${s.n || 1} to hit` },
  crit3: { label: 'Crits roll the dice three times', f: [], text: () => 'Crits roll the dice three times' },
  always: { label: 'Always crits', f: [], text: () => 'Always crits' },
  cancrit: { label: 'Can crit', f: [], text: () => 'Can crit' },
  pierce: { label: 'Pierce (ignores Resist, Null and Drain)', f: [], text: () => 'Pierce' },
  twice: { label: 'Dice rolled twice if the target has…', f: ['ailment'], def: { ailment: 'Sleep' }, text: s => `Dice rolled twice if the target is ${s.ailment}` },
  lowhp: { label: 'Fewer dice while you are below half HP', f: ['dice'], def: { count: '2', size: '8' }, text: s => `Only ${s.count || 1}d${s.size || 8} while you're below half HP` },
  casts: { label: 'Also casts another skill', f: ['skill', 'who'], def: { skill: 'Rakunda', who: 'the target' }, text: s => `Also casts ${s.skill || 'Rakunda'} on ${s.who === 'all foes' ? 'all foes' : 'the target'}` },
  after: { label: 'Afterwards you get Charge or Concentrate', f: ['buff'], def: { buff: 'Charge' }, text: s => `Afterwards you get ${s.buff}` },
  strip: { label: "Removes the targets' buffs", f: [], text: () => "Removes the targets' buffs" },
  drainhp: { label: 'You heal the damage dealt', f: [], text: () => 'You heal that much HP' },
  drainboth: { label: 'Damage drained as both HP and MP', f: [], text: () => 'Drained as both HP and MP' },
  mpdrain: { label: 'Target loses MP and you regain it', f: ['dice', 'stat'], def: { count: '1', size: '6', stat: 'Ma' }, text: s => `The target loses ${s.count || 1}d${s.size || 6} + ${s.stat || 'Ma'} MP and you regain that much` },
  nodmg: { label: 'Deals no HP damage', f: [], text: () => 'Deals no HP damage' },
  reads: { label: 'Reveals the target’s affinities', f: ['reads'], def: { reads: 'weaknesses' }, text: s => `Reveals the target's ${s.reads === 'whole affinity chart' ? 'whole affinity chart' : 'weaknesses'}` },
  nat20: { label: 'Natural 20 kills outright', f: [], text: () => 'Separate d20: on a natural 20 the target dies outright' },
  weakafter: { label: 'Leaves the target Weak to…', f: ['wlist'], def: { list: ['Thrust'] }, table: true, last: true,
    text: s => {
      const l = WEAK_ELEMS.filter(e => (s.list || []).includes(e));
      if (!l.length) return '';
      const hit = l.length === 1 ? `${l[0]} hit` : l.every(e => PHYS.includes(e)) ? 'physical hit' : 'hit of one of those';
      return `Afterwards the target counts as Weak to ${andList(l)} for the next ${hit}, until the end of your side's next round. Null, Repel and Drain still work`;
    } },
};
// Extras with odds: the chance word is low, medium or high
const ODDS = {
  instakill: { label: 'Instakill', f: ['chance'], def: { chance: 'medium' }, text: s => `Instakill, ${s.chance} chance` },
  randomail: { label: 'Random ailment from a list', f: ['chance', 'list'], def: { chance: 'medium', list: ['Poison', 'Sleep', 'Confusion', 'Charm', 'Seal', 'Mirage'] },
    text: s => {
      const l = ALL_AILMENTS.filter(a => (s.list || []).includes(a));
      if (l.length < 2) return l.length ? `Secondary ${l[0]}, ${s.chance} chance` : '';
      return `Secondary ailment, ${s.chance} chance. Roll d${l.length} for which: ${l.map((a, i) => `${i + 1} ${a}`).join(' · ')}`;
    } },
  secondary: { label: 'Ailment on the target', f: ['ailment', 'chance', 'adice'], def: { ailment: 'Confusion', chance: 'medium', adice: '' },
    text: s => {
      const dice = /^\d+d\d+$/i.test((s.adice || '').trim()) ? ` (${s.adice.trim()})` : '';
      // Burning, Shock and Frozen are written without "Secondary", as the rules do
      return ELEMENTAL_AILMENTS[s.ailment] ? `${s.ailment}${dice}, ${s.chance} chance` : `Secondary ${s.ailment}${dice}, ${s.chance} chance`;
    } },
};

// ---- Ailment, support and recovery skills: the effects the app knows how to read ----
// Each pick writes one clause in the rules' own wording; the clauses are joined into the effect text the engine reads
// (apply.js reads stages, cures, Charge-type markers; engine/effects.js reads the ailment rolls). `table: true` marks
// the ones the app only shows as text, for you to settle at the table. `first` clauses must open the text (a heal does).
const STAGE_STATS = ['Attack', 'Defense', 'Accuracy and Evasion', 'All three'];
const SIX = ['Fire', 'Ice', 'Elec', 'Force', 'Light', 'Dark'];
const BLOCKABLE = ['Physical', 'Slash', 'Thrust', 'Bludgeon', ...SIX];
const nd = s => `${s.count || 1}d${s.size || 8}`;
const whom = f => (/all allies/i.test(f.target) ? 'every ally on the field' : /self/i.test(f.target) ? 'yourself' : '1 ally');
const SUP_TARGETS = ['1 foe', 'All foes', '1 ally', 'All allies', 'Self'];
const SUP = {
  heal: { group: 'Recovery', label: 'Heal HP (dice + stat)', first: true, f: ['dice', 'stat'], def: { count: '2', size: '8', stat: 'Ma' }, text: (s, f) => `Heal ${whom(f)} ${nd(s)} + ${s.stat || 'Ma'}` },
  fullheal: { group: 'Recovery', label: 'Heal to full HP', first: true, f: [], text: (s, f) => `Heal ${whom(f)} to full HP` },
  cure: { group: 'Recovery', label: 'Cure all ailments', f: [], text: (s, f) => `Cure all ailments on ${whom(f)}` },
  revive: { group: 'Recovery', label: 'Revive a downed ally', f: ['rev'], def: { rev: 'half' }, text: s => `Revive a Dying character or a knocked-out demon at ${s.rev === 'full' ? 'full HP' : 'half its max HP'}` },
  stage: { group: 'Buffs and debuffs', label: 'Raise or lower a stat by stages', f: ['bstat', 'dir', 'stages'], def: { bstat: 'Attack', dir: '+', stages: '1' }, text: s => `${s.bstat || 'Attack'} ${s.dir === '−' ? '−' : '+'}${s.stages === '2' ? 2 : 1} stage${s.stages === '2' ? 's' : ''}` },
  clear: { group: 'Buffs and debuffs', label: 'Remove all buffs or debuffs', f: ['clr'], def: { clr: 'debuffs' }, text: s => `Remove all ${s.clr === 'buffs' ? 'buffs' : 'debuffs'}` },
  double: { group: 'Support', label: 'Next attack deals double damage', f: ['own', 'ptype'], def: { own: 'self', ptype: 'physical' }, text: s => `${s.own === 'ally' ? "One ally's" : 'Your'} next ${s.ptype === 'magic' ? 'magic' : 'physical'} attack deals double damage` },
  criteye: { group: 'Support', label: 'Next physical attack gets +3 crit range', f: [], text: () => 'Your next physical attack gets +3 crit range' },
  hygeian: { group: 'Support', label: 'Next healing skill rolls its dice twice', f: [], text: () => 'Your next healing skill rolls its dice twice' },
  taunt: { group: 'Support', label: 'Taunt: the GM targets you', f: [], text: () => "Until your side's next round, the GM targets you whenever there's a choice" },
  tetra: { group: 'Support', label: 'Repel the next physical or magic hit', f: ['ptype'], def: { ptype: 'physical' }, text: s => `Repels the next non-Almighty ${s.ptype === 'magic' ? 'magic' : 'physical'} hit, until your side's next round` },
  wall: { group: 'Support', label: 'Wall: one step better affinity to an element', f: ['elem'], def: { elem: 'Fire' }, text: s => `Raises the ally's affinity to ${s.elem || 'Fire'} one step: Weak becomes neutral, neutral becomes Resist. Null, Repel and Drain don't change` },
  block: { group: 'At the table', table: true, label: 'Block: nulls hits of a type on your side', f: ['blk'], def: { blk: 'Fire' }, text: s => (s.blk === 'Physical' ? "Nulls every physical hit on your side until your side's next round" : `Nulls every hit of ${s.blk || 'Fire'} on your side until your side's next round`) },
  breakk: { group: 'At the table', table: true, label: 'Break: a foe’s Resist counts as neutral', f: ['elem'], def: { elem: 'Fire' }, text: s => `The target's Resist to ${s.elem || 'Fire'} counts as neutral. Null, Repel and Drain still work` },
  tetraja: { group: 'At the table', table: true, label: 'Stops the next instakill on each ally', f: [], text: () => "Stops the next instakill on each ally inside, until your side's next round. The hit still deals its damage" },
  casts: { group: 'At the table', table: true, label: 'Also casts another skill', f: ['skill', 'who'], def: { skill: 'Rakunda', who: 'the target' }, text: s => `Also casts ${s.skill || 'Rakunda'} on ${s.who === 'all foes' ? 'all foes' : 'the target'}` },
  port: { group: 'At the table', table: true, label: 'Teleport to an empty field you can see', f: [], text: () => 'Teleport to any empty field you can see. Costs 1 icon like any action, and you can still move your normal 4 fields that turn' },
  weak: { group: 'Weakness', table: true, label: 'Make a foe Weak to an element', f: ['welem', 'last', 'onnull'], def: { welem: 'Fire', last: 'hit', onnull: 'no' },
    text: (s, f) => `Weakness to ${s.welem || 'Fire'}${/all foes/i.test(f.target) ? ' on everyone inside' : ''}${weakTail(s)}` },
  weakrand: { group: 'Weakness', label: 'Random weakness, rolled on the d20', f: ['wlist', 'last', 'onnull'], def: { list: ['Fire', 'Ice', 'Elec', 'Force'], last: 'hit', onnull: 'no' },
    text: (s, f) => {
      const l = elemsOf(s);
      if (l.length === 1) return SUP.weak.text({ ...s, welem: l[0] }, f);
      return l.length >= 2 && l.length <= 4 ? `Random weakness, rolled on the d20: ${andList(l, 'or')}${weakTail(s)}` : '';
    } },
  weakpick: { group: 'Weakness', table: true, label: 'Weakness to an element you pick when using it', f: ['wlist', 'last', 'onnull'], def: { list: ['Fire', 'Ice', 'Elec', 'Force', 'Light', 'Dark'], last: 'hit', onnull: 'no' },
    text: s => { const l = elemsOf(s); return l.length ? `Weakness to an element you pick: ${andList(l, 'or')}${weakTail(s)}` : ''; } },
};
const listOf = s => ALL_AILMENTS.filter(a => (s.list || []).includes(a));
const dicePart = d => (/^\d+d\d+$/i.test((d || '').trim()) ? ` (${d.trim()})` : '');
// Ailments (these roll against the target's Lu, with a chance word)
const SUP_ODDS = {
  inflict: { group: 'Ailments', label: 'Inflict an ailment', f: ['ailment', 'chance', 'adice'], def: { ailment: 'Poison', chance: 'medium', adice: '' }, text: s => `Inflicts ${s.ailment}${dicePart(s.adice)}, ${s.chance} chance` },
  several: { group: 'Ailments', label: 'Try several ailments, each rolled separately', f: ['chance', 'list'], def: { chance: 'medium', list: ['Sleep', 'Mirage'] },
    text: s => { const l = listOf(s); return l.length < 2 ? (l.length ? `Inflicts ${l[0]}, ${s.chance} chance` : '') : `Tries ${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}, each rolled separately, ${s.chance} chance`; } },
  randomlist: { group: 'Ailments', label: 'Random ailment from a list', f: ['chance', 'list'], def: { chance: 'medium', list: ['Poison', 'Sleep', 'Confusion', 'Charm', 'Seal', 'Mirage'] },
    text: s => { const l = listOf(s); return l.length < 2 ? (l.length ? `Inflicts ${l[0]}, ${s.chance} chance` : '') : `Each target rolls d${l.length} for which ailment: ${l.map((a, i) => `${i + 1} ${a}`).join(' · ')}, ${s.chance} chance`; } },
};

const catsOf = f => (f.kind === 'attack' ? [EXTRAS, ODDS] : [SUP, SUP_ODDS]);
const blankSlot = () => ({ k: '' });
const blank = () => ({
  name: '', forWho: '', kind: 'attack', type: 'Slash', stat: 'St', rolls: 'physical', target: '1 foe', targetTouched: false,
  shapeType: 'Melee', shapeSize: '2', shapeRandom: false, shapeTouched: false,
  dCount: '2', dSize: '8', perHit: false, dice: '', hits: '1', mp: '',
  extras: [blankSlot(), blankSlot(), blankSlot()], chances: [blankSlot(), blankSlot()], extra: '', extraManual: false, effect: '',
});

/** Where the shape starts for a new skill, until the GM picks one. */
function defaultShape(f) {
  const t = f.target;
  if (f.kind === 'other') {
    const ks = [...(f.extras || []), ...(f.chances || [])].map(s => s.k).filter(Boolean);
    // Implants and debuffs reach anyone on the field; an implant on all foes is a circle 3, like the Greater ones
    if (ks.length && ks.every(k => WEAK_PICKS.includes(k) || k === 'stage' || k === 'clear')) {
      if (!/all foes/i.test(t)) return { shapeType: 'Support, ignores the map' };
      return ks.some(k => WEAK_PICKS.includes(k)) ? { shapeType: 'Circle', shapeSize: '3' } : { shapeType: 'All foes' };
    }
    return /all foes/i.test(t) ? { shapeType: 'All foes' } : /foe/i.test(t) ? { shapeType: 'Ranged' } : { shapeType: 'Support, ignores the map' };
  }
  if (/all foes/i.test(t)) return { shapeType: 'All foes' };
  if (/random/i.test(t)) return { shapeType: PHYS.includes(f.type) && f.rolls === 'physical' ? 'Radius' : 'Circle', shapeSize: '2', shapeRandom: true };
  return { shapeType: PHYS.includes(f.type) && f.rolls === 'physical' ? 'Melee' : 'Ranged' };
}

const buildDice = f => `${parseInt(f.dCount, 10) || 1}d${parseInt(f.dSize, 10) || 8}${f.perHit ? ' per hit' : ''} + ${f.stat}`;
/** The wording the picks write: an attack's extras are joined with commas; an effect's clauses become sentences, a heal first. */
const composeExtra = f => {
  const [A, B] = catsOf(f);
  const picks = [...f.extras.filter(s => A[s.k]).map(s => ({ c: A[s.k], s })), ...f.chances.filter(s => B[s.k]).map(s => ({ c: B[s.k], s }))];
  if (f.kind === 'attack') { // a whole sentence (the weakness one) goes after the comma list
    const words = p => p.c.text(p.s, f);
    return [picks.filter(p => !p.c.last).map(words).filter(Boolean).join(', '), ...picks.filter(p => p.c.last).map(words)].filter(Boolean).join('. ');
  }
  picks.sort((a, b) => (b.c.first ? 1 : 0) - (a.c.first ? 1 : 0));
  return picks.map(p => p.c.text(p.s, f)).filter(Boolean).join('. ');
};
const defaultTarget = f => (f.kind === 'attack' || f.type === 'Ailment' ? '1 foe' : '1 ally');
/** The saved shape of the form: the derived texts are filled in. */
const defOf = f => ({ ...f, dice: f.kind === 'attack' ? buildDice(f) : '', shape: customShapeText(f) });

export function showSkillMaker({ data, players, onBack, onGive }) {
  let list = loadGmSkills();
  let form = blank();
  let editing = null; // the saved name being edited, or null for a new one
  const isAttack = () => form.kind === 'attack';
  const kindWord = d => (d.kind === 'other' ? d.type : `${d.type} attack`);

  /** How the app reads the skill as typed: {skill, error, warn[], scratch} (made on a scratch copy, so nothing is saved yet). */
  const read = () => {
    const scratch = { skills: new Map(), shapes: new Map() };
    const made = addCustomSkill(scratch, defOf(form));
    if (made.error) return { error: made.error, warn: [] };
    const s = made.skill, warn = [];
    if (isAttack() && !s.damage) warn.push("The damage isn't understood. Check the dice.");
    if (isAttack() && s.hits?.unclear) warn.push(`The hits aren't understood: "${form.hits}". Write 3, d4, 2d6, d4 + 1, or d4, max 3.`);
    if (!/^\d+$/.test(String(form.mp).trim())) warn.push('No MP cost given: it will cost 0.');
    const k = form.name.trim().toLowerCase();
    if (data.skills.get(k) && !data.skills.get(k).custom) warn.push('A skill with this name already exists in the rules. Pick another name.');
    if (isAttack() && form.chances.filter(c => (c.k === 'secondary' && !ELEMENTAL_AILMENTS[c.ailment]) || (c.k === 'randomail' && c.list?.length)).length > 1) warn.push('Only one secondary ailment is applied automatically. Handle the other at the table.');
    if (isAttack() && picked().some(x => x.k === 'weakafter' && !elemsOf(x.s).length)) warn.push('Tick at least one element for the weakness.');
    if (isAttack() && form.extra.trim() && !recognised(s).length && !picked().some(x => x.c.table)) warn.push("The app doesn't apply this extra text by itself. You'd handle it at the table.");
    if (!isAttack()) warn.push(...otherWarnings(s));
    return { skill: s, warn, scratch };
  };

  /** What the engine will apply by itself from the extras. */
  const recognised = s => {
    const x = skillExtras(s), out = [];
    out.push(...x.mods.map(m => m.label));
    const names = { pierce: 'Pierce', stStrike: 'Rolls like a physical hit', drainHp: 'Heals you', drainMp: 'Drains MP', noDamage: 'No HP damage', deathRoll: 'Death roll', implant: 'Weakness implant' };
    for (const [k, v] of Object.entries(x.flags)) { if (!v) continue; out.push(k === 'instakill' ? `Instakill (${v} chance)` : k === 'reads' ? `Reveals ${v === 'chart' ? 'the whole chart' : 'weaknesses'}` : names[k] || k); }
    out.push(...x.secondary.map(c => `${c.ailment || 'Random ailment'} on the target`));
    out.push(...x.notes);
    return out;
  };

  /** The picks of the effect and ailment blocks, with their catalog entries. */
  const picked = () => {
    const [A, B] = catsOf(form);
    return [...form.extras.filter(s => A[s.k]).map(s => ({ k: s.k, s, c: A[s.k] })), ...form.chances.filter(s => B[s.k]).map(s => ({ k: s.k, s, c: B[s.k] }))];
  };

  /** What the app does by itself for an ailment, support or recovery skill (the same reading the skill panel uses). */
  const appliedOther = s => {
    const x = skillExtras(s).flags, out = [];
    const ailRolls = !!(x.dedicated || x.dedicatedRandom || x.dedicatedBoth);
    const e = supportEffect(s);
    const mine = !s.damage && !ailRolls && (['support', 'recovery'].includes(s.kind) || !!(Object.keys(e.buffs).length || e.clearBuffs || e.clearDebuffs || e.ongoing.length || e.cure || e.revive || e.fullHeal || e.wall));
    if (s.heal && !s.heal.full) out.push(`Heals ${s.heal.count}d${s.heal.size} + ${s.heal.stat || 'Ma'}`);
    if (s.heal?.full) out.push('Heals to full HP');
    if (mine || s.heal) {
      for (const [k, v] of Object.entries(e.buffs)) out.push(`${k === 'Accuracy' ? 'Accuracy/Evasion' : k} ${v > 0 ? '+' : ''}${v} stage${Math.abs(v) > 1 ? 's' : ''}${e.foe ? ' (on the foe side: you track it)' : ''}`);
      if (e.clearDebuffs) out.push('Removes debuffs');
      if (e.clearBuffs) out.push('Removes buffs (foe side: you track it)');
      for (const o of e.ongoing) out.push(ONGOING_LABEL[o] || o);
      if (e.wall) out.push(`${e.wall} Wall`);
      if (e.cure) out.push('Cures ailments');
      if (e.revive) out.push(`Revives at ${e.revive === 'full' ? 'full' : 'half'} HP`);
    }
    if (x.implant?.random) out.push(`Which weakness, rolled on the d20 (${andList(x.implant.elements, 'or')})`);
    if (x.dedicated) out.push(`${x.dedicated} roll (d20 + Lu against 10 + the foe's Lu)`);
    if (x.dedicatedBoth) out.push(`${x.dedicatedBoth.join(' and ')}, each rolled`);
    if (x.dedicatedRandom) out.push(`A random ailment (d${x.dedicatedRandom.length}), then its roll`);
    return out;
  };

  const otherWarnings = s => {
    const w = [], p = picked(), has = k => p.some(x => x.k === k), t = form.target;
    const foe = /foe/i.test(t);
    const ails = p.filter(x => ['inflict', 'several', 'randomlist'].includes(x.k));
    if (!p.length && !form.effect.trim()) w.push('Nothing picked yet: the skill would do nothing.');
    if (has('heal') && has('fullheal')) w.push('Pick either a heal with dice or a heal to full HP, not both.');
    if (ails.length > 1) w.push('Only one ailment effect is applied automatically. Handle the others at the table.');
    if (ails.some(x => x.k !== 'inflict' && listOf(x.s).length < 2)) w.push('A list of ailments needs at least 2 ailments ticked. With one it is written as a plain ailment.');
    if (ails.length && !foe) w.push('Ailments land on foes: pick 1 foe or All foes as the target.');
    const weak = p.filter(x => WEAK_PICKS.includes(x.k));
    if (weak.length && !foe) w.push('A weakness lands on foes: pick 1 foe or All foes as the target.');
    if (weak.length > 1) w.push('Only one weakness effect is read per skill. Handle the others at the table.');
    if (weak.some(x => x.k === 'weakrand' && (elemsOf(x.s).length < 2 || elemsOf(x.s).length > 4))) w.push('A random weakness takes 2 to 4 elements, as on the d20.');
    if (weak.some(x => x.k === 'weakpick' && !elemsOf(x.s).length)) w.push('Tick at least one element to pick from.');
    const side = p.filter(x => ['heal', 'fullheal', 'cure', 'revive', 'double', 'criteye', 'hygeian', 'tetra', 'wall'].includes(x.k));
    if (side.length && foe) w.push('Healing, cures and Walls work on your own side: pick an ally target.');
    if (ails.length && (has('heal') || has('fullheal'))) w.push('The app does the healing. Roll the ailment at the table.');
    else if (ails.length && p.some(x => ['cure', 'revive', 'stage', 'double', 'criteye', 'hygeian', 'taunt', 'tetra', 'wall', 'clear', ...WEAK_PICKS].includes(x.k))) w.push('The app rolls the ailment. The rest of this skill you handle at the table.');
    if (has('heal') || has('fullheal')) { if (has('revive')) w.push('Heal and revive together: revive first at the table, healing does not work on a downed ally.'); }
    if (form.effect.trim() && !appliedOther(s).length && !p.some(x => x.c.table)) w.push("The app doesn't apply this text by itself. You'd handle it at the table.");
    return w;
  };

  const previewHtml = () => {
    const r = read();
    if (r.error) return `<div class="dim">${esc(r.error)}</div>`;
    const reach = reachOf(r.skill, r.scratch) || '';
    const got = isAttack() ? recognised(r.skill) : appliedOther(r.skill);
    const table = picked().filter(x => x.c.table).map(x => x.c.label);
    return `<div class="small"><b>The app reads it as:</b> ${esc(summarize(r.skill, r.scratch))}</div>
      ${!isAttack() && form.effect.trim() ? `<div class="small dim">Text: ${esc(form.effect)}</div>` : ''}
      <div class="small dim">${esc(r.skill.target)}${reach ? ` · ${esc(reach)}` : ''} · ${esc(String(r.skill.mp ?? 0))} MP · unique${form.forWho.trim() ? ` to ${esc(form.forWho.trim())}` : ''}</div>
      ${got.length ? `<div class="small dim">Applied automatically: ${esc(got.join('; '))}</div>` : ''}
      ${table.length ? `<div class="small dim">At the table: ${esc(table.join('; '))}</div>` : ''}
      ${r.warn.map(w => `<div class="small" style="color:#ff9cb2">${esc(w)}</div>`).join('')}`;
  };

  const sel = (attrs, opts, cur) => `<select class="field small" ${attrs}>${opts.map(o => { const [v, l] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(l)}</option>`; }).join('')}</select>`;
  const fsel = (key, opts, cur) => sel(`data-in="field" data-k="${key}"`, opts, cur);
  const txt = (key, label, ph, extra = '') => `<label class="small">${label}<input class="field small" data-in="field" data-k="${key}" value="${esc(form[key])}" placeholder="${esc(ph)}" autocomplete="off" ${extra}></label>`;

  // One extras slot: a pick list plus the little inputs that pick needs
  const slotHtml = (g, i) => {
    const s = form[g][i], cat = catsOf(form)[g === 'extras' ? 0 : 1], c = cat[s.k];
    const at = p => `data-in="slot" data-g="${g}" data-i="${i}" data-p="${p}"`;
    const input = (p, w, ph) => `<input class="field tiny" style="width:${w}px" ${at(p)} value="${esc(s[p] ?? '')}" placeholder="${ph}" autocomplete="off">`;
    const fields = (c?.f || []).map(f => ({
      n: input('n', 56, 'N'),
      ailment: sel(at('ailment'), ALL_AILMENTS, s.ailment),
      chance: sel(at('chance'), CHANCES.map(x => [x, `${x} chance`]), s.chance),
      adice: input('adice', 70, 'dice, e.g. 2d4'),
      skill: `<input class="field tiny" style="width:110px" list="maker-skills" ${at('skill')} value="${esc(s.skill ?? '')}" autocomplete="off">`,
      who: sel(at('who'), [['the target', 'on the target'], ['all foes', 'on all foes']], s.who),
      buff: sel(at('buff'), ['Charge', 'Concentrate'], s.buff),
      dice: `${input('count', 46, 'N')} d ${input('size', 46, 'size')}`,
      stat: sel(at('stat'), STATS, s.stat),
      list: `<div class="row" style="gap:4px 10px;flex-wrap:wrap">${ALL_AILMENTS.map(a => `<label class="small"><input type="checkbox" ${at('list')} value="${a}" ${(s.list || []).includes(a) ? 'checked' : ''}> ${a}</label>`).join('')}</div>`,
      reads: sel(at('reads'), ['weaknesses', 'whole affinity chart'], s.reads),
      bstat: sel(at('bstat'), STAGE_STATS, s.bstat),
      dir: sel(at('dir'), [['+', 'raise'], ['−', 'lower']], s.dir),
      stages: sel(at('stages'), [['1', '1 stage'], ['2', '2 stages']], s.stages),
      clr: sel(at('clr'), [['debuffs', 'all debuffs'], ['buffs', 'all buffs']], s.clr),
      ptype: sel(at('ptype'), [['physical', 'physical'], ['magic', 'magic']], s.ptype),
      own: sel(at('own'), [['self', 'your own'], ['ally', "one ally's"]], s.own),
      blk: sel(at('blk'), BLOCKABLE, s.blk),
      elem: sel(at('elem'), SIX, s.elem),
      rev: sel(at('rev'), [['half', 'at half HP'], ['full', 'at full HP']], s.rev),
      welem: sel(at('welem'), WEAK_ELEMS, s.welem),
      wlist: `<div class="row" style="gap:4px 10px;flex-wrap:wrap">${WEAK_ELEMS.map(e => `<label class="small"><input type="checkbox" ${at('list')} value="${e}" ${(s.list || []).includes(e) ? 'checked' : ''}> ${e}</label>`).join('')}</div>`,
      last: sel(at('last'), [['hit', 'for the next hit of it'], ['round', 'for every hit this round']], s.last),
      onnull: sel(at('onnull'), [['no', 'Null stays Null'], ['yes', 'Null becomes Weak too']], s.onnull),
    }[f])).join(' ');
    // The pick list, grouped when the entries have groups (the effects of an ailment, support or recovery skill do)
    const groups = {};
    for (const [k, v] of Object.entries(cat)) (groups[v.group || ''] ||= []).push([k, v.label]);
    const opt = ([k, l]) => `<option value="${esc(k)}" ${k === s.k ? 'selected' : ''}>${esc(l)}</option>`;
    const kSel = `<select class="field small" ${at('k')}><option value="">— none —</option>${Object.entries(groups).map(([gr, o]) => (gr ? `<optgroup label="${esc(gr)}">${o.map(opt).join('')}</optgroup>` : o.map(opt).join(''))).join('')}</select>`;
    return `<div class="row" style="gap:6px;flex-wrap:wrap;align-items:center">${kSel} ${fields}</div>`;
  };

  const render = () => {
    const k = CUSTOM_KINDS[form.kind];
    const sized = shapeIsSized(form.shapeType);
    const supportNames = [...data.skills.values()].filter(s => s.kind === 'support' && !s.unique).map(s => s.name).sort();
    mount(`<div class="screen admin">
      <div class="topbar"><h1>Skill maker</h1><button class="btn ghost" data-act="back">Back</button></div>
      <div class="note">Make a unique skill, save it here, then give it to a character or demon. It works like the skills in the rules.</div>
      <div class="col">${list.map((d, i) => `<div class="card"><div class="info"><div class="name">${esc(d.name)}</div>
          <div class="lvl">${esc(kindWord(d))}${d.forWho ? ` · ${esc(d.forWho)}` : ''}</div>
          <div class="row" style="gap:6px;margin-top:6px"><button class="btn mini" data-act="give" data-i="${i}">Give…</button><button class="btn mini" data-act="edit" data-i="${i}">Edit</button><button class="btn mini ghost" data-act="del" data-i="${i}">Delete</button></div></div></div>`).join('')
        || '<div class="note">No skills saved yet.</div>'}</div>
      <div class="panel col editor">
        <b class="mono">${editing ? `Editing ${esc(editing)}` : 'New skill'}</b>
        ${txt('name', 'Name', 'Skill name')}
        ${txt('forWho', 'Belongs to (optional)', 'A demon or character, just a label')}
        <label class="small">Kind ${fsel('kind', Object.entries(CUSTOM_KINDS).map(([key, v]) => [key, v.label]), form.kind)}</label>
        <label class="small">${isAttack() ? 'Element or damage type' : 'Type'} ${fsel('type', k.types, form.type)}</label>
        <label class="small">Targets ${fsel('target', isAttack() ? TARGETS : SUP_TARGETS, form.target)}</label>
        <div class="row" style="gap:6px;align-items:end;flex-wrap:wrap">
          <label class="small" style="flex:1">Reach on the map ${fsel('shapeType', CUSTOM_SHAPES, form.shapeType)}</label>
          ${sized ? `<label class="small">Size <input class="field tiny" data-in="field" data-k="shapeSize" value="${esc(form.shapeSize)}" inputmode="numeric"></label>
            <label class="small"><input type="checkbox" data-in="field" data-k="shapeRandom" ${form.shapeRandom ? 'checked' : ''}> random foes inside</label>` : ''}
        </div>
        ${isAttack() ? `
          <div class="row" style="gap:6px;align-items:end;flex-wrap:wrap">
            <label class="small">Dice <input class="field tiny" data-in="field" data-k="dCount" value="${esc(form.dCount)}" inputmode="numeric"></label>
            <label class="small">Sides <input class="field tiny" data-in="field" data-k="dSize" value="${esc(form.dSize)}" inputmode="numeric"></label>
            <label class="small">Adds ${fsel('stat', STATS, form.stat)}</label>
            <label class="small">Rolls like ${fsel('rolls', [['physical', 'Physical (can crit)'], ['magic', 'Magic']], form.rolls)}</label>
            <label class="small"><input type="checkbox" data-in="field" data-k="perHit" ${form.perHit ? 'checked' : ''}> per hit</label>
          </div>
          <div id="dmg-line" class="small dim">${dmgLine()}</div>
          ${txt('hits', 'Hits', '1, 3, d4, 2d6, d4 + 1, d4 max 3')}
          <div class="small"><b>Extras</b></div>
          <datalist id="maker-skills">${supportNames.map(n => `<option value="${esc(n)}">`).join('')}</datalist>
          ${form.extras.map((_, i) => slotHtml('extras', i)).join('')}
          <button class="btn mini" data-act="addExtra">+ Add extra</button>
          <div class="small"><b>Extras with odds</b></div>
          ${form.chances.map((_, i) => slotHtml('chances', i)).join('')}
          <button class="btn mini" data-act="addChance">+ Add one with odds</button>
          <label class="small">Description of the extras (you can change it)<textarea id="extra-text" class="field small" rows="2" data-in="extraText" placeholder="Written for you from the picks above">${esc(form.extra)}</textarea></label>
          <div id="extra-note" class="small dim">${extraNote()}</div>`
        : `<datalist id="maker-skills">${supportNames.map(n => `<option value="${esc(n)}">`).join('')}</datalist>
          <div class="small"><b>Effects</b></div>
          ${form.extras.map((_, i) => slotHtml('extras', i)).join('')}
          <button class="btn mini" data-act="addExtra">+ Add effect</button>
          <div class="small"><b>Ailments, with odds</b></div>
          ${form.chances.map((_, i) => slotHtml('chances', i)).join('')}
          <button class="btn mini" data-act="addChance">+ Add an ailment</button>
          <label class="small">Description of the effect (you can change it)<textarea id="extra-text" class="field small" rows="3" data-in="extraText" placeholder="Written for you from the picks above">${esc(form.effect)}</textarea></label>
          <div id="extra-note" class="small dim">${extraNote()}</div>`}
        ${txt('mp', 'MP cost', '12', 'inputmode="numeric"')}
        <div id="maker-preview" class="col" style="gap:4px">${previewHtml()}</div>
        <div class="row" style="gap:6px"><button class="btn primary" data-act="save">${editing ? 'Save changes' : 'Save skill'}</button>${editing ? '<button class="btn ghost" data-act="cancel">Cancel</button>' : ''}</div>
      </div></div>`, actions, { keepScroll: true });
  };

  const dmgLine = () => `Damage: ${esc(buildDice(form))}${form.rolls === 'physical' && !PHYS.includes(form.type) ? ' (an element rolled like a physical hit, like the strikes)' : form.rolls === 'magic' && PHYS.includes(form.type) ? ' (a physical type cast as magic)' : ''}`;
  const textKey = () => (isAttack() ? 'extra' : 'effect');
  const extraNote = () => form.extraManual
    ? 'Edited by hand, so the picks no longer rewrite it. <button class="btn mini" data-act="rebuild">Write it from the picks again</button>'
    : 'Written from the picks. Type in it to take over; the app reads whatever it says here.';

  /** Something small changed: refresh the written description (unless edited by hand) and the preview, without losing focus. */
  const refresh = () => {
    if (!form.extraManual) { form[textKey()] = composeExtra(form); const t = document.getElementById('extra-text'); if (t) t.value = form[textKey()]; }
    document.getElementById('maker-preview').innerHTML = previewHtml();
    const dl = document.getElementById('dmg-line'); if (dl) dl.innerHTML = dmgLine();
    const n = document.getElementById('extra-note'); if (n) n.innerHTML = extraNote();
  };

  const actions = {
    back: () => onBack(),
    field: el => {
      const key = el.dataset.k;
      form[key] = el.type === 'checkbox' ? el.checked : el.value;
      if (key === 'kind') {
        form.type = CUSTOM_KINDS[form.kind].types[0];
        if (form.kind === 'attack') { form.type = 'Slash'; form.stat = 'St'; form.rolls = 'physical'; }
        // The two kinds pick from different effects: start the picks over
        form.extras = [blankSlot(), blankSlot(), blankSlot()]; form.chances = [blankSlot(), blankSlot()];
        form.extra = ''; form.effect = ''; form.extraManual = false;
        form.target = defaultTarget(form); form.targetTouched = false;
      }
      if (key === 'type' && isAttack()) { form.stat = PHYS.includes(form.type) ? 'St' : 'Ma'; form.rolls = PHYS.includes(form.type) ? 'physical' : 'magic'; }
      if (key === 'type' && !isAttack() && !form.targetTouched) form.target = defaultTarget(form);
      if (key === 'target') form.targetTouched = true;
      if (key === 'shapeType') form.shapeTouched = true;
      if (['kind', 'type', 'target', 'rolls'].includes(key) && !form.shapeTouched) Object.assign(form, defaultShape(form));
      if (['kind', 'type', 'target', 'shapeType', 'stat', 'rolls'].includes(key)) {
        if (!form.extraManual) form[textKey()] = composeExtra(form); // some clauses depend on the target (who gets healed)
        render(); return;
      }
      refresh();
    },
    slot: el => {
      const s = form[el.dataset.g][+el.dataset.i], p = el.dataset.p;
      if (p === 'list') s.list = el.checked ? [...(s.list || []), el.value] : (s.list || []).filter(a => a !== el.value);
      else s[p] = el.value;
      if (p === 'k') {
        const cat = catsOf(form)[el.dataset.g === 'extras' ? 0 : 1];
        for (const key of Object.keys(s)) if (key !== 'k') delete s[key];
        Object.assign(s, structuredClone(cat[s.k]?.def || {}));
        if (!isAttack() && !form.targetTouched) {
          // The target follows the picks until the GM chooses one: ailments land on foes, healing and the like on allies
          const ks = picked().map(x => x.k);
          form.target = ks.some(k => ['inflict', 'several', 'randomlist', ...WEAK_PICKS].includes(k)) ? '1 foe'
            : ks.some(k => ['block', 'tetraja'].includes(k)) ? 'All allies'
            : ks.length && ks.every(k => ['criteye', 'hygeian', 'taunt', 'port'].includes(k)) ? 'Self'
            : ks.some(k => ['heal', 'fullheal', 'cure', 'revive', 'double', 'criteye', 'hygeian', 'tetra', 'wall'].includes(k)) ? '1 ally' : defaultTarget(form);
          if (!form.shapeTouched) Object.assign(form, defaultShape(form));
        }
        if (!form.extraManual) form[textKey()] = composeExtra(form);
        render(); return;
      }
      refresh();
    },
    extraText: el => { form[textKey()] = el.value; form.extraManual = true; document.getElementById('maker-preview').innerHTML = previewHtml(); document.getElementById('extra-note').innerHTML = extraNote(); },
    rebuild: () => { form.extraManual = false; form[textKey()] = composeExtra(form); render(); },
    addExtra: () => { form.extras.push(blankSlot()); render(); },
    addChance: () => { form.chances.push(blankSlot()); render(); },
    save: () => {
      form.name = form.name.trim();
      const r = read();
      if (r.error) { toast(r.error); return; }
      if (r.warn.some(w => /already exists in the rules/.test(w))) { toast('That name is taken by a skill in the rules.'); return; }
      const clash = list.findIndex(d => d.name.toLowerCase() === form.name.toLowerCase());
      const oldIdx = editing ? list.findIndex(d => d.name === editing) : -1;
      if (clash >= 0 && clash !== oldIdx) { toast('You already saved a skill with that name.'); return; }
      const def = defOf(form);
      const made = addCustomSkill(data, def); // register it for this phone (the GM's /skill check needs it)
      if (made.error) { toast(made.error); return; }
      if (oldIdx >= 0) {
        if (editing.toLowerCase() !== form.name.toLowerCase()) { data.skills.delete(editing.toLowerCase()); data.shapes?.delete(editing.toLowerCase()); }
        list[oldIdx] = def;
      } else list.push(def);
      saveGmSkills(list);
      toast(`${form.name} saved.`);
      form = blank(); editing = null; render();
    },
    cancel: () => { form = blank(); editing = null; render(); },
    edit: el => {
      const d = list[+el.dataset.i];
      form = { ...blank(), ...d, shapeTouched: true };
      // Skills saved before the maker had these: fill the gaps
      if (d.kind === 'physical' || d.kind === 'magic') { form.kind = 'attack'; form.stat = d.kind === 'physical' ? 'St' : 'Ma'; }
      if (!d.rolls) form.rolls = form.stat === 'St' ? 'physical' : 'magic'; // saved before "Rolls like" existed
      const m = /^(\d+)d(\d+)( per hit)?/.exec(d.dice || '');
      if (m) { form.dCount = m[1]; form.dSize = m[2]; form.perHit = !!m[3]; }
      form.extras = (d.extras?.length ? d.extras : form.extras).map(x => ({ ...x }));
      form.chances = (d.chances?.length ? d.chances : form.chances).map(x => ({ ...x }));
      if (!d.extras && (d.kind === 'other' ? d.effect : d.extra)) form.extraManual = true; // older text with no picks behind it
      if (d.kind === 'other' && d.targetTouched === undefined) form.targetTouched = true;
      editing = d.name; render(); window.scrollTo(0, document.body.scrollHeight);
    },
    del: async el => {
      const d = list[+el.dataset.i];
      const go = await dialog({ title: 'Delete skill?', body: `<p>Delete <b>${esc(d.name)}</b> from your list? Players who already have it keep it.</p>`, buttons: [{ label: 'Cancel', value: false }, { label: 'Delete', value: true, primary: true }] });
      if (!go) return;
      list.splice(+el.dataset.i, 1); data.skills.delete(d.name.toLowerCase()); data.shapes?.delete(d.name.toLowerCase()); saveGmSkills(list); render();
    },
    give: async el => {
      const d = list[+el.dataset.i];
      const pick = await dialog({
        title: `Give ${d.name}`,
        body: `<p class="small">Which player? Leave "Who" empty for their character, or type a demon's name.</p>
          <input id="give-player" class="field" list="give-players" placeholder="Player account" autocomplete="off"><datalist id="give-players">${players().map(p => `<option value="${esc(p)}">`).join('')}</datalist>
          <input id="give-who" class="field" style="margin-top:6px" placeholder="Who (optional): a demon's name" autocomplete="off">`,
        buttons: [{ label: 'Cancel', value: false }, { label: 'Give', value: true, primary: true }],
      });
      if (!pick) return;
      const player = (dialog.values['give-player'] || '').trim(), who = (dialog.values['give-who'] || '').trim();
      if (!player) { toast('Name the player.'); return; }
      onGive(`/skill "${player}" ${who ? `${who} ` : ''}${d.name}`);
    },
  };
  render();
}
