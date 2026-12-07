// Start screen background: falling (and rising) columns of text, in the style of the user's reference video
// (2026-12-06). Moloch and his circle sit on top (images/boot/emblem.png, placed in app.css); the name bars'
// see-through windows show this rain too (they copy the part of it that lies behind them).
//
// ─── Everything you might want to change is in RAIN below ────────────────────────────────────────────────────────
// Strings are written in plain words where possible: { binary: 'the' } becomes 01110100 01101000 01100101,
// { galactic: 'yellow' } becomes ǁᒷꖎꖎ𝙹∴ (Standard Galactic Alphabet, a–z), { text: '…' } is shown as written
// (Hebrew), { elvish: [1, 2] } uses letters cut from the user's Tengwar picture (1–7, in the picture's order:
// word 1 = [1], word 2 = [2, 3], word 3 = [4, 5, 6, 7]). A string falls unless it says direction: 'up'.
// Each group's strings play in order, one per column; a group is picked by its weight.

export const RAIN = {
  // The green behind the text: the very dark green, with soft patches of the normal dark green slowly drifting
  // over it (2026-12-06), so it isn't one flat colour.
  background: {
    dark: '#091F17',        // the very dark green (the base)
    light: '#12392D',       // the normal dark green the patches lighten towards
    patches: 3,             // how many soft patches drift around
    strength: 0.7,          // how far a patch goes towards the normal dark green at its middle (0–1)
    drift: 40,              // seconds a patch takes for one slow loop (bigger = calmer)
  },
  text: '#D8C9A5',          // beige characters
  head: '#F6EFDD',          // the newest character in a column, a little brighter
  glow: 'rgba(216, 201, 165, 0.55)', // the soft halo around each character
  fps: 30,                  // frames per second (lower = lighter on the phone)
  // Depth: far columns are small, faint and slow; near ones big, bright and fast. share = how many of the
  // possible columns of that size are running at once (0–1).
  // (the user's pick of three tries, 2026-12-06: "variation 2")
  layers: [
    { size: 9, alpha: 0.40, speed: 50, share: 0.90 },
    { size: 14, alpha: 0.65, speed: 75, share: 0.60 },
    { size: 22, alpha: 0.90, speed: 110, share: 0.40 },
    { size: 34, alpha: 1.00, speed: 160, share: 0.20 },
  ],
  // Darker on some screens (2026-12-06): the open background is dimmed (the see-through boxes stay bright), picked by
  // the screen's name (its class). 0 = none, 1 = black. It eases in and out when you change screens.
  darken: { detail: 0.65, party: 0.65, notes: 0.65, bag: 0.65, v3home: 0.65 }, // 65 %: the user's pick of 35 / 50 / 65; detail = character and demon sheets; v3home = test start screen (?look=3)
  darkenFade: 0.4,          // seconds to ease to the new screen's darkness
  hold: 3.5,               // seconds a character stays at full strength after it appears
  fade: 3.5,                // then seconds to fade out
  glitch: 0.06,             // chance per character per second to flicker into another character for a moment
  groups: [
    { weight: 3, strings: [
      { binary: 'the' }, { galactic: 'yellow' }, { binary: 'king' }, { galactic: 'hastur' }, { binary: 'is' }, { galactic: 'free' },
    ] },
    { weight: 2, strings: [
      { text: 'הגנוסיס מושחת', direction: 'up' }, { binary: 'is' }, { text: 'שאלה', direction: 'up' }, { binary: 'science' },
    ] },
    { weight: 1, strings: [
      { elvish: [1] }, { elvish: [2, 3] }, { elvish: [4, 5, 6, 7] },
    ] },
  ],
};

// Circles (2026-12-06): the user's five sigils fade in behind the text, turn, grow and fade out. Which ones come
// depends on the characters saved on this phone (their origin); with none, all five. How often depends on how many.
export const CIRCLES = {
  pictures: {               // origin → picture
    Animal: 'images/home/circle-animal.webp',      // "beast"
    Human: 'images/home/circle-human.webp',        // "human"
    Demon: 'images/home/circle-demon.webp',        // Hebrew
    Nahobino: 'images/home/circle-nahobino.webp',  // Elvish
    Fiend: 'images/home/circle-fiend.webp',        // galactic
  },
  every: 3.5,               // seconds between new circles at 100 %
  rate: [0.80, 0.50, 0.75, 0.90, 1.00], // how much of that, for 0, 1, 2, 3, 4 (or more) characters on this phone
  most: 4,                  // never more than this many at once
  life: [6, 10],            // each lasts between these many seconds
  size: [0.35, 0.75],       // starting size, as a share of the screen width
  grow: 0.6,                // grows by this share of its size over its life (0.6 = to 160 %)
  turn: [6, 18],            // degrees per second, either way round
  alpha: 0.35,              // how strong at its brightest (0–1)
};

// ─── How it works (no need to touch for the usual changes) ───────────────────────────────────────────────────────

import { listAccounts, loadAccount } from '../store.js';

const ATLAS = 'images/home/rain-glyphs.png'; // 128 px cells, 11 per row: galactic a–z, then Elvish 1–7
const CELL = 128, ATLAS_COLS = 11;
const FONT = 'ui-monospace, "Cascadia Mono", Menlo, Consolas, "Noto Sans Hebrew", "Arial Hebrew", monospace';

const atlasIndex = ch => ch.charCodeAt(0) - 97; // a = 0
const glyphsOf = s => {
  if (s.binary != null) return [...s.binary].flatMap((ch, i) => [...(i ? [null] : []), ...[...ch.charCodeAt(0).toString(2).padStart(8, '0')].map(t => ({ t }))]);
  if (s.galactic != null) return [...s.galactic.toLowerCase()].map(ch => (/[a-z]/.test(ch) ? { a: atlasIndex(ch) } : null));
  if (s.elvish) return s.elvish.map(n => ({ a: 25 + n }));
  return [...(s.text || '')].map(ch => (ch.trim() ? { t: ch } : null));
};

let atlas = null;
function loadAtlas() {
  if (atlas) return atlas;
  atlas = new Promise(res => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = ATLAS; });
  return atlas;
}

// Each character is drawn once per size into a small picture with its glow, then reused every frame.
const sprites = new Map();
function sprite(g, size, head, img, dpr) {
  const key = `${g.t ?? 'a' + g.a}|${size}|${head ? 1 : 0}`;
  let s = sprites.get(key);
  if (s) return s;
  const px = size * dpr, pad = Math.ceil(px * 0.6), w = Math.ceil(px * 1.1) + pad * 2, h = Math.ceil(px * 1.25) + pad * 2;
  s = document.createElement('canvas'); s.width = w; s.height = h;
  const c = s.getContext('2d');
  c.shadowColor = RAIN.glow; c.shadowBlur = px * 0.45;
  if (g.t != null) {
    c.fillStyle = head ? RAIN.head : RAIN.text; c.font = `${px}px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(g.t, w / 2, h / 2);
  } else if (img) {
    // a picture letter: coloured beige first, then drawn with the glow
    const box = px * 1.15, t = document.createElement('canvas'); t.width = t.height = Math.ceil(box);
    const tc = t.getContext('2d');
    tc.drawImage(img, (g.a % ATLAS_COLS) * CELL, Math.floor(g.a / ATLAS_COLS) * CELL, CELL, CELL, 0, 0, box, box);
    tc.globalCompositeOperation = 'source-in'; tc.fillStyle = head ? RAIN.head : RAIN.text; tc.fillRect(0, 0, box, box);
    c.drawImage(t, (w - box) / 2, (h - box) / 2);
  }
  sprites.set(key, s);
  return s;
}

// ─── The background layer ─────────────────────────────────────────────────────────────────────────────────────────
// One fixed canvas behind the whole app (every screen, 2026-12-06), started once and kept while screens change.
// After each screen is drawn, attachWindows() gives every see-through window (.bar-win: bars, panels, the detail
// art) a small canvas that copies the part of the background behind it. Moloch is only on the start screen
// (.home-emblem, in its own layer above this one).

let started = false, raf = 0;
let canvas, ctx, img, still, dpr;
let wins = [];
let refresh = () => {};


const originsOnPhone = () => listAccounts().map(n => loadAccount(n)?.character?.origin).filter(Boolean);

// Darker screens: only the open background is dimmed (a brightness filter on the background layer). The see-through
// boxes copy the undimmed picture, so they stay as bright as on every other screen (user, 2026-12-06).
function applyDarkness() {
  if (!canvas) return;
  const scr = document.querySelector('#app > .screen');
  let d = 0;
  if (scr) for (const [name, v] of Object.entries(RAIN.darken)) if (scr.classList.contains(name)) d = v;
  canvas.style.filter = d ? `brightness(${1 - d})` : '';
}

/** Starts the background (once) and hooks the current screen's windows up to it. Call after every screen. */
export function startRain() {
  if (started) { refresh(); attachWindows(); applyDarkness(); return; }
  started = true;
  init();
}

async function init() {
  canvas = document.createElement('canvas');
  canvas.className = 'app-bg';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.prepend(canvas);
  ctx = canvas.getContext('2d');
  img = await loadAtlas();
  still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  dpr = Math.min(2, devicePixelRatio || 1); // 2 keeps the big circles sharp; more costs the phone a lot
  const LAYERS = RAIN.layers;
  const turns = RAIN.groups.map(() => 0); // the next string of each group
  const total = RAIN.groups.reduce((a, g) => a + g.weight, 0);
  let W = 0, H = 0, drops = [], cols = [], warm = false;
  canvas.style.transition = `filter ${RAIN.darkenFade}s`;
  applyDarkness();

  // Circles: the origins of the characters on this phone pick the pictures (all five with none) and how often.
  // Checked again after every screen, so a new or deleted character counts straight away.
  const pics = {};
  for (const [k, src] of Object.entries(CIRCLES.pictures)) { const i = new Image(); i.src = src; pics[k] = i; }
  let pool = [], gap = 1, rings = [], nextRing = 0;
  refresh = () => {
    const kinds = originsOnPhone().filter(o => CIRCLES.pictures[o]);
    pool = kinds.length ? kinds : Object.keys(CIRCLES.pictures);
    gap = CIRCLES.every / CIRCLES.rate[Math.min(kinds.length, CIRCLES.rate.length - 1)];
  };
  refresh();

  // The canvas covers the phone's screen. A change of width starts afresh; a taller screen (the browser's bar
  // hiding) only makes it taller, so the rain doesn't jump while scrolling.
  const size = () => {
    const w = window.innerWidth, h = Math.max(window.innerHeight, document.documentElement.clientHeight);
    if (!w || !h || (w === W && h <= H)) return;
    const wider = w !== W;
    if (wider) { cols = LAYERS.map(L => Array.from({ length: Math.floor(w / (L.size * 1.15)) }, () => false)); drops = []; }
    H = wider ? h : Math.max(h, H); W = w;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    canvas.style.width = `${W}px`; canvas.style.height = `${H}px`;
    ctx.imageSmoothingQuality = 'high'; // smooth stretching for the circles (resizing the canvas resets it)
  };

  const spawn = (now, li, pre = 0) => {
    const L = LAYERS[li], free = cols[li].map((b, i) => (b ? -1 : i)).filter(i => i >= 0);
    if (!free.length) return;
    const col = free[Math.floor(Math.random() * free.length)];
    let r = Math.random() * total, gi = 0;
    while (r > RAIN.groups[gi].weight) { r -= RAIN.groups[gi].weight; gi++; }
    const grp = RAIN.groups[gi], str = grp.strings[turns[gi]++ % grp.strings.length];
    const glyphs = glyphsOf(str), up = (str.direction || grp.direction) === 'up';
    const gpool = grp.strings.flatMap(glyphsOf).filter(Boolean);
    const step = L.size * 1.25, start = up ? H * (0.3 + Math.random() * 0.8) : H * (-0.2 + Math.random() * 0.85);
    cols[li][col] = true;
    drops.push({ li, col, x: (col + 0.5) * L.size * 1.15, y0: start, step, up, glyphs, pool: gpool, born: now - pre, swap: new Map() });
  };

  const draw = now => {
    size();
    if (!W) return;
    const t = now / 1000;
    // keep each layer's share of columns running
    LAYERS.forEach((L, li) => {
      const want = Math.round(cols[li].length * L.share);
      let have = drops.filter(d => d.li === li).length;
      // the first columns start part-way through, so the screen never begins empty
      while (have++ < want) spawn(t, li, still || !warm ? Math.random() * 7 : Math.random() * 0.5);
    });
    // the green: the very dark base, with soft lighter patches drifting slowly over it
    const B = RAIN.background;
    ctx.fillStyle = B.dark; ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < B.patches; i++) {
      const ph = t / B.drift * Math.PI * 2 + i * 2.1; // each patch on its own slow loop
      const px = (0.5 + 0.45 * Math.sin(ph * (0.7 + i * 0.13) + i)) * W * dpr;
      const py = (0.5 + 0.45 * Math.cos(ph * (0.5 + i * 0.11) + i * 1.7)) * H * dpr;
      const rad = (0.55 + 0.25 * Math.sin(ph * 0.9 + i)) * Math.max(W, H) * dpr * 0.6;
      const pg = ctx.createRadialGradient(px, py, 0, px, py, rad);
      pg.addColorStop(0, B.light); pg.addColorStop(1, B.light + '00');
      ctx.globalAlpha = B.strength * (0.65 + 0.35 * Math.sin(ph * 1.3 + i * 2));
      ctx.fillStyle = pg; ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.globalAlpha = 1;
    // circles, under the text: fade in, turn, grow, fade out
    const rnd = ([a, b]) => a + Math.random() * (b - a);
    const newRing = born => {
      const pic = pics[pool[Math.floor(Math.random() * pool.length)]];
      if (pic?.complete && pic.naturalWidth) rings.push({ pic, x: Math.random() * W, y: Math.random() * H, s: rnd(CIRCLES.size) * W, born, life: rnd(CIRCLES.life), a0: Math.random() * 360, spin: rnd(CIRCLES.turn) * (Math.random() < 0.5 ? -1 : 1) });
    };
    if (!warm) nextRing = t + Math.random() * gap * 0.5;
    if (t >= nextRing && rings.length < CIRCLES.most) { newRing(still ? t - 2 : t); nextRing = t + gap * (0.6 + Math.random() * 0.8); }
    rings = rings.filter(r => {
      const p = (t - r.born) / r.life;
      if (p >= 1) return false;
      ctx.save();
      ctx.globalAlpha = CIRCLES.alpha * Math.sin(Math.PI * p);
      ctx.translate(r.x * dpr, r.y * dpr);
      ctx.rotate((r.a0 + r.spin * (t - r.born)) * Math.PI / 180);
      const s = r.s * (1 + CIRCLES.grow * p) * dpr;
      ctx.drawImage(r.pic, -s / 2, -s / 2, s, s);
      ctx.restore();
      return true;
    });
    warm = true;
    const life = RAIN.hold + RAIN.fade;
    drops = drops.filter(d => {
      const L = LAYERS[d.li], per = d.step / L.speed; // seconds per character
      const age = t - d.born, shown = Math.min(d.glyphs.length, Math.floor(age / per) + 1);
      if (age > d.glyphs.length * per + life) { cols[d.li][d.col] = false; return false; }
      for (let i = 0; i < shown; i++) {
        let g = d.glyphs[i];
        if (!g) continue;
        const a = age - i * per; // this character's own age
        const fadeIn = a < RAIN.hold ? 1 : Math.max(0, 1 - (a - RAIN.hold) / RAIN.fade);
        if (fadeIn <= 0) continue;
        const y = d.up ? d.y0 - i * d.step : d.y0 + i * d.step;
        if (y < -40 || y > H + 40) continue;
        // a moment of corruption now and then: another character from the same group, nudged sideways
        let dx = 0;
        const sw = d.swap.get(i);
        if (sw && sw.until > t) { g = sw.g; dx = sw.dx; }
        else if (!still && Math.random() < RAIN.glitch / RAIN.fps) d.swap.set(i, { g: d.pool[Math.floor(Math.random() * d.pool.length)], dx: (Math.random() - 0.5) * L.size * 0.5, until: t + 0.06 + Math.random() * 0.1 });
        const s = sprite(g, L.size, i === shown - 1 && a < 0.35, img, dpr);
        ctx.globalAlpha = L.alpha * fadeIn;
        ctx.drawImage(s, (d.x + dx) * dpr - s.width / 2, y * dpr - s.height / 2);
      }
      return true;
    });
    ctx.globalAlpha = 1;
    mirror();
  };

  let last = 0;
  const loop = now => {
    raf = requestAnimationFrame(loop);
    if (now - last < 1000 / RAIN.fps - 2) return;
    last = now; draw(now);
  };
  attachWindows();
  // A phone may wipe the drawing memory of an app that sat in the background: the ready-made character pictures then
  // come out empty (2026-12-06: no numbers after reopening). Rebuild them when the app comes back or the phone says so.
  const rebuild = () => { sprites.clear(); canvas.width = canvas.width; ctx.imageSmoothingQuality = 'high'; if (still) draw(performance.now()); };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) rebuild(); });
  addEventListener('pageshow', e => { if (e.persisted) rebuild(); });
  canvas.addEventListener('contextrestored', rebuild);
  if (still) { draw(performance.now()); return; } // less motion asked for: one still frame
  raf = requestAnimationFrame(loop);
  // windows move with the page: keep them in step while scrolling, even between frames
  addEventListener('scroll', mirror, { passive: true, capture: true });
  addEventListener('resize', () => { if (still) draw(performance.now()); });
}

/** Gives every see-through window on the page its copy of the background (new ones only). */
function attachWindows() {
  wins = wins.filter(m => m.w.isConnected);
  for (const w of document.querySelectorAll('.bar-win')) {
    if (w.querySelector(':scope > .bar-rain')) continue;
    const c = document.createElement('canvas'); c.className = 'bar-rain'; w.append(c);
    wins.push({ w, c, g: c.getContext('2d') });
  }
  if (canvas) mirror();
}

/** Each window shows the part of the background that lies behind it. */
function mirror() {
  if (!canvas?.width || !wins.length) return;
  const vh = window.innerHeight;
  for (const m of wins) {
    if (!m.w.isConnected || m.w.closest('.pressed')) continue; // a tapped bar: its background stands still while it glows
    const r = m.w.getBoundingClientRect();
    if (r.bottom < 0 || r.top > vh || !r.width || !r.height) continue; // off screen
    const w = Math.round(r.width * dpr), h = Math.round(r.height * dpr);
    if (m.c.width !== w || m.c.height !== h) { m.c.width = w; m.c.height = h; }
    // the part of the canvas behind the window, kept inside the canvas (the canvas sits at the screen's top left)
    const sx0 = Math.max(0, r.left * dpr), sy0 = Math.max(0, r.top * dpr);
    const sx1 = Math.min(canvas.width, r.right * dpr), sy1 = Math.min(canvas.height, r.bottom * dpr);
    if (sx1 <= sx0 || sy1 <= sy0) continue;
    m.g.drawImage(canvas, sx0, sy0, sx1 - sx0, sy1 - sy0, sx0 - r.left * dpr, sy0 - r.top * dpr, sx1 - sx0, sy1 - sy0);
  }
}
