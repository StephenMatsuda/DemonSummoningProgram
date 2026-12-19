// Resolves a skill use the way the Core Rules describe it: to-hit, crits, damage, ailments, healing.
// Every number comes with a breakdown line, so the player can see where it came from.
// The same function also gives the "what to roll" reference without rolling (mode: 'plan').

import { d20, rollDie, ladderDice, diceText, rollList, rollHits } from './dice.js';
import { skillExtras, elementalSecondary, passiveEffects, innateEffects, isPhysicalHit, instakillChance, KILL_WIDTH } from './effects.js';
import { PHYS } from '../rules/constants.js';

const TECHNICAL = { Burning: ['Force', 'Nuclear'], Shock: [...PHYS, 'Nuclear'], Frozen: [...PHYS, 'Nuclear'] };

/**
 * attacker: {name, level, stats, buffs:{Attack,Defense,Accuracy}, ailments:[], ongoing:{charge,concentrate,criticalEye,hygeianCup},
 *            passives:[skill], innate, hp, maxHp, attackType}
 * target:   {affinity:'Neutral'|'Weak'|'Resist'|'Null'|'Repel'|'Drain', defense:-2..2, accuracy:-2..2,
 *            ag, lu (optional), ailments:[], ailmentAffinity:'Neutral'|'Weak'|'Resist'|'Null', hpState:'full'|'above'|'below'}
 * switches: {[modKey]: true | number}   fieldMods: ally innates offered as switches
 */
/** The basic attack as the held weapon makes it: with the weapon's ailment, drain, buffs and debuffs. */
export const withWeapon = (skill, weapon) => (skill.basicAttack && weapon?.extra ? { ...skill, extra: [skill.extra, weapon.extra].filter(Boolean).join('. ') } : skill);

export function resolveSkill({ skill, attacker, target = {}, switches = {}, fieldMods = [], rulesText = '', mode = 'roll' }) {
  target = { affinity: 'Neutral', defense: 0, accuracy: 0, ailments: [], ailmentAffinity: 'Neutral', ...target };
  const out = { skill: skill.name, lines: [], hits: [], damage: null, heal: null, ailments: [], notes: [], post: [], mpCost: skill.mp || 0, reference: [] };
  const line = (group, label, value) => out.lines.push({ group, label, value });

  skill = withWeapon(skill, attacker.weapon);
  // A weapon with a shape turns the basic attack into an attack of that shape (all foes inside, or random ones)
  const shape = skill.basicAttack ? attacker.weapon?.shape || '' : '';
  if (shape && !/^(Melee|Ranged)/.test(shape)) {
    const random = /random/i.test(shape);
    skill = { ...skill, allFoes: !random, random, weaponShape: shape, target: random ? 'A random foe per hit' : 'All foes' };
  }
  const extras = skillExtras(skill);
  const own = innateEffects(attacker.innate);
  const passive = (attacker.passives || []).map(passiveEffects);
  const basicAttack = !!skill.basicAttack;

  // Element and kind of the hit
  let element = basicAttack ? attacker.attackType : skill.element;
  let kind = skill.kind;
  const switchOn = key => switches[key] === true || (typeof switches[key] === 'number' && switches[key] > 0);
  const allMods = [
    ...extras.mods.map(m => ({ ...m, key: `skill:${m.label}` })),
    ...passive.flatMap(p => p.mods).map(m => ({ ...m, key: `passive:${m.source}` })),
    ...own.mods.map(m => ({ ...m, key: `innate:${m.source}` })),
    ...fieldMods.map(m => ({ ...m, kind: 'switch', key: `field:${m.source}` })),
  ];
  const convert = allMods.find(m => m.convertTo && switchOn(m.key) && skill.kind === 'physical');
  if (convert) { element = convert.convertTo; }
  const physical = kind === 'physical' || basicAttack;
  const stStrike = physical || extras.flags.stStrike;
  const heal = !!skill.heal;
  const damaging = !!skill.damage && !extras.flags.noDamage;
  const ranged = basicAttack ? !!attacker.gunAttack || /^Ranged/.test(shape) : !!skill.gun;
  const weapon = basicAttack ? attacker.weapon : null; // an equipped weapon (or unarmed) sets the dice and attacks
  const ctx = { skill, element, weak: target.affinity === 'Weak' && element !== 'Almighty', target, attacker, heal, basicAttack, ranged, multiHit: (h => !h?.fixed || h.fixed > 1)(weapon?.hits || skill.hits), ailmentRoll: false };
  // Mods that apply to this use
  const active = allMods.filter(m => {
    if (m.convertTo) return false;
    if (m.kind === 'switch' && !switchOn(m.key) && !(m.autoWhen && m.autoWhen(ctx))) return false;
    return !m.when || m.when(ctx);
  });
  const countOf = m => (typeof switches[m.key] === 'number' ? Math.min(switches[m.key], m.count || 99) : 1);
  // Qi: the hit uses another affinity (only one Qi per attack); everything else stays physical.
  const qi = active.find(m => m.affinityAs) || null;
  const hitAs = qi ? qi.affinityAs : element;
  // Like Absolute Wicker, the Qi hit counts as its new element for Pleroma too (FORCE Pleroma, not SLASH Pleroma)
  if (qi) {
    const asCtx = { ...ctx, element: hitAs };
    for (let i = active.length - 1; i >= 0; i--) if (active[i].pleroma) active.splice(i, 1);
    active.push(...allMods.filter(m => m.pleroma && (m.kind !== 'switch' || switchOn(m.key) || m.autoWhen?.(asCtx)) && (!m.when || m.when(asCtx))));
  }

  // MP cost
  const half = active.find(m => m.halfMp);
  if (half && skill.mp) { out.mpCost = Math.ceil(skill.mp / 2); line('MP', `${half.source}: half MP, rounded up`, out.mpCost); }
  const twice = active.find(m => m.doubleMp);
  if (twice && out.mpCost) { out.mpCost *= 2; line('MP', `${twice.source}: double MP`, out.mpCost); }

  // ---------- healing ----------
  if (heal) {
    const h = skill.heal;
    if (h.full) { out.heal = { full: true }; line('Heal', 'Heals to full HP', 'full'); return finish(out, mode); }
    const rolls = attacker.ongoing?.hygeianCup ? 2 : 1;
    const dice = ladderDice(h.count, h.size, 0);
    const hpl = bestPleroma(active);
    out.reference.push(`Heal: ${diceText(dice)}${rolls > 1 ? ', rolled twice (Hygeian Cup),' : ''} + ${attacker.stats.Ma} (Ma)${hpl ? ` + ${pleromaAdd(hpl, dice, rolls)} (${hpl.source})` : ''}. Healing never misses and never crits.`);
    if (mode === 'plan') return finish(out, mode);
    let diceTotal = 0; const rolled = [];
    for (let r = 0; r < rolls; r++) { const x = rollList(dice); diceTotal += x.total; rolled.push(...x.rolls); }
    line('Heal', `${diceText(dice)}${rolls > 1 ? ' ×2 (Hygeian Cup)' : ''}`, diceTotal);
    line('Heal', 'Ma', attacker.stats.Ma);
    let total = diceTotal + attacker.stats.Ma;
    if (hpl) { const add = pleromaAdd(hpl, dice, rolls); total += add; line('Heal', hpl.label, add); }
    out.heal = { total, dice: rolled };
    if (rolls > 1) out.post.push({ clear: 'hygeianCup' });
    return finish(out, mode);
  }

  // ---------- dedicated ailment skills ----------
  if (extras.flags.dedicated || extras.flags.dedicatedRandom || extras.flags.dedicatedBoth) {
    const bonus = /high chance/i.test(skill.extra || '') ? 5 : 0;
    const list = extras.flags.dedicatedBoth || [extras.flags.dedicated || null];
    for (const a of list) out.ailments.push(ailmentRoll({ ailment: a, randomTable: extras.flags.dedicatedRandom, bonus: dedicatedChance(skill, a), dice: extras.flags.dedicatedDice, attacker, target, active, mode, dedicated: true, skill }));
    // What to roll, in plain words: no to-hit roll, just the ailment roll per foe
    const allFoes = skill.allFoes || /all foes/i.test(skill.target || '');
    if (extras.flags.dedicatedRandom) out.reference.push(`Ailment${allFoes ? ', for each foe' : ''}: roll d${extras.flags.dedicatedRandom.length}. ${tableText(extras.flags.dedicatedRandom)}.`);
    for (const a of out.ailments) {
      const sum = a.parts.reduce((s, p) => s + p.value, 0);
      const why = a.parts.map((p, i) => (i === 0 ? `${p.label} ${p.value}` : `${p.label} ${sign(p.value)}`)).join(', ');
      out.reference.push(`${extras.flags.dedicatedRandom ? 'That ailment' : a.ailment}${allFoes ? ', for each foe' : ''}: d20 + ${sum} (${why}) against 10 + the foe's Lu${a.vs != null ? ` (${a.vs})` : ''}.${a.vs != null ? odds(a.vs - sum, null) : ''}${a.dot ? ` It deals ${a.dot}.` : ''}`);
    }
    out.reference.push("No to-hit roll and no damage. A foe Weak to the ailment always gets it, Resist gives −5, Null can't be affected.");
    return finish(out, mode);
  }

  if (!damaging) {
    if (extras.flags.mpDrain) return mpDrain(out, extras.flags.mpDrain, attacker, target, active, mode, line, own.flags.drainTwice ? 2 : 1);
    if (extras.flags.implant) return implant(out, extras.flags.implant, attacker, switches, mode, line);
    out.reference.push(['support', 'recovery'].includes(skill.kind) && !extras.flags.deathRoll ? 'No roll: it always works. Tap Use to spend the MP and apply it.' : (skill.effect || skill.extra || 'Settle it at the table.'));
    out.notes.push(skill.effect || skill.extra || 'No roll needed');
    return finish(out, mode);
  }

  // ---------- to hit ----------
  const magicStat = own.flags.magicHitStat && kind === 'magic' ? own.flags.magicHitStat : 'Ag';
  const hitParts = [{ label: magicStat === 'Lu' ? 'Lu (Bizarro Eye)' : 'Ag', value: attacker.stats[magicStat] }];
  const acc = attacker.buffs?.Accuracy || 0;
  if (acc) hitParts.push({ label: `Accuracy ${acc > 0 ? '+' : ''}${acc} stage${Math.abs(acc) > 1 ? 's' : ''}`, value: acc * 2 });
  if (attacker.ailments?.includes('Mirage') && !switchOn('helmsman')) hitParts.push({ label: 'Mirage', value: -5 });
  for (const m of active) if (m.toHit) hitParts.push({ label: m.source === skill.name ? m.label : `${m.source}`, value: m.toHit });
  const hitBonus = hitParts.reduce((s, p) => s + p.value, 0);
  let evasion = null;
  if (target.ag != null) {
    evasion = target.ailments.includes('Frozen') ? 5 : 5 + target.ag + (target.accuracy || 0) * 2;
  }

  // ---------- crit range ----------
  const canCrit = stStrike || active.some(m => m.canCrit);
  const critParts = [];
  if (element === 'Thrust' && physical && !basicAttack) critParts.push({ label: 'Thrust', value: 1 });
  for (const m of active) if (m.critRange) critParts.push({ label: m.source === skill.name ? 'this skill' : m.source, value: m.critRange * countOf(m) });
  if (attacker.ongoing?.criticalEye && physical) critParts.push({ label: 'Critical Eye', value: 3 });
  if (target.lu != null && attacker.stats.Lu > target.lu) {
    const lu = Math.floor((attacker.stats.Lu - target.lu) / 3);
    if (lu) critParts.push({ label: `Lu ${attacker.stats.Lu} vs ${target.lu}`, value: lu });
  }
  const critFrom = Math.max(2, 20 - critParts.reduce((s, p) => s + p.value, 0));
  const critAlways = active.some(m => m.critAlways);
  // ---------- instakill range (Core Rules, Instakill) ----------
  // The skill's own chance works on a weakness hit; an innate like Crippling Blow works on every hit.
  const killStep = active.some(m => m.killStep); // Taboo: one level up, high stays high
  const stepUp = c => (c && killStep ? { low: 'medium', medium: 'high', high: 'high' }[c] : c);
  const killChance = convert || qi ? null : stepUp(instakillChance({ ...skill, element }, extras));
  const anyKill = stepUp(own.flags.instakillAny || null);
  const killLu = target.lu != null && attacker.stats.Lu > target.lu ? Math.floor((attacker.stats.Lu - target.lu) / 3) : 0;
  const killFromOf = chance => (chance ? Math.max(2, 20 - KILL_WIDTH[chance] - killLu) : null);
  const killFrom = killFromOf(killChance), anyKillFrom = killFromOf(anyKill);
  const sureFrom = Math.min(canCrit ? critFrom : 21, killFrom ?? 21, anyKillFrom ?? 21); // a d20 from here always hits

  // ---------- dice ----------
  let { count, size } = skill.damage;
  if (weapon) ({ count, size } = weapon);
  else if (basicAttack && attacker.gunAttack) { count = 1; size = 4; } // a gun basic attack rolls 1d4 + St (Skills tab: Attack)
  if (extras.flags.lowHpDice && attacker.hp != null && attacker.maxHp && attacker.hp < attacker.maxHp / 2) { ({ count, size } = extras.flags.lowHpDice); line('Damage', `Below half HP: ${count}d${size}`, ''); }
  const hpTiers = /(\d+)d(\d+) above half (your|the target's) hp; (\d+)d(\d+) at full hp/i.exec(skill.damageText || '') || (/counted by the target's hp/i.test(skill.damageText || '') ? 'target' : null);
  if (hpTiers) {
    const useTarget = hpTiers === 'target' || hpTiers[3] === "the target's";
    const state = useTarget ? target.hpState : (attacker.hp >= attacker.maxHp ? 'full' : attacker.hp > attacker.maxHp / 2 ? 'above' : 'below');
    // "2d6 + St; 3d8 above half your HP; 6d8 at full HP": each state names its own dice
    if (hpTiers === 'target') { if (state === 'full') count = 4; else if (state === 'above') count = 2; else count = 1; }
    else if (state === 'full') { count = +hpTiers[4]; size = +hpTiers[5]; }
    else if (state === 'above') { count = +hpTiers[1]; size = +hpTiers[2]; }
    line('Damage', `${useTarget ? "Target's" : 'Your'} HP: ${state === 'full' ? 'full' : state === 'above' ? 'above half' : 'half or below'}`, `${count}d${size}`);
  }
  let steps = (attacker.buffs?.Attack || 0) - (target.defense || 0);
  const stepParts = [];
  const modSteps = []; // innate and field bonuses, shown in the breakdown too
  if (attacker.buffs?.Attack) stepParts.push({ label: `Attack ${attacker.buffs.Attack > 0 ? '+' : ''}${attacker.buffs.Attack}`, value: attacker.buffs.Attack });
  if (target.defense) stepParts.push({ label: `Target Defense ${target.defense > 0 ? '+' : ''}${target.defense}`, value: -target.defense });
  for (const m of active) {
    const v = (m.diceSteps || 0) + (m.diceStepsPer || 0) * countOf(m);
    if (v) { steps += v; stepParts.push({ label: m.stepLabel || m.source, value: v }); modSteps.push({ label: m.stepLabel || m.source, value: v }); }
  }
  const zealot = active.find(m => m.zealot);
  const critRollsMod = active.find(m => m.critRolls);
  const hitsInfo = weapon?.hits || skill.hits || { fixed: 1 };
  const statName = skill.damage?.stat || (stStrike ? 'St' : 'Ma'); // a unique skill can add any stat
  const statValue = attacker.stats[statName];

  // Extra rolls that don't depend on the hit roll
  const extraRollParts = [];
  // Martial Lore and Greater Martial Lore don't stack: the stronger one counts
  const lore = active.filter(m => m.martialLore).sort((a, b) => b.extraRolls - a.extraRolls)[0];
  for (const m of active) if (m.extraRolls && (!m.martialLore || m === lore)) extraRollParts.push({ label: m.label || m.source, value: m.extraRolls });
  // Marked for Ruin: the mark is spent by the attack that uses it
  if (mode === 'roll' && active.some(m => m.markUse)) out.post.push({ clear: 'marked' });
  for (const [ail, els] of Object.entries(TECHNICAL)) if (target.ailments.includes(ail) && els.includes(element)) extraRollParts.push({ label: `Target is ${ail}`, value: 1 });
  const baseRolls = 1 + (ctx.weak ? 1 : 0) + extraRollParts.reduce((s, p) => s + p.value, 0);

  const diceNormal = ladderDice(count, size, steps - (zealot ? 1 : 0));
  const diceCrit = ladderDice(count, size, steps);
  // ---------- what to roll: numbered steps in plain words (1 Dec) ----------
  {
    const ref = out.reference;
    const multi = !hitsInfo.fixed || hitsInfo.fixed > 1;
    const allFoes = skill.allFoes || /all foes|foes within/i.test(skill.target || '');
    const foe = allFoes ? 'each foe' : 'the foe';
    // 1. Hits
    if (!hitsInfo.fixed) {
      const h = hitsInfo;
      const range = [h.min ? `at least ${h.min}` : '', h.max ? `at most ${h.max}` : ''].filter(Boolean).join(', ');
      ref.push(`Hits: roll ${h.count || 1}d${h.die}${h.plus ? ` + ${h.plus}` : ''}${range ? ` (${range})` : ''}. That's how many hits you make.${randomWhere(skill, qi)}`);
    } else if (hitsInfo.fixed > 1) ref.push(`Hits: ${hitsInfo.fixed}.${randomWhere(skill, qi)}`);
    else if (skill.random || /random/i.test(skill.target || '')) ref.push(`Target:${randomWhere(skill, qi)}`);
    if (allFoes) ref.push('Everyone in the shape: roll to hit and damage separately for each foe.');
    // 2. To hit
    const hitWhy = hitParts.map((p, i) => (i === 0 ? `${p.label} ${p.value}` : `${p.label} ${sign(p.value)}`)).join(', ');
    ref.push(`To hit${multi ? ', for each hit' : ''}: d20 + ${hitBonus} (${hitWhy}) against ${evasion != null ? `Evasion ${evasion}` : `${foe}'s Evasion (5 + its Ag)`}.${evasion != null ? odds(evasion - hitBonus, sureFrom <= 20 ? sureFrom : null) : ''}`);
    // Pleroma: a share of the dice's highest possible roll, once per roll of the dice, on every hit (3 Dec)
    const pl = bestPleroma(active);
    // 3. Crit range
    const range = critFrom === 20 ? 'a 20' : `${critFrom}–20`;
    const critWhy = critParts.length ? ` (${critParts.map(p => `${p.label} +${p.value}`).join(', ')})` : '';
    if (canCrit) {
      const n = critRollCount(baseRolls, ctx.weak, critRollsMod, zealot, active);
      const notOnWeak = !stStrike && active.some(m => m.notOnWeak); // Xibalba Calling
      const nWeak = ctx.weak || notOnWeak ? null : critRollCount(baseRolls + 1, true, critRollsMod, zealot, active);
      const zealotDice = diceText(diceCrit) !== diceText(diceNormal) ? ` ${diceText(diceCrit)}` : '';
      ref.push(`Crit on ${range}${critWhy}: ${critAlways ? 'this skill always crits. A crit' : 'the hit always lands and'} rolls its damage dice${zealotDice} ${times(n)}${nWeak ? ` (${times(nWeak)} on a weakness)` : ''}${notOnWeak ? ' (not on a weakness)' : ''}.`);
    } else ref.push("This skill can't crit.");
    // Instakill: its own range on the same d20
    const killRange = from => (from === 20 ? 'a natural 20' : `a d20 of ${from}–20`);
    const killWhy = killLu ? ` (Lu ${attacker.stats.Lu} vs ${target.lu} +${killLu})` : '';
    const killLuNote = target.lu == null ? ' The range grows by 1 for every 3 Lu you have over the target.' : '';
    if (killChance) ref.push(`Instakill, ${killChance} chance: on a weakness, ${killRange(killFrom)}${killWhy} kills outright and always hits.${killLuNote} A boss spends a Death Ward instead.`);
    if (anyKill) ref.push(`${attacker.innate?.name || 'Innate'}: Instakill, ${anyKill} chance, on every hit: ${killRange(anyKillFrom)}${killWhy} kills outright and always hits.${killLuNote} A boss spends a Death Ward instead.`);
    // 4. Damage
    const now = diceText(diceNormal);
    const stepWhy = stepParts.map(p => (/[+−-]\d/.test(p.label) ? p.label : `${p.label} ${sign(p.value)}`)).join(', ');
    const ladder = steps ? ` ${stepWhy} turns the base ${count}d${size} into ${now}.` : '';
    const rollWhy = [ctx.weak ? 'weakness' : '', ...extraRollParts.map(p => p.label)].filter(Boolean).join(', ');
    const rolled = baseRolls > 1 ? ` (roll the ${now} ${times(baseRolls)}: ${rollWhy})` : '';
    ref.push(`Damage${multi ? ', for each hit that lands' : ''}: ${now}${rolled} + ${statValue} (${statName}).${ladder}`);
    // Pleroma as its own step: how much it adds depends on how often the dice are rolled (crit, weakness)
    if (pl) {
      const share = pl.pleroma === 0.5 ? 'half' : 'a quarter';
      const cases = [];
      if (!ctx.weak) cases.push(`+${pleromaAdd(pl, diceNormal, baseRolls + 1)} on a weakness`);
      if (canCrit) {
        cases.push(`+${pleromaAdd(pl, diceCrit, critRollCount(baseRolls, ctx.weak, critRollsMod, zealot, active))} on a crit`);
        if (!ctx.weak) cases.push(`+${pleromaAdd(pl, diceCrit, critRollCount(baseRolls + 1, true, critRollsMod, zealot, active))} on a crit on a weakness`);
      }
      ref.push(`${pl.source}${multi ? ', for each hit that lands' : ''}: add +${pleromaAdd(pl, diceNormal, baseRolls)} (${share} of the ${now}'s highest roll, once for every time the dice are rolled)${cases.length ? `; ${cases.join(', ')}` : ''}.`);
    }
    const charge = (stStrike && attacker.ongoing?.charge) ? 'Charge' : !stStrike && attacker.ongoing?.concentrate ? 'Concentrate' : null;
    const extrasLine = [charge ? `${charge} doubles the total` : '', ...active.filter(m => m.double).map(m => `${m.source} doubles the total`)].filter(Boolean);
    if (extrasLine.length) ref.push(`Then: ${extrasLine.join('; ')}.`);
    // 5. Ailments and kill rolls
    const secs = [...extras.secondary];
    const es = elementalSecondary({ ...skill, element }, rulesText);
    if (es && !secs.some(s => s.ailment === es.ailment)) secs.push(es);
    for (const s of secs) {
      const chance = s.bonus > 0 ? ', high chance +5' : s.bonus < 0 ? ', low chance −5' : '';
      const what = s.random ? `A random ailment (d${s.random.length}: ${s.random.map((a, i) => `${i + 1} ${a}`).join(', ')})` : s.ailment;
      const when = s.eachHit ? ', for each hit that lands' : multi ? ', once if any hit lands' : ', if it hits';
      const dot = s.ailment === 'Burning' && s.dice ? ` Burning deals ${s.dice.count}d${s.dice.size} Fire each round.` : s.ailment === 'Poison' ? ` Poison deals ${poisonDice(skill, false, attacker, s.dice)} each round.` : (s.random || []).includes('Poison') ? ` Poison deals ${poisonDice(skill, false, attacker)} each round.` : s.ailment === 'Cancer' ? ' Cancer: at the end of each of its turns its Attack, Defense and Acc/Eva drop 1 stage (down to −2), then it takes 1d8 NUCLEAR. Nothing cures it.' : '';
      ref.push(`${what}${when}: d20 + ${attacker.stats.Lu + (s.bonus || 0)} (Lu ${attacker.stats.Lu}${chance}) against 10 + ${foe}'s Lu${target.lu != null ? ` (${10 + target.lu})` : ''}.${target.lu != null ? odds(10 + target.lu - attacker.stats.Lu - (s.bonus || 0), null) : ''}${dot}`);
    }
    if (extras.flags.deathRoll) {
      const d = extras.flags.deathRoll;
      ref.push(`If it hits, roll another d20: on ${d.natural ? 'a 20' : `${d.from}+`} it kills outright${d.lu ? ', widened by 1 for every 3 Lu you have over the target' : ''}. A boss spends a Death Ward instead.`);
    }
    if (convert) ref.push(`${convert.source}: this hit counts as ${element} for the foe's ${element} affinity, ${element} Block and ${element} Pleroma. Everything else stays physical: Tetrakarn, Charge, and its dice + St, so it can still crit.`);
    if (qi) ref.push(`Used at range (${qi.source}): this hit counts as ${hitAs} for the foe's ${hitAs} affinity, ${hitAs} Block and ${hitAs} Pleroma. Everything else stays physical: Tetrakarn, Charge, and its dice + St, so it can still crit.`);
  }
  if (mode === 'plan') return finish(out, mode);

  // ---------- roll ----------
  const hitsRoll = rollHits(hitsInfo);
  if (hitsRoll.roll != null) line('Hits', `${hitsInfo.text} (rolled ${hitsRoll.roll})`, hitsRoll.count);
  let diceSum = 0, anyHit = false, anyCrit = false, killed = false, pleromaSum = 0;
  const plHit = bestPleroma(active);
  const sleeping = target.ailments.includes('Sleep');
  for (let i = 0; i < hitsRoll.count; i++) {
    const nat = d20();
    const total = nat + hitBonus;
    let crit = false, hit;
    const inCritRange = nat >= critFrom;
    if (nat >= sureFrom) hit = true; // crit range, or the instakill range
    else hit = evasion == null ? null : total >= evasion; // null: the player compares with the target
    if (hit !== false && canCrit && (inCritRange || critAlways)) crit = true;
    if (hit !== false && sleeping && !anyHit) crit = true; // a hit on a sleeper counts as a crit (first hit wakes it)
    const isKill = hit !== false && ((killFrom != null && ctx.weak && nat >= killFrom) || (anyKillFrom != null && nat >= anyKillFrom));
    const h = { natural: nat, total, hit, crit, instakill: isKill, dice: [] };
    if (hit !== false) {
      anyHit = true; anyCrit = anyCrit || crit; killed = killed || isKill;
      const rolls = crit ? critRollCount(baseRolls, ctx.weak, critRollsMod, zealot, active) : baseRolls;
      const dice = crit ? diceCrit : diceNormal;
      for (let r = 0; r < rolls; r++) { const x = rollList(dice); h.dice.push(...x.rolls); diceSum += x.total; }
      if (plHit) { h.pleroma = pleromaAdd(plHit, dice, rolls); pleromaSum += h.pleroma; }
      h.diceText = `${diceText(dice)}${rolls > 1 ? ` ×${rolls}` : ''}`;
      h.diceTotal = h.dice.reduce((s, r) => s + r.value, 0);
    }
    out.hits.push(h);
  }
  // Damage total
  const miss = !anyHit;
  if (miss && own.flags.missDamageSt && physical) {
    out.damage = { total: attacker.stats.St, missDamage: true };
    line('Damage', 'Miss, but Brutal Mauler deals St', attacker.stats.St);
  } else if (!miss) {
    for (const p of modSteps) line('Damage', `${p.label} ${sign(p.value)}`, `dice ${p.value > 0 ? 'up' : 'down'} ${Math.abs(p.value)}`);
    line('Damage', 'Dice', diceSum);
    // The stat is added to every hit that lands (Core Rules: Multi-hit skills)
    const landed = out.hits.filter(h => h.hit !== false).length;
    const statTotal = statValue * landed;
    line('Damage', landed > 1 ? `${statName} ×${landed} hits` : statName, statTotal);
    if (qi) line('Damage', `${qi.source}: at range, hits ${hitAs} affinity`, '');
    let total = diceSum + statTotal;
    if (plHit) { total += pleromaSum; line('Damage', landed > 1 ? `${plHit.label}, all hits` : plHit.label, pleromaSum); }
    const charge = (stStrike && attacker.ongoing?.charge) ? 'Charge' : !stStrike && attacker.ongoing?.concentrate ? 'Concentrate' : null;
    // Every doubler doubles again: Charge plus Fickle Personality is ×4.
    const doublers = [...(charge ? [charge] : []), ...active.filter(m => m.double).map(m => m.source)];
    for (const d of doublers) { total *= 2; line('Damage', `${d}: double`, '×2'); }
    let aff = target.affinity;
    if (element === 'Almighty') aff = 'Neutral';
    if (extras.flags.pierce && ['Resist', 'Null', 'Drain'].includes(aff)) { line('Damage', `Pierce ignores ${aff}`, ''); aff = 'Neutral'; }
    if (aff === 'Resist') { total = Math.floor(total / 2); line('Damage', 'Resist: half, rounded down', total); }
    out.damage = { total: aff === 'Null' ? 0 : total, affinity: aff, crit: anyCrit, instakill: killed, element: hitAs };
    if (aff === 'Null') line('Damage', 'Null', 0);
    if (aff === 'Repel') out.notes.push(`Repelled: you take ${total} ${hitAs} damage`);
    if (aff === 'Drain') out.notes.push(`Drained: the target heals ${total}`);
    if (killed) out.notes.push('Instakill: a demon is knocked out, a character is Dying. A boss spends a Death Ward instead and takes the damage.');
    // After-hit effects
    // Draining skills: you recover the damage dealt (twice that with Bloody Vampiric)
    const drainX = own.flags.drainTwice ? 2 : 1;
    if (drainX > 1 && (extras.flags.drainHp || extras.flags.drainMp)) out.notes.push(`${attacker.innate?.name || 'Bloody Vampiric'}: you recover twice the drained amount`);
    if (extras.flags.drainHp) out.post.push({ healHp: out.damage.total * drainX });
    if (extras.flags.drainMp) out.post.push({ gainMp: out.damage.total * drainX });
    for (const p of passive.flatMap(p => p.post)) {
      if (p.when === 'weakOrCrit' && (ctx.weak || anyCrit)) { const r = rollList(Array(p.mp.count).fill(p.mp.size)); out.post.push({ gainMp: r.total, source: p.source }); line('After', `${p.source}: regain MP`, r.total); }
    }
    // Secondary ailments
    const secs = [...extras.secondary];
    const es = elementalSecondary({ ...skill, element }, rulesText);
    if (es && !secs.some(s => s.ailment === es.ailment)) secs.push(es);
    for (const s of secs) {
      const times = s.eachHit ? out.hits.filter(h => h.hit !== false).length : 1;
      for (let t = 0; t < times; t++) out.ailments.push(ailmentRoll({ ailment: s.ailment, randomTable: s.random, bonus: s.bonus, dice: s.dice, attacker, target, active, mode, skill }));
    }
    if (extras.flags.deathRoll) out.ailments.push(deathRoll(extras.flags.deathRoll, attacker, target, element));
  }
  // Charge / Concentrate are used up by the next attack of their type, even on a miss
  if (stStrike && attacker.ongoing?.charge) out.post.push({ clear: 'charge' });
  if (!stStrike && attacker.ongoing?.concentrate) out.post.push({ clear: 'concentrate' });
  if (physical && attacker.ongoing?.criticalEye) out.post.push({ clear: 'criticalEye' });
  if (extras.flags.after) out.post.push({ set: extras.flags.after });
  for (const b of extras.flags.selfBuffs || []) out.post.push({ buff: b.kind, all: b.all, source: b.name });
  out.notes.push(...extras.notes);
  if (skill.allFoes) out.notes.push('All foes: roll to hit again for each foe caught in the shape.');
  if (skill.random) out.notes.push('Each hit goes to a random foe inside the shape.');
  if (evasion == null && out.hits.some(h => h.hit === null)) out.notes.push("Compare each total with the target's Evasion (5 + its Ag).");
  return finish(out, mode);
}

const times = n => (n === 1 ? 'once' : n === 2 ? 'twice' : n === 3 ? 'three times' : `${n} times`);
/**
 * Poison dice a round (Core Rules: Ailments). Dedicated poisons: d6s, 1d6 / 2d6 / 4d6 by tier. Secondary poisons
 * from attacks: d4s by the skill's tier, like Burning (1d4 to 4d4; 1 Dec). Poison Adept / Master step the die up 1 or 2.
 */
function poisonDice(skill, dedicated, attacker, given = null) {
  const tier = typeof skill?.tier === 'number' ? Math.min(4, Math.max(1, skill.tier)) : 1;
  const count = given ? given.count : dedicated ? [1, 1, 2, 4][tier - 1] : tier; // given: dice the skill names itself
  const steps = Math.max(0, ...(attacker?.passives || []).map(p => passiveEffects(p).stats?.poisonSteps || 0));
  return diceText(ladderDice(count, given ? given.size : dedicated ? 6 : 4, steps));
}
/**
 * " You need 7+ on the d20 (70%)." `need` is the lowest d20 that reaches the target number; `autoFrom` is where the
 * crit range starts (those always hit), or null. There are no automatic misses (Core Rules: Sure hits).
 */
function odds(need, autoFrom) {
  let n = 0;
  for (let d = 1; d <= 20; d++) if (d >= need || (autoFrom != null && d >= autoFrom)) n++;
  if (n === 20) return ' Any d20 does it (100%).';
  if (n === 0) return " Even a 20 isn't enough (0%).";
  const from = autoFrom != null && need > autoFrom ? autoFrom : Math.max(1, need);
  const onlyCrit = autoFrom != null && need > 20;
  return onlyCrit ? ` Only the crit range does it: ${from}+ (${n * 5}%).` : ` You need ${from}+ on the d20 (${n * 5}%).`;
}
/** Where a random-target skill's hits go: physical ones to adjacent foes, others inside the skill's shape. */
function randomWhere(skill, qi = null) {
  if (!(skill.random || /random/i.test(skill.target || ''))) return '';
  if (skill.gun || qi) return ' Each hit goes to a random foe you can see.';
  return skill.kind === 'physical' && !skill.weaponShape ? ' Each hit goes to a random adjacent foe.' : ' Each hit goes to a random foe inside the shape.';
}

function critRollCount(base, weak, critRollsMod, zealot, active) {
  let n;
  if (zealot) n = weak ? 4 : 3;
  else if (critRollsMod) n = weak ? critRollsMod.critRolls + 1 : critRollsMod.critRolls;
  else n = base + 1;
  if (zealot || critRollsMod) n += base - 1 - (weak ? 1 : 0); // keep extra rolls from the target's ailments
  for (const m of active) if (m.extraRollsOnCrit) n += m.extraRollsOnCrit;
  return n;
}

/**
 * What a Pleroma adds to one hit (or one heal): its share (¼, High ½) of the dice's highest possible roll, after any
 * change to die size, once for every time the dice are rolled (a crit or weakness rolling them again counts again),
 * rounded down. 2d8 → highest 16 → Pleroma +4. `dice` is a list of die sizes (ladderDice).
 */
function pleromaAdd(pl, dice, rolls = 1) {
  return Math.floor(pl.pleroma * dice.reduce((s, d) => s + d, 0) * rolls);
}

function bestPleroma(active) {
  return active.filter(m => m.pleroma).sort((a, b) => b.pleroma - a.pleroma)[0] || null;
}

/** A random table as the rules write it: "1–2 Sleep, 3–4 Confusion, 5–6 Charm" (equal neighbours share a range). */
export function tableText(list) {
  const out = [];
  for (let i = 0; i < list.length;) {
    let j = i;
    while (j + 1 < list.length && list[j + 1] === list[i]) j++;
    out.push(`${i === j ? i + 1 : `${i + 1}–${j + 1}`} ${list[i]}`);
    i = j + 1;
  }
  return out.join(', ');
}

function dedicatedChance(skill, ailment) {
  const t = `${skill.extra || ''} ${skill.effect || ''}`;
  const m = /(low|medium|high) chance/i.exec(t);
  if (m) return { low: -5, medium: 0, high: 5 }[m[1].toLowerCase()];
  if (ailment === 'Burning') return 5; // Scorch and Mascorch: high chance
  return 0;
}

/** d20 + Lu + chance bonus vs 10 + target's Lu. Weak: lands automatically, Resist: −5, Null: can't land. */
function ailmentRoll({ ailment, randomTable, bonus = 0, dice, attacker, target, active, mode, dedicated, skill }) {
  const r = { ailment, parts: [{ label: 'Lu', value: attacker.stats.Lu }] };
  if (randomTable) {
    const pick = rollDie(randomTable.length); // d6 for the usual six, or as many sides as a unique skill's list has
    r.ailment = randomTable[pick - 1]; r.picked = pick;
  }
  if (bonus) r.parts.push({ label: bonus > 0 ? 'High chance' : 'Low chance', value: bonus });
  for (const m of active) if (m.ailmentBonus) r.parts.push({ label: m.source, value: m.ailmentBonus });
  const aff = target.ailmentAffinities?.[r.ailment] || target.ailmentAffinity || 'Neutral';
  if (aff === 'Resist') r.parts.push({ label: `Target resists ${r.ailment}`, value: -5 });
  r.vs = target.lu != null ? 10 + target.lu : null;
  r.reference = `${r.ailment}: d20 + ${r.parts.reduce((s, p) => s + p.value, 0)} vs 10 + target's Lu`;
  if (r.ailment === 'Burning' && dice) r.dot = `${dice.count}d${dice.size} Fire each round`;
  if (r.ailment === 'Burning' && dedicated && !dice) r.dot = '2d4 Fire each round';
  if (r.ailment === 'Poison') r.dot = `${poisonDice(skill, dedicated, attacker, dice)} each round`;
  if (mode === 'plan') return r;
  if (aff === 'Null') { r.landed = false; r.why = `Target is immune to ${r.ailment}`; return r; }
  if (aff === 'Weak') { r.landed = true; r.why = `Target is weak to ${r.ailment}`; return r; }
  r.natural = d20();
  r.total = r.natural + r.parts.reduce((s, p) => s + p.value, 0);
  r.landed = r.vs == null ? null : r.total >= r.vs;
  return r;
}

/** Nameless Shooter's natural-20 kill roll and Judgment Light's 16+ kill roll, widened by Lu. */
function deathRoll(rule, attacker, target, element) {
  let from = rule.natural || rule.from;
  const parts = [];
  if (rule.lu && target.lu != null && attacker.stats.Lu > target.lu) { const w = Math.floor((attacker.stats.Lu - target.lu) / 3); from -= w; if (w) parts.push(`Lu +${w}`); }
  const blocked = rule.unlessResist && ['Resist', 'Null', 'Repel', 'Drain'].includes(target.affinity);
  const nat = d20();
  return { ailment: 'Instant kill', natural: nat, vs: from, landed: !blocked && nat >= from, why: blocked ? `Target resists ${rule.unlessResist}` : `Kills on ${from}+${parts.length ? ` (${parts.join(', ')})` : ''}. A boss spends a Death Ward instead.` };
}

function mpDrain(out, rule, attacker, target, active, mode, line, factor = 1) {
  const dice = Array(rule.count).fill(rule.size);
  const regain = factor > 1 ? `you regain twice that (${attacker.innate?.name || 'Bloody Vampiric'})` : 'you regain that much';
  out.reference.push(`To hit: d20 + ${attacker.stats.Ag} (Ag ${attacker.stats.Ag}) against the foe's Evasion (5 + its Ag).`,
    `If it hits: the foe loses ${diceText(dice)} + ${attacker.stats[rule.stat]} (${rule.stat}) MP, and ${regain}. It deals no HP damage.`);
  if (mode === 'plan') return finish(out, mode);
  const x = rollList(dice);
  const total = x.total + attacker.stats[rule.stat];
  line('MP drain', `${diceText(dice)} + ${rule.stat}`, total);
  out.post.push({ gainMp: total * factor });
  out.notes.push(`The target loses ${total} MP and ${factor > 1 ? `you regain ${total * factor}` : 'you regain that much'}, if it hits.`);
  return finish(out, mode);
}

/**
 * Upper ends of the equal d20 bands for a random implant (Skills tab: Weakness implant):
 * four elements 5/10/15/20, three 6/13/20, two 10/20.
 */
export function implantBands(n) {
  return { 1: [20], 2: [10, 20], 3: [6, 13, 20], 4: [5, 10, 15, 20] }[n] || Array.from({ length: n }, (_, i) => Math.round(20 * (i + 1) / n));
}

/**
 * Weakness implants: always land. A random one rolls d20 + the HP sacrificed; the element the player puts on top
 * (switches.implantTop) takes the highest band, the others keep their listed order below it.
 * switches.implantHp: HP lost before the roll (at most HP − 1, checked by the caller).
 */
function implant(out, rule, attacker, switches, mode, line) {
  const changes = rule.overNull ? "neutral, Resist and Null become Weak, Repel and Drain don't change" : "neutral and Resist become Weak, Null, Repel and Drain don't change";
  const span = el => (rule.lasting ? `every ${el} hit on it until the end of the current round` : `the next ${el} hit on it, until the end of your side's next round`);
  const after = el => `The target counts as Weak to ${el} for ${span(el)}: ${changes}.`;
  if (rule.pick) {
    const which = rule.elements.length < 9 ? `${rule.elements.slice(0, -1).join(', ')}${rule.elements.length > 1 ? ' or ' : ''}${rule.elements[rule.elements.length - 1]}` : 'any but Almighty';
    const how = rule.lasting ? 'every hit of it until the end of this round' : "the next hit of it, until the end of your side's next round";
    out.reference.push(`No roll: pick an element (${which}). The foe is Weak to it for ${how}.`);
    out.notes.push(`Pick an element: the target counts as Weak to it for ${rule.lasting ? 'every hit of that element until the end of the current round' : "the next hit of that element, until the end of your side's next round"}. ${changes[0].toUpperCase()}${changes.slice(1).replace(', ', '; ')}.`);
    return finish(out, mode);
  }
  if (!rule.random) {
    const el = rule.elements[0];
    out.reference.push(`No roll: it always lands. ${rule.area ? 'Every foe in the circle is' : 'The foe is'} Weak to ${el} for ${rule.lasting ? `every ${el} hit until the end of this round` : `its next ${el} hit`}.`);
    out.notes.push(rule.area ? after(el).replace('The target counts', 'Every foe inside counts') : after(el));
    return finish(out, mode);
  }
  const top = rule.elements.includes(switches.implantTop) ? switches.implantTop : rule.elements[rule.elements.length - 1];
  const order = [...rule.elements.filter(e => e !== top), top];
  const bands = implantBands(order.length);
  const hp = Math.max(0, Math.floor(+switches.implantHp || 0));
  out.reference.push(`Roll d20${hp ? ` + ${hp} (HP sacrificed)` : ''} for the weakness: ${order.map((e, i) => `${i ? bands[i - 1] + 1 : 1}–${bands[i]}${i === order.length - 1 ? '+' : ''} ${e}`).join(' · ')}.`,
    `It always lands, with no to-hit roll. The foe is Weak to that element for ${rule.lasting ? 'every hit of it until the end of this round' : 'its next hit of it'}.`);
  if (mode === 'plan') return finish(out, mode);
  const nat = d20();
  const total = nat + hp;
  line('Implant', 'd20', nat);
  if (hp) line('Implant', 'HP sacrificed', hp);
  const idx = bands.findIndex(b => total <= b);
  const el = order[idx === -1 ? order.length - 1 : idx];
  line('Implant', `Total ${total}`, el);
  out.implant = { element: el, natural: nat, total, hp };
  if (hp) out.post.push({ loseHp: hp });
  out.notes.push(after(el));
  return finish(out, mode);
}

function sign(v) { return typeof v === 'number' ? (v >= 0 ? `+${v}` : `${v}`) : v; }
function finish(out) { return out; }
