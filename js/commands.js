// Admin commands: parsing, checking (before sending) and applying (on the player's phone).
// Format: /command "player" arguments. Names with spaces are fine: the app matches them against the rules.
//
//   /level "player" [n]                     /demon "player" demon level [skill, skill]
//   /remove "player" demon                  /item "player" item [n]      /take "player" item [n]
//   /macca "player" ±n                      /hp "player" ±n [who]        /mp "player" ±n [who]
//   /skill "player" [who] skill             /slot "player"               /bag "player" n
//   /rest "player" [who]                    /get "player"                /set "player" (edited save)
//   /msg "player" text                      /players                     /help
//   /deleteaccount "player"   (admin screen asks first, then the mailbox moves the account to its Deleted tab)
//   /unlock "player" psy|nuclear|all

import { createDemon, slotsFor, allCombatants, maxHp, maxMp, bagCount, cleanBag, addDemon, renameOldSkills, ensureWeapons } from './model.js';
import { rest, changeHp, changeMp } from './apply.js';
import { levelUpDemon } from './levelup.js';
import { parseEssence } from './essences.js';
import { HIDDEN_ELEMENTS } from './rules/constants.js';
import { addCustomSkill, registerCustomSkills, addCustomWeapon, registerCustomWeapons } from './rules/parse.js';

export const HELP = [
  ['/level "player" [n]', 'Gives n levels, or 1'],
  ['/demon "player" demon level [skills]', 'Gives a demon at that level, optionally with named skills (comma-separated)'],
  ['/remove "player" demon', 'Takes a demon away'],
  ['/demonlevel "player" demon [n]', "Gives one of the player's demons n levels, or 1 (growth rolls and list skills as usual)"],
  ['/item "player" item [n]', 'Gives items, as far as the bag has room. Essences: Skill Essence: Agi, Affinity Essence: Jack Frost'],
  ['/take "player" item [n]', 'Takes items away'],
  ['/macca "player" ±n', 'Gives or takes Macca'],
  ['/hp "player" ±n [who]', 'Gives or takes HP from the character or a named demon ("demon Name" if the character has the same name)'],
  ['/mp "player" ±n [who]', 'Gives or takes MP from the character or a named demon ("demon Name" if the character has the same name)'],
  ['/skill "player" [who] skill', 'Offers a unique skill to the character or a named demon ("demon Name" if the character has the same name)'],
  ['/slot "player"', 'Opens the next demon slot'],
  ['/unlock "player" psy|nuclear|all', 'Unlocks a hidden element for the player, without giving a skill'],
  ['/bag "player" n', 'Sets how many items the bag holds'],
  ['/rest "player" [who]', 'Rests the character or a named demon (everyone if nobody is named; "demon Name" if the character has the same name)'],
  ['/gm "player"', 'GM mode: no limit on demons, every item in the bag without end (never used up), and every demon (GM-only ones too) at its card level'],
  ['/get "player"', "Shows the player's whole set from their latest upload, in an editor"],
  ['/set "player"', 'Sends the edited set back (from the /get editor)'],
  ['/msg "player" text', "Pops up a message on the player's phone"],
  ['/deleteaccount "player"', "Deletes the account on the player's phone and from this list (asks first; a copy stays in the sheet's Deleted tab)"],
  ['/fusion "player" demon "player" demon = "player" new demon [level]', 'Fuses two demons (from one or two players) into a new demon for one of those players, at their level or the given one; that player then picks inherited skills. Warns when the race chart or level disagree'],
  ['/players', 'Lists all accounts'],
  ['/help', 'Lists all commands'],
];

const NEEDS_PLAYER = ['addskill', 'addweapon', 'level', 'demon', 'demonlevel', 'fusion', 'fusiondemon', 'remove', 'item', 'take', 'macca', 'hp', 'mp', 'skill', 'slot', 'bag', 'rest', 'gm', 'get', 'set', 'msg', 'deleteaccount', 'unlock'];

/** Splits '/cmd "player" rest' into parts. */
export function splitCommand(text) {
  const t = text.trim().replace(/[“”„]/g, '"');
  const m = /^\/(\w+)\s*(?:"([^"]+)")?\s*([\s\S]*)$/.exec(t);
  if (!m) return null;
  return { name: m[1].toLowerCase(), player: m[2] ? m[2].trim() : null, rest: (m[3] || '').trim() };
}

/** Longest name at the start of `text` found in `map` (a Map keyed by lowercase name). */
function matchPrefix(text, map) {
  const words = text.split(/\s+/);
  for (let n = words.length; n > 0; n--) {
    const cand = words.slice(0, n).join(' ');
    const hit = map.get(cand.toLowerCase());
    if (hit) return { item: hit, rest: words.slice(n).join(' ').trim() };
  }
  return null;
}
function matchSuffix(text, map) {
  const words = text.split(/\s+/);
  for (let n = 0; n < words.length; n++) {
    const cand = words.slice(n).join(' ');
    const hit = map.get(cand.toLowerCase());
    if (hit) return { item: hit, before: words.slice(0, n).join(' ').trim() };
  }
  return null;
}

/**
 * Checks a command before it's sent. `players` = known account names; `saves` = {name: save} (latest uploads).
 * Returns {ok, error, cmd} where cmd = {name, player, args}.
 */
export function parseCommand(text, data, { players = null, saves = {} } = {}) {
  text = String(text).replace(/\bbludgeon\b/gi, 'Strike'); // the damage type's old name still works
  const s = splitCommand(text);
  if (!s) return { ok: false, error: 'Commands start with / — type /help for the list.' };
  const known = HELP.some(([h]) => h.startsWith(`/${s.name} `) || h === `/${s.name}`) || ['hp', 'mp', 'fusiondemon', 'addskill', 'addweapon'].includes(s.name);
  if (!known) return { ok: false, error: `Unknown command /${s.name}. Type /help.` };
  if (NEEDS_PLAYER.includes(s.name)) {
    if (!s.player) return { ok: false, error: `Put the player's name in quotes: /${s.name} "Name" …` };
    if (players && !players.some(p => p.toLowerCase() === s.player.toLowerCase())) return { ok: false, error: `No account called "${s.player}". /players lists them.` };
    if (players) s.player = players.find(p => p.toLowerCase() === s.player.toLowerCase());
  }
  const save = s.player ? saves[s.player] : null;
  // "who" can start with "demon" to mean a demon when the character has the same name; a plain name that fits both
  // goes to the character, and the admin screen asks first (args.both)
  const whoOk = who => !who || !save || !!findWho(save, who);
  const markBoth = who => { if (who && save && whoIsBoth(save, who)) args.both = who; };
  const int = v => /^[+-]?\d+$/.test(v) ? parseInt(v, 10) : null;
  const args = {};
  const r = s.rest;
  switch (s.name) {
    case 'level': {
      const n = r ? int(r) : 1;
      if (!n || n < 1) return { ok: false, error: 'Levels must be a whole number of 1 or more.' };
      args.n = n; break;
    }
    case 'demon': {
      const m = matchPrefix(r, data.demons);
      if (!m) return { ok: false, error: 'Unknown demon. Check the spelling against the roster.' };
      const lv = /^(\d+)\s*(.*)$/.exec(m.rest);
      if (!lv) return { ok: false, error: `Give a level after the demon: /demon "${s.player}" ${m.item.name} ${m.item.level}` };
      args.demon = m.item.name; args.level = +lv[1];
      if (args.level < m.item.level) return { ok: false, error: `${m.item.name} can't be below its card level (${m.item.level}).` };
      if (save && args.level > save.character.level) args.warn = `${m.item.name} will be above ${s.player}'s level ${save.character.level}.`;
      if (lv[2]) {
        args.skills = lv[2].split(',').map(x => x.trim()).filter(Boolean);
        const bad = args.skills.filter(n => !data.skills.has(n.toLowerCase()));
        if (bad.length) return { ok: false, error: `Unknown skill${bad.length > 1 ? 's' : ''}: ${bad.join(', ')}` };
        args.skills = args.skills.map(n => data.skills.get(n.toLowerCase()).name);
        if (args.skills.length > slotsFor(args.level)) return { ok: false, error: `Too many skills: ${slotsFor(args.level)} slots at level ${args.level}.` };
      }
      break;
    }
    case 'remove': {
      if (!r) return { ok: false, error: 'Name the demon to remove.' };
      if (save && !save.demons.some(d => d && (d.name.toLowerCase() === r.toLowerCase() || (d.demon || '').toLowerCase() === r.toLowerCase()))) return { ok: false, error: `${s.player} has no demon called ${r}.` };
      args.demon = r; break;
    }
    case 'fusion': {
      // /fusion "A" demon "B" demon = "C" new demon [level]   (C must be A or B, so a slot is free)
      const f = /^\/fusion\s+"([^"]+)"\s+(.+?)\s+"([^"]+)"\s+(.+?)\s*=\s*"([^"]+)"\s+(.+?)(?:\s+(\d+))?\s*$/i.exec(text.trim().replace(/[“”„]/g, '"'));
      if (!f) return { ok: false, error: 'Write it as /fusion "Name" Pixie "Name" Jack Frost = "Name" Pyro Jack [level]' };
      const who = n => (players || [n]).find(p => p.toLowerCase() === n.toLowerCase());
      const [pa, pb, pc] = [f[1], f[3], f[5]].map(who);
      for (const [given, found] of [[f[1], pa], [f[3], pb], [f[5], pc]]) if (!found) return { ok: false, error: `No account called "${given}". /players lists them.` };
      if (pc !== pa && pc !== pb) return { ok: false, error: `The new demon goes to one of the two players giving up a demon (${pa} or ${pb}).` };
      const card = data.demons.get(f[6].trim().toLowerCase());
      if (!card) return { ok: false, error: `Unknown demon "${f[6].trim()}".` };
      const level = f[7] ? +f[7] : (saves[pc]?.character?.level ?? null);
      if (!level) return { ok: false, error: `${pc} hasn't uploaded a save yet, so give the level: … = "${pc}" ${card.name} 10` };
      const warns = [], inherit = new Set();
      const sources = [[pa, f[2].trim()], [pb, f[4].trim()]].map(([p, dn]) => {
        const sv = saves[p]; const w = dn.toLowerCase();
        const d = sv ? sv.demons.find(x => x && (x.name.toLowerCase() === w || (x.demon || '').toLowerCase() === w)) : null;
        return { player: p, name: dn, demon: d, card: data.demons.get((d?.demon || dn).toLowerCase()), known: !!sv };
      });
      for (const s2 of sources) if (s2.known && !s2.demon) return { ok: false, error: `${s2.player} has no demon called ${s2.name}.` };
      if (pa === pb && sources[0].demon && sources[0].demon === sources[1].demon) return { ok: false, error: `${pa} would give up the same ${sources[0].name} twice.` };
      // Rules check (Core Rules: Fusion; Cards & Fusion tab): warn, but let it go through
      const [ra, rb] = sources.map(s2 => s2.card?.race);
      if (ra && rb) {
        const res = data.fusionChart.get([ra, rb].map(x => x.toLowerCase()).sort().join('|'));
        if (!res) warns.push(`The race chart has no result for ${ra} + ${rb}.`);
        else if (res.element) { if (res.element.toLowerCase() !== card.name.toLowerCase()) warns.push(`${ra} + ${ra} gives the Element demon ${res.element}, not ${card.name}.`); }
        else if (res.none) warns.push(`${ra} + ${rb} gives a ${res.race}, and the roster has no ${res.race} yet.`);
        else if (res.race.toLowerCase() !== (card.race || '').toLowerCase()) warns.push(`The race chart gives ${ra} + ${rb} = ${res.race}, but ${card.name} is a ${card.race}.`);
      }
      const recvLevel = saves[pc]?.character?.level;
      if (recvLevel && level > recvLevel) warns.push(`${card.name} at level ${level} is above ${pc}'s level ${recvLevel}.`);
      // Skills the new demon could inherit: the two fused demons' skills, unique ones excepted
      for (const s2 of sources) for (const n of s2.demon?.skills || []) { const k = data.skills.get(n.toLowerCase()); if (k && !k.unique) inherit.add(k.name); }
      Object.assign(args, { sources, to: pc, demon: card.name, level, inherit: [...inherit] });
      if (warns.length) args.warn = warns.join(' ');
      break;
    }
    case 'fusiondemon': {
      // Sent by /fusion to the receiving player: "/fusiondemon "C" Pyro Jack 12 | Agi, Bufu"
      const [head, tail = ''] = r.split('|');
      const m = matchPrefix(head.trim(), data.demons);
      const lv = m && /^(\d+)$/.exec(m.rest);
      if (!m || !lv) return { ok: false, error: 'Bad fusion result.' };
      args.demon = m.item.name; args.level = +lv[1];
      args.inherit = tail.split(',').map(x => x.trim()).filter(n => data.skills.has(n.toLowerCase()));
      break;
    }
    case 'demonlevel': {
      const m = /^(.*?)(?:\s+(\d+))?$/.exec(r);
      if (!m || !m[1]) return { ok: false, error: `Name the demon, then optionally the levels: /demonlevel "${s.player}" Jack Frost 2` };
      args.demon = m[1].trim(); args.n = m[2] ? +m[2] : 1;
      if (args.n < 1) return { ok: false, error: 'Levels must be 1 or more.' };
      if (save) {
        const w = args.demon.toLowerCase();
        const d = save.demons.find(x => x && (x.name.toLowerCase() === w || (x.demon || '').toLowerCase() === w));
        if (!d) return { ok: false, error: `${s.player} has no demon called ${args.demon}.` };
        if (d.level + args.n > save.character.level) args.warn = `${d.name} will be level ${d.level + args.n}, above ${s.player}'s level ${save.character.level}.`;
      }
      break;
    }
    case 'item': case 'take': {
      if (/^(Skill|Affinity) Essence\b/i.test(r)) {
        const em = /^(.*?)(?:\s+(\d+))?$/.exec(r);
        const e = parseEssence(em[1], data);
        if (!e) return { ok: false, error: 'Write it as Skill Essence: Agi or Affinity Essence: Jack Frost.' };
        if (e.error) return { ok: false, error: e.error };
        args.item = e.name; args.n = em[2] ? +em[2] : 1;
        if (args.n < 1) return { ok: false, error: 'The number of items must be 1 or more.' };
        break;
      }
      const m = matchPrefix(r, data.items);
      if (!m) return { ok: false, error: 'Unknown item. Check the spelling against the item tables.' };
      const n = m.rest ? int(m.rest) : 1;
      if (!n || n < 1) return { ok: false, error: 'The number of items must be 1 or more.' };
      args.item = m.item.name; args.n = n; break;
    }
    case 'macca': {
      const n = int(r);
      if (n == null) return { ok: false, error: 'Give an amount like +500 or -200.' };
      args.n = n; break;
    }
    case 'hp': case 'mp': {
      const m = /^([+-]?\d+)\s*(.*)$/.exec(r);
      if (!m) return { ok: false, error: `Give an amount like +10 or -5, then optionally who: /${s.name} "${s.player}" -5 Jack Frost` };
      args.n = +m[1]; args.who = m[2] || null;
      if (!whoOk(args.who)) return { ok: false, error: `${s.player} has nobody called ${args.who}.` };
      markBoth(args.who);
      break;
    }
    case 'skill': {
      const m = matchSuffix(r, data.skills);
      if (!m) return { ok: false, error: 'Unknown skill.' };
      args.skill = m.item.name; args.who = m.before || null;
      if (!whoOk(args.who)) return { ok: false, error: `${s.player} has nobody called ${args.who}.` };
      markBoth(args.who);
      break;
    }
    case 'unlock': {
      const w = r.toLowerCase();
      args.elements = /^(all|both)$/.test(w) ? HIDDEN_ELEMENTS : /^psy(chic)?$/.test(w) ? ['Psy'] : /^nuc(lear|e)?$/.test(w) ? ['Nuclear'] : null;
      if (!args.elements) return { ok: false, error: 'Say which: /unlock "Name" psy, nuclear or all.' };
      break;
    }
    case 'slot': case 'gm': break;
    case 'bag': {
      const n = int(r);
      if (!n || n < 1) return { ok: false, error: 'Give the bag size, like /bag "Name" 8.' };
      args.n = n; break;
    }
    case 'rest': args.who = r || null; if (!whoOk(args.who)) return { ok: false, error: `${s.player} has nobody called ${args.who}.` }; markBoth(args.who); break;
    case 'get': break;
    case 'addweapon': {
      try { args.def = JSON.parse(r); } catch { return { ok: false, error: '/addweapon needs the weapon as JSON. Use the weapon maker on the GM screen.' }; }
      if (!args.def?.name) return { ok: false, error: 'The weapon has no name.' };
      break;
    }
    case 'addskill': {
      // Sent by the GM screen just before /skill, so the player's phone knows a skill the rules don't list
      try { args.def = JSON.parse(r); } catch { return { ok: false, error: '/addskill needs the skill as JSON. Use the skill maker on the GM screen.' }; }
      const made = addCustomSkill({ skills: new Map() }, args.def);
      if (made.error) return { ok: false, error: made.error };
      break;
    }
    case 'set': {
      try { args.save = JSON.parse(r); } catch { return { ok: false, error: '/set needs the edited save. Use /get first.' }; }
      if (!args.save?.character) return { ok: false, error: "That doesn't look like a save." };
      break;
    }
    case 'msg': if (!r) return { ok: false, error: 'Type the message after the name.' }; args.text = r; break;
    // The mailbox adds the character's id, so a later account with the same name isn't deleted by mistake.
    case 'deleteaccount': args.characterId = r || null; break;
    case 'players': case 'help': break;
  }
  return { ok: true, cmd: { name: s.name, player: s.player, args } };
}

// ---------- applying on the player's phone ----------

const DEMON_WORD = /^demon\s+/i;
const named = w => c => c.name.toLowerCase() === w || (c.demon || '').toLowerCase() === w;
/** The character or demon a command means. "demon Berith" looks only at the demons; a plain name checks the character first. */
function findWho(account, who) {
  if (!who) return account.character;
  if (DEMON_WORD.test(who)) {
    const d = account.demons.filter(Boolean).find(named(who.replace(DEMON_WORD, '').toLowerCase()));
    if (d) return d;
  }
  return allCombatants(account).find(named(who.toLowerCase())) || null;
}
/** True when a plain name fits both the character and one of the demons. */
function whoIsBoth(account, who) {
  if (DEMON_WORD.test(who)) return false;
  const is = named(who.toLowerCase());
  return is(account.character) && account.demons.some(d => d && is(d));
}
/** The same command aimed at the demon: "demon " goes in front of the name (after the player's name in quotes). */
export function aimAtDemon(text, who) {
  const end = text.indexOf('"', text.indexOf('"') + 1) + 1;
  const tail = text.slice(end);
  const i = tail.toLowerCase().indexOf(who.toLowerCase());
  return i < 0 ? text : text.slice(0, end) + tail.slice(0, i) + 'demon ' + tail.slice(i);
}

/** Turns on Psy or Nuclear for this account when something given mentions them. */
export function unlockFor(account, { demon = null, skills = [] }, data) {
  account.unlocked = account.unlocked || {};
  const mention = new Set();
  if (demon) {
    for (const e of HIDDEN_ELEMENTS) if ((demon.baseAffinities || {})[e]) mention.add(e);
    const card = data.demons.get((demon.demon || demon.name).toLowerCase());
    // A GM-only demon unlocks the hidden elements of its whole card, even before it learns them
    // (Hastur and Shiki-Ouji: Psy; Krishna: Nuclear).
    if (card?.gmOnly) {
      for (const e of HIDDEN_ELEMENTS) if ((card.affinities || {})[e]) mention.add(e);
      skills = [...skills, ...card.skillsByLevel.map(x => x.skill)];
    }
    skills = [...skills, ...demon.skills];
  }
  for (const n of skills) { const s = data.skills.get(n.toLowerCase()); if (s && HIDDEN_ELEMENTS.includes(s.element)) mention.add(s.element); }
  const added = [...mention].filter(e => !account.unlocked[e]);
  for (const e of mention) account.unlocked[e] = true;
  return added;
}

/**
 * Applies one command to the account. Returns {popups:[text], log:[text]}.
 * Commands that only make sense on the admin side (/get, /players, /help) do nothing here.
 */
export function applyCommand(account, text, data) {
  const out = { popups: [], log: [] };
  const p = parseCommand(text, data);
  if (!p.ok) { out.log.push(`Skipped "${text}": ${p.error}`); return out; }
  const { name, args } = p.cmd;
  switch (name) {
    case 'level': account.pendingLevels = (account.pendingLevels || 0) + args.n; out.popups.push(args.n > 1 ? `${args.n} level-ups are waiting.` : 'A level-up is waiting.'); break;
    case 'demon': {
      const { demon } = createDemon(data, args.demon, args.level, args.skills || null);
      if (!addDemon(account, demon)) { out.popups.push(`${args.demon} wants to join, but every open demon slot is full. Tell the GM.`); break; }
      const unlocked = unlockFor(account, { demon }, data);
      out.popups.push(`${demon.name} has been befriended and can now be summoned.`);
      if (unlocked.length) out.log.push(`Unlocked: ${unlocked.join(', ')}`);
      break;
    }
    case 'remove': {
      const i = account.demons.findIndex(d => d && (d.name.toLowerCase() === args.demon.toLowerCase() || (d.demon || '').toLowerCase() === args.demon.toLowerCase()));
      if (i >= 0) {
        const d = account.demons[i]; if (account.field === d.id) account.field = 'character';
        if (account.gm) { account.demons.splice(i, 1); account.slotsOpen = account.demons.length; } else account.demons[i] = null;
        out.popups.push(`${d.name} has left your stock.`);
      }
      break;
    }
    case 'fusiondemon': {
      const { demon } = createDemon(data, args.demon, args.level);
      if (!addDemon(account, demon)) { out.popups.push(`${args.demon} was fused for you, but every open demon slot is full. Tell the GM.`); break; }
      unlockFor(account, { demon }, data);
      // The player picks which of the fused demons' skills it takes on (fusion screen)
      const inherit = args.inherit.filter(n => !demon.skills.includes(n));
      if (inherit.length) account.fusionOffers = [...(account.fusionOffers || []), { id: demon.id, skills: inherit }];
      out.popups.push(`${demon.name} was born from a fusion.${inherit.length ? ' Pick which skills it inherits on the Fusion screen.' : ''}`);
      break;
    }
    case 'demonlevel': {
      const w = args.demon.toLowerCase();
      const d = account.demons.find(x => x && (x.name.toLowerCase() === w || (x.demon || '').toLowerCase() === w));
      if (!d) { out.log.push(`Nobody called ${args.demon}.`); break; }
      const learned = [], waiting = [];
      let choose = 0;
      for (let i = 0; i < args.n; i++) {
        const r = levelUpDemon(d, data, account);
        learned.push(...r.learned);
        if (r.offers.length) { account.skillOffers = [...(account.skillOffers || []), ...r.offers]; choose += r.offers.length; }
        for (const sk of r.waiting) { account.skillOffers = [...(account.skillOffers || []), { id: d.id, skill: sk }]; waiting.push(sk); }
      }
      out.popups.push(`${d.name} is now level ${d.level}.${learned.length ? ` Learned: ${learned.join(', ')}.` : ''}${waiting.length ? ` No free slot for ${waiting.join(', ')}: pick what to replace on the New skill screen.` : ''}${choose ? ` Inspiring Leader: choose ${choose > 1 ? `${choose} skills` : 'its new skill'} on the New skill screen.` : ''}`);
      break;
    }
    case 'item': {
      cleanBag(account);
      // GM mode: the item is endless from now on
      if (account.gm) { account.bag.items[args.item] = 1; out.popups.push(`Received ∞ ${args.item}.`); break; }
      const room = account.bag.capacity - bagCount(account);
      const n = Math.min(room, args.n);
      if (n > 0) account.bag.items[args.item] = (account.bag.items[args.item] || 0) + n;
      out.popups.push(n === args.n ? `Received ${n}× ${args.item}.` : `Received ${n}× ${args.item}. The bag had no room for ${args.n - n} more.`);
      break;
    }
    case 'take': {
      cleanBag(account);
      // GM mode: an endless item goes away whole
      if (account.gm) { delete account.bag.items[args.item]; out.log.push(`${args.item} taken from the bag.`); break; }
      const have = account.bag.items[args.item] || 0;
      const n = Math.min(have, args.n);
      if (n) { account.bag.items[args.item] = have - n; if (!account.bag.items[args.item]) delete account.bag.items[args.item]; }
      out.log.push(`${n}× ${args.item} taken from the bag.`);
      break;
    }
    case 'macca': account.macca = Math.max(0, account.macca + args.n); out.log.push(`Macca ${args.n >= 0 ? '+' : ''}${args.n}`); break;
    case 'hp': case 'mp': {
      const c = findWho(account, args.who);
      if (!c) { out.log.push(`Nobody called ${args.who}.`); break; }
      if (name === 'hp') changeHp(c, args.n, data); else changeMp(c, args.n, data);
      out.log.push(`${c.name}: ${name.toUpperCase()} ${args.n >= 0 ? '+' : ''}${args.n}`);
      break;
    }
    case 'addskill': {
      const made = addCustomSkill(data, args.def);
      if (made.error) { out.log.push(`Couldn't add ${args.def?.name}: ${made.error}`); break; }
      account.customSkills = [...(account.customSkills || []).filter(d => d.name.toLowerCase() !== args.def.name.toLowerCase()), args.def];
      break;
    }
    case 'addweapon': {
      const made = addCustomWeapon(data, args.def);
      if (made.error) { out.log.push(`Couldn't add ${args.def.name}: ${made.error}`); break; }
      account.customWeapons = [...(account.customWeapons || []).filter(d => d.name.toLowerCase() !== args.def.name.toLowerCase()), args.def];
      break;
    }
    case 'skill': {
      const c = findWho(account, args.who);
      if (!c) { out.log.push(`Nobody called ${args.who}.`); break; }
      account.skillOffers = [...(account.skillOffers || []), { id: c.id, skill: args.skill }];
      unlockFor(account, { skills: [args.skill] }, data);
      out.popups.push(`A new skill is on offer for ${c.name}: ${args.skill}.`);
      break;
    }
    case 'unlock': {
      account.unlocked = account.unlocked || {};
      const added = args.elements.filter(e => !account.unlocked[e]);
      for (const e of added) account.unlocked[e] = true;
      if (added.length) out.popups.push(`Unlocked: ${added.join(' and ').toUpperCase()}.`);
      break;
    }
    case 'slot': if (!account.gm) { account.slotsOpen = Math.min(6, account.slotsOpen + 1); out.popups.push('A new demon slot has opened.'); } break;
    case 'gm': {
      // Every demon the account doesn't have yet, at its card level; demon slots and the bag have no limit from now on.
      account.gm = true;
      account.demons = account.demons.filter(Boolean);
      const have = new Set(account.demons.map(d => (d.demon || d.name).toLowerCase()));
      let added = 0;
      for (const card of data.demons.values()) {
        if (have.has(card.name.toLowerCase())) continue;
        const { demon } = createDemon(data, card.name, card.level);
        addDemon(account, demon); unlockFor(account, { demon }, data); added++;
      }
      account.slotsOpen = account.demons.length;
      for (const item of data.items.values()) account.bag.items[item.name] = 1;
      for (const k of Object.keys(account.bag.items)) account.bag.items[k] = 1;
      out.popups.push(`GM mode: ${added} demons joined, every item is in your bag without end, and there's no limit on demons.`);
      break;
    }
    case 'bag': account.bag.capacity = args.n; out.log.push(`Bag size: ${args.n}`); break;
    case 'rest': {
      const who = args.who ? [findWho(account, args.who)].filter(Boolean) : allCombatants(account);
      for (const c of who) rest(c, data);
      out.log.push(`Rested: ${who.map(c => c.name).join(', ')}`);
      break;
    }
    case 'set': {
      const keepName = account.name, v = account.version || 0;
      for (const k of Object.keys(account)) delete account[k];
      Object.assign(account, args.save, { name: keepName, version: Math.max(v, args.save.version || 0) });
      renameOldSkills(account);
      registerCustomSkills(data, account.customSkills);
      registerCustomWeapons(data, account.customWeapons);
      ensureWeapons(account, data);
      out.popups.push('The GM updated your save.');
      break;
    }
    case 'msg': out.popups.push(args.text); break;
    case 'deleteaccount': {
      if (args.characterId && account.character?.id !== args.characterId) { out.log.push('Delete was for an earlier account with this name: skipped.'); break; }
      out.deleted = true; // sync removes the account from this phone
      out.popups.push(`The GM has deleted the account "${account.name}" (${account.character?.name}).`);
      break;
    }
  }
  return out;
}

export { maxHp, maxMp };
