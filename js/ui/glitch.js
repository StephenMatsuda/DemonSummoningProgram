// Start screen: a glitch video (the user's pick, 2026-12-04) runs inside every name bar's see-through window,
// over the sigil background. Only one video plays; each bar draws its own horizontal band of it on a small canvas,
// so no two bars look alike. The video is loaded as a whole file (not streamed), which also works when the phone
// plays it from its stored copy. Off for people who ask their phone for less motion.

const SRC = 'images/home/glitch-cyan-2.mp4'; // tinted cyan/beige from the user's purple clip; no black lead-in (2026-12-04)
let video = null, loading = null, raf = 0, bars = [];

function load() {
  if (loading) return loading;
  loading = fetch(SRC).then(r => (r.ok ? r.blob() : Promise.reject(new Error(r.status)))).then(blob => {
    video = document.createElement('video');
    Object.assign(video, { muted: true, loop: true, playsInline: true, preload: 'auto' });
    video.setAttribute('muted', ''); video.setAttribute('playsinline', '');
    video.src = URL.createObjectURL(blob);
    return video;
  }).catch(() => { loading = null; return null; });
  return loading;
}

/** Starts the glitch in the start screen's name bars (call after the screen is drawn). */
export async function startGlitch(root) {
  stopGlitch();
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  // Trying strengths (2026-12-04): the address may end in ?glitch=1, 2 or 3 (60 %, 40 %, 25 %); 40 % otherwise
  const TRY = { 1: 0.6, 2: 0.4, 3: 0.25 }[new URLSearchParams(location.search).get('glitch')];
  if (TRY) document.documentElement.style.setProperty('--glitch', TRY);
  const wins = [...root.querySelectorAll('.home-bars .bar-win')];
  if (!wins.length) return;
  // Each bar gets its own band of the video, spread over its height
  bars = wins.map((w, i) => {
    const c = document.createElement('canvas');
    c.className = 'bar-glitch';
    w.append(c);
    return { c, g: c.getContext('2d'), band: ((i * 0.37) % 1) };
  });
  const v = await load();
  if (!v || !bars.length || !bars[0].c.isConnected) return;
  v.play().catch(() => {});
  let last = -1;
  const draw = () => {
    if (!bars[0]?.c.isConnected) return stopGlitch();
    raf = requestAnimationFrame(draw);
    // The phone pauses the video while the app is in the background: start it again when the screen is back
    if (v.paused && !document.hidden) v.play().catch(() => {});
    if (v.readyState < 2 || v.currentTime === last) return;
    last = v.currentTime;
    const vw = v.videoWidth, vh = v.videoHeight, dpr = Math.min(2, devicePixelRatio || 1);
    for (const b of bars) {
      const w = Math.round(b.c.clientWidth * dpr), h = Math.round(b.c.clientHeight * dpr);
      if (!w || !h) continue;
      if (b.c.width !== w || b.c.height !== h) { b.c.width = w; b.c.height = h; }
      // A band as wide as the video, as tall as the bar's shape asks for
      const sh = Math.min(vh, vw * h / w), sy = b.band * (vh - sh);
      b.g.drawImage(v, 0, sy, vw, sh, 0, 0, w, h);
    }
  };
  raf = requestAnimationFrame(draw);
}

export function stopGlitch() {
  cancelAnimationFrame(raf); raf = 0;
  bars = [];
  if (video && !video.paused) video.pause();
}
