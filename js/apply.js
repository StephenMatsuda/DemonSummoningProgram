// What a support, recovery or item effect does to one of the player's own combatants.
// Effects on foes (debuffs, Breaks) aren't tracked: the app only keeps the player's own side.

import { maxHp, maxMp } from './model.js';
import { rollList, diceText } from './engine/dice.js';

const clampStage = v => Math.max(-2, Math.min(2, v));

/**
 * Reads a support/recovery skill's effect into things the app can do to an ally.
 * Returns {buffs:{Attack:+1}, ongoing:['charge'], cure:true, revive:'half'|'full', fullHeal, allAllies, self, foe, text}
 */
export function supportEffect(skill) {
  const t = `${skill.effect || ''}`;
  const name = skill.name;
  const e = { buffs: {}, ongoing: [], text: t };
  const target = (skill.target || '').toLowerCase();
  e.self = /^self$/.test(target);
  e.allAllies = /all allies/.test(target);
  e.foe = /foe/.test(target) || /\bremove all buffs/i.test(t);
  let m;
  const stage = (kind, v) => { e.buffs[kind] = (e.buffs[kind] || 0) + v; };
  // Every stage clause counts, so a unique skill can write "Attack +1 stage. Defense −1 stage"
  for (const c of t.matchAll(/\b(Attack|Defense|Accuracy and Evasion|All three) ([+−-])(\d) stages?/gi)) {
    const v = (c[2] === '+' ? 1 : -1) * +c[3], w = c[1].toLowerCase();
    if (w === 'all three') ['Attack', 'Defense', 'Accuracy'].forEach(k => stage(k, v));
    else stage(w === 'accuracy and evasion' ? 'Accuracy' : w === 'attack' ? 'Attack' : 'Defense', v);
  }
  if ((m = /Accuracy and Evasion go up (\d) stage/.exec(t))) stage('Accuracy', +m[1]);
  if ((m = /Defense goes up (\d) stage/.exec(t))) stage('Defense', +m[1]);
  if (/\bRemove all debuffs/i.test(t)) e.clearDebuffs = true;
  if (/\bRemove all buffs/i.test(t)) e.clearBuffs = true;
  if (/^charge$/i.test(name) || /next physical attack deals double damage/i.test(t)) e.ongoing.push('charge');
  if (/^concentrate$/i.test(name) || /next magic attack deals double damage/i.test(t)) e.ongoing.push('concentrate');
  if (/next physical attack gets \+3 crit range/i.test(t)) e.ongoing.push('criticalEye');
  if (/next healing skill rolls its dice twice/i.test(t)) e.ongoing.push('hygeianCup');
  if (/^Taunt\b|the GM targets (you|them)/i.test(t) || /^taunt/i.test(name)) e.ongoing.push('taunt');
  if (/Repels the next non-Almighty physical hit/.test(t)) e.ongoing.push('tetrakarn');
  if (/Repels the next non-Almighty magic hit/.test(t)) e.ongoing.push('makarakarn');
  // A Wall names its element in its skill name (Fire Wall); a unique one can say it in the text instead
  if (/Raises the ally's affinity/.test(t)) e.wall = /affinity to (Slash|Thrust|Bludgeon|Fire|Ice|Elec|Force|Light|Dark)\b/.exec(t)?.[1] || name.split(' ')[0];
  if (/cure all ailments|cure its ailments|cure every ailment/i.test(t)) e.cure = true;
  if (/\bRevive .* at half/i.test(t)) e.revive = 'half';
  if (/\bRevive .* at full/i.test(t)) e.revive = 'full';
  if (/to full HP/i.test(t) && !/revive/i.test(t)) e.fullHeal = true;
  return e;
}

/** Applies a support effect to one own combatant. Returns lines describing what changed. */
export function applySupport(c, e, data) {
  const out = [];
  if (e.revive) {
    if (!c.down) out.push(`${c.name} wasn't down.`);
    else { c.down = false; c.hp = e.revive === 'full' ? maxHp(c, data) : Math.floor(maxHp(c, data) / 2); out.push(`${c.name} is back with ${c.hp} HP.`); }
  }
  for (const [k, v] of Object.entries(e.buffs)) {
    c.buffs[k] = clampStage((c.buffs[k] || 0) + v);
    out.push(`${c.name}: ${k === 'Accuracy' ? 'Accuracy/Evasion' : k} ${c.buffs[k] > 0 ? '+' : ''}${c.buffs[k]}`);
  }
  if (e.clearDebuffs) { for (const k of Object.keys(c.buffs)) if (c.buffs[k] < 0) c.buffs[k] = 0; out.push(`${c.name}: debuffs removed`); }
  for (const o of e.ongoing) { c.ongoing[o] = true; out.push(`${c.name}: ${ONGOING_LABEL[o] || o}`); }
  if (e.wall) { c.ongoing.wall = e.wall; out.push(`${c.name}: ${e.wall} Wall`); }
  if (e.cure) {
    const keep = c.ailments.filter(a => a === 'Mud' || a === 'Shroud');
    if (c.ailments.length !== keep.length) out.push(`${c.name}: ailments cured${keep.length ? ` (not ${keep.join(', ')})` : ''}`);
    c.ailments = keep;
  }
  if (e.fullHeal && !c.down) { c.hp = maxHp(c, data); out.push(`${c.name}: full HP`); }
  return out;
}

export const ONGOING_LABEL = {
  charge: 'Charge', concentrate: 'Concentrate', criticalEye: 'Critical Eye', hygeianCup: 'Hygeian Cup',
  taunt: 'Taunt', tetrakarn: 'Tetrakarn', makarakarn: 'Makarakarn',
};

/** HP change with the rules for 0 HP: a demon is knocked out, the character is Dying. */
export function changeHp(c, delta, data, { overMax = false } = {}) {
  const max = maxHp(c, data);
  c.hp = Math.max(0, c.hp + delta);
  if (!overMax) c.hp = Math.min(max, c.hp);
  if (c.hp === 0) c.down = true;
  return c.hp;
}
export function changeMp(c, delta, data) {
  c.mp = Math.max(0, Math.min(maxMp(c, data), c.mp + delta));
  return c.mp;
}

/** Rest: full HP and MP, ailments cleared, a knocked-out demon revived. */
export function rest(c, data) {
  c.hp = maxHp(c, data); c.mp = maxMp(c, data); c.ailments = []; c.down = false;
}

// ---------- items ----------

/**
 * Reads an item's effect. Returns {heal:{count,size}|'quarter'|'full', mp:{count,size}|'full', cure, shard:{element}, overMax, extra}
 */
export function itemEffect(item) {
  const t = item.effect || '';
  const e = { text: t };
  let m;
  if ((m = /Heal 1 ally (\d+)d(\d+) HP/.exec(t))) e.heal = { count: +m[1], size: +m[2] };
  if (/Heal 1 ally a quarter of its max HP/.test(t)) e.heal = 'quarter';
  if (/Heal 1 ally to full HP/.test(t) || /regains all its HP/.test(t)) e.heal = 'full';
  if ((m = /regains (\d+)d(\d+) MP/.exec(t))) e.mp = { count: +m[1], size: +m[2] };
  if (/regains all its MP|all its HP and MP/.test(t)) e.mp = 'full';
  if (/all its HP and MP/.test(t)) e.heal = 'full';
  if (/even past its max HP/.test(t)) e.overMax = true;
  if ((m = /Then roll d6: (.+)$/.exec(t))) e.after = m[1];
  if (/Cure every ailment/.test(t)) { e.cure = true; e.allAllies = /every ally on the field/.test(t); }
  if (/^Revive/.test(t)) e.revive = /half/.test(t) ? 'half' : 'full';
  // Incenses (demons) and balms (player characters): "1 demon gains +1 St for good"
  if ((m = /^1 (demon|player character) gains \+(\d+) (St|Vi|Ma|Ag|Lu) for good/.exec(t))) e.stat = { who: m[1] === 'demon' ? 'demon' : 'character', stat: m[3], amount: +m[2] };
  if (/^(\d+)d(\d+) (?:\w+ or \w+ )?damage/.test(t)) e.shard = { count: 2, size: 6, element: item.element };
  if (/^Reveals the whole affinity chart/.test(t)) e.reveal = true; // Spyscope: the GM tells, nothing to roll
  return e;
}

/** Uses an item on one own combatant (or rolls a shard). Returns {lines, rolls}. */
export function useItem(item, target, data) {
  const e = itemEffect(item);
  const lines = [];
  if (e.shard) {
    const hit = rollList([20]);
    const dmg = rollList(Array(e.shard.count).fill(e.shard.size));
    lines.push(`To hit: d20 ${hit.total} + Ag (whoever throws it) vs each target's Evasion`);
    lines.push(`${diceText(Array(e.shard.count).fill(e.shard.size))} ${e.shard.element} damage: ${dmg.total} (no stat added)`);
    const kill = /\binstakill, (low|medium|high) chance/i.exec(item.effect || '');
    if (kill) {
      const from = 20 - { low: 0, medium: 1, high: 2 }[kill[1].toLowerCase()];
      lines.push(`Instakill, ${kill[1].toLowerCase()} chance: against a foe Weak to it, ${from === 20 ? 'a natural 20' : `a d20 of ${from}–20`} kills outright and always hits (the range grows by 1 for every 3 Lu the thrower has over the target). A boss spends a Death Ward instead.${hit.total >= from ? ' This d20 is in that range.' : ''}`);
    }
    lines.push("Everyone inside the element's tier 1 shape is hit, allies too.");
    return { lines };
  }
  if (e.reveal) return { lines: ["Name the foe: the GM reveals its whole affinity chart."] };
  if (!target) return { lines: ['Pick who gets it.'] };
  if (e.stat) {
    if (target.kind !== e.stat.who) return { lines: [`Only ${e.stat.who === 'demon' ? 'a demon' : 'a player character'} can use this.`], blocked: true };
    const hpBefore = maxHp(target, data), mpBefore = maxMp(target, data);
    const was = target.stats[e.stat.stat];
    target.stats[e.stat.stat] = was + e.stat.amount;
    lines.push(`${target.name}: ${e.stat.stat} ${was} → ${target.stats[e.stat.stat]}`);
    // A higher Vi or Ma raises max HP or MP, and current HP or MP by the same amount
    const dHp = maxHp(target, data) - hpBefore, dMp = maxMp(target, data) - mpBefore;
    if (dHp) { if (!target.down) target.hp += dHp; lines.push(`Max HP ${hpBefore} → ${maxHp(target, data)}`); }
    if (dMp) { target.mp += dMp; lines.push(`Max MP ${mpBefore} → ${maxMp(target, data)}`); }
    return { lines };
  }
  if (e.revive) { lines.push(...applySupport(target, { buffs: {}, ongoing: [], revive: e.revive }, data)); return { lines }; }
  if (target.down) return { lines: [`${target.name} is down: only a revive helps.`], blocked: true };
  if (e.heal) {
    const max = maxHp(target, data);
    let amount;
    if (e.heal === 'full') amount = max;
    else if (e.heal === 'quarter') amount = Math.floor(max / 4);
    else { const r = rollList(Array(e.heal.count).fill(e.heal.size)); amount = r.total; lines.push(`Rolled ${e.heal.count}d${e.heal.size}: ${r.total}`); }
    const before = target.hp;
    changeHp(target, amount, data, { overMax: e.overMax });
    lines.push(`${target.name}: HP ${before} → ${target.hp}`);
  }
  if (e.mp) {
    const before = target.mp;
    const amount = e.mp === 'full' ? maxMp(target, data) : rollList(Array(e.mp.count).fill(e.mp.size)).total;
    changeMp(target, amount, data);
    lines.push(`${target.name}: MP ${before} → ${target.mp}`);
  }
  if (e.cure) lines.push(...applySupport(target, { buffs: {}, ongoing: [], cure: true }, data));
  if (e.after) {
    const d6 = rollList([6]).total;
    const table = e.after;
    lines.push(`Afterwards d6: ${d6} (${table})`);
    if (e.overMax) lines.push('The extra HP above max lasts until the fight ends.');
  }
  return { lines };
}
