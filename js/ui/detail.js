// Detail screen: the same for the character and each demon.
// Top to bottom: back + rest, name and level, HP/MP, picture + stats, element bar, innate, skills (a plain list),
// then the condition grid (each box has an "i" for what it does). Tapping a skill or a stat opens its panel as a sheet over the screen.

import { reachOf } from '../engine/reach.js';
import { mount, html, raw, esc, demonPic, characterPic, dialog, toast, colorElements, elIconInline, skillName } from './dom.js';
import { maxHp, maxMp, slotsFor, affinities, innateOf, passivesOf, skillObjects, allCombatants } from '../model.js';
import { STATS, BAR_ELEMENTS, AILMENTS, HIDDEN_AILMENT_ELEMENT, HIDDEN_AILMENTS, ELEMENTAL_AILMENTS } from '../rules/constants.js';
import { changeHp, changeMp, rest, ONGOING_LABEL } from '../apply.js';
import { renderSkillPanel } from './skillpanel.js';
import { bar, emptyBar, watchBars } from './bars.js';
import { checkBonuses, rollCheck, CHECK_TARGETS } from '../engine/oocheck.js';
import { innateEffects } from '../engine/effects.js';

const AFF_SHORT = { Weak: 'Wk', Neutral: '–', Resist: 'Res', Null: 'Nul', Repel: 'Rpl', Drain: 'Drn' };
const ONGOING_KEYS = ['charge', 'concentrate', 'taunt', 'tetrakarn', 'makarakarn', 'criticalEye', 'hygeianCup'];
const WALL_CYCLE = [null, 'Fire', 'Ice', 'Elec', 'Force', 'Light', 'Dark'];

export function showDetail({ account, data, id, save, onBack, rulesText }) {
  const c = allCombatants(account).find(x => x.id === id);
  if (!c) return onBack();
  const isChar = c.kind === 'character';
  const view = { mode: 'grid', skill: null, stat: null, check: { on: {}, tn: 15 }, panel: {} };
  const hidden = Object.entries(account.unlocked || {}).filter(([, v]) => v).map(([k]) => k);

  let firstRender = true;
  const lastSheet = { key: null, y: 0 };
  const render = () => {
    const keepScroll = !firstRender; firstRender = false;
    const hpMax = maxHp(c, data), mpMax = maxMp(c, data);
    const aff = affinities(c, data);
    const innate = innateOf(c, data);
    const endTurn = innateEffects(innate).flags.endTurnNoDamage;
    // Actions first, passives after; each group keeps the order the skills were learned in
    const skills = [...skillObjects(c, data)].sort((a, b) => (a.kind === 'passive') - (b.kind === 'passive'));
    const slots = slotsFor(c.level);
    // 9 elements, then a slot each for Psy and Nuclear: empty until that element is unlocked for this account.
    const barEls = BAR_ELEMENTS;
    const hiddenSlots = ['Psy', 'Nuclear'].map(h => hidden.includes(h) ? h : null);

    mount(html`
      <div class="screen detail">
        <div class="topbar">
          <button class="btn icon-btn ghost" data-act="back" aria-label="Back">‹</button>
          <h1>${c.name} <span class="dim">Lv ${c.level}</span></h1>
          <button class="btn" data-act="rest">Rest</button>
        </div>
        ${c.down ? raw(`<div class="down-banner">${isChar ? 'DYING: an ally must revive you before the end of the next enemy round.' : 'KNOCKED OUT: switch in someone else. A rest or a revive brings it back.'}</div>`) : ''}

        <div class="panel hpmp">
          ${raw(meter('HP', c.hp, hpMax, 'hp'))}
          ${raw(meter('MP', c.mp, mpMax, 'mp'))}
        </div>

        <div class="pic-stats-art">
          <span class="piece" style="${at(PIECES.frame)}"><span class="bar-win" aria-hidden="true" style="-webkit-mask-image:url(images/detail/frame-mask.webp);mask-image:url(images/detail/frame-mask.webp)"></span></span>
          <div class="piece frame-pic" style="${at(PIECES.frame)}" ${isChar ? raw('data-act="pic" role="button" aria-label="Change picture"') : ''}>${raw(isChar ? characterPic(c, 'pic big') : demonPic(c.demon, 'pic big'))}${isChar ? raw('<span class="pic-hint">Tap to change</span>') : ''}</div>
          <img class="piece" src="images/detail/frame.webp" alt="" style="${at(PIECES.frame)}">
          ${raw(STATS.map(s => `<span class="piece stat-piece ${view.mode === 'stat' && view.stat === s ? 'on' : ''}" style="${at(PIECES[s])}"><span class="bar-win" aria-hidden="true" style="-webkit-mask-image:url(images/detail/stat-${s.toLowerCase()}-mask.webp);mask-image:url(images/detail/stat-${s.toLowerCase()}-mask.webp)"></span><img src="images/detail/stat-${s.toLowerCase()}.webp" alt=""></span>`).join(''))}
          ${raw(STATS.map(s => `<button class="stat-art ${view.mode === 'stat' && view.stat === s ? 'on' : ''}" data-act="stat" data-s="${s}" style="left:${STAT_TEXT[s][0]}%" aria-label="${s} ${c.stats[s]}"><span class="glow-text s-label">${s.toUpperCase()}</span><b class="glow-text s-value" style="left:${STAT_TEXT[s][1]}%">${c.stats[s]}</b></button>`).join(''))}
        </div>

        <div class="el-bar">${raw([...barEls, ...hiddenSlots].map(e => e ? `<button class="el-box ${aff[e].toLowerCase()} ${view.mode === 'el' && view.el === e ? 'on' : ''}" data-act="el" data-e="${e}" aria-label="${e}: ${aff[e]}. Tap for what it means">
          <span class="el-name">${elIcon(e)}</span><span class="el-aff">${AFF_SHORT[aff[e]]}</span></button>` : '<div class="el-box reserve" aria-hidden="true"></div>').join(''))}</div>

        <div class="panel innate">
          <div class="label">Innate skill</div>
          <div><b>${innate ? innate.name : '–'}</b>${innate?.effect ? raw(`: ${colorElements(innate.effect)}`) : ''}</div>
          ${endTurn ? raw(`<button class="btn" data-act="endTurn" style="margin-top:8px">End of turn, no damage: +${endTurn.stages} ${endTurn.kind === 'Accuracy' ? 'Acc/Eva' : endTurn.kind} stage</button>`) : ''}
        </div>

        <div class="label" style="margin:14px 0 6px">Skills ${skills.length}/${slots}</div>
        <div class="skill-list bar-list">
          ${raw(bar(0, `<span class="bar-name">${elIconInline(c.attackType)}Attack</span><small class="bar-tag">${colorElements(`${c.attackType || ''}${c.gunAttack ? ' (gun)' : ''} · ${c.gunAttack ? 'Ranged' : 'Melee'} · ${c.gunAttack ? '1d4' : '1d6'} + St`)}</small>`,
            'data-act="skill" data-n="Attack"', view.mode === 'skill' && view.skill === 'Attack' ? 'on' : ''))}
          ${raw(skills.map((s, i) => bar(i + 1, `<span class="bar-name">${skillName(s)}</span><small class="bar-tag">${colorElements(tag(s, data, c))}</small>`,
            `data-act="skill" data-n="${esc(s.name)}"`, view.mode === 'skill' && view.skill === s.name ? 'on' : '')).join(''))}
          ${raw(Array.from({ length: Math.max(0, slots - skills.length) }, (_, i) => emptyBar(skills.length + 1 + i, '<span class="bar-name">Empty slot</span>')).join(''))}
        </div>

        ${raw(grid())}
        ${view.mode !== 'grid' ? raw(`<div class="sheet-back" data-act="closeSheet" aria-hidden="true"></div>
          <div class="sheet" role="dialog" aria-modal="true" aria-label="${view.mode === 'skill' ? esc(view.skill) : view.mode === 'el' ? `${view.el} affinity` : view.mode === 'cond' ? 'Condition' : `${view.stat} check`}">
            <div class="sheet-grip" data-act="closeSheet" aria-hidden="true"></div>
            <div id="lower">${view.mode === 'stat' ? statPanel() : view.mode === 'el' ? elPanel(aff) : view.mode === 'cond' ? condPanel() : ''}</div>
          </div>`) : ''}
      </div>`, actions, { keepScroll });
    // The skill or check panel is a layer over the screen: the page behind keeps its place and doesn't scroll
    document.body.classList.toggle('sheet-open', view.mode !== 'grid');
    watchBars();
    if (view.mode === 'skill') {
      renderSkillPanel(document.getElementById('lower'), {
        c, account, data, skillName: view.skill, state: view.panel, rulesText,
        onChange: () => { save(); render(); },
        onClose: () => { view.mode = 'grid'; render(); },
      });
    }
    // Re-rendering rebuilds the sheet: put it back where the player had scrolled it (after its content is in)
    const sheetKey = view.mode === 'grid' ? null : `${view.mode}:${view.mode === 'el' ? view.el : view.mode === 'cond' ? view.cond : view.skill || view.stat}`;
    const sheet = document.querySelector('.sheet');
    if (sheetKey !== lastSheet.key) lastSheet.y = 0;
    lastSheet.key = sheetKey;
    if (sheet) { sheet.scrollTop = lastSheet.y; sheet.onscroll = () => { lastSheet.y = sheet.scrollTop; }; }
  };

  const meter = (label, v, max, cls) => `
    <div class="meter ${cls}">
      <span class="label">${label}</span>
      <div class="bar ${cls === 'mp' ? 'mp' : ''}"><i style="width:${Math.round(100 * Math.max(0, v) / Math.max(1, max))}%"></i></div>
      <button class="btn mini" data-act="dec" data-k="${cls}" aria-label="${label} −1">−</button>
      <button class="num" data-act="set" data-k="${cls}">${v}/${max}</button>
      <button class="btn mini" data-act="inc" data-k="${cls}" aria-label="${label} +1">+</button>
    </div>`;

  const grid = () => {
    // Every condition as {html, active}; what you're under right now lights up and moves to the top
    const items = [];
    const cond = k => data.conditions?.get(k.toLowerCase()) || '';
    const skillText = n => data.skills.get(n.toLowerCase())?.effect || '';
    for (const k of ['Attack', 'Defense', 'Accuracy']) {
      const v = c.buffs[k] || 0;
      items.push({ key: `buff:${k}`, active: v !== 0, name: k === 'Accuracy' ? 'Accuracy and Evasion' : k, info: cond(k), html: `<div class="cond buff ${v > 0 ? 'up lit' : v < 0 ? 'down lit' : ''}">
        <span class="cname">${k === 'Accuracy' ? 'Acc/Eva' : k}</span><b>${v > 0 ? '+' : ''}${v}</b>
        <span class="steppers"><button data-act="buff" data-k="${k}" data-d="-1" aria-label="${k} down">−</button><button data-act="buff" data-k="${k}" data-d="1" aria-label="${k} up">+</button></span></div>` });
    }
    const ailmentList = [...AILMENTS, ...Object.keys(HIDDEN_AILMENT_ELEMENT).filter(a => hidden.includes(HIDDEN_AILMENT_ELEMENT[a]))];
    for (const a of ailmentList) { const on = c.ailments.includes(a); items.push({ key: `ail:${a}`, active: on, name: a, info: cond(a), ailment: true, html: `<button class="cond ${on ? 'on ail lit' : ''}" data-act="ail" data-a="${a}">${a}</button>` }); }
    for (const k of ONGOING_KEYS) items.push({ key: `ongo:${k}`, active: !!c.ongoing[k], name: ONGOING_LABEL[k], info: skillText(ONGOING_LABEL[k]), html: `<button class="cond ${c.ongoing[k] ? 'on lit' : ''}" data-act="ongo" data-k="${k}">${ONGOING_LABEL[k]}</button>` });
    items.push({ key: 'wall', active: !!c.ongoing.wall, name: c.ongoing.wall ? `${c.ongoing.wall} Wall` : 'Wall', info: `${skillText('Fire Wall')} Tap the box to pick the element.`, html: `<button class="cond ${c.ongoing.wall ? 'on lit' : ''}" data-act="wall" data-k="wall">${c.ongoing.wall ? `${c.ongoing.wall} Wall` : 'Wall'}</button>` });
    items.push({ key: 'broken', active: !!c.ongoing.broken, name: c.ongoing.broken ? `${c.ongoing.broken} Break` : 'Break', info: `${skillText('Fire Break')} Tap the box to pick the element.`, html: `<button class="cond ${c.ongoing.broken ? 'on ail lit' : ''}" data-act="wall" data-k="broken">${c.ongoing.broken ? `${c.ongoing.broken} Break` : 'Break'}</button>` });
    // Marked for Ruin (Wizard): the element an implant marked, set by the skill panel; tap to change or clear it
    const innate = innateOf(c, data);
    if (innateEffects(innate).flags.markOnImplant) items.push({ key: 'mark', active: !!c.ongoing.marked, name: c.ongoing.marked ? `Marked: ${c.ongoing.marked}` : 'Mark', info: innate.effect, html: `<button class="cond ${c.ongoing.marked ? 'on lit' : ''}" data-act="mark">${c.ongoing.marked ? `Marked: ${c.ongoing.marked}` : 'Mark'}</button>` });
    const active = items.filter(i => i.active), rest = items.filter(i => !i.active);
    const ordered = [...active, ...rest];
    // Each box has its own "i" in the corner: it opens what that condition does in the sheet (condPanel)
    condItems = new Map(ordered.map((i, n) => [i.key || i.name, i]));
    const cell = i => `<div class="cond-cell">${i.html}${i.info ? `<button class="cond-info-btn" data-act="condInfo" data-k="${esc(i.key || i.name)}" aria-label="What ${esc(i.name)} does">i</button>` : ''}</div>`;
    return `<div class="label" style="margin:14px 0 6px">Conditions${active.length ? ` <span class="dim">· ${active.length} active</span>` : ''}</div>
      <div class="cond-grid">${ordered.map(cell).join('')}</div>`;
  };

  // The "i" on a condition box: its description from the rules, plus the shake-off rule for ailments that allow it
  let condItems = new Map();
  const condPanel = () => {
    const i = condItems.get(view.cond);
    if (!i) return '<div class="panel">That condition is gone.</div>';
    const shake = i.ailment && !HIDDEN_AILMENTS.includes(i.name) ? data.conditions?.get('shake off') : '';
    return `<div class="panel col skill-panel">
      <div class="row" style="justify-content:space-between"><b class="mono">${esc(i.name)}${i.active ? ' <span class="dim">· active</span>' : ''}</b><button class="btn mini" data-act="closeSheet" aria-label="Close">✕</button></div>
      <div class="cond-desc">${colorElements(i.info)}</div>
      ${shake ? `<div class="note">${colorElements(shake)}</div>` : ''}
    </div>`;
  };

  const statPanel = () => {
    const s = view.stat;
    const bonuses = checkBonuses(c, data, s);
    const total = c.stats[s] + bonuses.filter(b => b.auto || view.check.on[b.key]).reduce((a, b) => a + b.value, 0);
    const r = view.check.result;
    return `<div class="panel col skill-panel">
      <div class="row" style="justify-content:space-between"><b class="mono">${s} check</b><button class="btn mini" data-act="closeStat">✕</button></div>
      <div class="note">${STAT_COVERS[s]}</div>
      <div class="mono">Roll d20 + ${total}</div>
      <div class="list">${bonuses.map(b => b.auto
        ? `<div class="note">+${b.value} ${esc(b.label)}</div>`
        : `<label class="switch"><input type="checkbox" data-in="checkOn" data-k="${esc(b.key)}" ${view.check.on[b.key] ? 'checked' : ''}> +${b.value} ${esc(b.label)}</label>`).join('') || '<div class="note">No skills add to this check.</div>'}</div>
      <div class="label">Target number</div>
      <div class="chips">${CHECK_TARGETS.map(([n, l]) => `<button class="chip ${view.check.tn === n ? 'on' : ''}" data-act="tn" data-n="${n}">${n} ${l}</button>`).join('')}</div>
      <button class="btn primary" data-act="rollCheck">Roll</button>
      ${r ? `<div class="result ${r.total >= view.check.tn ? 'good' : 'bad'}"><div class="big">${r.total}</div>
        <div class="mono">d20 ${r.natural}${r.parts.map(p => ` ${p.value >= 0 ? '+' : '−'} ${Math.abs(p.value)} ${esc(p.label.split(' (')[0])}`).join('')}</div>
        <div>${r.total >= view.check.tn ? 'Success' : 'Failure'} against ${view.check.tn}</div></div>` : ''}
    </div>`;
  };

  // Tapping an element box: what this affinity does when that element hits, from the rules' Affinity table
  const elPanel = aff => {
    const e = view.el, a = aff[e] || 'Neutral';
    const info = data.affinityInfo || new Map();
    const row = info.get(a);
    const E = e.toUpperCase();
    const notes = [];
    if (['Slash', 'Thrust', 'Bludgeon'].includes(e) && info.physical) notes.push(info.physical);
    if (['Light', 'Dark'].includes(e) && info.lightDark) notes.push(info.lightDark);
    const ailment = Object.entries(ELEMENTAL_AILMENTS).find(([, el]) => el === e)?.[0];
    if (ailment) notes.push(`${E} spells can inflict ${ailment}. "More" under Conditions says what it does.`);
    if (['Resist', 'Null', 'Drain'].includes(a) && info.pierce) notes.push(info.pierce);
    return `<div class="panel col skill-panel">
      <div class="row" style="justify-content:space-between"><b class="mono">${elIcon(e)} ${colorElements(E)} · ${a}</b><button class="btn mini" data-act="closeSheet" aria-label="Close">✕</button></div>
      ${row ? `<div>When ${/^[AEIOU]/.test(E) ? 'an' : 'a'} ${colorElements(E)} hit lands on ${esc(c.name)}:</div>
      <div class="aff-now"><div><span class="label">Damage</span> ${esc(row.damage)}</div><div><span class="label">Attacker's Press Turn</span> ${esc(row.pressTurn)}</div></div>` : ''}
      ${notes.map(n => `<div class="note">${colorElements(n)}</div>`).join('')}
      <div class="label" style="margin-top:6px">Every affinity</div>
      <div class="aff-table">${[...info.entries()].map(([k, v]) => `<div class="aff-row ${k === a ? 'on' : ''}"><b>${k}</b><span>${esc(v.damage)}</span><span class="dim">${esc(v.pressTurn)}</span></div>`).join('')}</div>
    </div>`;
  };

  const askNumber = async (label, current, max) => {
    const v = await dialog({ title: `Set ${label}`, body: `<input id="num-in" class="field" type="number" inputmode="numeric" min="0" max="${max}" value="${current}">`, buttons: [{ label: 'Cancel', value: null }, { label: 'Set', value: 'ok', primary: true }] });
    if (v !== 'ok') return null;
    const n = parseInt(dialog.values['num-in'] ?? '', 10);
    return Number.isFinite(n) ? n : null;
  };

  const actions = {
    back: () => { document.body.classList.remove('sheet-open'); onBack(); },
    closeSheet: () => { view.mode = 'grid'; render(); },
    condInfo: el => { view.mode = 'cond'; view.cond = el.dataset.k; render(); },
    rest: async () => {
      const ok = await dialog({ title: `Rest ${c.name}?`, body: '<p>Full HP and MP, ailments cleared, and a knocked-out demon is revived. Only this one character.</p>', buttons: [{ label: 'Cancel', value: false }, { label: 'Rest', value: true, primary: true }] });
      if (ok) { rest(c, data); save(); render(); toast(`${c.name} rested.`); }
    },
    dec: el => { el.dataset.k === 'hp' ? changeHp(c, -1, data) : changeMp(c, -1, data); save(); render(); },
    inc: el => { if (el.dataset.k === 'hp') { if (c.down && c.hp === 0) return toast('Down: only a revive or a rest brings it back.'); changeHp(c, 1, data); } else changeMp(c, 1, data); save(); render(); },
    set: async el => {
      const k = el.dataset.k, max = k === 'hp' ? maxHp(c, data) : maxMp(c, data);
      const n = await askNumber(k.toUpperCase(), c[k], max);
      if (n == null) return;
      if (k === 'hp') { if (c.down && n > 0) c.down = false; c.hp = Math.max(0, Math.min(max, n)); if (c.hp === 0) c.down = true; }
      else c.mp = Math.max(0, Math.min(max, n));
      save(); render();
    },
    pic: () => pickImage(c, () => { save(); render(); }),
    stat: el => { view.mode = view.mode === 'stat' && view.stat === el.dataset.s ? 'grid' : 'stat'; view.stat = el.dataset.s; view.check.result = null; render(); },
    closeStat: () => { view.mode = 'grid'; render(); },
    el: el => { const e = el.dataset.e; view.mode = view.mode === 'el' && view.el === e ? 'grid' : 'el'; view.el = e; render(); },
    checkOn: el => { view.check.on[el.dataset.k] = el.checked; render(); },
    tn: el => { view.check.tn = +el.dataset.n; render(); },
    rollCheck: () => {
      view.check.result = rollCheck(c, data, view.stat, view.check.on);
      if (view.check.result.usedCriticalEye) { delete c.ongoing.criticalEye; save(); }
      render();
    },
    skill: el => {
      const n = el.dataset.n;
      if (view.mode === 'skill' && view.skill === n) { view.mode = 'grid'; } else { view.mode = 'skill'; view.skill = n; view.panel = {}; }
      render();
    },
    buff: el => { const k = el.dataset.k; c.buffs[k] = Math.max(-2, Math.min(2, (c.buffs[k] || 0) + +el.dataset.d)); save(); render(); },
    // Expert Pizza Carrier and similar: a stage at the end of a turn without damage. A debuff cancels stage for stage.
    endTurn: () => {
      const e = innateEffects(innateOf(c, data)).flags.endTurnNoDamage;
      if (!e) return;
      const before = c.buffs[e.kind] || 0;
      const label = e.kind === 'Accuracy' ? 'Acc/Eva' : e.kind;
      if (before >= 2) return toast(`${label} is already at +2.`);
      c.buffs[e.kind] = Math.min(2, before + e.stages);
      save(); render();
      toast(`${label} ${before > 0 ? '+' : ''}${before} → ${c.buffs[e.kind] > 0 ? '+' : ''}${c.buffs[e.kind]}. It lasts 3 rounds.`);
    },
    ail: el => { const a = el.dataset.a; c.ailments = c.ailments.includes(a) ? c.ailments.filter(x => x !== a) : [...c.ailments, a]; save(); render(); },
    ongo: el => { const k = el.dataset.k; if (c.ongoing[k]) delete c.ongoing[k]; else c.ongoing[k] = true; save(); render(); },
    mark: () => {
      const cycle = [null, ...BAR_ELEMENTS]; const i = cycle.indexOf(c.ongoing.marked || null);
      const next = cycle[(i + 1) % cycle.length];
      if (next) c.ongoing.marked = next; else delete c.ongoing.marked;
      save(); render();
    },
    wall: el => {
      const k = el.dataset.k; const i = WALL_CYCLE.indexOf(c.ongoing[k] || null);
      const next = WALL_CYCLE[(i + 1) % WALL_CYCLE.length];
      if (next) c.ongoing[k] = next; else delete c.ongoing[k];
      save(); render();
    },
  };
  render();
}

const STAT_COVERS = {
  St: 'Physical acts: forcing a door, lifting, climbing, holding someone down.',
  Vi: 'Passive endurance: poison gas, cold, heat, hunger, staying awake.',
  Ma: 'Knowledge and negotiation: recalling lore, reading a ritual, talking a demon round.',
  Ag: 'Physical acts that need dexterity: sneaking, balancing, catching, picking a lock, throwing.',
  Lu: 'Seeing and finding things: spotting an ambush, searching a room, finding the way.',
};

function tag(s, data, c = null) {
  const bits = [];
  if (s.kind === 'passive') bits.push('Passive');
  else if (s.element) bits.push(s.element);
  else bits.push(cap(s.kind || ''));
  if (s.kind !== 'passive') { const r = reachOf(s, data, c); if (r && r !== 'Anyone on the field') bits.push(r); }
  if (s.mp != null) bits.push(`${s.mp} MP`);
  return bits.join(' · ');
}
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

// The picture frame and the five stat boxes, placed as on the user's design sheet (sheet pixels, the block is
// 1675 × 662): [left, top, right, bottom] of each piece. Each piece is a beige rim picture over a window
// (bars.js) that shows the background through its green inside.
const PIECES = {
  w: 1675, h: 662,
  frame: [0, 0, 673, 657],
  St: [665, 157, 903, 661], Vi: [865, 145, 1099, 661], Ma: [1042, 137, 1304, 639], Ag: [1097, 139, 1496, 645], Lu: [1381, 145, 1674, 645],
};
const at = ([x0, y0, x1, y1]) => `left:${(x0 / PIECES.w * 100).toFixed(2)}%;top:${(y0 / PIECES.h * 100).toFixed(2)}%;width:${((x1 - x0 + 1) / PIECES.w * 100).toFixed(2)}%;height:${((y1 - y0 + 1) / PIECES.h * 100).toFixed(2)}%`;
// Where each stat's letters sit (middle, % of the block) and how far its number is nudged (% of the tap area), as tuned before
const STAT_TEXT = { St: [46.3, 0], Vi: [58.7, 0], Ma: [71.1, 0], Ag: [83.2, -4.4], Lu: [93.9, -7.8] };

/** Element icon: the image file if present, else a short label. */
function elIcon(e) {
  const short = { Slash: 'Sla', Thrust: 'Thr', Bludgeon: 'Blu', Fire: 'Fir', Ice: 'Ice', Elec: 'Ele', Force: 'For', Light: 'Lig', Dark: 'Dar', Psy: 'Psy', Nuclear: 'Nuc' }[e] || e;
  return `<span class="el-ph">${short}<img src="images/elements/${e.toLowerCase()}.png" alt="" style="visibility:hidden" onload="this.style.visibility='visible';this.parentNode.classList.add('has-img')" onerror="this.remove()"></span>`;
}

/** Lets the player pick a PNG or JPG for their character; stored shrunk to 256 px. */
function pickImage(c, done) {
  const input = document.createElement('input');
  input.type = 'file'; input.accept = 'image/png,image/jpeg';
  input.style.display = 'none';
  document.body.appendChild(input); // some phone browsers only open the picker for inputs on the page
  input.onchange = () => {
    const f = input.files?.[0]; input.remove(); if (!f) return;
    const img = new Image();
    img.onload = () => {
      const size = 256, cv = document.createElement('canvas');
      const s = Math.min(img.width, img.height);
      cv.width = cv.height = size;
      cv.getContext('2d').drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, size, size);
      c.image = cv.toDataURL('image/jpeg', 0.85);
      URL.revokeObjectURL(img.src); done();
    };
    img.onerror = () => toast('That file could not be read as a picture.');
    img.src = URL.createObjectURL(f);
  };
  input.click();
}
