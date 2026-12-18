// New skills waiting for a player's character or demon: unique skills the GM offers with /skill, and list skills
// a demon reached (level-ups, /demonlevel) while its slots were full. Accept (replacing a skill if the slots are
// full) or decline; then the next waiting offer shows, until none are left.
// A demon with Inspiring Leader gets {skill, alt}: its list skill or a random one, and takes at most one of them.

import { mount, html, raw, esc, colorElements, skillName } from './dom.js';
import { allCombatants, slotsFor, actionsFirst } from '../model.js';
import { learnSkill } from '../levelup.js';
import { summarize, fullText } from '../summary.js';

export function showOffer({ account, data, save, onDone }) {
  const offer = (account.skillOffers || [])[0];
  if (!offer) return onDone();
  const c = allCombatants(account).find(x => x.id === offer.id);
  const known = n => c.skills.some(k => k.toLowerCase() === n.toLowerCase());
  // The skills still on offer (never one it already knows or one that is gone)
  const names = c ? [offer.skill, offer.alt].filter(n => n && data.skills.get(n.toLowerCase()) && !known(n)) : [];
  // A stale offer (the demon left, or the skills are gone or already known): drop it and go on
  if (!c || !names.length) { account.skillOffers.shift(); save(); return showOffer({ account, data, save, onDone }); }
  const view = { replacing: null }; // the skill being swapped in, once the slots turned out to be full
  // Done with this offer: the next one gets a fresh screen (each offer reads its own skill and combatant)
  const finish = () => { account.skillOffers.shift(); save(); showOffer({ account, data, save, onDone }); };
  const card = n => {
    const k = data.skills.get(n.toLowerCase());
    return `<button class="btn skill-option" data-act="replace" data-n="${esc(n)}"><span>${skillName(n, data)}${k ? `<br><small>${colorElements(summarize(k, data))}</small>` : ''}</span><small>replace</small></button>`;
  };
  const left = account.skillOffers.length - 1;
  const two = names.length > 1;
  const panel = (n, label) => {
    const s = data.skills.get(n.toLowerCase());
    return `<div class="panel col">
        ${label ? `<div class="label">${esc(label)}</div>` : ''}
        <div><b>${skillName(s)}</b> <span class="dim">for ${esc(c.name)}</span></div>
        <div>${colorElements(summarize(s, data))}</div>
        <div class="note full-text">${colorElements(fullText(s, data))}</div>
      </div>`;
  };
  const render = () => mount(html`
    <div class="screen">
      <div class="topbar"><h1>New skill${left ? ` · ${left} more after this` : ''}</h1></div>
      ${two && !view.replacing ? raw(html`<p class="note">${c.name} takes one of these, not both.</p>`) : ''}
      ${raw(view.replacing ? panel(view.replacing) : names.map((n, i) => panel(n, two ? (n === offer.alt ? 'Random skill (Inspiring Leader)' : 'From its list') : '')).join(''))}
      ${view.replacing ? raw(html`<p>${c.name}'s ${slotsFor(c.level)} slots are full. Pick a skill to replace.</p>
        <div class="list">${raw(actionsFirst(c.skills, data).map(card).join(''))}</div>`) : ''}
      <div class="footer-actions">
        <button class="btn" data-act="decline">Decline${two ? ' both' : ''}</button>
        ${view.replacing ? '' : raw(names.map(n => `<button class="btn primary" data-act="accept" data-n="${esc(n)}">${two ? `Learn ${esc(n)}` : 'Learn it'}</button>`).join(''))}
      </div>
    </div>`, {
    accept: el => {
      const n = el.dataset.n;
      const r = learnSkill(c, n, data);
      if (r.full) { view.replacing = n; render(); } else { save(); finish(); }
    },
    replace: el => { learnSkill(c, view.replacing, data, el.dataset.n); finish(); },
    decline: () => finish(),
  });
  render();
}
