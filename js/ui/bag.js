// Bag: the items the player carries (5 in total at the start, the GM can enlarge it) and their Macca.
// Tapping an item shows its details; using it rolls it and removes it from the bag.

import { mount, html, raw, esc, dialog, toast, colorElements, skillName } from './dom.js';
import { bagLabel, itemCount, cleanBag, allCombatants, maxHp, maxMp, equipWeapon, syncWeapon } from '../model.js';
import { itemEffect, useItem } from '../apply.js';
import { findItem, useEssence } from '../essences.js';
import { unlockFor } from '../commands.js';
import { reachOf } from '../engine/reach.js';
import { bar, watchBars } from './bars.js';

// A shard row covers several elements ("2d6 damage of that element to everyone inside that element's tier 1 shape"):
// this names the one shard's own element and shape.
function itemText(item, data) {
  const t = item.effect || '';
  const m = /^(\w+) Shard$/.exec(item.name || '');
  if (!m || !/that element/.test(t)) return t;
  const el = m[1];
  const shape = reachOf({ name: item.name, kind: 'magic', element: el, tier: 1, allFoes: true, damage: { count: 2 } }, data);
  return t.replace(/damage of that element/, `${el} damage`).replace(/Light or Dark damage/, `${el} damage`).replace(/inside that element's tier 1 shape/, `in a ${shape}`);
}

export function showBag({ account, data, save, onBack }) {
  const view = { open: null, result: null, target: account.character.id, replacing: false };
  let first = true;
  const render = () => {
    const keepScroll = !first; first = false;
    // Repairs counts broken by an old bug (using an item that was already gone left NaN behind)
    if (cleanBag(account)) save();
    syncWeapon(account, data);
    const entries = Object.entries(account.bag.items).filter(([, n]) => n > 0).sort((a, b) => a[0].localeCompare(b[0]));
    const openItem = view.open ? findItem(data, view.open) : null;
    const essence = openItem?.essence || null;
    // An Affinity Essence only works on the player character
    const eff = openItem && !essence && !openItem.weapon ? itemEffect(openItem) : null;
    const equipped = openItem?.weapon && account.character.weapon === openItem.name;
    // Incenses go to demons, balms to the player character (Core Rules: Items)
    const party = essence?.kind === 'affinity' || eff?.stat?.who === 'character' ? [account.character]
      : eff?.stat?.who === 'demon' ? allCombatants(account).filter(p => p.kind === 'demon') : allCombatants(account);
    if (!party.some(p => p.id === view.target)) view.target = party[0]?.id || account.character.id;
    const needsTarget = !!essence || (eff && !eff.shard && !eff.reveal);
    const target = party.find(p => p.id === view.target);
    // How many of the open item are still in the bag: the panel stays open after the last one is used, to show what it did
    const left = () => (account.bag.items[view.open] > 0 ? account.bag.items[view.open] : 0);
    // Takes the used item out of the bag (GM mode: items never run out)
    const usedUp = () => {
      if (!account.gm) { account.bag.items[view.open] = left() - 1; if (account.bag.items[view.open] <= 0) delete account.bag.items[view.open]; }
      // A Psy or Nuclear skill learned from an essence unlocks that element for this account
      if (essence?.kind === 'skill') unlockFor(account, { skills: [essence.target] }, data);
    };
    mount(html`
      <div class="screen bag">
        <div class="topbar"><button class="btn icon-btn ghost" data-act="back" aria-label="Back">‹</button><h1>Bag</h1><span class="mono">${bagLabel(account)}</span></div>
        <label class="panel row macca-row" style="justify-content:space-between;margin-bottom:12px"><span class="label">Macca</span><input data-in="macca" inputmode="numeric" autocomplete="off" maxlength="9" value="${account.macca}" aria-label="Macca"></label>
        <div class="list">${raw(entries.map(([name, n]) => `<button class="skill-row ${view.open === name ? 'on' : ''}" data-act="open" data-n="${esc(name)}"><span>${esc(name)}</span><small>${account.character.weapon === name ? 'equipped · ' : ''}×${itemCount(account, n)}</small></button>`).join('') || '<div class="note">The bag is empty. Items come from the GM.</div>')}</div>
        ${openItem ? raw(html`<div class="panel col skill-panel">
          <div class="row" style="justify-content:space-between"><b class="mono">${openItem.name}</b><span class="note">${openItem.weapon ? 'Weapon' : openItem.lootOnly ? 'Loot only' : `${openItem.price?.toLocaleString()} Macca`}</span></div>
          <div>${raw(colorElements(itemText(openItem, data)))}</div>
          ${needsTarget ? raw(`<div><div class="note">Who gets it</div><div class="chips">${party.map(p => `<button class="chip ${view.target === p.id ? 'on' : ''}" data-act="target" data-id="${p.id}">${esc(p.name)} <span class="dim">${p.hp}/${maxHp(p, data)}</span></button>`).join('')}</div></div>`) : ''}
          ${view.replacing ? raw(`<p>${esc(target.name)}'s slots are full. Pick a skill to replace, or Cancel.</p><div class="list">${target.skills.map(n => `<button class="btn skill-option" data-act="replace" data-n="${esc(n)}"><span>${skillName(n, data)}</span><small>replace</small></button>`).join('')}</div><button class="btn" data-act="cancelReplace">Cancel</button>`) : !left() ? raw('<div class="note">None left in the bag.</div>') : needsTarget && !target ? raw('<div class="note">You have no demon to use it on.</div>') : openItem.weapon ? raw(equipped ? '<div class="note">Equipped. Switch with the ⇄ button next to your basic attack.</div>' : '<button class="btn primary" data-act="equip">Equip</button>') : raw('<button class="btn primary" data-act="use">Use</button>')}
          ${view.result ? raw(`<div class="result">${view.result.map(l => `<div class="applied">✓ ${esc(l)}</div>`).join('')}</div>`) : ''}
        </div>`) : ''}
      </div>`, {
      back: () => onBack(),
      open: el => { view.open = view.open === el.dataset.n ? null : el.dataset.n; view.result = null; view.replacing = false; render(); },
      target: el => { view.target = el.dataset.id; view.replacing = false; render(); },
      equip: () => { equipWeapon(account, data, openItem.name); save(); render(); toast(`${openItem.name} equipped.`); },
      use: async () => {
        const warn = essence?.kind === 'affinity' ? ' Your current affinities are replaced.' : '';
        const ok = await dialog({ title: `Use ${openItem.name}?`, body: `<p>${needsTarget ? `On ${esc(target.name)}. ` : ''}${account.gm ? '' : "It's removed from the bag."}${warn}</p>`, buttons: [{ label: 'Cancel', value: false }, { label: 'Use', value: true, primary: true }] });
        if (!ok) return;
        if (!left()) { render(); return; } // used up meanwhile (a second tap)
        const res = essence ? useEssence(openItem, target, data) : useItem(openItem, needsTarget ? target : null, data);
        if (res.full) { view.replacing = true; view.result = null; render(); return; }
        if (res.blocked) { view.result = res.lines; render(); return; }
        usedUp();
        view.result = res.lines;
        save(); render();
        toast(`${openItem.name} used.`);
      },
      // The player keeps their own Macca up to date (the GM can still change it with /macca)
      macca: el => {
        const digits = el.value.replace(/\D/g, '');
        if (digits !== el.value) el.value = digits;
        account.macca = parseInt(digits || '0', 10);
        save();
      },
      replace: el => {
        if (!left()) { view.replacing = false; render(); return; }
        const res = useEssence(openItem, target, data, el.dataset.n);
        view.replacing = false;
        if (res.blocked || res.full) { view.result = res.lines; render(); return; }
        usedUp(); view.result = res.lines; save(); render();
        toast(`${openItem.name} used.`);
      },
      cancelReplace: () => { view.replacing = false; render(); },
    }, { keepScroll });
    watchBars();
  };
  render();
}
