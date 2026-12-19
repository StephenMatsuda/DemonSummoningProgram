// Small helpers for building screens without a framework.

import { loopPanels, watchBars } from './bars.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ESC[c]);

/** Tagged template that escapes interpolated values unless they're marked safe with raw(). */
export function html(strings, ...values) {
  return strings.reduce((out, s, i) => out + s + (i < values.length ? fmt(values[i]) : ''), '');
}
function fmt(v) {
  if (v == null || v === false) return '';
  if (Array.isArray(v)) return v.map(fmt).join('');
  if (v && v.__raw) return v.html;
  return esc(v);
}
export const raw = h => ({ __raw: true, html: h });

/** Renders a screen into #app and wires click handlers declared as data-act="name". */
export function mount(markup, actions = {}, { keepScroll = false } = {}) {
  const app = document.getElementById('app');
  const y = window.scrollY;
  app.innerHTML = markup;
  app.onclick = e => {
    const el = e.target.closest('[data-act]');
    if (!el || !app.contains(el)) return;
    const fn = actions[el.dataset.act];
    if (fn) { e.preventDefault(); fn(el, e); }
  };
  app.oninput = e => { const el = e.target.closest('[data-in]'); if (el && actions[el.dataset.in]) actions[el.dataset.in](el, e); };
  // loopPanels(app); // the panel art on skill choices: off in the 1 Dec look (2026-12-06); bars.js keeps it
  window.scrollTo(0, keepScroll ? y : 0);
  watchBars(); // every see-through window on the screen lines up with the background
  return app;
}

export function toast(text, ms = 2600) {
  const t = document.createElement('div');
  t.className = 'toast'; t.textContent = text;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), ms);
}

/** A simple modal. Buttons: [{label, value, primary}]. Resolves with the chosen value. */
export function dialog({ title, body, buttons = [{ label: 'OK', value: true, primary: true }] }) {
  return new Promise(resolve => {
    const back = document.createElement('div');
    back.className = 'modal-back';
    back.innerHTML = html`<div class="modal" role="dialog" aria-modal="true"><h2>${title}</h2><div>${raw(body)}</div>
      <div class="footer-actions">${raw(buttons.map((b, i) => `<button class="btn ${b.primary ? 'primary' : ''}" data-i="${i}">${esc(b.label)}</button>`).join(''))}</div></div>`;
    const finish = i => {
      // Keep what was typed: the fields are gone once the dialog closes.
      dialog.values = {};
      back.querySelectorAll('input, textarea').forEach(f => { if (f.id) dialog.values[f.id] = f.value; });
      back.remove(); resolve(buttons[i].value);
    };
    back.onclick = e => { const b = e.target.closest('[data-i]'); if (b) finish(+b.dataset.i); };
    back.onkeydown = e => { if (e.key === 'Enter' && e.target.matches('input')) { const p = buttons.findIndex(b => b.primary); if (p >= 0) finish(p); } };
    document.body.appendChild(back);
    back.querySelector('input')?.focus();
  });
}
dialog.values = {};

/** Placeholder picture: the name's initials on a gradient. */
export function placeholderPic(name, cls = 'pic') {
  const initials = (name || '?').split(/[\s-]+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
  return `<div class="${cls} ph" aria-hidden="true">${esc(initials)}</div>`;
}

// ---------- element icons and colours in skill names and texts ----------

// Every damage type a text can name (and the words that mean the same), mapped to its element.
const EL_ALIASES = { slash: 'Slash', thrust: 'Thrust', strike: 'Strike', bludgeon: 'Strike', fire: 'Fire', ice: 'Ice', elec: 'Elec', electric: 'Elec',
  force: 'Force', light: 'Light', dark: 'Dark', almighty: 'Almighty', psy: 'Psy', psychic: 'Psy', nuclear: 'Nuclear', nuke: 'Nuclear' };
// Not the damage type: the skill names Palm Strike and Blinding Strike. "Bludgeon" is its old name.
const EL_RE = /\b(slash|thrust|(?<!(?:palm|blinding) )strike|bludgeon|fire|ice|elec|electric|force|light|dark|almighty|psy|psychic|nuclear|nuke)\b/gi;

/** The element's icon, small, for in front of a name (removed if the picture is missing). */
export function elIconInline(element) {
  if (!element) return '';
  return `<img class="el-inline" src="images/elements/${element.toLowerCase()}.png" alt="" onerror="this.remove()">`;
}

/**
 * Escapes the text and colours every element word in it, in that element's colour. Returns HTML.
 * Damage types are written in capitals, also where a description mentions a skill ("DARK Pleroma"). With
 * keepNames (a line that is itself a skill's name, like the roll breakdown's "Fire Pleroma"), the name stays as written.
 */
export function colorElements(text, { keepNames = false } = {}) {
  return esc(text).replace(EL_RE, (w, _g, at, all) => {
    const after = all.slice(at + w.length), before = all.slice(Math.max(0, at - 9), at);
    // Not a damage type: "friendly fire", "Light Life Aid", "Light Mana Aid"
    if (/friendly\s$/i.test(before) || (/^light$/i.test(w) && /^\s+(Life|Mana)\s+Aid/i.test(after))) return w;
    const inName = keepNames && (/^\s+(Breath|Pleroma|Block|Break|Wall|Boost|Dracostrike|Raptorstrike|Shard|Gale|Age|Reign)\b/.test(after) || /\b(Resist|Null|Repel|Drain|High)\s$/.test(before));
    const shown = inName ? w : /^bludgeon$/i.test(w) ? 'STRIKE' : (EL_ALIASES[w.toLowerCase()] === 'Elec' && /^electric$/i.test(w) ? 'ELECTRIC' : w.toUpperCase());
    return `<span class="el-word el-${EL_ALIASES[w.toLowerCase()].toLowerCase()}">${shown}</span>`;
  });
}

/** Damage types in capitals in plain text (for places that show text without colour). */
export const capsElements = text => String(text ?? '').replace(EL_RE, (w, _g, at, all) =>
  /friendly\s$/i.test(all.slice(Math.max(0, at - 9), at)) || (/^light$/i.test(w) && /^\s+(Life|Mana)\s+Aid/i.test(all.slice(at + w.length))) ? w : w.toUpperCase());

/** The element a skill belongs to: its damage type, else the first element its name mentions ("Null Ice"). */
export function skillElement(skill) {
  if (!skill) return null;
  if (skill.element && EL_ALIASES[skill.element.toLowerCase()]) return EL_ALIASES[skill.element.toLowerCase()];
  // "Light" in Light Life Aid / Light Mana Aid means "small", not the LIGHT element
  if (/^Light (Life|Mana) Aid$/i.test(skill.name || '')) return null;
  const m = new RegExp(EL_RE.source, 'i').exec(skill.name || '');
  return m ? EL_ALIASES[m[1].toLowerCase()] : null;
}

// Skills that don't deal damage show their type's icon instead of an element's (Fire Block counts as support).
const TYPE_ICONS = { recovery: 'heal', support: 'support', ailment: 'ailment' };

/**
 * A skill's name with its icon in front: the element for damage skills, the type for healing, support and
 * ailment skills, none for passives (Pleromas too). `s` is a skill object, or a name looked up in data. Returns HTML.
 */
export function skillName(s, data = null) {
  const skill = typeof s === 'string' ? (data?.skills.get(s.toLowerCase()) || { name: s }) : s;
  const name = typeof s === 'string' ? s : skill.name;
  if (skill.kind === 'passive') return esc(name);
  const type = TYPE_ICONS[skill.kind];
  if (type) return `<img class="el-inline" src="images/skill-types/${type}.png" alt="" onerror="this.remove()">${esc(name)}`;
  return `${elIconInline(skillElement(skill))}${esc(name)}`;
}

/** File name for a demon or element image: lowercase, spaces to hyphens (see Image-Files.md). */
export const imageName = name => name.toLowerCase().replace(/\s+/g, '-');

/** Picture for a demon: its image file if present, else the placeholder initials underneath. */
export function demonPic(name, cls = 'pic') {
  const initials = (name || '?').split(/[\s-]+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
  return `<div class="${cls} ph" aria-hidden="true">${esc(initials)}<img class="ph-img" src="images/demons/${imageName(name)}.png" alt="" style="visibility:hidden" onload="compFrame(this,'${esc(imageName(name))}')" onerror="this.remove()"></div>`;
}

// How each demon's picture sits in the square previews, so the face is always in view.
// [x, y, size]: the square's centre as a share of the picture's width and height,
// and its side as a share of the picture's shorter side (1 = as big as fits).
// A picture not listed here shows its top part, as big as fits.
const PIC_FRAMES = {
  'aeros': [0.47, 0.33, 0.8], 'agathion': [0.5, 0.38, 0.85], 'angel': [0.4, 0.3, 0.75], 'aquans': [0.5, 0.25, 1],
  'archangel': [0.45, 0.3, 0.6], 'bicorn': [0.5, 0.33, 1], 'cait-sith': [0.45, 0.4, 0.9], 'daemon': [0.6, 0.3, 0.6],
  'erthys': [0.5, 0.5, 1], 'fortuna': [0.5, 0.3, 1], 'halphas': [0.55, 0.3, 0.75], 'hayataro': [0.35, 0.35, 0.75],
  'kodama': [0.5, 0.3, 1], 'mandrake': [0.5, 0.3, 1], 'mermaid': [0.55, 0.35, 0.7], 'neko-shogun': [0.45, 0.42, 0.9],
  'onmoraki': [0.5, 0.45, 0.9], 'pixie': [0.5, 0.4, 1], 'preta': [0.5, 0.33, 1], 'pyro-jack': [0.5, 0.35, 0.85],
  'sandman': [0.5, 0.3, 1], 'slime': [0.5, 0.5, 1], 'tsuchigumo': [0.5, 0.42, 0.8], 'turdak': [0.55, 0.3, 0.7],
  'unicorn': [0.5, 0.3, 1], 'zhu-tun-she': [0.65, 0.5, 1],
  // Added 2026-12-03: the whole width of the picture, face in the upper part of the square (face visible, not a close-up)
  'andras': [0.5, 0.25, 1], 'apsaras': [0.5, 0.3, 1], 'flaemis': [0.5, 0.26, 1], 'hastur': [0.5, 0.33, 1], 'ippon-datara': [0.5, 0.2, 1],
  'jack-frost': [0.5, 0.35, 1], 'krishna': [0.5, 0.39, 1], 'leanan-sidhe': [0.5, 0.18, 1], 'legion': [0.5, 0.45, 1], 'makami': [0.5, 0.33, 1],
  'seraph': [0.5, 0.35, 1], 'shiisaa': [0.5, 0.45, 1], 'shiki-ouji': [0.5, 0.33, 1],
  // Added 2026-12-14
  'ame-no-uzume': [0.5, 0.25, 1], 'beelzebub': [0.45, 0.45, 1], 'berith': [0.5, 0.32, 1], 'daisoujou': [0.5, 0.35, 1], 'dominion': [0.5, 0.4, 1],
  'eligor': [0.5, 0.3, 1], 'feng-huang': [0.5, 0.35, 1], 'hell-biker': [0.55, 0.3, 1], 'incubus': [0.5, 0.34, 1], 'inugami': [0.5, 0.2, 1],
  'kelpie': [0.5, 0.25, 1], 'kikuri-hime': [0.5, 0.2, 1], 'king-frost': [0.5, 0.4, 1], 'koppa-tengu': [0.5, 0.3, 1], 'mothman': [0.5, 0.25, 1],
  'naga': [0.38, 0.5, 1], 'nekomata': [0.5, 0.2, 1], 'oni': [0.5, 0.32, 1], 'ose': [0.55, 0.5, 1], 'yakshini': [0.5, 0.25, 1],
  'power': [0.5, 0.3, 1], 'principality': [0.45, 0.25, 1],
  'anansi': [0.5, 0.2, 1], 'camazotz': [0.5, 0.65, 1], 'flauros': [0.5, 0.2, 1], 'flauros-hallel': [0.55, 0.3, 1], 'hermes': [0.4, 0.5, 1],
  'lahmu': [0.55, 0.45, 1], 'matador': [0.47, 0.25, 0.55], 'black-frost': [0.48, 0.38, 0.85], 'orthrus': [0.5, 0.58, 1], 'hydra': [0.42, 0.45, 0.75], 'loa': [0.5, 0.3, 1], 'lucia': [0.4, 0.4, 1], 'manitou': [0.5, 0.25, 1], 'messiah': [0.5, 0.3, 1], 'nyami-nyami': [0.5, 0.2, 1],
  'ogun': [0.5, 0.35, 1], 'onyankopon': [0.5, 0.25, 1], 'ose-hallel': [0.4, 0.25, 1], 'quetzalcoatl': [0.5, 0.4, 1], 'rakshasa': [0.5, 0.27, 1],
  'robin-hood': [0.35, 0.3, 1], 'satanael': [0.4, 0.5, 1], 'thoth': [0.5, 0.25, 1], 'tzitzimitl': [0.5, 0.22, 1], 'wendigo': [0.5, 0.25, 1],
};

/** Called when a demon picture has loaded: crops it to its square and shows it. */
window.compFrame = (img, key) => {
  const [fx, fy, size] = PIC_FRAMES[key] || [0.5, 0, 1];
  const W = img.naturalWidth, H = img.naturalHeight, s = size * Math.min(W, H);
  const clamp = (v, max) => Math.max(0, Math.min(max, v));
  const x0 = clamp(fx * W - s / 2, W - s), y0 = clamp(fy * H - s / 2, H - s);
  Object.assign(img.style, {
    objectFit: 'fill', maxWidth: 'none', right: 'auto', bottom: 'auto',
    width: `${W / s * 100}%`, height: `${H / s * 100}%`, left: `${-x0 / s * 100}%`, top: `${-y0 / s * 100}%`,
    visibility: 'visible',
  });
  img.parentNode.classList.add('has-img'); // hides the initials behind see-through parts
};

/** The player's own picture (a data URL they added), else the placeholder. */
export function characterPic(c, cls = 'pic') {
  if (c.image) return `<img class="${cls}" src="${esc(c.image)}" alt="">`;
  return placeholderPic(c.name, cls);
}

// ---------- a Nahobino's name flickering to their demon's ----------

/** A character's name; for a Nahobino with a named demon, a span that now and then flickers to that name. */
export function flickerName(name, demon) {
  return demon ? `<span class="nb-name" data-own="${esc(name)}" data-alt="${esc(demon)}">${esc(name)}</span>` : esc(name);
}

// One timer for the whole app: every 8 to 16 seconds, every Nahobino name on screen glitches to the demon's name
// for under a second, then back. With reduced motion the names only swap, without the jitter.
const FLICK = { every: [8000, 16000], show: 900 };
(function flickerLoop() {
  setTimeout(() => {
    for (const el of document.querySelectorAll('.nb-name:not(.flick)')) {
      el.classList.add('flick');
      setTimeout(() => { el.textContent = el.dataset.alt; }, 120);
      setTimeout(() => { el.textContent = el.dataset.own; }, FLICK.show);
      setTimeout(() => el.classList.remove('flick'), FLICK.show + 150);
    }
    flickerLoop();
  }, FLICK.every[0] + Math.random() * (FLICK.every[1] - FLICK.every[0]));
})();
