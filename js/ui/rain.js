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
  background: ['#091F17', '#091F17'],   // top and bottom of the green behind the text (the app's darker green, 2026-12-06)
  text: '#D8C9A5',          // beige characters
  head: '#F6EFDD',          // the newest character in a column, a little brighter
  glow: 'rgba(216, 201, 165, 0.55)', // the soft halo around each character
  fps: 30,                  // frames per second (lower = lighter on the phone)
  // Depth: far columns are small, faint and slow; near ones big, bright and fast. share = how many of the
  // possible columns of that size are running at once (0–1).
  layers: [
    { size: 12, alpha: 0.50, speed: 34, share: 0.75 },
    { size: 16, alpha: 0.75, speed: 55, share: 0.50 },
    { size: 23, alpha: 1.00, speed: 85, share: 0.30 },
  ],
  hold: 3.5,                // seconds a character stays at full strength after it appears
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

// Trying variations (2026-12-06): the address may end in ?rain=1, 2 or 3; each replaces the layers above.
// Stronger size differences, more symbols and more speed, a little more with each number. Remove once one is picked.
const VARIANTS = {
  1: { layers: [
    { size: 10, alpha: 0.45, speed: 45, share: 0.85 },
    { size: 16, alpha: 0.75, speed: 72, share: 0.55 },
    { size: 28, alpha: 1.00, speed: 115, share: 0.30 },
  ] },
  2: { layers: [
    { size: 9, alpha: 0.40, speed: 50, share: 0.90 },
    { size: 14, alpha: 0.65, speed: 75, share: 0.60 },
    { size: 22, alpha: 0.90, speed: 110, share: 0.40 },
    { size: 34, alpha: 1.00, speed: 160, share: 0.20 },
  ] },
  3: { layers: [
    { size: 8, alpha: 0.38, speed: 60, share: 1.00 },
    { size: 13, alpha: 0.60, speed: 90, share: 0.70 },
    { size: 24, alpha: 0.90, speed: 140, share: 0.45 },
    { size: 42, alpha: 1.00, speed: 210, share: 0.25 },
  ] },
};

// ─── How it works (no need to touch for the usual changes) ───────────────────────────────────────────────────────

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

let raf = 0, running = null;

/** Starts the rain in `host` (the start screen's background layer). Windows matching `winSel` mirror it. */
export async function startRain(host, winSel = '.home-bars .bar-win') {
  stopRain();
  const canvas = document.createElement('canvas');
  canvas.className = 'rain';
  host.prepend(canvas);
  const ctx = canvas.getContext('2d');
  const img = await loadAtlas();
  if (!canvas.isConnected) return;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const dpr = Math.min(1.5, devicePixelRatio || 1);
  const LAYERS = (VARIANTS[new URLSearchParams(location.search).get('rain')] || RAIN).layers;
  const turns = RAIN.groups.map(() => 0); // the next string of each group
  const total = RAIN.groups.reduce((a, g) => a + g.weight, 0);
  let W = 0, H = 0, bg = null, drops = [], cols = [], warm = false;

  const size = () => {
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h || (w === W && h === H)) return;
    W = w; H = h; canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    bg = ctx.createLinearGradient(0, 0, 0, canvas.height);
    RAIN.background.forEach((c, i) => bg.addColorStop(i / (RAIN.background.length - 1), c));
    cols = LAYERS.map(L => Array.from({ length: Math.floor(W / (L.size * 1.15)) }, () => false));
    drops = [];
  };

  const spawn = (now, li, pre = 0) => {
    const L = LAYERS[li], free = cols[li].map((b, i) => (b ? -1 : i)).filter(i => i >= 0);
    if (!free.length) return;
    const col = free[Math.floor(Math.random() * free.length)];
    let r = Math.random() * total, gi = 0;
    while (r > RAIN.groups[gi].weight) { r -= RAIN.groups[gi].weight; gi++; }
    const grp = RAIN.groups[gi], str = grp.strings[turns[gi]++ % grp.strings.length];
    const glyphs = glyphsOf(str), up = (str.direction || grp.direction) === 'up';
    const pool = grp.strings.flatMap(glyphsOf).filter(Boolean);
    const step = L.size * 1.25, start = up ? H * (0.3 + Math.random() * 0.8) : H * (-0.2 + Math.random() * 0.85);
    cols[li][col] = true;
    drops.push({ li, col, x: (col + 0.5) * L.size * 1.15, y0: start, step, up, glyphs, pool, born: now - pre, swap: new Map() });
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
    warm = true;
    ctx.fillStyle = bg; ctx.fillRect(0, 0, canvas.width, canvas.height);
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

  // The name bars' windows: each shows the part of the rain that lies behind it
  const wins = [...document.querySelectorAll(winSel)].map(w => {
    const c = document.createElement('canvas'); c.className = 'bar-rain'; w.append(c); return { w, c, g: c.getContext('2d') };
  });
  const mirror = () => {
    if (!wins.length) return;
    const hr = canvas.getBoundingClientRect(), sx = canvas.width / hr.width, sy = canvas.height / hr.height;
    for (const m of wins) {
      if (m.w.closest('.pressed')) continue; // a tapped bar: its rain stands still while it glows
      const r = m.w.getBoundingClientRect(), w = Math.round(r.width * dpr), h = Math.round(r.height * dpr);
      if (!w || !h) continue;
      if (m.c.width !== w || m.c.height !== h) { m.c.width = w; m.c.height = h; }
      m.g.drawImage(canvas, (r.left - hr.left) * sx, (r.top - hr.top) * sy, r.width * sx, r.height * sy, 0, 0, w, h);
    }
  };

  let last = 0;
  const loop = now => {
    if (!canvas.isConnected) return stopRain();
    raf = requestAnimationFrame(loop);
    if (now - last < 1000 / RAIN.fps - 2) return;
    last = now; draw(now);
  };
  running = { canvas, wins };
  if (still) { draw(performance.now()); return; } // less motion asked for: one still frame
  raf = requestAnimationFrame(loop);
  // the bars move with the page: keep their windows in step while scrolling, even between frames
  addEventListener('scroll', mirror, { passive: true, capture: true });
  running.offScroll = () => removeEventListener('scroll', mirror, { capture: true });
}

export function stopRain() {
  cancelAnimationFrame(raf); raf = 0;
  running?.offScroll?.();
  running = null;
}
