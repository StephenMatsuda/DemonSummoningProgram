// Fusion screen (GM command /fusion): the new demon's skills on one side, the skills it could inherit from the
// two fused demons on the other (unique skills can't be inherited). The player swaps in as many as they like
// (into a free slot, or in place of one of its own) and presses End when it has what they want.

import { mount, html, raw, esc, colorElements, skillName } from './dom.js';
import { slotsFor } from '../model.js';
import { summarize } from '../summary.js';

export function showFusion({ account, data, save, onDone }) {
  const offer = (account.fusionOffers || [])[0];
  if (!offer) return onDone();
  const d = account.demons.find(x => x && x.id === offer.id);
  if (!d) { account.fusionOffers.shift(); save(); return showFusion({ account, data, save, onDone }); }
  const view = { picked: null };
  // What can still be swapped in: the offer's skills the demon doesn't have now (swapped-out own skills come back here)
  const pool = () => [...new Set([...offer.skills, ...(offer.swappedOut || [])])].filter(n => !d.skills.includes(n));
  const line = (n, act, label) => {
    const s = data.skills.get(n.toLowerCase());
    return `<button class="btn skill-option ${view.picked === n ? 'on' : ''}" data-act="${act}" data-n="${esc(n)}"><span>${skillName(n, data)}${s ? `<br><small>${colorElements(summarize(s, data))}</small>` : ''}</span><small>${label}</small></button>`;
  };
  const swapIn = (n, out) => {
    if (out) { d.skills[d.skills.indexOf(out)] = n; offer.swappedOut = [...new Set([...(offer.swappedOut || []), out])]; }
    else d.skills.push(n);
    view.picked = null; save(); render();
  };
  const render = () => {
    const free = slotsFor(d.level) - d.skills.length;
    mount(html`
      <div class="screen">
        <div class="topbar"><h1>Fusion · ${d.name}</h1></div>
        <p class="note">${d.name} (level ${d.level}) can take on skills from the two demons it was fused from. Tap one on the right side${free > 0 ? ' to add it to a free slot' : ', then tap one of its own skills to replace'}. Swap as many as you like, then press End.</p>
        <div class="label">${d.name}'s skills (${d.skills.length}/${slotsFor(d.level)})</div>
        <div class="list">${raw(d.skills.map(n => line(n, 'own', view.picked ? 'replace' : '')).join(''))}</div>
        <div class="label" style="margin-top:12px">Can inherit</div>
        <div class="list">${raw(pool().map(n => line(n, 'take', view.picked === n ? 'picked' : 'take')).join('') || '<div class="note">Nothing left to inherit.</div>')}</div>
        <div class="footer-actions"><button class="btn primary" data-act="end">End</button></div>
      </div>`, {
      take: el => { const n = el.dataset.n; if (slotsFor(d.level) - d.skills.length > 0) swapIn(n, null); else { view.picked = view.picked === n ? null : n; render(); } },
      own: el => { if (view.picked) swapIn(view.picked, el.dataset.n); },
      end: () => { account.fusionOffers.shift(); save(); showFusion({ account, data, save, onDone }); },
    }, { keepScroll: true });
  };
  render();
}
