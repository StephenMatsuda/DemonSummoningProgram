// Unique skills the GM offers with /skill: accept (replacing a skill if the slots are full) or decline.

import { mount, html, raw, esc, colorElements, skillName } from './dom.js';
import { allCombatants, slotsFor } from '../model.js';
import { learnSkill } from '../levelup.js';
import { summarize, fullText } from '../summary.js';

export function showOffer({ account, data, save, onDone }) {
  const offer = (account.skillOffers || [])[0];
  if (!offer) return onDone();
  const c = allCombatants(account).find(x => x.id === offer.id);
  const s = data.skills.get(offer.skill.toLowerCase());
  const view = { replacing: false };
  const finish = () => { account.skillOffers.shift(); save(); if (account.skillOffers.length) render(); else onDone(); };
  const render = () => mount(html`
    <div class="screen">
      <div class="topbar"><h1>New skill</h1></div>
      <div class="panel col">
        <div><b>${raw(skillName(s))}</b> <span class="dim">for ${c ? c.name : 'someone who left'}</span></div>
        <div>${raw(colorElements(summarize(s, data)))}</div>
        <div class="note full-text">${raw(colorElements(fullText(s, data)))}</div>
      </div>
      ${view.replacing ? raw(html`<p>${c.name}'s ${slotsFor(c.level)} slots are full. Pick a skill to replace.</p>
        <div class="list">${raw(c.skills.map(n => `<button class="btn skill-option" data-act="replace" data-n="${esc(n)}"><span>${skillName(n, data)}</span><small>replace</small></button>`).join(''))}</div>`) : ''}
      <div class="footer-actions">
        <button class="btn" data-act="decline">Decline</button>
        ${view.replacing || !c ? '' : raw('<button class="btn primary" data-act="accept">Learn it</button>')}
      </div>
    </div>`, {
    accept: () => { const r = learnSkill(c, s.name, data); if (r.full) { view.replacing = true; render(); } else finish(); },
    replace: el => { learnSkill(c, s.name, data, el.dataset.n); finish(); },
    decline: () => finish(),
  });
  render();
}
