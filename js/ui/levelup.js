// Level-up flow, one level at a time:
//   stat point → skill offer → (replace, if the slots are full) → review → demons → summary.
// Everything up to the review can be undone with Back. Confirming the level rolls the demons' growth,
// which can't be undone, and the offers stay the same when going back, so nothing can be rerolled.
// Progress is saved after every step, so closing the app keeps it too.

import { mount, html, raw, esc, colorElements, skillName } from './dom.js';
import { STATS } from '../rules/constants.js';
import { slotsFor, maxHp, maxMp, LOOP, affinities, actionsFirst } from '../model.js';
import { buildOffers, learnSkill, levelUpCharacter, levelUpDemon, demonsToLevel, tierCap } from '../levelup.js';
import { summarize, fullText } from '../summary.js';

const clone = o => JSON.parse(JSON.stringify(o));
/** Puts a saved copy back into the same object (other screens hold a reference to it). */
function restore(target, snapshot) {
  for (const k of Object.keys(target)) delete target[k];
  Object.assign(target, clone(snapshot));
}

export function showLevelUp({ account, data, save, onDone }) {
  const c = account.character;
  const ls = () => account.levelUp || (account.levelUp = { stage: 'stat', base: clone(c) });
  const moreOpen = new Set();

  /** A skill with its summary and a More/Less toggle. `key` identifies it for the toggle. */
  const skillCard = (s, key, extra = '') => {
    const more = moreOpen.has(key);
    return `<div class="panel col offer-card">
      <div class="row offer-head"><b class="offer-name">${skillName(s)}</b><small class="mono">${kindLabel(s)}${typeof s.tier === 'number' ? ` · T${s.tier}` : ''}${s.mp != null ? ` · ${s.mp} MP` : ''}</small></div>
      <div>${colorElements(summarize(s, data))}</div>
      ${more ? `<div class="note full-text">${colorElements(fullText(s, data))}</div>` : ''}
      <div class="row"><button class="btn ghost" data-act="more" data-k="${esc(key)}">${more ? 'Less' : 'More'}</button>${extra}</div>
    </div>`;
  };

  const render = () => {
    const st = ls();
    // Nothing of this level is applied yet: the snapshot for Back and Leave is the character as it is now
    // (HP, MP or items may have changed since the player last left this screen)
    if (st.stage === 'stat') { st.base = clone(c); st.preSkill = c.skills.slice(); }
    st.preSkill ??= c.skills.slice();
    const next = st.stage === 'stat' ? c.level + 1 : c.level;
    let body = '';
    let back = null; // the action of the Back button, when going back is allowed
    switch (st.stage) {
      case 'stat': {
        const loopStat = LOOP[(c.loop || 0) % LOOP.length];
        body = html`
          <p>Place your free stat point. <b>+1 ${loopStat}</b> goes in automatically from the loop (St → Vi → Ma → Ag → Lu).</p>
          <div class="stats lv-stats">${raw(STATS.map(s => `<button class="stat" data-act="stat" data-s="${s}"><span class="label">${s}</span><b>${c.stats[s]}</b><small class="mono">→ ${c.stats[s] + 1 + (s === loopStat ? 1 : 0)}</small></button>`).join(''))}</div>`;
        break;
      }
      case 'skill': {
        back = st.base ? 'backToStat' : null; // level-ups started before this version can't go back to the stat
        body = html`
          <p>Pick one new skill. Offers go up to tier ${tierCap(c.level)} at level ${c.level}.</p>
          <div class="list">${raw(st.offers.map((o, i) => {
            const s = data.skills.get(o.name.toLowerCase());
            return `<div class="offer-wrap"><small class="label offer-slot">${esc(o.slot)}</small>${skillCard(s, `offer:${i}`, `<button class="btn primary grow" data-act="offer" data-i="${i}">Pick ${esc(s.name)}</button>`)}</div>`;
          }).join('') || '<div class="note">No skill fits right now.</div>')}</div>
          ${st.offers.length ? raw('<button class="btn ghost" data-act="skipSkill">Don\'t learn a skill this level</button>') : raw('<button class="btn" data-act="skipSkill">Continue</button>')}`;
        break;
      }
      case 'replace': {
        back = 'backToSkill';
        const chosen = data.skills.get(st.chosen.toLowerCase());
        body = html`
          <p>Your ${slotsFor(c.level)} skill slots are full. Pick a skill to replace with:</p>
          ${raw(skillCard(chosen, 'new'))}
          <div class="label">Your skills</div>
          <div class="list">${raw(actionsFirst(c.skills, data).map(n => {
            const s = data.skills.get(n.toLowerCase());
            return s ? skillCard(s, `own:${n}`, `<button class="btn grow" data-act="replace" data-n="${esc(n)}">Replace ${esc(n)}</button>`) : '';
          }).join(''))}</div>
          <button class="btn ghost" data-act="keep">Keep my skills (don't learn ${st.chosen})</button>`;
        break;
      }
      case 'review': {
        back = 'backToSkill';
        body = html`
          <div class="panel col">
            <div><b>${c.name}</b> → level ${c.level}</div>
            <div class="mono small">+1 ${st.free} (free), +1 ${st.loopStat} (loop)${st.gains.hp ? ` · max HP +${st.gains.hp}` : ''}${st.gains.mp ? ` · max MP +${st.gains.mp}` : ''}</div>
            <div class="applied">${st.learned ? `✓ Learns ${esc(st.learned)}` : 'No new skill this level'}</div>
            ${c.level === 8 || c.level === 16 || c.level === 24 ? raw('<div class="applied">✓ One more skill slot</div>') : ''}
          </div>
          <p class="note">Confirming also levels up your demons below level ${c.level}. Their growth rolls can't be undone.</p>
          <button class="btn primary" data-act="confirm">Confirm level ${c.level}</button>`;
        break;
      }
      case 'demonReplace': {
        const w = st.waiting[0];
        const d = account.demons.find(x => x && x.id === w.id);
        const learn = data.skills.get(w.skill.toLowerCase());
        body = html`
          <p><b>${d.name}</b> learns a new skill, but its ${slotsFor(d.level)} slots are full. Pick a skill to drop.</p>
          ${raw(skillCard(learn, 'dnew'))}
          <div class="label">${d.name}'s skills</div>
          <div class="list">${raw(actionsFirst(d.skills, data).map(n => {
            const s = data.skills.get(n.toLowerCase());
            return s ? skillCard(s, `d:${n}`, `<button class="btn grow" data-act="drop" data-n="${esc(n)}">Drop ${esc(n)}</button>`) : '';
          }).join(''))}</div>
          <button class="btn ghost" data-act="skipLearn">Don't learn ${w.skill}</button>`;
        break;
      }
      case 'summary': {
        body = html`
          <div class="panel col">
            <div><b>${c.name}</b> is now level ${c.level}.</div>
            <div class="mono small">+1 ${st.free} (free), +1 ${st.loopStat} (loop)${st.gains.hp ? ` · max HP +${st.gains.hp}` : ''}${st.gains.mp ? ` · max MP +${st.gains.mp}` : ''}</div>
            ${st.learned ? raw(`<div class="applied">✓ Learned ${esc(st.learned)}</div>`) : ''}
          </div>
          ${raw((st.demonResults || []).map(r => `<div class="panel col"><div><b>${esc(r.name)}</b> is now level ${r.level}.</div>
            <div class="mono small">Growth: ${r.growth.map(g => `d20 ${g.roll} → +1 ${g.stat}`).join(', ') || '–'}</div>
            ${r.learned.map(n => `<div class="applied">✓ Learned ${esc(n)}</div>`).join('')}
            ${r.choose ? '<div class="applied">Inspiring Leader: pick its new skill on the New skill screen</div>' : ''}</div>`).join(''))}
          <button class="btn primary" data-act="finish">${(account.pendingLevels || 0) > 1 ? 'Next level' : 'Done'}</button>`;
        break;
      }
    }
    mount(html`<div class="screen">
      <div class="topbar">${back ? raw(`<button class="btn icon-btn ghost" data-act="${back}" aria-label="Back">‹</button>`) : ''}<h1>Level ${next}${(account.pendingLevels || 0) > 1 ? ` · ${account.pendingLevels - 1} more after this` : ''}</h1><button class="btn ghost" data-act="leave">Leave</button></div>
      ${st.stage === 'summary' || st.stage === 'demonReplace' ? '' : raw(affinityLine(c, data))}
      <div class="col">${raw(body)}</div></div>`, actions, { keepScroll: st.stage === 'replace' || st.stage === 'skill' || st.stage === 'demonReplace' });
  };

  const toDemons = () => {
    const st = ls();
    st.demonResults = [];
    st.waiting = [];
    for (const d of demonsToLevel(account)) {
      const r = levelUpDemon(d, data, account);
      st.demonResults.push({ name: d.name, level: d.level, growth: r.growth, learned: r.learned, choose: r.offers.length > 0 });
      for (const s of r.waiting) st.waiting.push({ id: d.id, skill: s });
      // Inspiring Leader: the list skill or a random one, picked on the New skill screen
      if (r.offers.length) account.skillOffers = [...(account.skillOffers || []), ...r.offers];
    }
    st.stage = st.waiting.length ? 'demonReplace' : 'summary';
  };
  const go = stage => { ls().stage = stage; moreOpen.clear(); save(); render(); window.scrollTo(0, 0); };

  const actions = {
    // Leave at any time; the LEVEL UP banner brings the player back. Before Confirm, the half-done level is
    // undone (as with Back), and the skill offers are kept so they can't be rerolled. After Confirm the demons'
    // rolls stand, so the screen picks up where it was; leaving the summary counts as Done for that level.
    leave: () => {
      const st = ls();
      if (['skill', 'replace', 'review'].includes(st.stage) && st.base) { restore(c, st.base); delete st.learned; delete st.chosen; st.stage = 'stat'; }
      if (st.stage === 'summary') { account.pendingLevels = Math.max(0, (account.pendingLevels || 1) - 1); delete account.levelUp; }
      save();
      onDone();
    },
    stat: el => {
      const st = ls();
      const r = levelUpCharacter(c, el.dataset.s, data);
      Object.assign(st, { free: el.dataset.s, loopStat: r.loopStat, gains: r.gains, preSkill: c.skills.slice() });
      st.offers ??= buildOffers(c, data, account); // the same offers if the player comes back here
      go('skill');
    },
    backToStat: () => { const st = ls(); restore(c, st.base); delete st.learned; go('stat'); },
    offer: el => {
      const st = ls();
      c.skills = st.preSkill.slice();
      const name = st.offers[+el.dataset.i].name;
      const r = learnSkill(c, name, data);
      if (r.full) { st.chosen = name; go('replace'); return; }
      st.learned = r.replaced ? `${name} (replaces ${r.replaced})` : name;
      go('review');
    },
    more: el => { const k = el.dataset.k; if (moreOpen.has(k)) moreOpen.delete(k); else moreOpen.add(k); render(); },
    skipSkill: () => { const st = ls(); c.skills = st.preSkill.slice(); st.learned = null; go('review'); },
    backToSkill: () => { const st = ls(); c.skills = st.preSkill.slice(); st.learned = null; delete st.chosen; go('skill'); },
    replace: el => { const st = ls(); learnSkill(c, st.chosen, data, el.dataset.n); st.learned = `${st.chosen} (replaces ${el.dataset.n})`; go('review'); },
    keep: () => { const st = ls(); st.learned = null; go('review'); },
    confirm: () => { toDemons(); save(); render(); window.scrollTo(0, 0); },
    drop: el => {
      const st = ls(); const w = st.waiting.shift();
      const d = account.demons.find(x => x && x.id === w.id);
      learnSkill(d, w.skill, data, el.dataset.n);
      const res = st.demonResults.find(r => r.name === d.name); if (res) res.learned.push(`${w.skill} (replaces ${el.dataset.n})`);
      go(st.waiting.length ? 'demonReplace' : 'summary');
    },
    skipLearn: () => { const st = ls(); st.waiting.shift(); go(st.waiting.length ? 'demonReplace' : 'summary'); },
    finish: () => {
      account.pendingLevels = Math.max(0, (account.pendingLevels || 1) - 1);
      delete account.levelUp;
      save();
      moreOpen.clear();
      if (account.pendingLevels > 0) { render(); window.scrollTo(0, 0); } else onDone();
    },
  };
  render();
}

function kindLabel(s) {
  if (s.kind === 'passive') return 'Passive';
  if (s.element) return esc(s.element);
  return esc((s.kind || '').charAt(0).toUpperCase() + (s.kind || '').slice(1));
}

export { maxHp, maxMp };

/** The character's current affinities in one line (neutral ones left out). */
function affinityLine(c, data) {
  const aff = affinities(c, data), groups = {};
  for (const [e, a] of Object.entries(aff)) if (a !== 'Neutral') (groups[a] ||= []).push(e);
  const order = ['Weak', 'Resist', 'Null', 'Repel', 'Drain'];
  const parts = order.filter(a => groups[a]).map(a => `${a}: ${groups[a].join(', ')}`);
  return `<div class="panel small" style="margin-bottom:10px"><span class="label">Your affinities</span> ${colorElements(parts.join(' · ') || 'all neutral')}</div>`;
}
