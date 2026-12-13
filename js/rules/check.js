// The data check: lists everything in the rules files the app can't use as written,
// so it can be fixed in the doc instead of guessed.

import { getInnate } from './parse.js';
import { skillExtras, passiveEffects, innateEffects } from '../engine/effects.js';

/** Passives, innates and skill effects the app shows as reminder lines instead of calculating. */
export function effectGaps(data) {
  const passives = [], innates = [], skills = [];
  for (const s of data.skills.values()) {
    if (s.gmOnly) continue;
    if (s.kind === 'passive') { const p = passiveEffects(s); if (p.reminder) passives.push(p.reminder); continue; }
    const text = (s.extra || '').trim();
    if (!text) continue;
    const x = skillExtras(s);
    if (!x.mods.length && !x.secondary.length && !x.notes.length && !Object.keys(x.flags).length) skills.push(`${s.name}: ${text}`);
  }
  const seen = new Set();
  for (const d of data.demons.values()) {
    if (d.gmOnly || !d.innate || seen.has(d.innate)) continue;
    seen.add(d.innate);
    const inn = getInnate(data, d.innate);
    const e = innateEffects(inn);
    if (e.reminder) innates.push(e.reminder);
  }
  for (const o of data.origins.values()) {
    if (o.named) continue; // named templates use their player's own innate, listed with the player characters
    const e = innateEffects({ name: o.innate, effect: o.innateEffect });
    if (e.reminder) innates.push(`${e.reminder} (${o.name} template)`);
  }
  // Player characters' innates: how much of each the app can apply by itself.
  const players = [];
  for (const inn of data.innates.values()) {
    if (!inn.players?.length) continue;
    const who = `${inn.name} (${inn.players.join(', ')})`;
    const e = innateEffects(inn);
    if (e.flags.endTurnNoDamage) players.push(`${who}: applied with a button under the innate on the detail screen, because the app can't see when a turn ends or whether damage was dealt. The stage's 3 rounds are counted at the table, like every buff.`);
    else if (e.flags.weaknessMp) players.push(`${who}: the MP comes from a "Weakness, crit or extra damage" button after a roll, because the app rarely knows the target's affinities.${e.reminder ? ' The affinity reveal is only a reminder line for the GM.' : ''}`);
    else if (e.mods.some(m => m.kind === 'switch')) players.push(`${who}: a switch on the skill panel, because the app can't see who else is on the field.`);
    else if (e.reminder) players.push(e.reminder);
  }
  return { passives, innates, skills, players };
}

export function checkData(data) {
  const out = { missingSkills: [], demonGaps: [], missingInnates: [], untiered: [], noDice: [], noMp: [], noKind: [], parseIssues: data.issues.slice() };
  const has = n => data.skills.has(n.toLowerCase());

  const named = new Map(); // skill -> where it's named
  const note = (skill, where) => { if (!named.has(skill)) named.set(skill, []); named.get(skill).push(where); };
  for (const d of data.demons.values()) {
    d.skillsByLevel.forEach(e => note(e.skill, d.name));
    d.uniques.forEach(u => note(u, `${d.name} (unique)`));
  }
  for (const o of data.origins.values()) {
    (o.skills || []).forEach(s => note(s, `${o.name} template`));
    if (o.skillChoice) [...o.skillChoice.oneOf, ...o.skillChoice.plus].forEach(s => note(s, `${o.name} template`));
  }
  for (const [skill, where] of named) if (!has(skill)) out.missingSkills.push({ skill, where: [...new Set(where)] });

  for (const d of data.demons.values()) {
    const gaps = [];
    if (!d.stats) gaps.push('stats');
    if (d.hp == null || d.mp == null) gaps.push('HP / MP');
    if (!d.growth.length && !(d.growthOrder && d.growthOrder.length)) gaps.push('d20 growth table');
    else if (d.growth.length) {
      const covered = new Set(); d.growth.forEach(g => { for (let i = g.from; i <= g.to; i++) covered.add(i); });
      if (covered.size !== 20) gaps.push(`growth table covers ${covered.size} of 20 numbers`);
    }
    if (d.growthOrder && d.growthOrder.length && !d.growth.length) gaps.push('a growth order instead of a d20 table (the app cycles through the order, 2 points a level)');
    if (!d.affinitiesRead) gaps.push('affinities');
    if (!d.attack) gaps.push('basic attack type');
    if (!d.innate) gaps.push('innate');
    if (!d.skillsByLevel.length) gaps.push('skills by level');
    if (d.cardLevel != null && d.level != null && d.cardLevel !== d.level) gaps.push(`level ${d.level} on the roster but ${d.cardLevel} on the card`);
    if (d.stats && d.hp != null) {
      const hp = 10 + d.stats.Vi * 3 + d.level * 4;
      if (hp !== d.hp) gaps.push(`card HP ${d.hp}, formula gives ${hp}`);
    }
    if (d.stats && d.mp != null) {
      const mp = 5 + d.stats.Ma * 2 + d.level * 2;
      if (mp !== d.mp) gaps.push(`card MP ${d.mp}, formula gives ${mp}`);
    }
    if (gaps.length) out.demonGaps.push({ demon: d.name + (d.gmOnly ? ' (GM only)' : ''), gaps });
    if (d.innate && !getInnate(data, d.innate)) out.missingInnates.push({ innate: d.innate, demon: d.name });
  }

  for (const s of data.skills.values()) {
    if (!s.kind) out.noKind.push(s.name);
    if (s.basicAttack) continue;
    if (s.tier == null && !s.unique) out.untiered.push(s.name);
    const damaging = (s.kind === 'physical' || (s.kind === 'magic' && !/no damage/i.test(s.damage?.text || s.effect || ''))) && !/^(Spirit Drain)$/i.test(s.name) && !/\bBreak$|\bWall$/.test(s.name);
    if (damaging && !s.damage && !/dies outright|killed|loses/i.test(s.effect + s.extra)) out.noDice.push(s.name);
    if (s.kind !== 'passive' && s.mp == null) out.noMp.push(s.name);
  }
  return out;
}

export function reportMarkdown(data, result, extra = {}) {
  const n = (m) => [...m.values()];
  const skills = n(data.skills), demons = n(data.demons);
  const L = [];
  L.push('# Data check report', '');
  L.push(`Read from the rules files: ${skills.length} skills (${skills.filter(s => s.gmOnly).length} GM-only), ${demons.filter(d => !d.gmOnly).length} roster demons + ${demons.filter(d => d.gmOnly).length} GM-only, ${data.innates.size} innates, ${data.items.size} items, ${data.origins.size} origin templates.`, '');
  const sec = (title, items, fmt) => {
    L.push(`## ${title}`, '');
    if (!items.length) L.push('Nothing to fix.', '');
    else { items.forEach(i => L.push(`- ${fmt(i)}`)); L.push(''); }
  };
  sec('Skills named in a skill list with no rules entry', result.missingSkills, i => `**${i.skill}**: named by ${i.where.join(', ')}`);
  sec('Demons missing a card field or with a mismatch', result.demonGaps, i => `**${i.demon}**: ${i.gaps.join('; ')}`);
  sec('Innates with no effect entry', result.missingInnates, i => `**${i.innate}** (${i.demon})`);
  sec('Skills with no tier', result.untiered, i => i);
  sec('Damaging skills whose dice the app couldn\'t read', result.noDice, i => i);
  sec('Active skills with no MP cost', result.noMp, i => i);
  sec('Skills the app couldn\'t sort into a kind', result.noKind, i => i);
  if (extra.gaps) {
    L.push('## Effects the app shows as reminder lines', '', 'These are fine as written: the app can\'t know enough to calculate them (who else is on the field, what happened earlier, when a fight ends), so the skill panel or detail screen shows the text as a reminder. Situational ones that change a roll get a switch on the skill panel.', '');
    sec('Skill effects', extra.gaps.skills, i => i);
    sec('Passives', extra.gaps.passives, i => i);
    sec('Innates', extra.gaps.innates, i => i);
    sec('Player character innates the app can only apply in part', extra.gaps.players || [], i => i);
  }
  if (result.parseIssues.length) sec('Other reading problems', result.parseIssues, i => i.text);
  return L.join('\n');
}
