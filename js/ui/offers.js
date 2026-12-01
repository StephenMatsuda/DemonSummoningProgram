// New skills waiting for a player's character or demon: unique skills the GM offers with /skill, and list skills
// a demon reached (level-ups, /demonlevel) while its slots were full. Accept (replacing a skill if the slots are
// full) or decline; then the next waiting offer shows, until none are left.

import { mount, html, raw, esc, colorElements, skillName } from './dom.js';
import { allCombatants, slotsFor, actionsFirst } from '../model.js';
import { learnSkill } from '../levelup.js';
import { summarize, fullText } from '../summary.js';

export function showOffer({ account, data, save, onDone }) {
  const offer = (account.skillOffers || [])[0];
  if (!offer) return onDone();
  const c = allCombatants(account).find(x => x.id === offer.id);
  const s = data.skills.get(offer.skill.toLowerCase());
  // A stale offer (the demon left, or the skill is gone or already known): drop it and go on
  if (!c || !s || c.skills.some(n => n.toLowerCase() === s.name.toLowerCase())) { account.skillOffers.shift(); save(); return showOffer({ account, data, save, onDone }); }
  const view = { replacing: false };
  // Done with this offer: the next one gets a fresh screen (each offer reads its own skill and combatant)
  const finish = () => { account.skillOffers.shift(); save(); showOffer({ account, data, save, onDone }); };
  const card = n => {
    const k = data.skills.get(n.toLowerCase());
    return `<button class="btn skill-option" data-act="replace" data-n="${esc(n)}"><span>${skillName(n, data)}${k ? `<br><small>${colorElements(summarize(k, data))}</small>` : ''}</span><small>replace</small></button>`;
  };
  const left = account.skillOffers.length - 1;
  const render = () => mount(html`
    <div class="screen">
      <div class="topbar"><h1>New skill${left ? ` · ${left} more after this` : ''}</h1></div>
      <div class="panel col">
        <div><b>${raw(skillName(s))}</b> <span class="dim">for ${c.name}</span></div>
        <div>${raw(colorElements(summarize(s, data)))}</div>
        <div class="note full-text">${raw(colorElements(fullText(s, data)))}</div>
      </div>
      ${view.replacing ? raw(html`<p>${c.name}'s ${slotsFor(c.level)} slots are full. Pick a skill to replace.</p>
        <div class="list">${raw(actionsFirst(c.skills, data).map(card).join(''))}</div>`) : ''}
      <div class="footer-actions">
        <button class="btn" data-act="decline">Decline</button>
        ${view.replacing ? '' : raw('<button class="btn primary" data-act="accept">Learn it</button>')}
      </div>
    </div>`, {
    accept: () => { const r = learnSkill(c, s.name, data); if (r.full) { view.replacing = true; render(); } else { save(); finish(); } },
    replace: el => { learnSkill(c, s.name, data, el.dataset.n); finish(); },
    decline: () => finish(),
  });
  render();
}
