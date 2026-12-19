// Character creation: name, origin, stats, starting affinities, innate, starting skills.
// Rules: every stat starts at 1, the player adds 8 points, no stat above 5; 1 weakness and 2 resists from the
// 9 elements on the element bar; any innate that exists (the templates' and the demons'); any 2 skills of tier 1
// or 2. Picking an origin fills in its template, and every part can still be changed.

import { shortReach } from '../engine/reach.js';
import { mount, html, raw, esc, colorElements, skillName, elIconInline } from './dom.js';
import { STATS, BAR_ELEMENTS } from '../rules/constants.js';
import { getInnate } from '../rules/parse.js';
import { summarize, searchText, innateElementWords } from '../summary.js';
import { NAME_MAX } from './login.js';

const POINTS = 8, MAX_STAT = 5;
const STAT_NAMES = { St: 'Strength', Vi: 'Vitality', Ma: 'Magic', Ag: 'Agility', Lu: 'Luck' };
// Basic attack: the player picks one; nothing comes from the origin. A gun is Ranged but rolls a smaller die.
const ATTACKS = [
  { type: 'Slash', gun: false, label: 'Common Sword', text: 'SLASH · 1d6 + St · Melee' },
  { type: 'Thrust', gun: false, label: 'Common Spear', text: 'THRUST · 1d6 + St · Melee' },
  { type: 'Strike', gun: false, label: 'Common Bat', text: 'STRIKE · 1d6 + St · Melee' },
  { type: 'Thrust', gun: true, label: 'Common Pistol', text: 'THRUST · 1d4 + St · Ranged' },
];
const KINDS = [['physical', 'Physical'], ['magic', 'Magic'], ['ailment', 'Ailment'], ['support', 'Support'], ['recovery', 'Recovery'], ['passive', 'Passive']];

/** Every innate a player may pick: the templates' and every roster demon's (GM-only ones stay out). */
export function pickableInnates(data) {
  const out = new Map();
  for (const og of data.origins.values()) if (!og.named) out.set(og.innate.toLowerCase(), { name: og.innate, effect: og.innateEffect, from: `${og.name} template` });
  for (const d of data.demons.values()) {
    if (d.gmOnly || !d.innate) continue;
    const inn = getInnate(data, d.innate);
    if (!inn) continue;
    const key = d.innate.toLowerCase();
    if (!out.has(key)) out.set(key, { name: d.innate, effect: inn.effect, from: d.name, about: `${innateElementWords(inn)} ${(inn.element || '').toLowerCase()}` });
    else if (!/template/.test(out.get(key).from)) out.get(key).from += `, ${d.name}`;
  }
  // Innates in the table that no demon or template has yet: the GM's homebrewed ones.
  for (const inn of data.innates.values()) {
    const key = inn.name.toLowerCase();
    if (inn.gmOnly || out.has(key)) continue; // the player characters' own innate skills (Tony, Mina) can be picked too
    const owners = (inn.owners || []).filter(o => o && !/^[–—-]$/.test(o));
    out.set(key, { name: inn.name, effect: inn.effect, from: owners.length ? owners.join(', ') : 'Homebrew', about: innateElementWords(inn) });
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function showCreate({ name, data, onDone, onBack }) {
  // Level-1 templates in table order (Human has two: Hero and Wizard); named level-5 ones only for their own name
  const origins = [...data.origins.values()].filter(o => !o.named);
  const namedFor = n => [...data.origins.values()].find(o => o.named && o.name.toLowerCase() === (n || '').trim().toLowerCase()) || null;
  const state = { step: 0, name, originIdx: Math.max(0, origins.findIndex(o => o.name === 'Nahobino')), useNamed: false, demonName: '', stats: null, weak: null, resists: [], attack: null, innate: null, skills: [], kind: 'physical', search: '', innateSearch: '' };
  const applyTemplate = () => {
    const og = origins[state.originIdx];
    state.stats = { ...og.stats };
    state.weak = og.weak[0] || null;
    state.resists = og.resist.slice(0, 2);
    state.innate = og.innate;
    state.skills = og.skills ? og.skills.slice(0, 2) : [og.skillChoice.oneOf[0], ...og.skillChoice.plus].slice(0, 2);
  };
  applyTemplate();

  const pickable = [...data.skills.values()]
    .filter(s => !s.gmOnly && !s.unique && !s.basicAttack && typeof s.tier === 'number' && s.tier <= 2)
    .sort((a, b) => a.tier - b.tier || a.name.localeCompare(b.name));
  const searchIndex = new Map(pickable.map(s => [s.name, searchText(s, data)]));
  const innates = pickableInnates(data);
  const spent = () => STATS.reduce((s, k) => s + state.stats[k] - 1, 0);

  const steps = ['Name', 'Origin', 'Stats', 'Affinities', 'Basic attack', 'Innate skill', 'Skills'];
  const valid = () => {
    if (state.step === 0) return state.name.trim().length > 0 && state.name.length <= NAME_MAX;
    if (state.step === 1 && needsDemonName() && !state.demonName.trim()) return false;
    if (state.step === 1 && state.useNamed) return !!namedFor(state.name);
    if (state.step === 2) return spent() === POINTS;
    if (state.step === 3) return state.weak && state.resists.length === 2;
    if (state.step === 4) return state.attack != null;
    if (state.step === 5) return !!state.innate;
    if (state.step === 6) return state.skills.length === 2;
    return true;
  };
  const words = q => q.toLowerCase().split(/\s+/).filter(Boolean);
  // A Nahobino names the demon fused with them (any name). A named build that already has one (Edmund: Puck) needs none.
  const needsDemonNameFor = nt => nt ? nt.origin === 'Nahobino' && !nt.boundDemon : origins[state.originIdx].origin === 'Nahobino';
  const needsDemonName = () => state.step === 1 && needsDemonNameFor(state.useNamed ? namedFor(state.name) : null);
  const demonNameUi = () => !needsDemonName() ? '' : `<div class="panel col" style="margin-top:12px">
    <label class="label" for="cc-demon">Your demon's name</label>
    <input id="cc-demon" class="field" maxlength="${NAME_MAX}" value="${esc(state.demonName)}" data-in="demonName" autocomplete="off" placeholder="Any name you like">
    <div class="note">The demon fused with you. Now and then your name flickers to show it.</div></div>`;
  const boundDemon = nt => nt?.boundDemon || (needsDemonNameFor(nt) ? state.demonName.trim().replace(/\s+/g, ' ') : '');

  const body = () => {
    const og = origins[state.originIdx];
    switch (state.step) {
      case 0: return html`
        <label class="label" for="cc-name">Name (up to ${NAME_MAX} letters)</label>
        <input id="cc-name" class="field" maxlength="${NAME_MAX}" value="${state.name}" data-in="name" autocomplete="off">`;
      case 1: {
        const nt = namedFor(state.name);
        if (!nt) state.useNamed = false;
        const namedUi = !nt ? '' : `<div class="panel col" style="margin-bottom:12px">
          <button class="btn ${state.useNamed ? 'on' : ''}" data-act="useNamed">${esc(nt.name)}'s own build · level ${nt.level}</button>
          ${state.useNamed ? `<div class="note">Starts at level ${nt.level}, ready to play: nothing else to pick.</div>
          <div><b class="mono">${esc(nt.name)}</b> <span class="dim">· ${esc(nt.origin)} · ${esc(nt.playsAs)}</span></div>
          <div class="mono" style="font-size:13px">${STATS.map(s => `${STAT_NAMES[s]} ${nt.stats[s]}`).join(' · ')}</div>
          <div class="small">Basic attack: ${colorElements(nt.attackText)}</div>
          <div class="small">Weak ${colorElements(nt.weak.join(', ').toUpperCase())} · Resist ${colorElements(nt.resist.join(', ').toUpperCase())}</div>
          <div class="chips">${(nt.skills || []).map(n => `<span class="chip">${skillName(n, data)}</span>`).join('')}</div>
          <div><span class="label">Innate skill</span><div><b>${esc(nt.innate)}</b></div></div>${nt.boundDemon ? `<div><span class="label">Demon fused with you</span><div><b>${esc(nt.boundDemon)}</b></div></div>` : ''}`
          : '<div class="note">Your name has a ready-made build. Tap it to use it, or pick an origin below to build from level 1.</div>'}
        </div>`;
        return namedUi + (state.useNamed ? demonNameUi() : '') + html`
        <div class="label">Origin</div>
        <input type="range" min="0" max="${origins.length - 1}" step="1" value="${state.originIdx}" data-in="origin" aria-label="Origin" style="width:100%;accent-color:var(--accent);height:36px">
        <div class="origin-pick">${raw(origins.map((o, i) => `<button class="btn ${i === state.originIdx ? 'on' : ''}" data-act="originBtn" data-i="${i}">${esc(o.name)}</button>`).join(''))}</div>
        <div class="panel col" style="margin-top:12px">
          <div><b class="mono">${og.name}</b> <span class="dim">· ${og.origin !== og.name ? `${og.origin} · ` : ''}${og.playsAs}</span></div>
          <div class="note">Origin is flavor only. Picking it fills in its template: stats, affinities, innate skill and starting skills, all of which you can change in the next steps.</div>
          <div class="mono" style="font-size:13px">${STATS.map(s => `${STAT_NAMES[s]} ${og.stats[s]}`).join(' · ')}</div>
          <div><span class="label">Innate skill</span><div><b>${og.innate}:</b> ${og.innateEffect}</div></div>
        </div>` + (state.useNamed ? '' : demonNameUi());
      }
      case 2: return html`
        <div class="row" style="justify-content:space-between"><div class="label">Stats</div><div class="mono"><span id="cc-left">${POINTS - spent()}</span> of ${POINTS} points left</div></div>
        <div class="col" style="margin-top:8px">${raw(STATS.map(s => `
          <div class="stat-row"><span class="mono">${STAT_NAMES[s]}</span>
            <input type="range" min="1" max="${MAX_STAT}" step="1" value="${state.stats[s]}" data-in="stat" data-stat="${s}" aria-label="${STAT_NAMES[s]}">
            <b id="cc-${s}">${state.stats[s]}</b></div>`).join(''))}</div>
        <div class="note" style="margin-top:10px">Every stat starts at 1. Add 8 points, with no stat above 5.</div>`;
      case 3: return html`
        <div class="label">Weakness (pick 1)</div>
        <div class="chips" style="margin:8px 0 16px">${raw(BAR_ELEMENTS.map(e => `<button class="chip weak ${state.weak === e ? 'on' : ''}" data-act="weak" data-e="${e}" ${state.resists.includes(e) ? 'disabled' : ''}>${elIconInline(e)}${e.toUpperCase()}</button>`).join(''))}</div>
        <div class="label">Resists (pick 2)</div>
        <div class="chips" style="margin-top:8px">${raw(BAR_ELEMENTS.map(e => `<button class="chip ${state.resists.includes(e) ? 'on' : ''}" data-act="resist" data-e="${e}" ${state.weak === e ? 'disabled' : ''}>${elIconInline(e)}${e.toUpperCase()}</button>`).join(''))}</div>`;
      case 4: return html`
        <div class="label">Basic attack (pick 1)</div>
        <div class="note">Your basic attack costs nothing. The GM and some skills can give you other types later.</div>
        <div class="list">${raw(ATTACKS.map((a, i) => `<button class="btn skill-option ${state.attack === i ? 'on' : ''}" data-act="attack" data-i="${i}"><span>${elIconInline(a.type)}${colorElements(a.label)}<br><small>${a.text}</small></span></button>`).join(''))}</div>`;
      case 5: {
        const q = words(state.innateSearch);
        const list = innates.filter(i => q.every(w => `${i.name} ${i.effect} ${i.from} ${i.about || ''}`.toLowerCase().includes(w)));
        const chosen = innates.find(i => i.name === state.innate);
        return html`
          <div class="label">Innate skill (pick 1)</div>
          <div class="note">Your innate skill is always on and doesn't use a skill slot. It starts as your template's; you can pick any innate skill instead.</div>
          ${chosen ? raw(`<div class="panel"><b class="mono">${esc(chosen.name)}</b><div class="small">${colorElements(chosen.effect)}</div></div>`) : ''}
          <input class="field" placeholder="Search innate skills, e.g. fire, crit, heal" value="${state.innateSearch}" data-in="innateSearch">
          <div class="list">${raw(list.map(i => `<button class="btn skill-option innate-option ${state.innate === i.name ? 'on' : ''}" data-act="innate" data-n="${esc(i.name)}">
            <b>${esc(i.name)}</b><small>${colorElements(i.effect)}</small><small class="dim">${esc(i.from)}</small></button>`).join('') || '<div class="note">No innates match.</div>')}</div>`;
      }
      case 6: {
        const q = words(state.search);
        const list = pickable.filter(s => (q.length ? q.every(w => searchIndex.get(s.name).includes(w)) : s.kind === state.kind));
        return html`
          <div class="row" style="justify-content:space-between"><div class="label">Starting skills: any 2 of tier 1 or 2</div><div class="mono">${state.skills.length}/2</div></div>
          <div class="chips" style="margin:8px 0">${raw(state.skills.map(n => `<button class="chip on" data-act="skill" data-n="${esc(n)}">${skillName(n, data)} ✕</button>`).join(''))}</div>
          <input class="field" placeholder="Search skills, e.g. fire, poison, heal" value="${state.search}" data-in="search" style="margin-bottom:8px">
          ${q.length ? '' : raw(`<div class="chips" style="margin-bottom:8px">${KINDS.map(([k, l]) => `<button class="chip ${state.kind === k ? 'on' : ''}" data-act="kind" data-k="${k}">${l}</button>`).join('')}</div>`)}
          <div class="list">${raw(list.map(s => `<button class="btn skill-option stacked ${state.skills.includes(s.name) ? 'on' : ''}" data-act="skill" data-n="${esc(s.name)}">
            <span class="opt-head"><span class="opt-name">${skillName(s)}</span><small class="mono opt-tag">${esc([shortReach(s, data), `T${s.tier}`, s.mp != null ? `${s.mp} MP` : ''].filter(Boolean).join(' · '))}</small></span>
            <small class="opt-sum">${colorElements(summarize(s, data))}</small></button>`).join('')) || raw('<div class="note">No skills match.</div>')}</div>`;
      }
    }
  };

  const keepFocus = (selector, fn) => el => {
    const pos = el.selectionStart; fn(el); render();
    const f = document.querySelector(selector); if (f) { f.focus(); f.setSelectionRange(pos, pos); }
  };

  const render = () => {
    mount(html`
      <div class="screen">
        <div class="topbar"><button class="btn icon-btn ghost" data-act="back" aria-label="Back">‹</button><h1>New life · ${steps[state.step]}</h1></div>
        <div class="steps">${raw(steps.map((_, i) => `<span class="${i <= state.step ? 'on' : ''}"></span>`).join(''))}</div>
        <div class="col">${raw(body())}</div>
        <div class="footer-actions">
          <button class="btn primary" data-act="next" ${valid() ? '' : 'disabled'}>${state.step === steps.length - 1 || (state.step === 1 && state.useNamed) ? 'Create' : 'Next'}</button>
        </div>
      </div>`, {
      back: () => { if (state.step === 0) onBack(); else { state.step--; render(); } },
      next: () => {
        if (!valid()) return;
        if (state.step === 1 && state.useNamed) {
          const nt = namedFor(state.name);
          // Each level-up put a loop point in St, Vi, Ma, Ag…: the loop index is the number of level-ups
          onDone({ name: state.name.trim(), origin: nt.name, boundDemon: boundDemon(nt), stats: { ...nt.stats }, weak: nt.weak[0] || null, resists: nt.resist.slice(0, 2), innate: nt.innate, skills: (nt.skills || []).slice(), attackType: nt.attack, gunAttack: nt.gunAttack, level: nt.level, loop: (nt.level - 1) % STATS.length });
          return;
        }
        if (state.step < steps.length - 1) { state.step++; render(); return; }
        onDone({ name: state.name.trim(), origin: origins[state.originIdx].name, boundDemon: boundDemon(null), stats: state.stats, weak: state.weak, resists: state.resists, innate: state.innate, skills: state.skills, attackType: ATTACKS[state.attack].type, gunAttack: ATTACKS[state.attack].gun });
      },
      name: el => { state.name = el.value; refreshNext(); },
      demonName: el => { state.demonName = el.value; refreshNext(); },
      useNamed: () => { state.useNamed = !state.useNamed; render(); },
      origin: el => { state.originIdx = +el.value; state.useNamed = false; applyTemplate(); render(); },
      originBtn: el => { state.originIdx = +el.dataset.i; state.useNamed = false; applyTemplate(); render(); },
      stat: el => {
        const s = el.dataset.stat; const v = +el.value;
        const others = spent() - (state.stats[s] - 1);
        state.stats[s] = Math.min(v, 1 + POINTS - others); // can't spend more than 8
        el.value = state.stats[s]; // update in place so the slider keeps working while dragged
        document.getElementById(`cc-${s}`).textContent = state.stats[s];
        document.getElementById('cc-left').textContent = POINTS - spent();
        refreshNext();
      },
      weak: el => { state.weak = el.dataset.e; render(); },
      attack: el => { state.attack = +el.dataset.i; render(); },
      resist: el => {
        const e = el.dataset.e;
        if (state.resists.includes(e)) state.resists = state.resists.filter(x => x !== e);
        else if (state.resists.length < 2) state.resists = [...state.resists, e];
        else state.resists = [state.resists[1], e];
        render();
      },
      innate: el => { state.innate = el.dataset.n; render(); },
      innateSearch: keepFocus('[data-in="innateSearch"]', el => { state.innateSearch = el.value; }),
      kind: el => { state.kind = el.dataset.k; render(); },
      search: keepFocus('[data-in="search"]', el => { state.search = el.value; }),
      skill: el => {
        const n = el.dataset.n;
        if (state.skills.includes(n)) state.skills = state.skills.filter(x => x !== n);
        else if (state.skills.length < 2) state.skills = [...state.skills, n];
        else state.skills = [state.skills[1], n];
        render();
      },
    }, { keepScroll: true });
    // keep the range thumb following the cap
    const r = document.querySelector('[data-in="origin"]'); if (r) r.value = state.originIdx;
  };
  const refreshNext = () => { const b = document.querySelector('[data-act="next"]'); if (b) b.disabled = !valid(); };
  render();
}
