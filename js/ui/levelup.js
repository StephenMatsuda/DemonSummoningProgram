// Level-up flow, one level at a time. Progress is saved after every step, so closing the app
// can't reroll the offers or the growth rolls.

import { mount, html, raw, esc } from './dom.js';
import { STATS } from '../rules/constants.js';
import { slotsFor, maxHp, maxMp, LOOP } from '../model.js';
import { buildOffers, learnSkill, levelUpCharacter, levelUpDemon, demonsToLevel, tierCap } from '../levelup.js';
import { summarize, fullText } from '../summary.js';

export function showLevelUp({ account, data, save, onDone }) {
  const c = account.character;
  const ls = () => account.levelUp || (account.levelUp = { stage: 'stat' });
  const moreOpen = new Set();

  const render = () => {
    const st = ls();
    const next = st.stage === 'stat' ? c.level + 1 : c.level;
    let body = '';
    switch (st.stage) {
      case 'stat': {
        const loopStat = LOOP[(c.loop || 0) % LOOP.length];
        body = html`
          <p>Place your free stat point. <b>+1 ${loopStat}</b> goes in automatically from the loop (St → Vi → Ma → Ag → Lu).</p>
          <div class="stats lv-stats">${raw(STATS.map(s => `<button class="stat" data-act="stat" data-s="${s}"><span class="label">${s}</span><b>${c.stats[s]}</b><small class="mono">→ ${c.stats[s] + 1 + (s === loopStat ? 1 : 0)}</small></button>`).join(''))}</div>`;
        break;
      }
      case 'skill': {
        body = html`
          <p>Pick one new skill. Offers go up to tier ${tierCap(c.level)} at level ${c.level}.</p>
          <div class="list">${raw(st.offers.map((o, i) => {
            const s = data.skills.get(o.name.toLowerCase());
            const more = moreOpen.has(i);
            return `<div class="panel col offer-card">
              <div class="row" style="justify-content:space-between"><small class="label">${esc(o.slot)}</small><small class="mono">${s.kind === 'passive' ? 'Passive' : esc(s.element || (s.kind.charAt(0).toUpperCase() + s.kind.slice(1)))} · T${s.tier}${s.mp != null ? ` · ${s.mp} MP` : ''}</small></div>
              <b class="offer-name">${esc(s.name)}</b>
              <div>${esc(summarize(s, data))}</div>
              ${more ? `<div class="note full-text">${esc(fullText(s))}</div>` : ''}
              <div class="row"><button class="btn ghost" data-act="more" data-i="${i}">${more ? 'Less' : 'More'}</button><button class="btn primary grow" data-act="offer" data-i="${i}">Pick ${esc(s.name)}</button></div>
            </div>`;
          }).join('') || '<div class="note">No skill fits right now.</div>')}</div>
          ${st.offers.length ? '' : raw('<button class="btn" data-act="skipSkill">Continue</button>')}`;
        break;
      }
      case 'replace': {
        body = html`
          <p>Your ${slotsFor(c.level)} skill slots are full. Pick a skill to replace with <b>${st.chosen}</b>.</p>
          <div class="list">${raw(c.skills.map(n => `<button class="btn skill-option" data-act="replace" data-n="${esc(n)}"><span>${esc(n)}</span><small>replace</small></button>`).join(''))}</div>
          <button class="btn ghost" data-act="keep">Keep my skills (don't learn ${st.chosen})</button>`;
        break;
      }
      case 'demonReplace': {
        const w = st.waiting[0];
        const d = account.demons.find(x => x && x.id === w.id);
        body = html`
          <p><b>${d.name}</b> learns <b>${w.skill}</b>, but its ${slotsFor(d.level)} slots are full. Pick a skill to drop.</p>
          <div class="list">${raw(d.skills.map(n => `<button class="btn skill-option" data-act="drop" data-n="${esc(n)}"><span>${esc(n)}</span><small>drop</small></button>`).join(''))}</div>
          <button class="btn ghost" data-act="skipLearn">Don't learn ${w.skill}</button>`;
        break;
      }
      case 'summary': {
        body = html`
          <div class="panel col">
            <div><b>${c.name}</b> is now level ${c.level}.</div>
            <div class="mono small">+1 ${st.free} (free), +1 ${st.loopStat} (loop)${st.gains.hp ? ` · max HP +${st.gains.hp}` : ''}${st.gains.mp ? ` · max MP +${st.gains.mp}` : ''}</div>
            ${st.learned ? raw(`<div class="applied">✓ Learned ${esc(st.learned)}</div>`) : ''}
            ${c.level === 8 || c.level === 16 || c.level === 24 ? raw('<div class="applied">✓ One more skill slot</div>') : ''}
          </div>
          ${raw((st.demonResults || []).map(r => `<div class="panel col"><div><b>${esc(r.name)}</b> is now level ${r.level}.</div>
            <div class="mono small">Growth: ${r.growth.map(g => `d20 ${g.roll} → +1 ${g.stat}`).join(', ') || '–'}</div>
            ${r.learned.map(n => `<div class="applied">✓ Learned ${esc(n)}</div>`).join('')}</div>`).join(''))}
          <button class="btn primary" data-act="finish">${(account.pendingLevels || 0) > 1 ? 'Next level' : 'Done'}</button>`;
        break;
      }
    }
    mount(html`<div class="screen">
      <div class="topbar"><h1>Level ${next}${(account.pendingLevels || 0) > 1 ? ` · ${account.pendingLevels - 1} more after this` : ''}</h1></div>
      <div class="col">${raw(body)}</div></div>`, actions);
  };

  const toDemons = () => {
    const st = ls();
    st.demonResults = [];
    st.waiting = [];
    for (const d of demonsToLevel(account)) {
      const r = levelUpDemon(d, data);
      st.demonResults.push({ name: d.name, level: d.level, growth: r.growth, learned: r.learned });
      for (const s of r.waiting) st.waiting.push({ id: d.id, skill: s });
    }
    st.stage = st.waiting.length ? 'demonReplace' : 'summary';
  };

  const actions = {
    stat: el => {
      const st = ls();
      const r = levelUpCharacter(c, el.dataset.s, data);
      Object.assign(st, { free: el.dataset.s, loopStat: r.loopStat, gains: r.gains, offers: buildOffers(c, data, account), stage: 'skill' });
      save(); render();
    },
    offer: el => {
      moreOpen.clear();
      const st = ls();
      const name = st.offers[+el.dataset.i].name;
      const r = learnSkill(c, name, data);
      if (r.full) { st.chosen = name; st.stage = 'replace'; }
      else { st.learned = r.replaced ? `${name} (replaces ${r.replaced})` : name; toDemons(); }
      save(); render();
    },
    more: el => { const i = +el.dataset.i; if (moreOpen.has(i)) moreOpen.delete(i); else moreOpen.add(i); render(); },
    skipSkill: () => { toDemons(); save(); render(); },
    replace: el => { const st = ls(); learnSkill(c, st.chosen, data, el.dataset.n); st.learned = `${st.chosen} (replaces ${el.dataset.n})`; toDemons(); save(); render(); },
    keep: () => { toDemons(); save(); render(); },
    drop: el => {
      const st = ls(); const w = st.waiting.shift();
      const d = account.demons.find(x => x && x.id === w.id);
      learnSkill(d, w.skill, data, el.dataset.n);
      const res = st.demonResults.find(r => r.name === d.name); if (res) res.learned.push(`${w.skill} (replaces ${el.dataset.n})`);
      if (!st.waiting.length) st.stage = 'summary';
      save(); render();
    },
    skipLearn: () => { const st = ls(); st.waiting.shift(); if (!st.waiting.length) st.stage = 'summary'; save(); render(); },
    finish: () => {
      account.pendingLevels = Math.max(0, (account.pendingLevels || 1) - 1);
      delete account.levelUp;
      save();
      if (account.pendingLevels > 0) render(); else onDone();
    },
  };
  render();
}

export { maxHp, maxMp };
