// Reads the five rules files and builds the game data the app runs on.
// The rules files are the source of truth: nothing about a specific demon, skill or item is written here.

import { parseMarkdown, rowsAsObjects, unescapeMd, stripBold } from './markdown.js';
import {
  STATS, PHYS, ELEMENTS, BAR_ELEMENTS, AILMENTS, CARD_AILMENTS, ELEMENTAL_AILMENTS,
  AFFINITY_WORDS, ELEMENT_ALIASES, AILMENT_ALIASES, ORIGINS, HIDDEN_AILMENTS,
} from './constants.js';

export const RULE_FILES = {
  core: 'rules/core-rules.md',
  skills: 'rules/skills.md',
  demons: 'rules/demons.md',
  cards: 'rules/cards.md',
  gm: 'rules/gm-notes.md',
};

// ---------- small helpers ----------

const num = s => { const m = /-?\d+/.exec(s || ''); return m ? parseInt(m[0], 10) : null; };
const isDash = s => !s || /^[–—-]$/.test(s.trim());

/** "A, B and C" / "A, B or C" -> [A, B, C] */
export function splitList(s) {
  return s.split(/,\s*|\s+and\s+|\s+or\s+/).map(x => x.trim()).filter(x => x && !/^[–-]$/.test(x)); // a lone dash = nobody (an innate no demon has yet)
}

function canonElement(word) {
  const w = word.trim();
  if (ELEMENT_ALIASES[w]) return ELEMENT_ALIASES[w];
  if (/^psych?ic$/i.test(w)) return 'Psy';
  const hit = ELEMENTS.find(e => e.toLowerCase() === w.toLowerCase());
  return hit || null;
}
function canonAilment(word) {
  const w = word.trim();
  if (AILMENT_ALIASES[w]) return AILMENT_ALIASES[w];
  return [...AILMENTS, ...HIDDEN_AILMENTS].find(a => a.toLowerCase() === w.toLowerCase()) || null;
}

/** Pulls "(Gun)", "(homebrew)", "(unique: X)", "(tier 2)" and similar notes off a skill name. */
function cleanName(raw) {
  let name = unescapeMd(stripBold(raw));
  const info = { gun: false, homebrew: false, unique: null, tier: null, notes: [] };
  name = name.replace(/\s*\(([^)]*)\)/g, (_, inner) => {
    const t = inner.trim();
    if (/^gun$/i.test(t)) info.gun = true;
    else if (/^homebrew/i.test(t)) { info.homebrew = true; const tm = /tier\s*(\d)/i.exec(t); if (tm) info.tier = +tm[1]; }
    else if (/^unique/i.test(t)) { const m = /^unique(?::\s*([^,]+))?/i.exec(t); info.unique = (m && m[1]) ? m[1].trim() : true; if (/cut for now/i.test(t)) info.notes.push('cut for now'); }
    else if (/^tier\s*\d/i.test(t)) info.tier = num(t);
    else info.notes.push(t);
    return '';
  });
  return { name: name.trim(), info };
}

/**
 * Splits a name cell into the skills it names.
 * "Life Bonus / Gain / Surge" -> Life Bonus, Life Gain, Life Surge
 * "Resist / Null / Repel / Drain Phys" -> Resist Phys, Null Phys, ...
 * "Fire, Ice, Elec, Force, Light or Dark Block" -> Fire Block, ..., Dark Block
 * "Fire Breath, Ice Breath, Wind Breath" -> three names
 */
export function expandNames(text) {
  const t = text.trim();
  if (t.includes(' / ')) {
    const parts = t.split(' / ').map(s => s.trim());
    const words = parts.map(p => p.split(/\s+/));
    const last = words[words.length - 1];
    // Only affinity words or element names share a suffix: "Resist / Null / Drain Phys", "Fire / Ice / Dark Break".
    const sharesSuffix = words.slice(0, -1).every(w => w.length === 1 && (AFFINITY_WORDS.includes(w[0]) || canonElement(w[0])))
      && (AFFINITY_WORDS.includes(last[0]) || canonElement(last[0]));
    if (sharesSuffix && last.length > 1) {
      const suffix = last.slice(1).join(' ');
      return parts.map((p, i) => i === parts.length - 1 ? p : `${p} ${suffix}`);
    }
    if (words[0].length > 1 && words.slice(1).every(w => w.length === 1)) {
      const stem = words[0].slice(0, -1).join(' ');
      return parts.map((p, i) => i === 0 ? p : `${stem} ${p}`);
    }
    return parts;
  }
  // "Light or Dark Shard"
  const pair = /^(\w+) or (\w+) (.+)$/.exec(t);
  if (pair && !pair[1].includes(',')) return [`${pair[1]} ${pair[3]}`, `${pair[2]} ${pair[3]}`];
  // "Fire, Ice, Elec, Force, Light or Dark Block"
  const orMatch = /^(.*)\s+or\s+(\S+)\s+(.+)$/.exec(t);
  if (orMatch && orMatch[1].includes(',')) {
    const heads = [...orMatch[1].split(',').map(s => s.trim()), orMatch[2]];
    if (heads.every(h => h.split(/\s+/).length === 1)) return heads.map(h => `${h} ${orMatch[3]}`);
  }
  if (t.includes(', ')) {
    const parts = t.split(', ').map(s => s.trim());
    if (parts.every(p => p.split(/\s+/).length >= 2)) return parts;
  }
  return [t];
}

/** Variant column: "1 / 2 / 3" lines up with the names from expandNames. */
function variantOf(cell, i, count) {
  if (!cell) return cell;
  const parts = cell.split(' / ').map(s => s.trim());
  if (parts.length === count) return parts[i];
  return cell;
}

function parseTier(cell) {
  if (!cell || isDash(cell)) return null;
  if (/unique/i.test(cell)) return 'unique';
  const n = num(cell);
  return n && n >= 1 && n <= 4 ? n : null;
}

/** "1d8 + St", "1d4 per hit + St", "2d8 + Ma" */
export function parseDamage(text) {
  if (!text) return null;
  const m = /(\d+)d(\d+)(\s*per hit)?(?:\s*\+\s*(St|Vi|Ma|Ag|Lu))?/.exec(text);
  if (!m) return null;
  return { count: +m[1], size: +m[2], perHit: !!m[3], stat: m[4] || null, text };
}

/** "1", "d4", "d4, max 3", "d4, min 2, max 3", "d4 + 1" */
export function parseHits(text) {
  if (!text || isDash(text)) return { fixed: 1, text: '1' };
  const t = text.trim();
  if (/^\d+$/.test(t)) return { fixed: +t, text: t };
  // "d4", "d4 + 1", or several dice added up: "2d6", "2d6 + 1"
  const m = /^(\d*)d(\d+)(?:\s*\+\s*(\d+))?/.exec(t);
  if (!m) return { fixed: 1, text: t, unclear: true };
  const h = { die: +m[2], count: m[1] ? +m[1] : 1, plus: m[3] ? +m[3] : 0, text: t };
  const mn = /min\s*(\d+)/.exec(t); if (mn) h.min = +mn[1];
  const mx = /max\s*(\d+)/.exec(t); if (mx) h.max = +mx[1];
  return h;
}

function parseMp(cell) {
  if (!cell || isDash(cell)) return null;
  return num(cell);
}

/** "Weak Fire, Ice; Resist Force; Null Dark" -> {Fire:'Weak', Ice:'Weak', Force:'Resist', Dark:'Null'} */
export function parseAffinities(text, kind = 'element') {
  const out = {};
  if (!text || isDash(text)) return out;
  const chunks = text.split(/\s*[;·]\s*/);
  let current = null;
  for (const chunk of chunks) {
    const words = chunk.trim();
    if (!words) continue;
    const m = /^(Weak|Resist|Null|Repel|Drain)\b(?:\s+to)?\s*(.*)$/i.exec(words);
    let list;
    if (m) { current = m[1][0].toUpperCase() + m[1].slice(1).toLowerCase(); list = m[2]; } else list = words;
    // "Psy neutral" on its own names no affinity (it used to inherit the Weak before it)
    if (!m && /\bneutral\b/i.test(words)) continue;
    if (!current) continue;
    for (let item of splitList(list.replace(/,?\s*which.*$/i, '').replace(/\bonly\b.*$/i, ''))) {
      item = item.replace(/\bneutral\b/i, '').trim();
      if (!item) continue;
      if (kind === 'element') {
        if (/^phys$/i.test(item)) PHYS.forEach(p => { out[p] = current; });
        else { const e = canonElement(item); if (e) out[e] = current; }
      } else {
        const a = canonAilment(item); if (a) out[a] = current;
      }
    }
  }
  return out;
}

// ---------- skills ----------

/** The demon a section is about: "Hastur, campaign version" -> "Hastur". */
function title(path) {
  return (path[path.length - 1] || '').split(',')[0].trim();
}

function newSkill(base) {
  return {
    name: '', kind: null, element: null, target: '', damage: null, hits: { fixed: 1, text: '1' },
    mp: null, extra: '', effect: '', tier: null, unique: null, gun: false, homebrew: false,
    gmOnly: false, source: '', notes: [], allFoes: false, random: false, heal: null, ...base,
  };
}

function finishSkill(s) {
  const target = s.target || '';
  s.allFoes = /all foes/i.test(target);
  s.random = /random foe/i.test(target);
  if (!s.damage && s.effect && !/^heal\b/i.test(s.effect)) {
    const d = parseDamage(s.effect);
    if (d && (/damage|^\d+d\d+/i.test(s.effect) || (s.kind === 'magic' && d.stat))) s.damage = d;
  }
  if (/^heal\b/i.test(s.effect || '')) {
    const d = parseDamage(s.effect);
    s.heal = d ? d : { full: /full HP/i.test(s.effect) };
  }
  if (s.unique === true) s.unique = 'unique';
  if (s.tier === 'unique' && !s.unique) s.unique = 'unique';
  return s;
}

function addSkill(data, s, issues) {
  finishSkill(s);
  const key = s.name.toLowerCase();
  const prev = data.skills.get(key);
  if (prev && prev.source !== s.source) {
    // The more detailed entry wins; note the duplicate.
    if ((prev.damage && !s.damage) || (prev.tier && !s.tier)) return prev;
  }
  data.skills.set(key, s);
  return s;
}

function kindFromSection(path) {
  const p = path.join(' > ').toLowerCase();
  if (p.includes('passive')) return 'passive';
  if (p.includes('buffs and debuffs')) return 'support';
  if (p.includes('ailment skills')) return 'ailment';
  if (p.includes('recovery')) return 'recovery';
  if (p.includes('support') || p.includes('breaks, walls')) return 'support';
  if (p.includes('weakness implant')) return 'support';
  if (p.includes('physical')) return 'physical';
  if (p.includes('magic') || p.includes('light and dark') || p.includes('almighty')) return 'magic';
  return null;
}

function elementFromSection(path) {
  for (let i = path.length - 1; i >= 0; i--) {
    const first = path[i].split(/[\s(]/)[0];
    if (PHYS.includes(first)) return first;
    if (/^almighty$/i.test(path[i])) return 'Almighty';
  }
  return null;
}

/** Which element or physical type a "Type" / "Element" cell names. */
function typeToElement(cell) {
  const g = /\(gun\)/i.test(cell);
  const e = canonElement(cell.replace(/\(.*\)/, '').trim());
  return { element: e, gun: g };
}

function parseSkillTables(blocks, data, issues, { gmOnly = false, file = 'skills' } = {}) {
  let lastExists = null;
  for (const b of blocks) {
    if (b.type !== 'table') continue;
    const H = b.headers.map(h => h.toLowerCase());
    const objs = rowsAsObjects(b);
    const pathText = b.path.join(' > ');

    // Spell tables: "Tier | Fire | Ice | Elec | Force | Target | Damage | MP"
    if (H[0] === 'tier' && b.headers.slice(1).some(h => canonElement(h))) {
      const elementCols = b.headers.filter(h => canonElement(h));
      for (const o of objs) {
        for (const col of elementCols) {
          const { name } = cleanName(o[col]);
          if (!name || isDash(name)) continue;
          addSkill(data, newSkill({
            name, kind: 'magic', element: canonElement(col), target: o['Target'], damage: parseDamage(o['Damage']),
            mp: parseMp(o['MP']), tier: parseTier(o['Tier']), source: `${file}: ${pathText}`, gmOnly,
          }), issues);
        }
      }
      continue;
    }
    // GM spell tables: "Tier | 1 foe (Ranged) | Damage | MP | All foes (...) | Damage | MP"
    if (H[0] === 'tier' && H[1].startsWith('1 foe')) {
      const elem = canonElement((b.path[b.path.length - 1] || '').split(' ')[0]);
      for (const r of b.rows) {
        const tier = parseTier(r[0]);
        const single = cleanName(r[1]).name;
        if (single && !isDash(single)) addSkill(data, newSkill({ name: single, kind: 'magic', element: elem, target: '1 foe', damage: parseDamage(r[2]), mp: parseMp(r[3]), tier, gmOnly, source: `${file}: ${pathText}` }), issues);
        const multi = cleanName((r[4] || '').split(',')[0]).name;
        if (multi && !isDash(multi)) addSkill(data, newSkill({ name: multi, kind: 'magic', element: elem, target: 'All foes', damage: parseDamage(r[5]), mp: parseMp(r[6]), tier, gmOnly, source: `${file}: ${pathText}`, shape: (r[4].split(',')[1] || '').trim() }), issues);
      }
      continue;
    }
    // Strike table: "Element | Raptorstrike (homebrew, tier 1) | Dracostrike (SMT V, tier 2) | Tiamatstrike (homebrew, tier 3)"
    // Dice: Raptor 1d8 + St, Draco 2d8 + St, Tiamat d4 hits of 1d4 + St. MP from the text above the table
    // ("… 1d8 + St for 3 MP …", "The Wind ones cost 4, 7 and 14 MP"; 2026-12-08: cheaper since they lost their extras).
    if (H[0] === 'element' && (b.headers.length === 3 || b.headers.length === 4) && /strike/i.test(b.headers[1])) {
      const about = blocks.find(x => x.type === 'text' && /A Raptorstrike deals/i.test(x.text))?.text || '';
      const mpIn = (re, fallback) => { const m = re.exec(about); return m ? +m[1] : fallback; };
      const strikeMp = {
        raptor: mpIn(/Raptorstrike deals [^.]*?for (\d+) MP/i, 3), draco: mpIn(/Dracostrike \d+d\d+ \+ St for (\d+) MP/i, 6),
        tiamat: mpIn(/Tiamatstrike[^.]*?for (\d+) MP/i, 12),
      };
      const wind = /The Wind ones cost (\d+), (\d+) and (\d+) MP/i.exec(about);
      const windMp = wind ? { raptor: +wind[1], draco: +wind[2], tiamat: +wind[3] } : strikeMp;
      for (const o of objs) {
        const elem = canonElement(o['Element']);
        b.headers.slice(1).forEach(h => {
          const tier = num(/tier\s*(\d)/i.exec(h)?.[0]);
          const kindOf = /tiamat/i.test(h) ? 'tiamat' : /draco/i.test(h) ? 'draco' : 'raptor';
          const name = cleanName(o[h]).name;
          if (!name) return;
          const spec = { raptor: { dice: '1d8 + St' }, draco: { dice: '2d8 + St' }, tiamat: { dice: '1d4 per hit + St', hits: 'd4' } }[kindOf];
          addSkill(data, newSkill({
            name, kind: 'magic', element: elem, target: '1 foe',
            damage: parseDamage(spec.dice), damageText: spec.dice, hits: parseHits(spec.hits || '1'),
            mp: (elem === 'Force' ? windMp : strikeMp)[kindOf], tier, homebrew: /homebrew/i.test(h), stStrike: true,
            extra: 'Uses St instead of Ma, so it can crit', source: `${file}: ${pathText}`, gmOnly,
          }), issues);
        });
      }
      continue;
    }
    // Ailment skill table: "Ailment | 1 foe | All foes | Tier"
    if (H[0] === 'ailment' && H.includes('1 foe')) {
      for (const o of objs) {
        const ail = canonAilment(o['Ailment']);
        for (const [col, target] of [['1 foe', '1 foe'], ['All foes', 'All foes']]) {
          const { name, info } = cleanName(o[col]);
          if (!name) continue;
          addSkill(data, newSkill({ name, kind: 'ailment', inflicts: ail, target, mp: target === '1 foe' ? 3 : 4, tier: parseTier(o['Tier']), homebrew: info.homebrew, source: `${file}: ${pathText}`, gmOnly }), issues);
        }
      }
      continue;
    }
    if (!H.includes('skill')) continue;
    // Skip tables that only describe shapes or demons.
    if (H.includes('demon') || H.includes('reach') && !H.includes('mp')) {
      if (!(H.includes('effect') && H.includes('mp'))) continue;
    }

    const sectionKind = kindFromSection(b.path);
    const sectionElement = elementFromSection(b.path);
    const isLoadout = H.includes('reach'); // a GM demon's skill list: only adds skills not defined elsewhere
    for (const o of objs) {
      const { name: rawName, info } = cleanName(o['Skill']);
      if (!rawName) continue;
      if (isLoadout) {
        if (data.skills.has(rawName.toLowerCase())) continue;
        const effect = o['Effect'] || '';
        const lead = canonElement(effect.split(/[,.]/)[0]);
        const passive = /passive/i.test(o['Reach'] || '');
        addSkill(data, newSkill({
          name: rawName, kind: passive ? 'passive' : (lead ? 'magic' : null), element: lead, effect,
          target: o['Reach'] || '', mp: parseMp(o['MP']), tier: info.unique ? 'unique' : null,
          unique: info.unique ? title(b.path) : null, gmOnly, source: `${file}: ${pathText}`,
        }), issues);
        continue;
      }
      const variants = expandNames(rawName);
      const effect = o['Effect'] || '';
      // Each entry keeps the index of its " / " variant, so "1 / 2 / 3 / 4" tiers line up.
      let entries = variants.map((name, vi) => ({ name, vi }));
      // "[Element] Pleroma ... Exists for A, B and C"
      if (variants.some(n => /\[(element|ailment)\]/i.test(n))) {
        const ex = /exists for ([^.|]+)/i.exec(effect);
        let list = ex ? splitList(ex[1].replace(/^the same elements?$/i, '')) : [];
        if (ex && /same elements/i.test(ex[1]) && lastExists) list = lastExists;
        if (list.length) lastExists = list;
        entries = entries.flatMap(e => /\[(element|ailment)\]/i.test(e.name) ? list.map(x => ({ name: e.name.replace(/\[(element|ailment)\]/i, x), vi: e.vi })) : [e]);
      }
      const names = entries.map(e => e.name);
      // Element column paired with names: "Fire Breath, Ice Breath, Wind Breath | Fire, Ice, Force"
      const elemCell = o['Element'] || o['Type'] || '';
      const elemList = elemCell.includes(',') ? splitList(elemCell) : null;
      const groupSize = variants.length;
      names.forEach((name, n) => {
        const i = entries[n].vi;
        const kindCell = (o['Kind'] || '').toLowerCase();
        let kind = sectionKind;
        let element = sectionElement;
        let gun = info.gun;
        if (elemCell) {
          const te = typeToElement(elemList && elemList.length === names.length ? elemList[n] : elemCell);
          if (te.element) element = te.element;
          gun = gun || te.gun;
          // "Thrust (magic)": a physical damage type cast as magic (the conjured weapons)
          if (PHYS.includes(element)) kind = /\(magic\)/i.test(elemCell) ? 'magic' : 'physical';
          else if (element) kind = kind === 'passive' ? kind : 'magic';
        }
        if (kindCell) {
          if (kindCell === 'almighty') { kind = 'magic'; element = 'Almighty'; }
          else if (['ailment', 'support', 'recovery'].includes(kindCell)) kind = kindCell;
        }
        if (/^almighty\./i.test(effect)) { element = 'Almighty'; }
        const s = newSkill({
          name, kind, element, target: o['Target'] || '', damage: parseDamage(o['Damage']), damageText: o['Damage'] || '',
          hits: parseHits(o['Hits']), mp: parseMp(variantOf(o['MP'], i, groupSize)),
          extra: isDash(o['Extra']) ? '' : (o['Extra'] || ''), effect,
          effectPart: variantOf(effect, i, groupSize), tier: parseTier(variantOf(o['Tier'], i, groupSize)) ?? info.tier,
          unique: info.unique, gun, homebrew: info.homebrew, notes: info.notes,
          source: `${file}: ${pathText}`, gmOnly, variantIndex: groupSize > 1 ? i : null,
        });
        if (o['Type'] && /^the (nahobino|character)/i.test(o['Type'])) { s.kind = 'physical'; s.basicAttack = true; s.element = null; }
        addSkill(data, s, issues);
      });
    }
  }
}

// ---------- demons ----------

function parseGrowth(text) {
  const out = [];
  for (const part of (text || '').split(/\s*·\s*/)) {
    const m = /^(St|Vi|Ma|Ag|Lu)\s+(\d+)(?:\s*[–-]\s*(\d+))?/.exec(part.trim());
    if (m) out.push({ stat: m[1], from: +m[2], to: m[3] ? +m[3] : +m[2] });
  }
  return out;
}

function parseStatLine(text) {
  const parts = (text || '').split('/').map(s => num(s));
  if (parts.length !== 5 || parts.some(p => p == null)) return null;
  const o = {}; STATS.forEach((s, i) => { o[s] = parts[i]; }); return o;
}

/** "**1** Lunge, Poisma · **2** Devour\*" -> [{level:1, skill:'Lunge', extra:false}, ...] */
export function parseSkillsByLevel(text) {
  const out = [];
  const clean = text.replace(/\\\*/g, '*');
  const re = /\*\*(\d+)\*\*\s*([^*]+?(?:\*(?!\*)[^*]*?)*)(?=\s*·\s*\*\*\d+\*\*|$)/g;
  let m;
  while ((m = re.exec(clean))) {
    const level = +m[1];
    for (let s of m[2].replace(/\s*·\s*$/, '').split(',')) {
      s = s.trim(); if (!s) continue;
      const extra = s.endsWith('*');
      out.push({ level, skill: s.replace(/\*+$/, '').trim(), extra });
    }
  }
  return out;
}

function parseDemons(blocks, cardsBlocks, data, issues) {
  // Roster: level, name, race, innate, uniques
  for (const b of blocks.filter(b => b.type === 'table' && b.headers[1] === 'Demon' && b.headers.includes('Innate skill'))) {
    for (const o of rowsAsObjects(b)) {
      const { name: innate, info } = cleanName(o['Innate skill']);
      data.demons.set(o['Demon'].toLowerCase(), {
        name: o['Demon'], level: num(o['Level']), race: o['Race'], innate, innateHomebrew: info.homebrew,
        uniques: isDash(o['Unique skills']) ? [] : splitList(o['Unique skills']),
        stats: null, hp: null, mp: null, growth: [], affinities: {}, ailments: {}, attack: null,
        skillsByLevel: [], special: false, gmOnly: false,
      });
    }
  }
  // Innates
  for (const b of blocks.filter(b => b.type === 'table' && b.headers[0] === 'Innate')) {
    for (const o of rowsAsObjects(b)) {
      const raw = cleanName(o['Innate']).name;
      const effect = o['Effect here'] || o['Effect'] || '';
      // Player character innates: "Innate | Player character | Effect here". Kept apart from the demons' and
      // the templates' innates; an innate a demon also has (Paw-to-Paw Combat) just gains the player as an owner.
      if (o['Player character'] != null) {
        const players = splitList(o['Player character']).map(p => p.replace(/\s*\(.*\)$/, '').trim());
        const prev = data.innates.get(raw.toLowerCase());
        if (prev) prev.players = [...(prev.players || []), ...players];
        else data.innates.set(raw.toLowerCase(), { name: raw, owners: [], players, effect, player: true });
        continue;
      }
      const ownersCell = o['Demons'] || '';
      const named = /^\[Element\]\s+(\w+)\s*\(([^)]*)\)/i.exec(o['Innate']);
      const generic = /^\[Element\]\s+(\w+)$/i.exec(raw);
      if (named) {
        splitList(named[2]).forEach(w => data.innates.set(`${w} ${named[1]}`.toLowerCase(), { name: `${w} ${named[1]}`, owners: splitList(ownersCell), effect, family: named[1] }));
      } else if (generic) {
        // "[Element] Enhancer": any "<element> Enhancer" uses this entry, with that element.
        data.innateFamilies.set(generic[1].toLowerCase(), { family: generic[1], owners: splitList(ownersCell), effect });
      } else if (raw.includes(' / ')) {
        const names = expandNames(raw);
        const owners = ownersCell.split(' / ');
        names.forEach((n, i) => data.innates.set(n.toLowerCase(), { name: n, owners: splitList(owners[i] || ownersCell), effect, variantIndex: i }));
      } else if (raw.includes(', ')) {
        const names = raw.split(', ').map(s => s.trim());
        const owners = splitList(ownersCell);
        names.forEach((n, i) => data.innates.set(n.toLowerCase(), { name: n, owners: owners.length === names.length ? [owners[i]] : owners, effect, variantIndex: i }));
      } else {
        data.innates.set(raw.toLowerCase(), { name: raw, owners: splitList(ownersCell), effect });
      }
    }
  }
  // Skills by level
  for (const b of blocks.filter(b => b.type === 'table' && b.headers[1] === 'Skills by level')) {
    for (const r of b.rows) {
      const d = data.demons.get(r[0].toLowerCase());
      if (d) d.skillsByLevel = parseSkillsByLevel(r[1]);
      else issues.push({ kind: 'demon', text: `"${r[0]}" has a skill list but isn't on the roster` });
    }
  }
  // Cards: stats and growth
  for (const b of cardsBlocks.filter(b => b.type === 'table' && b.headers.includes('Growth (d20)'))) {
    for (const o of rowsAsObjects(b)) {
      const d = data.demons.get(o['Demon'].toLowerCase());
      if (!d) { issues.push({ kind: 'demon', text: `Card for "${o['Demon']}" has no roster entry` }); continue; }
      d.cardLevel = num(o['Lv']);
      d.stats = parseStatLine(o['St / Vi / Ma / Ag / Lu']);
      const [hp, mp] = (o['HP / MP'] || '').split('/').map(num);
      d.hp = hp; d.mp = mp;
      d.growth = parseGrowth(o['Growth (d20)']);
    }
  }
  // Cards: affinities
  for (const b of cardsBlocks.filter(b => b.type === 'table' && b.headers[0] === 'Demon' && b.headers.includes('Elements'))) {
    for (const o of rowsAsObjects(b)) {
      const d = data.demons.get(o['Demon'].toLowerCase());
      if (!d) continue;
      d.affinities = parseAffinities(o['Elements'], 'element');
      d.ailments = parseAffinities(o['Ailments'], 'ailment');
      d.affinitiesRead = true;
    }
  }
  // Cards: basic attack type
  for (const b of cardsBlocks.filter(b => b.type === 'table' && b.headers[0] === 'Type' && b.headers[1] === 'Demons')) {
    for (const o of rowsAsObjects(b)) {
      for (const n of splitList(o['Demons'])) {
        const d = data.demons.get(n.toLowerCase());
        if (d) d.attack = canonElement(o['Type']);
      }
    }
  }
  // Cards: unique skill shapes
  for (const b of cardsBlocks.filter(b => b.type === 'table' && b.headers.includes('Shape') && b.headers.includes('Skill'))) {
    for (const o of rowsAsObjects(b)) data.shapes.set(o['Skill'].toLowerCase(), o['Shape']);
  }
  // Fusion chart: "**Avian** ← Snake · **Beast** ← Holy" in a race's row means that race + Snake gives Avian.
  // A result marked * has no demon on the roster yet. "Same race" gives the Element demon.
  for (const b of cardsBlocks.filter(b => b.type === 'table' && b.headers.includes('Fused with another race'))) {
    for (const o of rowsAsObjects(b)) {
      const race = (o['Race'] || '').trim();
      for (const part of (o['Fused with another race'] || '').split('·')) {
        const m = /\*\*([^*]+)\*\*(\\?\*)?\s*←\s*(.+)$/.exec(part.trim());
        if (!m) continue;
        for (const other of m[3].split(',').map(x => x.trim()).filter(Boolean)) {
          data.fusionChart.set([race, other].map(x => x.toLowerCase()).sort().join('|'), { race: m[1].trim(), none: !!m[2] });
        }
      }
      if (o['Same race']) data.fusionChart.set(`${race.toLowerCase()}|${race.toLowerCase()}`, { element: o['Same race'].trim() });
    }
  }
  // Special fusions
  for (const b of cardsBlocks.filter(b => b.type === 'table' && b.headers.includes('Ingredients'))) {
    for (const o of rowsAsObjects(b)) {
      const d = data.demons.get(o['Demon'].replace(/\s*\(\d+\)/, '').trim().toLowerCase());
      if (d) d.special = true;
    }
  }
}

/** Hastur and Shiki-Ouji: GM-only demons written as Field | Value tables. */
function parseGmDemons(blocks, data, issues) {
  const tables = blocks.filter(b => b.type === 'table' && b.headers[0] === 'Field');
  for (const t of tables) {
    const title = t.path[t.path.length - 1] || '';
    const name = title.split(',')[0].trim();
    const f = {}; rowsAsObjects(t).forEach(o => { f[o['Field'].toLowerCase()] = o['Value']; });
    const [race, lvl] = (f['race / level'] || '').split('/').map(s => s.trim());
    const statsText = f['stats'] || '';
    const stats = {}; for (const s of STATS) { const m = new RegExp(`${s}\\s+(\\d+)`).exec(statsText); if (m) stats[s] = +m[1]; }
    const [hp, mp] = (f['hp / mp / evasion'] || '').split('/').map(num);
    const growthOrder = (f['growth order'] || '').split(',').map(s => s.trim()).filter(s => STATS.includes(s));
    const growth = parseGrowth(f['growth (d20)'] || '');
    const affText = (f['affinities'] || '').replace(/\bSlash, Thrust and Strike\b/, 'Phys');
    const d = {
      name, level: num(lvl), race: race.replace(/\s*\(placeholder\)/, ''), innate: null, uniques: [],
      stats: Object.keys(stats).length === 5 ? stats : null, hp, mp, growth, growthOrder,
      affinities: parseAffinities(affText, 'element'), affinitiesRead: true,
      ailments: parseAffinities((f['ailments'] || '').replace(/\bto\b/, ''), 'ailment'),
      attack: canonElement((f['basic attack'] || '').split(',')[0]), skillsByLevel: [], special: false, gmOnly: true,
    };
    // Innate and skills follow the table under the same heading.
    const idx = blocks.indexOf(t);
    for (let i = idx + 1; i < blocks.length; i++) {
      const b = blocks[i];
      if (b.type === 'heading' && b.level <= 2) break;
      if (b.type === 'text') {
        const inn = /\*\*Innate\s*[–-]\s*([^:*]+):\*\*\s*(.*)/s.exec(b.text);
        if (inn) { d.innate = inn[1].trim(); if (!data.innates.has(d.innate.toLowerCase())) data.innates.set(d.innate.toLowerCase(), { name: d.innate, owners: [name], effect: inn[2].trim(), gmOnly: true }); }
        if (/^\*\*Skills by level:\*\*/.test(b.text)) d.skillsByLevel = parseSkillsByLevel(b.text.replace(/^\*\*Skills by level:\*\*\s*/, ''));
      }
      if (b.type === 'table' && b.headers[0] === 'Skill') {
        d.skillsByLevel = rowsAsObjects(b).map(o => ({ level: d.level, skill: cleanName(o['Skill']).name, extra: false }));
      }
    }
    data.demons.set(name.toLowerCase(), d);
  }
}

// ---------- items ----------

function parseItems(blocks, data) {
  let label = '';
  let inItems = false;
  for (const b of blocks) {
    if (b.type === 'heading') { inItems = /^items/i.test(b.text); continue; }
    if (!inItems) continue;
    if (b.type === 'text') { const m = /^\*\*([^*]+)\*\*\s*$/.exec(b.text.trim()); if (m) label = m[1]; else if (/^\*\*Revive items\*\*/.test(b.text)) label = 'Revive items'; continue; }
    if (b.type !== 'table' || b.headers[0] !== 'Item') continue;
    // Essences are named per skill or demon ("Skill Essence: Agi"), so only their rules text is kept here (see essences.js).
    if (/essence/i.test(label)) {
      for (const o of rowsAsObjects(b)) data.essences[/skill/i.test(o['Item']) ? 'skill' : 'affinity'] = { name: o['Item'], effect: o['Effect'] };
      continue;
    }
    for (const o of rowsAsObjects(b)) {
      const price = o['Price'] || '';
      for (const name of expandNames(o['Item'])) {
        data.items.set(name.toLowerCase(), {
          name, effect: o['Effect'], group: label.replace(/\s*items$/i, ''),
          price: num(price.replace(/,/g, '')), lootOnly: !price || /loot only/i.test(price) || /revive/i.test(label),
          element: canonElement(name.split(' ')[0]) || null,
        });
      }
    }
  }
}

// ---------- origins ----------

function parseOrigins(blocks, data) {
  // Character templates (Core Rules): the level-1 ones (one per origin, two for Human: Hero and Wizard) and the
  // named level-5 ones ("Level" column), which creation offers only to a player who types that name.
  const first = b => b.headers[0] === 'Template' || b.headers[0] === 'Origin';
  const tpls = blocks.filter(b => b.type === 'table' && first(b) && b.headers.includes('Innate'));
  const affs = blocks.filter(b => b.type === 'table' && first(b) && b.headers.includes('Weak'));
  for (const tpl of tpls) for (const o of rowsAsObjects(tpl)) {
    const name = o['Template'] || o['Origin'];
    const innate = /^\*?\*?([^:*]+):\*?\*?\s*(.*)$/s.exec(o['Innate']) || [null, o['Innate'], ''];
    const start = o['Starting skills'] || o['Skills'] || '';
    const anyOne = /^any one of (.+?), plus (.+)$/i.exec(start);
    const level = +(o['Level'] || 1) || 1;
    data.origins.set(name.toLowerCase(), {
      // "Nahobino (Puck)": a Nahobino's own demon, in brackets after the origin
      name, origin: (o['Origin'] || name).replace(/\s*\(.*\)\s*$/, ''), boundDemon: (/\(([^)]+)\)\s*$/.exec(o['Origin'] || '') || [])[1]?.trim() || '',
      level, named: !!o['Level'], stats: parseStatLine(o['St / Vi / Ma / Ag / Lu']),
      attack: canonElement(o['Basic attack'].split(/[\s(]/)[0]), attackText: o['Basic attack'],
      gunAttack: /gun/i.test(o['Basic attack']),
      skills: anyOne ? null : splitList(start), skillChoice: anyOne ? { oneOf: splitList(anyOne[1]), plus: splitList(anyOne[2]) } : null,
      innate: (innate[1] || '').trim(), innateEffect: (innate[2] || '').trim(), playsAs: o['Plays as'],
      weak: [], resist: [],
    });
  }
  for (const aff of affs) for (const o of rowsAsObjects(aff)) {
    const og = data.origins.get((o['Template'] || o['Origin']).toLowerCase());
    if (og) { og.weak = splitList(o['Weak']).map(canonElement).filter(Boolean); og.resist = splitList(o['Resist']).map(canonElement).filter(Boolean); }
  }
  // Named templates use their player's own innate (Demons tab) unless the row spells it out (Marie, GM Notes).
  for (const og of data.origins.values()) {
    if (!og.innateEffect || data.innates.has(og.innate.toLowerCase())) continue;
    data.innates.set(og.innate.toLowerCase(), { name: og.innate, owners: [og.name], effect: og.innateEffect, origin: true });
  }
}

// ---------- GM extras written as prose ----------

function parseGmExtras(blocks, data) {
  const text = blocks.filter(b => b.type === 'text').map(b => b.text).join('\n');
  // "**Passives:** Psy Pleroma and High Psy Pleroma, plus Resist, Null, Repel and Drain Psy."
  for (const m of text.matchAll(/\*\*Passives:\*\*\s*(\w+) Pleroma and High \1 Pleroma, plus Resist, Null, Repel and Drain \1/g)) {
    const el = canonElement(m[1]);
    cloneForElement(data, 'Fire Pleroma', `${m[1]} Pleroma`, el);
    cloneForElement(data, 'High Fire Pleroma', `High ${m[1]} Pleroma`, el);
    for (const a of AFFINITY_WORDS.slice(1)) cloneForElement(data, `${a} Fire`, `${a} ${m[1]}`, el);
  }
  // "Psy and Nuclear Break and Wall: ... 1 target, 4 MP, tier 2."
  const bw = /\*\*(\w+) and (\w+) Break and Wall:\*\*/.exec(text);
  if (bw) for (const w of [bw[1], bw[2]]) {
    cloneForElement(data, 'Fire Break', `${w} Break`, canonElement(w));
    cloneForElement(data, 'Fire Wall', `${w} Wall`, canonElement(w));
  }
  // GM-only ailments
  data.gmAilments = HIDDEN_AILMENTS.filter(a => blocks.some(b => b.type === 'heading' && b.text.toLowerCase() === a.toLowerCase()));
}

// ---------- conditions (the detail screen's "More" list) ----------

/**
 * What each condition box means, from the rules' own tables: the ailment tables and the buff table on the
 * main tab, and the Madness and Cancer "Part | Effect" tables in the GM Notes. Keys are lower case.
 */
function parseConditions(core, gm, data) {
  const out = new Map();
  for (const b of core) {
    // "**Shaking it off:** at the end of each of its side's rounds, ..."
    if (b.type === 'text' && /^\*\*Shaking it off:\*\*/.test(b.text.trim())) out.set('shake off', `Shaking off an ailment: ${stripBold(b.text.trim()).replace(/^Shaking it off:\s*/, '')}`);
    if (b.type !== 'table') continue;
    if (b.headers[0] === 'Ailment' && b.headers.includes('Effect')) {
      for (const o of rowsAsObjects(b)) {
        const extra = o['Takes extra damage from'] ? ` Takes extra damage from ${o['Takes extra damage from']}.` : '';
        out.set(o['Ailment'].toLowerCase(), `${o['Effect'].replace(/\.?\s*$/, '.')}${extra}`);
      }
    }
    if (b.headers[0] === 'Kind' && b.headers.includes('Per stage')) {
      for (const o of rowsAsObjects(b)) {
        const key = /^accuracy/i.test(o['Kind']) ? 'accuracy' : o['Kind'].toLowerCase();
        out.set(key, `Each stage: ${o['Per stage'].charAt(0).toLowerCase()}${o['Per stage'].slice(1)}. Raised by ${o['Raise (-kaja)']}, lowered by ${o['Lower (-nda)']}. Stages stack to ±2, and a buff and a debuff cancel stage for stage.`);
      }
    }
  }
  // Affinities (tap an element box): the "Affinity | Damage | Press Turn result" table, and the notes on
  // physical elements and on Light and Dark from the text around it
  const aff = new Map();
  for (const b of core) {
    if (b.type === 'table' && b.headers[0] === 'Affinity' && b.headers.includes('Press Turn result')) {
      for (const o of rowsAsObjects(b)) aff.set(o['Affinity'], { damage: o['Damage'], pressTurn: o['Press Turn result'] });
    }
    if (b.type !== 'text') continue;
    const t = stripBold(b.text.trim());
    const phys = /Slash, Thrust and Strike are the physical elements: ([^.]+)\./.exec(t);
    // "each has its own affinity, and all three use St, can crit and work with Charge" -> "it uses St, can crit and works with Charge"
    if (phys) aff.physical = `A physical element: ${phys[1].replace(/^each has its own affinity, and all three /, 'it ').replace(/\buse St\b/, 'uses St').replace(/\bwork with\b/, 'works with')}.`;
    const pierce = /(Pierce is a skill keyword[^.]*\.)/.exec(t);
    if (pierce) aff.pierce = pierce[1];
    if (/^Instakill:/.test(t)) aff.lightDark = t; // shown in the Light and Dark boxes: the Hama and Mudo spells carry it
  }
  data.affinityInfo = aff;
  // Burning's row says "(dice below)": the "**Burning dice** are ..." paragraph is that part
  const burnDice = core.find(b => b.type === 'text' && /^\*\*Burning dice\*\*/.test(b.text.trim()));
  if (burnDice && out.has('burning')) out.set('burning', out.get('burning').replace(/\s*\(dice below\)/, '') + ` ${stripBold(burnDice.text.trim())}`);
  // GM ailments: "## Madness" followed by a "Part | Effect" table
  let heading = '';
  for (const b of gm) {
    if (b.type === 'heading') { heading = b.text; continue; }
    if (b.type === 'table' && b.headers[0] === 'Part' && HIDDEN_AILMENTS.includes(heading)) {
      out.set(heading.toLowerCase(), rowsAsObjects(b).map(o => `${o['Part']}: ${o['Effect'].replace(/\.?\s*$/, '.')}`).join(' '));
    }
  }
  data.conditions = out;
}

function cloneForElement(data, fromName, toName, element) {
  const src = data.skills.get(fromName.toLowerCase());
  if (!src) return;
  const s = JSON.parse(JSON.stringify(src));
  s.name = toName; s.element = element; s.gmOnly = true; s.source = 'gm-notes';
  // The copy speaks of its own element ("Resist Psy" once read "Drain" here: the word before the last isn't the element)
  s.effect = (s.effect || '').replace(/\bFire\b/g, element);
  s.effectPart = s.effect;
  data.skills.set(toName.toLowerCase(), s);
}

/** An innate by name, including "<element> Enhancer"-style family entries. */
export function getInnate(data, name) {
  if (!name) return null;
  const exact = data.innates.get(name.toLowerCase());
  if (exact) return exact;
  const words = name.split(' ');
  const el = canonElement(words[0]);
  const fam = data.innateFamilies.get(words.slice(1).join(' ').toLowerCase());
  if (fam) return { name, owners: fam.owners, effect: fam.effect, family: fam.family, element: el || words[0] };
  return null;
}

// ---------- entry point ----------

/** The skill types the GM's skill maker offers. An attack takes any element; the other kinds use the third Skills table. */
export const CUSTOM_KINDS = {
  attack: { label: 'Attack', types: ELEMENTS },
  other: { label: 'Ailment, support or recovery', types: ['Ailment', 'Support', 'Recovery'] },
};

/** The map shapes the Combat map rules use, as the maker lists them. Sized ones take a number. */
export const CUSTOM_SHAPES = ['Melee', 'Ranged', 'Circle', 'Cone', 'Wide line', 'Radius', 'All foes', 'The whole field', 'Support, ignores the map'];
const SIZED_SHAPES = ['Circle', 'Cone', 'Wide line', 'Radius'];
export const shapeIsSized = t => SIZED_SHAPES.includes(t);

/** The shape row text the Unique skill shapes table would hold ("Cone 4", "Radius 2, random foes inside"), or ''. */
export function customShapeText(def) {
  const t = def?.shapeType;
  if (!CUSTOM_SHAPES.includes(t)) return '';
  if (t === 'Melee' || t === 'Ranged') return `${t}, 1 foe`;
  if (!shapeIsSized(t)) return t;
  const n = Math.max(1, parseInt(def.shapeSize, 10) || 2);
  return `${t} ${n}${def.shapeRandom ? ', random foes inside' : ''}`;
}

/**
 * Adds one GM-made unique skill to the rules data, by writing it as a row of the matching Skills-tab table and
 * reading that row the normal way, so it behaves exactly like the skills from the rules. Returns {skill} or {error}.
 * def = {name, kind: attack|other, type (element, or Ailment/Support/Recovery), stat: St|Ma, target, dice, hits, mp,
 *        extra, effect, forWho, shapeType, shapeSize, shapeRandom}. Older saves said kind physical or magic.
 */
export function addCustomSkill(data, def) {
  const clean = v => String(v ?? '').replace(/[|\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
  const legacy = def?.kind === 'physical' ? 'St' : def?.kind === 'magic' ? 'Ma' : null;
  const kindKey = legacy ? 'attack' : def?.kind;
  const kind = CUSTOM_KINDS[kindKey];
  const name = clean(def?.name).replace(/[()]/g, '');
  if (!kind) return { error: 'Pick what kind of skill it is.' };
  if (!name) return { error: 'Give the skill a name.' };
  const type = kind.types.includes(def.type) ? def.type : kind.types[0];
  const tag = `${name} (unique${clean(def.forWho) ? `: ${clean(def.forWho).replace(/[(),]/g, '')}` : ''})`;
  const mp = /^\d+$/.test(clean(def.mp)) ? clean(def.mp) : '0';
  const target = clean(def.target) || '1 foe';
  let heading, table;
  // The stat added to the damage can be any of the five. "Rolls like" is separate: physical skills can crit and use
  // Charge, magic ones use Concentrate. Older saves had only St (physical) or Ma (magic).
  const stat = legacy || (STATS.includes(def.stat) ? def.stat : PHYS.includes(type) ? 'St' : 'Ma');
  const rolls = def.rolls === 'physical' || def.rolls === 'magic' ? def.rolls : stat === 'St' ? 'physical' : 'magic';
  if (kindKey === 'other') {
    heading = 'Almighty, ailment and support';
    table = `| Skill | Kind | Target | Effect | MP | Tier |\n| --- | --- | --- | --- | --- | --- |\n| ${tag} | ${type} | ${target} | ${clean(def.effect) || '–'} | ${mp} | unique |`;
  } else {
    // A physical type that rolls like physical is a physical skill; rolling like magic it is that type cast as magic; every
    // other element is magic, and rolling like physical on those is the strikes' kind (can crit, uses Charge)
    const physical = PHYS.includes(type) && rolls === 'physical';
    heading = physical ? 'Physical' : 'Magic';
    const cell = PHYS.includes(type) && !physical ? `${type} (magic)` : type;
    table = `| Skill | ${physical ? 'Type' : 'Element'} | Target | Damage | Hits | MP | Extra | Tier |\n| --- | --- | --- | --- | --- | --- | --- | --- |\n| ${tag} | ${cell} | ${target} | ${clean(def.dice) || '–'} | ${clean(def.hits) || '1'} | ${mp} | ${clean(def.extra) || '–'} | unique |`;
  }
  const before = data.skills.get(name.toLowerCase());
  if (before && !before.custom) return { error: `"${name}" is already a skill in the rules.` };
  data.skills.delete(name.toLowerCase());
  parseSkillTables(parseMarkdown(`### ${heading}\n\n${table}\n`), data, [], { file: 'Custom' });
  const skill = data.skills.get(name.toLowerCase());
  if (!skill) return { error: "The app couldn't read that skill." };
  skill.custom = true;
  if (kindKey === 'attack' && !PHYS.includes(type) && rolls === 'physical') skill.stStrike = true;
  const shape = customShapeText(def);
  if (data.shapes) { if (shape) data.shapes.set(name.toLowerCase(), shape); else data.shapes.delete(name.toLowerCase()); }
  return { skill };
}

/** Puts every GM-made skill saved on an account (or in the GM's own list) into the rules data. */
export function registerCustomSkills(data, defs) {
  for (const d of defs || []) addCustomSkill(data, d);
}

// ---------- weapons (Core Rules: Weapons) ----------
// A weapon is also a bag item (1 space each), so /item gives it and the bag lists it.

/** Adds one weapon from its table cells. Returns the weapon, or null when the damage isn't understood. */
function addWeapon(data, o, custom = false) {
  const name = String(o.name || '').trim();
  const dmg = /^(\d+)d(\d+)/.exec(String(o.damage || '').trim());
  const type = ELEMENTS.find(p => new RegExp(`^${p}\\b`, 'i').test(String(o.type || '')));
  if (!name || !dmg || !type) return null;
  const skill = o.skill && !/^[–—-]?$/.test(String(o.skill).trim()) ? String(o.skill).trim() : null;
  const gun = /\(gun\)/i.test(o.type);
  // Reach: "Melee", "Ranged" or a shape the Combat map knows ("Cone 4", "All foes"). None given: by gun or not.
  const reach = String(o.reach || '').trim().replace(/,\s*1 foe$/i, '');
  const shape = reach && !/^[–—-]$/.test(reach) ? reach : gun ? 'Ranged' : 'Melee';
  // Extra: ailments, drain, buffs and debuffs, in the same words a skill's Extra uses
  const extra = String(o.extra || '').trim().replace(/^[–—-]$/, '');
  const w = { name, type, gun, shape, extra, count: +dmg[1], size: +dmg[2], hits: parseHits(String(o.attacks || '1')), skill, custom };
  const times = w.hits.fixed === 1 ? '' : `, ${w.hits.text} attacks`;
  const effect = `${w.type} weapon${w.gun ? ' (gun)' : ''}, ${w.shape}: ${w.count}d${w.size} + St${times}.${w.extra ? ` ${w.extra}.` : ''}${w.skill ? ` Gives the skill ${w.skill} while equipped.` : ''}`;
  data.weapons.set(name.toLowerCase(), w);
  data.items.set(name.toLowerCase(), { name, effect, group: 'Weapon', price: 0, lootOnly: true, element: null, weapon: true });
  return w;
}

function parseWeapons(blocks, data) {
  for (const b of blocks.filter(b => b.type === 'table' && b.headers[0] === 'Weapon')) {
    for (const o of rowsAsObjects(b)) addWeapon(data, { name: o['Weapon'], type: o['Type'], damage: o['Damage'], attacks: o['Attacks'], reach: o['Reach'], extra: o['Extra'], skill: o['Skill'] });
  }
}

/** What a made-up weapon can do to the user's side: each casts that buff with every use. */
export const WEAPON_BUFFS = ['Tarukaja', 'Rakukaja', 'Sukukaja', 'Matarukaja', 'Marakukaja', 'Masukukaja', 'Charge', 'Concentrate'];
/** Debuffs a weapon puts on what it hits (the GM tracks the foe's stages). */
export const WEAPON_DEBUFFS = ['Tarunda', 'Rakunda', 'Sukunda', 'Debilitate'];
export const WEAPON_DRAINS = { hp: 'You heal that much HP', both: 'Drained as both HP and MP' };

/** The weapon maker's effect picks, written in the words the engine reads. */
export function weaponExtra(def) {
  const out = [];
  const ail = def?.ailment;
  if (ail && [...AILMENTS, ...HIDDEN_AILMENTS].includes(ail)) {
    const dice = /^\d+d\d+$/i.test(String(def.ailmentDice || '').trim()) ? ` (${def.ailmentDice.trim()})` : '';
    const chance = ['low', 'medium', 'high'].includes(def.chance) ? def.chance : 'medium';
    out.push(`${ELEMENTAL_AILMENTS[ail] ? '' : 'Secondary '}${ail}${dice}, ${chance} chance`);
  }
  if (WEAPON_DRAINS[def?.drain]) out.push(WEAPON_DRAINS[def.drain]);
  for (const d of WEAPON_DEBUFFS) if ((def?.debuffs || []).includes(d)) out.push(`Also casts ${d} on the target`);
  for (const b of WEAPON_BUFFS) if ((def?.buffs || []).includes(b)) {
    out.push(/^(Charge|Concentrate)$/.test(b) ? `Afterwards you get ${b}` : `Also casts ${b} on ${/^Ma/.test(b) ? 'every ally' : 'you'}`);
  }
  return out.join('. ');
}

/** A weapon made in the GM's weapon maker: {name, type, gun, dCount, dSize, attacks, skill, shapeType, shapeSize, shapeRandom, ailment, chance, ailmentDice, drain, buffs, debuffs}. */
export function addCustomWeapon(data, def) {
  const clean = v => String(v ?? '').replace(/[|\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
  const name = clean(def?.name).replace(/[()]/g, '');
  if (!name) return { error: 'Give the weapon a name.' };
  const before = data.weapons.get(name.toLowerCase());
  if ((before && !before.custom) || (!before && data.items.has(name.toLowerCase()))) return { error: `"${name}" is already in the rules.` };
  if (!ELEMENTS.includes(def.type)) return { error: 'Pick a damage type.' };
  const skill = clean(def.skill);
  if (skill && !data.skills.has(skill.toLowerCase())) return { error: `No skill called "${skill}".` };
  const attacks = clean(def.attacks) || '1';
  if (parseHits(attacks).unclear) return { error: `The attacks aren't understood: "${attacks}". Write 1, 3, d4 or d4, max 3.` };
  const w = addWeapon(data, { name, type: `${def.type}${def.gun ? ' (gun)' : ''}`, damage: `${parseInt(def.dCount, 10) || 1}d${parseInt(def.dSize, 10) || 6}`, attacks, reach: customShapeText(def), extra: weaponExtra(def), skill: skill ? data.skills.get(skill.toLowerCase()).name : null }, true);
  return w ? { weapon: w } : { error: "The app couldn't read that weapon." };
}

/** Puts every GM-made weapon saved on an account (or in the GM's own list) into the rules data. */
export function registerCustomWeapons(data, defs) {
  for (const def of defs || []) addCustomWeapon(data, def);
}

export async function loadRules(fetchText) {
  const texts = {};
  for (const [k, path] of Object.entries(RULE_FILES)) texts[k] = await fetchText(path);
  return buildData(texts);
}

export function buildData(texts) {
  const blocks = Object.fromEntries(Object.entries(texts).map(([k, t]) => [k, parseMarkdown(t || '')]));
  const issues = [];
  const data = {
    skills: new Map(), demons: new Map(), innates: new Map(), innateFamilies: new Map(), items: new Map(), weapons: new Map(), origins: new Map(), essences: {}, fusionChart: new Map(),
    shapes: new Map(), gmAilments: [], issues,
  };
  parseSkillTables(blocks.skills, data, issues, { file: 'Skills tab' });
  // Healing and setup skills live on the main tab.
  parseSkillTables(blocks.core.filter(b => b.type !== 'table' || b.path.some(p => /^healing and setup/i.test(p))), data, issues, { file: 'Main tab' });
  for (const s of data.skills.values()) if (s.source.startsWith('Main tab')) {
    if (/^charge$|^concentrate$/i.test(s.name)) s.kind = 'support';
    else s.kind = 'recovery';
  }
  parseSkillTables(blocks.gm, data, issues, { gmOnly: true, file: 'GM Notes' });
  parseDemons(blocks.demons, blocks.cards, data, issues);
  parseGmDemons(blocks.gm, data, issues);
  parseItems(blocks.core, data);
  parseWeapons(blocks.core, data);
  parseOrigins(blocks.core, data);
  parseOrigins(blocks.gm, data); // Marie's level 25 template
  parseGmExtras(blocks.gm, data);
  parseConditions(blocks.core, blocks.gm, data);
  // "Same as Beatdown, but ..." borrows that skill's dice.
  for (const s of data.skills.values()) {
    const same = /^same as ([^,]+)/i.exec(s.damage ? '' : (s.damageText || ''));
    if (same) { const src = data.skills.get(same[1].trim().toLowerCase()); if (src?.damage) s.damage = { ...src.damage, text: s.damageText, borrowed: src.name }; }
  }
  data.rosterCount = [...data.demons.values()].filter(d => !d.gmOnly).length;
  return data;
}
