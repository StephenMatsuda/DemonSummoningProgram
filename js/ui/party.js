// Party screen (from the user's sketch): the player's name, the character's card with the bag and Macca
// to its right, then 6 demon slots (2 open at the start). The ACTIVE emblem marks who is on the field;
// the others carry a small box that puts them on the field.

import { mount, html, raw, esc, demonPic, characterPic } from './dom.js';
import { maxHp, maxMp, bagCount } from '../model.js';

export function showParty({ account, data, onOpen, onBag, onField, onLogout, onLevelUp, onOffer }) {
  const c = account.character;
  const card = (x, isChar) => {
    const hpMax = maxHp(x, data), mpMax = maxMp(x, data);
    const onField = account.field === x.id || (isChar && account.field === 'character');
    const state = x.down ? (isChar ? 'dying' : 'down') : '';
    // On the field: the ACTIVE emblem. Otherwise the small box, which puts this member on the field.
    const marker = onField
      ? `<button class="field-active" aria-label="On the field"><span class="glow-text">ACTIVE</span></button>`
      : `<button class="field-box" data-act="field" data-id="${isChar ? 'character' : x.id}" aria-label="Put on the field"></button>`;
    return `<div class="card ${state} ${onField ? 'active' : ''}" data-act="open" data-id="${x.id}" role="button" tabindex="0" aria-label="${esc(x.name)}, level ${x.level}">
      ${isChar ? characterPic(x) : demonPic(x.demon || x.name)}
      <div class="info">
        <div class="name">${esc(x.name)}</div>
        <div class="lvl">Lv ${x.level}</div>
        <div class="bars">
          <div class="bar" title="HP ${x.hp}/${hpMax}"><i style="width:${pct(x.hp, hpMax)}%"></i></div>
          <div class="bar mp" title="MP ${x.mp}/${mpMax}"><i style="width:${pct(x.mp, mpMax)}%"></i></div>
        </div>
        <div class="lvl">HP ${x.hp}/${hpMax}<br>MP ${x.mp}/${mpMax}</div>
      </div>
      ${marker}
    </div>`;
  };

  const slots = account.demons.map((d, i) => {
    if (i >= account.slotsOpen) return `<div class="slot-locked" aria-label="Locked slot">✕</div>`;
    if (!d) return `<div class="slot-empty">Empty slot</div>`;
    return card(d, false);
  }).join('');

  mount(html`
    <div class="screen">
      <div class="topbar"><h1>DSP</h1><button class="btn ghost" data-act="logout">Log out</button></div>
      <div class="player-name">${account.name}</div>
      ${account.pendingLevels > 0 ? raw(`<button class="btn levelup-banner" data-act="levelup">LEVEL UP${account.pendingLevels > 1 ? ` ×${account.pendingLevels}` : ''} · tap to continue</button>`) : ''}
      ${(account.skillOffers || []).length ? raw(`<button class="btn levelup-banner" data-act="offer">NEW SKILL OFFERED · tap to see</button>`) : ''}
      <div class="party-top">
        ${raw(card(c, true))}
        <div class="card bag-card" data-act="bag" role="button" tabindex="0" aria-label="Bag">
          <div class="label">Bag</div>
          <div class="bag-count">${bagCount(account)}/${account.bag.capacity}</div>
          <div class="macca">${account.macca.toLocaleString()} Macca</div>
        </div>
      </div>
      <div class="label" style="margin-bottom:8px">Demons</div>
      <div class="slots">${raw(slots)}</div>
    </div>`, {
    open: el => onOpen(el.dataset.id),
    field: (el, e) => { e.stopPropagation(); onField(el.dataset.id); },
    bag: () => onBag(),
    logout: () => onLogout(),
    levelup: () => onLevelUp(),
    offer: () => onOffer(),
  });
}

const pct = (v, max) => Math.max(0, Math.min(100, Math.round((v / Math.max(1, max)) * 100)));
