// Character creation: name, origin, stats, starting affinities, starting skills.
// Rules: every stat starts at 1, the player adds 8 points, no stat above 5; 1 weakness and 2 resists from the
// 9 elements on the element bar; any 2 skills of tier 1 or 2. Picking an origin fills in its template.

import { mount, html, raw, esc } from './dom.js';
import { STATS, BAR_ELEMENTS, ORIGINS } from '../rules/constants.js';
import { NAME_MAX } from './login.js';

const POINTS = 8, MAX_STAT = 5;
const KINDS = [['physical', 'Physical'], ['magic', 'Magic'], ['ailment', 'Ailment'], ['support', 'Support'], ['recovery', 'Recovery'], ['passive', 'Passive']];

export function showCreate({ name, data, onDone, onBack }) {
  const origins = ORIGINS.map(o => data.origins.get(o.toLowerCase())).filter(Boolean);
  const state = { step: 0, name, originIdx: 1, stats: null, weak: null, resists: [], skills: [], kind: 'physical', search: '' };
  const applyTemplate = () => {
    const og = origins[state.originIdx];
    state.stats = { ...og.stats };
    state.weak = og.weak[0] || null;
    state.resists = og.resist.slice(0, 2);
    state.skills = og.skills ? og.skills.slice(0, 2) : [og.skillChoice.oneOf[0], ...og.skillChoice.plus].slice(0, 2);
  };
  applyTemplate();

  const pickable = [...data.skills.values()]
    .filter(s => !s.gmOnly && !s.unique && !s.basicAttack && typeof s.tier === 'number' && s.tier <= 2)
    .sort((a, b) => a.tier - b.tier || a.name.localeCompare(b.name));
  const spent = () => STATS.reduce((s, k) => s + state.stats[k] - 1, 0);

  const steps = ['Name', 'Origin', 'Stats', 'Affinities', 'Skills'];
  const valid = () => {
    if (state.step === 0) return state.name.trim().length > 0 && state.name.length <= NAME_MAX;
    if (state.step === 2) return spent() === POINTS;
    if (state.step === 3) return state.weak && state.resists.length === 2;
    if (state.step === 4) return state.skills.length === 2;
    return true;
  };

  const body = () => {
    const og = origins[state.originIdx];
    switch (state.step) {
      case 0: return html`
        <label class="label" for="cc-name">Name (up to ${NAME_MAX} letters)</label>
        <input id="cc-name" class="field" maxlength="${NAME_MAX}" value="${state.name}" data-in="name" autocomplete="off">`;
      case 1: return html`
        <div class="label">Origin</div>
        <input type="range" min="0" max="${origins.length - 1}" step="1" value="${state.originIdx}" data-in="origin" aria-label="Origin" style="width:100%;accent-color:var(--accent);height:36px">
        <div class="origin-pick">${raw(origins.map((o, i) => `<button class="btn ${i === state.originIdx ? 'on' : ''}" data-act="originBtn" data-i="${i}">${esc(o.name)}</button>`).join(''))}</div>
        <div class="panel col" style="margin-top:12px">
          <div><b class="mono">${og.name}</b> <span class="dim">· ${og.playsAs}</span></div>
          <div class="note">Origin is flavor only. Picking it fills in its template: stats, affinities and starting skills, all of which you can change in the next steps.</div>
          <div class="mono" style="font-size:13px">${STATS.map(s => `${s} ${og.stats[s]}`).join(' · ')}</div>
          <div class="note">Basic attack: ${og.attackText}</div>
          <div><span class="label">Innate</span><div><b>${og.innate}:</b> ${og.innateEffect}</div></div>
        </div>`;
      case 2: return html`
        <div class="row" style="justify-content:space-between"><div class="label">Stats</div><div class="mono"><span id="cc-left">${POINTS - spent()}</span> of ${POINTS} points left</div></div>
        <div class="col" style="margin-top:8px">${raw(STATS.map(s => `
          <div class="stat-row"><span class="mono">${s}</span>
            <input type="range" min="1" max="${MAX_STAT}" step="1" value="${state.stats[s]}" data-in="stat" data-stat="${s}" aria-label="${s}">
            <b id="cc-${s}">${state.stats[s]}</b></div>`).join(''))}</div>
        <div class="note" style="margin-top:10px">Every stat starts at 1. Add 8 points, with no stat above 5.</div>`;
      case 3: return html`
        <div class="label">Weakness (pick 1)</div>
        <div class="chips" style="margin:8px 0 16px">${raw(BAR_ELEMENTS.map(e => `<button class="chip weak ${state.weak === e ? 'on' : ''}" data-act="weak" data-e="${e}" ${state.resists.includes(e) ? 'disabled' : ''}>${e}</button>`).join(''))}</div>
        <div class="label">Resists (pick 2)</div>
        <div class="chips" style="margin-top:8px">${raw(BAR_ELEMENTS.map(e => `<button class="chip ${state.resists.includes(e) ? 'on' : ''}" data-act="resist" data-e="${e}" ${state.weak === e ? 'disabled' : ''}>${e}</button>`).join(''))}</div>`;
      case 4: {
        const q = state.search.toLowerCase();
        const list = pickable.filter(s => (q ? s.name.toLowerCase().includes(q) : s.kind === state.kind));
        return html`
          <div class="row" style="justify-content:space-between"><div class="label">Starting skills: any 2 of tier 1 or 2</div><div class="mono">${state.skills.length}/2</div></div>
          <div class="chips" style="margin:8px 0">${raw(state.skills.map(n => `<button class="chip on" data-act="skill" data-n="${esc(n)}">${esc(n)} ✕</button>`).join(''))}</div>
          <input class="field" placeholder="Search skills" value="${state.search}" data-in="search" style="margin-bottom:8px">
          ${q ? '' : raw(`<div class="chips" style="margin-bottom:8px">${KINDS.map(([k, l]) => `<button class="chip ${state.kind === k ? 'on' : ''}" data-act="kind" data-k="${k}">${l}</button>`).join('')}</div>`)}
          <div class="list">${raw(list.map(s => `<button class="btn skill-option ${state.skills.includes(s.name) ? 'on' : ''}" data-act="skill" data-n="${esc(s.name)}">
            <span>${esc(s.name)}<br><small>${esc(describe(s))}</small></span><small class="mono">T${s.tier}${s.mp != null ? ` · ${s.mp} MP` : ''}</small></button>`).join('')) || raw('<div class="note">No skills match.</div>')}</div>`;
      }
    }
  };

  const render = () => {
    mount(html`
      <div class="screen">
        <div class="topbar"><button class="btn icon-btn ghost" data-act="back" aria-label="Back">‹</button><h1>New life · ${steps[state.step]}</h1></div>
        <div class="steps">${raw(steps.map((_, i) => `<span class="${i <= state.step ? 'on' : ''}"></span>`).join(''))}</div>
        <div class="col">${raw(body())}</div>
        <div class="footer-actions">
          <button class="btn primary" data-act="next" ${valid() ? '' : 'disabled'}>${state.step === steps.length - 1 ? 'Create' : 'Next'}</button>
        </div>
      </div>`, {
      back: () => { if (state.step === 0) onBack(); else { state.step--; render(); } },
      next: () => {
        if (!valid()) return;
        if (state.step < steps.length - 1) { state.step++; render(); return; }
        onDone({ name: state.name.trim(), origin: origins[state.originIdx].name, stats: state.stats, weak: state.weak, resists: state.resists, skills: state.skills });
      },
      name: el => { state.name = el.value; refreshNext(); },
      origin: el => { state.originIdx = +el.value; applyTemplate(); render(); },
      originBtn: el => { state.originIdx = +el.dataset.i; applyTemplate(); render(); },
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
      resist: el => {
        const e = el.dataset.e;
        if (state.resists.includes(e)) state.resists = state.resists.filter(x => x !== e);
        else if (state.resists.length < 2) state.resists = [...state.resists, e];
        else state.resists = [state.resists[1], e];
        render();
      },
      kind: el => { state.kind = el.dataset.k; render(); },
      search: el => { state.search = el.value; const pos = el.selectionStart; render(); const f = document.querySelector('[data-in="search"]'); f.focus(); f.setSelectionRange(pos, pos); },
      skill: el => {
        const n = el.dataset.n;
        if (state.skills.includes(n)) state.skills = state.skills.filter(x => x !== n);
        else if (state.skills.length < 2) state.skills = [...state.skills, n];
        else state.skills = [state.skills[1], n];
        render();
      },
    });
    // keep the range thumb following the cap
    const r = document.querySelector('[data-in="origin"]'); if (r) r.value = state.originIdx;
  };
  const refreshNext = () => { const b = document.querySelector('[data-act="next"]'); if (b) b.disabled = !valid(); };
  render();
}

/** One-line summary of a skill for pick lists. */
export function describe(s) {
  if (s.damage) return `${s.element || ''} ${s.damageText || s.damage.text}${s.hits && !s.hits.fixed ? ` · ${s.hits.text} hits` : ''} · ${s.target || ''}`.trim();
  return (s.effect || s.extra || s.target || '').slice(0, 90);
}
