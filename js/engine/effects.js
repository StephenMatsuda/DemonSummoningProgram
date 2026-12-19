// Turns the wording of skills, passives and innates into numbers the dice engine can use.
// Anything not recognised here stays a reminder line, and the data check lists it.
//
// A "mod" changes a roll. Fields (all optional):
//   toHit, critRange, diceSteps, extraRolls, pleroma (fraction of dice), double (like Charge),
//   canCrit, critAlways, critRolls (total rolls on a crit)
//   when(ctx) -> boolean: whether it applies to this roll
// `kind`: 'auto' (always applied when `when` is true) or 'switch' (the player turns it on).

import { PHYS, ELEMENTS, AILMENTS, AILMENT_GROUPS, AILMENT_ALIASES, HIDDEN_AILMENTS } from '../rules/constants.js';

const canon = w => (ELEMENTS.find(e => e.toLowerCase() === (w || '').toLowerCase()) || null);
const ailmentName = w => AILMENT_ALIASES[w] || AILMENTS.find(a => a.toLowerCase() === (w || '').toLowerCase()) || HIDDEN_AILMENTS.find(a => a.toLowerCase() === (w || '').toLowerCase()) || null;
const CHANCE = { low: -5, medium: 0, high: 5 };

/** Elements a passive name covers: "Phys" -> the three physical types. */
function coveredElements(word) {
  if (/^phys$/i.test(word)) return PHYS.slice();
  const e = canon(word); return e ? [e] : [];
}

export function isPhysicalHit(ctx) { return ctx.skill.kind === 'physical' || ctx.basicAttack; }
const hitElement = ctx => ctx.element;

// ---------- skill extras ----------

/** Reads a skill's own Extra/Effect text. Returns {mods, secondary, notes, flags}. */
export function skillExtras(skill) {
  const text = `${skill.extra || ''} ${skill.kind === 'passive' ? '' : (skill.effect || '')}`;
  const out = { mods: [], secondary: [], notes: [], flags: {} };
  const src = skill.name;
  let m;
  if ((m = /\+(\d+) (?:more )?crit range/i.exec(text))) out.mods.push({ source: src, label: `+${m[1]} crit range`, critRange: +m[1] });
  if ((m = /[−-](\d+) to hit/.exec(text))) out.mods.push({ source: src, label: `−${m[1]} to hit`, toHit: -m[1] });
  if (/crits roll the dice three times/i.test(text)) out.mods.push({ source: src, label: 'Crits roll the dice three times', critRolls: 3 });
  if (/always crits/i.test(text)) out.mods.push({ source: src, label: 'Always crits', critAlways: true });
  if (/\bcan crit\b/i.test(text)) out.mods.push({ source: src, label: 'Can crit', canCrit: true });
  if (/\bpierce\b/i.test(text)) out.flags.pierce = true;
  if (/uses st instead of ma/i.test(text) || skill.stStrike) out.flags.stStrike = true;
  if ((m = /\binstakill, (low|medium|high) chance/i.exec(text))) out.flags.instakill = m[1].toLowerCase(); // God's Bow, Death Flies
  if ((m = /dice rolled twice if the target is (\w+)/i.exec(text))) {
    const a = ailmentName(m[1]);
    out.mods.push({ source: src, label: `Dice rolled twice (target ${a})`, extraRolls: 1, when: ctx => ctx.target.ailments.includes(a) });
  }
  if ((m = /only (\d+)d(\d+) while you're below half hp/i.exec(text))) out.flags.lowHpDice = { count: +m[1], size: +m[2] };
  for (const c of text.matchAll(/also casts (\w+) on (the target|all foes)/gi)) out.notes.push(`Also casts ${c[1]} on ${c[2] === 'the target' ? 'the target' : 'all foes'}`);
  // A buff cast with the attack, on the user or the whole side (weapons): applied when the attack is used
  const BUFF_OF = { taru: 'Attack', raku: 'Defense', suku: 'Accuracy' };
  for (const c of text.matchAll(/also casts (ma)?(taru|raku|suku)kaja on (you|every ally)/gi)) {
    (out.flags.selfBuffs ||= []).push({ kind: BUFF_OF[c[2].toLowerCase()], all: /every ally/i.test(c[3]), name: `${c[1] ? 'Ma' : ''}${c[1] ? c[2].toLowerCase() : c[2]}kaja` });
  }
  if ((m = /afterwards ([\w\s-]+?) gets? (charge|concentrate)/i.exec(text))) out.flags.after = m[2].toLowerCase() === 'charge' ? 'charge' : 'concentrate';
  if (/removes the targets' buffs/i.test(text)) out.notes.push("Removes the targets' buffs");
  if (/heal that much hp/i.test(text)) out.flags.drainHp = true;
  if (/drained as both hp and mp/i.test(text)) { out.flags.drainHp = true; out.flags.drainMp = true; }
  if ((m = /loses (\d+)d(\d+) \+ (St|Vi|Ma|Ag|Lu) MP and you regain/i.exec(text))) out.flags.mpDrain = { count: +m[1], size: +m[2], stat: m[3] };
  if (/no hp damage/i.test(text)) out.flags.noDamage = true;
  if (/costs all your max hp/i.test(text)) out.flags.sacrificeAll = true; // Crucifixion
  // Secondary ailments: "Secondary Poison", "Secondary Poison (2d4), medium chance" (dice for a unique skill, which
  // has no tier to take them from), "Secondary Trapped, high chance", "Burning (1d4), medium chance", "Frozen, low chance"
  const sec = /secondary (\w+)(?: \((\d+)d(\d+)\))?(?:,\s*(low|medium|high) chance)?/i.exec(text);
  if (sec && !/secondary ailment/i.test(text)) out.secondary.push({ ailment: ailmentName(sec[1]) || sec[1], bonus: CHANCE[(sec[4] || 'medium').toLowerCase()], ...(sec[2] ? { dice: { count: +sec[2], size: +sec[3] } } : {}) });
  const el = /\b(Burning|Shock|Frozen)(?:\s*\((\d+)d(\d+)\))?(?: on each hit)?,\s*(low|medium|high) chance/.exec(text);
  if (el) out.secondary.push({ ailment: el[1], bonus: CHANCE[el[4]], dice: el[2] ? { count: +el[2], size: +el[3] } : null, eachHit: /on each hit/.test(text) });
  if (/secondary ailment, (low|medium|high) chance[^.]*\. roll d\d+ for which/i.test(text)) {
    // The list can be any length and any ailments (a unique skill picks its own); the die matches its length
    const table = [...text.matchAll(new RegExp(`(\\d+)\\s+(${[...AILMENTS, ...HIDDEN_AILMENTS].join('|')})\\b`, 'g'))].map(x => x[2]);
    out.secondary.push({ random: table, bonus: CHANCE[/secondary ailment, (\w+)/i.exec(text)[1].toLowerCase()] });
  }
  if (/like kirke potion, with the d6 rolled for each target/i.test(text)) out.secondary.push({ random: ['Poison', 'Sleep', 'Confusion', 'Charm', 'Seal', 'Mirage'], bonus: 0 });
  if (/separate d20: on a natural 20 the target dies outright/i.test(text)) out.flags.deathRoll = { natural: 20, lu: true };
  if (/killed on a d20 of (\d+)\+/i.test(text)) out.flags.deathRoll = { from: +/killed on a d20 of (\d+)\+/i.exec(text)[1], lu: /lu widens/i.test(text), unlessResist: 'Light' };
  if (skill.inflicts) out.flags.dedicated = skill.inflicts;
  if (/rolls d6 for the ailment: 1–2 sleep, 3–4 confusion, 5–6 charm/i.test(text)) out.flags.dedicatedRandom = ['Sleep', 'Sleep', 'Confusion', 'Confusion', 'Charm', 'Charm'];
  if (/tries sleep and mirage/i.test(text)) out.flags.dedicatedBoth = ['Sleep', 'Mirage'];
  // A unique ailment skill from the skill maker: one named ailment ("Inflicts Poison (1d6), medium chance"), several tried
  // separately ("Tries Sleep, Mirage and Seal, each rolled separately") or one picked at random from a list of any length
  // ("Each target rolls d4 for which ailment: 1 Sleep · 2 Confusion · 3 Charm · 4 Mud"). The chance word is read later.
  if (!skill.inflicts && !out.flags.dedicatedRandom && !out.flags.dedicatedBoth) {
    const names = [...AILMENTS, ...HIDDEN_AILMENTS].join('|');
    if ((m = new RegExp(`\\binflicts (${names})(?: \\((\\d+)d(\\d+)\\))?, (?:low|medium|high) chance`, 'i').exec(text))) {
      out.flags.dedicated = ailmentName(m[1]);
      out.secondary = out.secondary.filter(y => y.ailment !== out.flags.dedicated); // "Burning (2d4), low chance" is the skill itself
      if (m[2]) out.flags.dedicatedDice = { count: +m[2], size: +m[3] };
    } else if ((m = /\btries ([A-Za-z, ]+?),? each rolled separately/i.exec(text))) {
      const list = m[1].split(/,\s*|\s+and\s+/).map(ailmentName).filter(Boolean);
      if (list.length) out.flags.dedicatedBoth = list;
    } else if ((m = /rolls d\d+ for which ailment:/i.exec(text))) {
      const table = [...text.slice(m.index).matchAll(new RegExp(`(\\d+)\\s+(${names})\\b`, 'g'))].map(x => x[2]);
      if (table.length) out.flags.dedicatedRandom = table;
    }
  }
  // Weakness implants (Skills tab): "Random weakness, rolled on the d20: Fire, Ice, Elec or Force", "Weakness to Fire"
  if ((m = /random weakness, rolled on the d20: ([^.|]+)/i.exec(text))) out.flags.implant = { elements: m[1].split(/,\s*|\s+or\s+/).map(canon).filter(Boolean), random: true };
  else if ((m = /weakness to an element you pick(?::\s*([^.|]+))?/i.exec(text))) {
    const listed = (m[1] || '').split(/,\s*|\s+or\s+/).map(w => canon(w.trim())).filter(Boolean);
    out.flags.implant = { elements: listed.length ? listed : [...PHYS, 'Fire', 'Ice', 'Elec', 'Force', 'Light', 'Dark'], pick: true };
  } else if ((m = /(?:^|\.)\s*weakness to (\w+)( on everyone inside)?/i.exec(text)) && canon(m[1])) out.flags.implant = { elements: [canon(m[1])], area: !!m[2] };
  if (out.flags.implant) {
    // Pankinesis lasts the round; the rest are used up by one hit. Lost Wall also turns a Null into Weak.
    out.flags.implant.lasting = /lasts for every hit/i.test(text);
    out.flags.implant.overNull = /works on a Null too/i.test(text);
  }
  if ((m = /reveals the target's (weaknesses|whole affinity chart)/i.exec(text)) && skill.damage) out.flags.reads = m[1].toLowerCase() === 'weaknesses' ? 'weaknesses' : 'chart';
  return out;
}

// Instakill (Core Rules): on a weakness hit, a d20 in the instakill range kills outright. The range is 20 at low
// chance, 19–20 at medium, 18–20 at high, and widens by 1 for every 3 Lu the attacker has over the target.
export const KILL_WIDTH = { low: 0, medium: 1, high: 2 };
const fromStandardTable = skill => /magic skills/i.test(skill.source || '') && !/more skills/i.test(skill.source || '') && skill.kind === 'magic' && !skill.stStrike;

/**
 * A skill's instakill chance ('low' | 'medium' | 'high' | null): its own "Instakill, … chance", or the standard
 * Hama and Mudo spells (Skills tab: medium chance at 1 foe, low at all foes).
 */
export function instakillChance(skill, extras = null) {
  const own = (extras || skillExtras(skill)).flags.instakill;
  if (own) return own;
  if (['Light', 'Dark'].includes(skill.element) && fromStandardTable(skill) && !skill.unique && !skill.gmOnly) return /all foes/i.test(skill.target || '') ? 'low' : 'medium';
  return null;
}

/** The secondary ailment standard Fire, Ice and Elec spells carry (Skills tab, "Secondary ailments"). */
export function elementalSecondary(skill, rulesText) {
  if (!rulesText || skill.unique || skill.gmOnly || skill.stStrike) return null; // the strikes carry none (2026-12-08)
  const byElement = { Fire: ['Burning', 0], Ice: ['Frozen', -5], Elec: ['Shock', -5] };
  const hit = byElement[skill.element];
  if (!hit) return null;
  // Other skills only when the "Secondary ailments" paragraph names them (not anywhere in the Skills tab: Trisagion
  // and Ice Age are named in tables but keep only their own effects)
  const para = (/\*\*Secondary ailments:\*\*[^\n]*/.exec(rulesText) || [''])[0];
  const named = new RegExp(`\\b${skill.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(para);
  if (!(fromStandardTable(skill) || named)) return null;
  return { ailment: hit[0], bonus: hit[1], dice: hit[0] === 'Burning' && typeof skill.tier === 'number' ? { count: skill.tier, size: 4 } : null };
}

// ---------- passives ----------

/**
 * Reads a passive skill. Returns {mods, defense, stats, ooc, reminder}:
 *   mods: roll mods; defense: {elements:{Fire:'Resist'}, ailments:{Poison:'Resist'}};
 *   stats: {hpPerLevel, mpPerLevel}; reminder: text shown when nothing could be calculated.
 */
export function passiveEffects(skill) {
  const name = skill.name, effect = skill.effectPart || skill.effect || '';
  const out = { mods: [], defense: { elements: {}, ailments: {} }, stats: {}, reminder: null, post: [] };
  let m;
  if ((m = /^(High )?(\w+) Pleroma$/.exec(name))) {
    const frac = m[1] ? 0.5 : 0.25;
    const label = `${name} (+${m[1] ? '½' : '¼'} of the dice's highest roll)`;
    if (/^heal$/i.test(m[2])) out.mods.push({ source: name, label, pleroma: frac, when: ctx => ctx.heal });
    else {
      const els = coveredElements(m[2]);
      // Slash, Thrust and Strike Pleroma only add to physical hits: a conjured Thrust dagger is magic.
      out.mods.push({ source: name, label, pleroma: frac, when: ctx => !ctx.heal && els.includes(hitElement(ctx)) && (!PHYS.includes(hitElement(ctx)) || isPhysicalHit(ctx)) });
    }
    return out;
  }
  // Qi: single-target melee skills of one physical type used at range, hitting another affinity. Since 1 Dec also the
  // skills of that type that hit random adjacent foes: at range their hits go to random foes the user can see.
  if ((m = /^Your single-target melee (Slash|Thrust|Strike) skills, (your \1 skills that hit random adjacent foes, )?and your basic attack if it's \1, can be used at range\. Used at range, the hit deals (Force|Light|Dark) damage/.exec(effect))) {
    const type = m[1], random = !!m[2], as = m[3];
    out.mods.push({
      source: name, kind: 'switch', label: `Use it at range: ${as} damage`, affinityAs: as,
      when: ctx => {
        if (ctx.element !== type || !isPhysicalHit(ctx) || ctx.ranged) return false;
        const t = ctx.basicAttack ? '1 foe' : (ctx.skill.target || '');
        return /^1 foe$/i.test(t) || (random && /random foe/i.test(t));
      },
    });
    return out;
  }
  if ((m = /^\+(\d+) crit range on physical attacks/.exec(effect))) { out.mods.push({ source: name, label: `+${m[1]} crit range (physical)`, critRange: +m[1], when: isPhysicalHit }); return out; }
  if ((m = /^\+(\d+) crit range$/.exec(effect))) { out.mods.push({ source: name, label: `+${m[1]} crit range`, critRange: +m[1] }); return out; }
  if ((m = /^\+(\d+) to hit$/.exec(effect))) { out.mods.push({ source: name, label: `+${m[1]} to hit`, toHit: +m[1] }); return out; }
  // Martial Lore (from Metaphor: ReFantazio): the basic attack rolls its dice one or two extra times
  if ((m = /^(Greater )?Martial Lore$/.exec(name))) { out.mods.push({ source: name, label: `${name}: basic attack dice ×${m[1] ? 3 : 2}`, extraRolls: m[1] ? 2 : 1, martialLore: true, when: ctx => ctx.basicAttack }); return out; }
  if (/^Critical Zealot$/.test(name)) { out.mods.push({ source: name, label: 'Crits roll 3× (4× on a weakness), other hits one die size smaller', zealot: true }); return out; }
  if (/poison dice go/i.test(effect)) { out.stats.poisonSteps = skill.variantIndex === 1 ? 2 : 1; return out; }
  if ((m = /^(?:Max (HP|MP) )?\+ ?(?:(\d+) × )?Level$/.exec(effect.trim()))) {
    const which = m[1] || (/^Mana/.test(name) ? 'MP' : 'HP');
    out.stats[which === 'HP' ? 'hpPerLevel' : 'mpPerLevel'] = m[2] ? +m[2] : 1; return out;
  }
  if ((m = /^(Resist|Null|Repel|Drain) (\w+)$/.exec(name))) {
    const els = coveredElements(m[2]);
    if (els.length) { els.forEach(e => { out.defense.elements[e] = m[1]; }); return out; }
    const a = ailmentName(m[2]);
    if (a) { out.defense.ailments[a] = m[1]; return out; }
    if (AILMENT_GROUPS[m[2]]) { AILMENT_GROUPS[m[2]].forEach(x => { out.defense.ailments[x] = m[1]; }); return out; }
  }
  if ((m = /^Regain (\d)d4 or (\d)d4 MP when you hit a weakness or crit/.exec(effect)) || /restore$/i.test(name)) {
    const count = /^High/.test(name) ? 2 : 1;
    out.post.push({ source: name, when: 'weakOrCrit', mp: { count, size: 4 } }); return out;
  }
  // Inspiring Leader: worked out when the demon levels up (levelup.js), nothing to keep in mind at the table
  if (name === 'Inspiring Leader') return out;
  out.reminder = `${name}: ${skill.effect || effect}`;
  return out;
}

// ---------- innates ----------

/**
 * Reads an innate. `own` effects are the combatant's own; `field` effects are what it gives allies while on
 * the field (offered as switches on every player's skill panel). Returns {mods, switches, reminder, flags}.
 */
export function innateEffects(innate) {
  const out = { mods: [], fieldMods: [], flags: {}, reminder: null };
  if (!innate) return out;
  const name = innate.name, effect = innate.effect || '';
  const el = innate.element || null;
  let m;
  // ---- the owner's own effects
  if (/^Bizarro Eye$/i.test(name) || /magic attack rolls use d20 \+ Lu/i.test(effect)) { out.flags.magicHitStat = 'Lu'; return out; }
  if (/^Brutal Mauler$/i.test(name)) { out.flags.missDamageSt = true; return out; }
  if (innate.family === 'Gestalt' || /^\w+ Gestalt$/.test(name)) {
    const gel = el || canon(name.split(' ')[0]) || (/^phys/i.test(name) ? 'Phys' : null);
    const els = coveredElements(gel || '');
    out.mods.push({ source: name, kind: 'switch', label: 'Other allies on the field with a skill of that element', count: 2, diceStepsPer: 1, when: ctx => els.includes(ctx.element) });
    return out;
  }
  if ((m = /^Your (\w+), (\w+) or (\w+) dice step up 1 for every 2 hits/.exec(effect))) {
    const pick = [m[1], m[2], m[3]][innate.variantIndex ?? 0];
    out.mods.push({ source: name, kind: 'switch', label: 'Hits allies landed earlier this round (pairs)', count: 2, diceStepsPer: 1, when: ctx => ctx.element === canon(pick) });
    return out;
  }
  // Marked for Ruin (Wizard template): an implant marks its element; the next attack of it rolls its dice once more.
  // The skill panel sets attacker.ongoing.marked when an implant lands; the attack that uses it clears it.
  if (/your next attack of that element rolls its dice one extra time/i.test(effect)) {
    out.flags.markOnImplant = true;
    out.mods.push({ source: name, label: `${name}: dice rolled one extra time (marked element)`, extraRolls: 1, markUse: true, when: ctx => !!ctx.attacker.ongoing?.marked && ctx.attacker.ongoing.marked === ctx.element && !ctx.heal });
    return out;
  }
  // Roaring Mist: the one-element form of the line above
  if ((m = /^Your (\w+) dice step up 1 for every 2 hits/.exec(effect))) {
    const own = canon(m[1]);
    out.mods.push({ source: name, kind: 'switch', label: 'Hits allies landed earlier this round (pairs)', count: 2, diceStepsPer: 1, when: ctx => ctx.element === own });
    return out;
  }
  if (/^\+2 to hit and \+1 crit range against the target the previous ally attacked/.test(effect)) { out.mods.push({ source: name, kind: 'switch', label: 'Target is the one the previous ally attacked', toHit: 2, critRange: 1 }); return out; }
  if (/^Your dice step up 1 while another Paw-to-Paw (demon|combatant)/.test(effect)) { out.mods.push({ source: name, kind: 'switch', label: 'Another Paw-to-Paw combatant on the field', stepLabel: 'Paw-to-Paw', diceSteps: 1 }); return out; }
  // Expert Pizza Carrier: a stage at the end of a turn without damage. The app can't see the turn end,
  // so the detail screen gets a button for it (and the skill panel a reminder after a no-damage Use).
  if ((m = /^At the end of a turn in which you dealt no damage, you gain (Attack|Defense|Accuracy and Evasion) \+(\d) stage/.exec(effect))) {
    out.flags.endTurnNoDamage = { kind: m[1] === 'Accuracy and Evasion' ? 'Accuracy' : m[1], stages: +m[2] };
    return out;
  }
  // Rainbow Feathers: MP per weakness hit, crit or extra damage. The app rarely knows the target's affinities, so the panel
  // offers a button after the roll; the reveal itself is for the GM.
  if ((m = /^When you strike a weakness, crit or deal extra damage, you regain (\d+)d(\d+) MP( for each hit that did)?/.exec(effect))) {
    out.flags.weaknessMp = { count: +m[1], size: +m[2], perHit: !!m[3] };
    if (/the GM reveals all of the target's affinities/i.test(effect)) out.reminder = `${name}: the GM reveals all of the target's affinities.`;
    return out;
  }
  if (/^(Its|Your) attacks, magic included, can crit against foes with lower Ag/.test(effect)) { out.mods.push({ source: name, kind: 'switch', label: 'Target has lower Ag', canCrit: true, autoWhen: ctx => ctx.target.ag != null && ctx.target.ag < ctx.attacker.stats.Ag }); return out; }
  if (/^(Its|Your) attacks always crit against a target that is Asleep or has Mirage/.test(effect)) { out.mods.push({ source: name, label: 'Always crits on a sleeping or Mirage target', critAlways: true, canCrit: true, when: ctx => ctx.target.ailments.includes('Sleep') || ctx.target.ailments.includes('Mirage') }); return out; }
  // Xibalba Calling: Instakill skills can crit when the hit isn't on a weakness (there Instakill applies instead)
  if (/^Your skills with Instakill can crit on hits that aren't weakness hits/.test(effect)) { out.mods.push({ source: name, canCrit: true, notOnWeak: true, when: ctx => !ctx.weak && !!instakillChance({ ...ctx.skill, element: ctx.element }, skillExtras(ctx.skill)) }); return out; }
  // Crippling Blow: the Instakill rule on every hit, weakness or not
  if ((m = /^(?:Its|Your) attacks have Instakill, (low|medium|high) chance, and it works on every hit/.exec(effect))) { out.flags.instakillAny = m[1].toLowerCase(); return out; }
  if (/^Draining skills recover twice the HP and MP/i.test(effect)) { out.flags.drainTwice = true; return out; } // Bloody Vampiric
  if (/^While (its|your) Accuracy and Evasion are raised/.test(effect)) { out.mods.push({ source: name, label: '+1 crit range (Accuracy and Evasion raised)', critRange: 1, when: ctx => (ctx.attacker.buffs.Accuracy || 0) >= 1 }); return out; }
  if (/^While (it has|you have) an ailment, (its|your) Ice skills deal double damage/.test(effect)) { out.mods.push({ source: name, label: 'Double damage (has an ailment)', double: true, when: ctx => ctx.element === 'Ice' && ctx.attacker.ailments.length > 0 }); return out; }
  if (/^Each time (it uses|you use) a physical skill, (its player|you) may make it a (Dark|Light)/.test(effect) || /^The same as Absolute Wicker, but the hit becomes (Light|Dark)/.test(effect)) {
    const to = /becomes Light|make it a Light/.test(effect) ? 'Light' : 'Dark';
    out.mods.push({ source: name, kind: 'switch', label: `Make this physical skill a ${to} skill`, convertTo: to, when: ctx => ctx.skill.kind === 'physical' });
    return out;
  }
  // ---- what it gives allies while on the field (also applies to itself unless the text says otherwise)
  if ((m = /^While on the field, allies' hits on that element's weakness step their dice up 1/.exec(effect))) {
    const mel = el || melodyElement(name);
    out.fieldMods.push({ source: name, kind: 'switch', label: `${name} on the field`, diceSteps: 1, when: ctx => ctx.weak && ctx.element === mel });
  } else if (/^While on the field, allies' physical crits roll the dice one extra time/.test(effect)) {
    out.fieldMods.push({ source: name, kind: 'switch', label: `${name} on the field`, extraRollsOnCrit: 1, when: isPhysicalHit });
  } else if (/^While on the field, allies' (healing|support) skills cost half MP/.test(effect)) {
    const which = /healing/.test(effect) ? 'heal' : 'support';
    out.fieldMods.push({ source: name, kind: 'switch', label: `${name} on the field`, halfMp: true, when: ctx => which === 'heal' ? ctx.heal : ['support', 'recovery'].includes(ctx.skill.kind) && !ctx.heal });
  } else if ((m = /^While on the field, all allies' (\w+) damage, the basic Attack included, steps its dice up 1/.exec(effect))) {
    // Thrust Enhancer (Zhu Tun She, 2026-12-04): the skill's own element counts, so a Thrust skill turned into Light
    // or Dark by Absolute Wicker / Jian Qi still steps up (everything but affinity, Block and Pleroma stays physical)
    const tel = canon(m[1]);
    out.fieldMods.push({ source: name, kind: 'switch', label: `${name} on the field (${tel} dice 1 size bigger)`, diceSteps: 1, when: ctx => !ctx.heal && (ctx.basicAttack ? ctx.attacker.attackType : ctx.skill.element) === tel });
  } else if (/^While on the field, all allies get that element's Pleroma/.test(effect)) {
    const pel = el;
    out.fieldMods.push({ source: name, kind: 'switch', label: `${name} on the field (${pel} Pleroma)`, pleroma: 0.25, when: ctx => !ctx.heal && ctx.element === pel });
  } else if (/^The next player in seat order steps their dice up 2 on weakness hits/.test(effect)) {
    out.fieldMods.push({ source: name, kind: 'switch', label: `${name} (you're next in seat order)`, diceSteps: 2, when: ctx => ctx.weak, others: true });
  } else if (/^While on the field, allies get \+2 to hit and \+1 crit range against foes with ailments/.test(effect)) {
    out.fieldMods.push({ source: name, kind: 'switch', label: `${name} on the field`, toHit: 2, critRange: 1, when: ctx => ctx.target.ailments.length > 0 });
  } else if (/^While on the field, anyone with an ailment takes dice 1 step bigger, and all ailment rolls get \+3/.test(effect)) {
    out.fieldMods.push({ source: name, kind: 'switch', label: `${name} on the field`, diceSteps: 1, ailmentBonus: 3, when: ctx => ctx.target.ailments.length > 0 || ctx.ailmentRoll });
  } else if ((m = /^While on the field, allies' (Light|Force|magic) attacks can crit/.exec(effect))) {
    const what = m[1];
    out.fieldMods.push({ source: name, kind: 'switch', label: `${name} on the field`, canCrit: true, when: ctx => what === 'magic' ? ctx.skill.kind === 'magic' : ctx.element === what });
  } else if ((m = /^While on the field, (.+?) allies step their dice up 2 on weakness hits/.exec(effect))) {
    out.fieldMods.push({ source: name, kind: 'switch', label: `${name} on the field (${m[1]} allies)`, diceSteps: 2, when: ctx => ctx.weak });
  } else if (/^While on the field, both sides get \+3 on ailment rolls, Instakill chance goes up one level/.test(effect)) {
    out.fieldMods.push({ source: name, kind: 'switch', label: `${name} on the field`, ailmentBonus: 3, killStep: 1 });
    out.reminder = `${name}: enemies get the same bonuses, and every shake-off roll gets −5.`;
  } else if (/^While on the field, all allies get every Pleroma/.test(effect)) {
    out.fieldMods.push({ source: name, kind: 'switch', label: `${name} on the field (every Pleroma)`, pleroma: 0.25 });
  } else if (/^While on the field, all MP costs and MP regain are doubled/.test(effect)) {
    out.fieldMods.push({ source: name, kind: 'switch', label: `${name} on the field (double MP cost)`, doubleMp: true });
    out.reminder = `${name}: all MP regain is doubled too.`;
  } else if (/^While on the field, every multi-hit skill on your side steps its dice up 1/.test(effect)) {
    out.fieldMods.push({ source: name, kind: 'switch', label: `${name} on the field`, diceSteps: 1, when: ctx => ctx.multiHit });
  } else {
    out.reminder = `${name}: ${effect}`;
  }
  return out;
}

function melodyElement(name) {
  const map = { Fiery: 'Fire', Gusting: 'Force', Thunderous: 'Elec', Blessed: 'Light', Twilit: 'Dark', Frigid: 'Ice', Icy: 'Ice' };
  return map[name.split(' ')[0]] || null;
}
