// Bag: the items the player carries (5 in total at the start, the GM can enlarge it) and their Macca.
// Tapping an item shows its details; using it rolls it and removes it from the bag.

import { mount, html, raw, esc, dialog, toast } from './dom.js';
import { bagCount, allCombatants, maxHp, maxMp } from '../model.js';
import { itemEffect, useItem } from '../apply.js';

export function showBag({ account, data, save, onBack }) {
  const view = { open: null, result: null, target: account.character.id };
  let first = true;
  const render = () => {
    const keepScroll = !first; first = false;
    const entries = Object.entries(account.bag.items).filter(([, n]) => n > 0).sort((a, b) => a[0].localeCompare(b[0]));
    const party = allCombatants(account);
    const openItem = view.open ? data.items.get(view.open.toLowerCase()) : null;
    const eff = openItem ? itemEffect(openItem) : null;
    const needsTarget = eff && !eff.shard;
    mount(html`
      <div class="screen">
        <div class="topbar"><button class="btn icon-btn ghost" data-act="back" aria-label="Back">‹</button><h1>Bag</h1><span class="mono">${bagCount(account)}/${account.bag.capacity}</span></div>
        <div class="panel row" style="justify-content:space-between;margin-bottom:12px"><span class="label">Macca</span><b class="mono" style="color:var(--gold)">${account.macca.toLocaleString()}</b></div>
        <div class="list">${raw(entries.map(([name, n]) => `<button class="skill-row ${view.open === name ? 'on' : ''}" data-act="open" data-n="${esc(name)}"><span>${esc(name)}</span><small>×${n}</small></button>`).join('') || '<div class="note">The bag is empty. Items come from the GM.</div>')}</div>
        ${openItem ? raw(html`<div class="panel col skill-panel">
          <div class="row" style="justify-content:space-between"><b class="mono">${openItem.name}</b><span class="note">${openItem.lootOnly ? 'Loot only' : `${openItem.price?.toLocaleString()} Macca`}</span></div>
          <div>${openItem.effect}</div>
          ${needsTarget ? raw(`<div><div class="note">Who gets it</div><div class="chips">${party.map(p => `<button class="chip ${view.target === p.id ? 'on' : ''}" data-act="target" data-id="${p.id}">${esc(p.name)} <span class="dim">${p.hp}/${maxHp(p, data)}</span></button>`).join('')}</div></div>`) : ''}
          <button class="btn primary" data-act="use">Use</button>
          ${view.result ? raw(`<div class="result">${view.result.map(l => `<div class="applied">✓ ${esc(l)}</div>`).join('')}</div>`) : ''}
        </div>`) : ''}
      </div>`, {
      back: () => onBack(),
      open: el => { view.open = view.open === el.dataset.n ? null : el.dataset.n; view.result = null; render(); },
      target: el => { view.target = el.dataset.id; render(); },
      use: async () => {
        const target = party.find(p => p.id === view.target);
        const ok = await dialog({ title: `Use ${openItem.name}?`, body: `<p>${needsTarget ? `On ${esc(target.name)}. ` : ''}It's removed from the bag.</p>`, buttons: [{ label: 'Cancel', value: false }, { label: 'Use', value: true, primary: true }] });
        if (!ok) return;
        const res = useItem(openItem, needsTarget ? target : null, data);
        if (res.blocked) { view.result = res.lines; render(); return; }
        account.bag.items[view.open] -= 1;
        if (account.bag.items[view.open] <= 0) delete account.bag.items[view.open];
        view.result = res.lines;
        save(); render();
        toast(`${openItem.name} used.`);
      },
    }, { keepScroll });
  };
  render();
}
