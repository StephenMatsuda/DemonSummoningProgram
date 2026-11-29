// Service worker: keeps the Demon Summoning Program working offline from its own copy.
// - The app's files are stored on first visit (the list below).
// - Rules files: fresh from the network when online, the stored copy when offline.
// - Demon and element pictures: stored the first time they load, cleared with each new version.
// - The mailbox (script.google.com) is never touched here.
// tools/update-sw.ps1 refreshes the file list and the version; a new version makes phones update.

// @version-start
const VERSION = 'comp-2026-11-30-0005';
// @version-end

// @files-start
const FILES = [
  './',
  'css/app.css',
  'fonts/GildaDisplay-Regular.ttf',
  'fonts/Oranienbaum-Regular.ttf',
  'fonts/SourceSans3-BoldIt.ttf',
  'images/boot/emblem.png',
  'images/boot/title.png',
  'images/icons/apple-touch-icon.png',
  'images/icons/icon-192.png',
  'images/icons/icon-512.png',
  'images/icons/maskable-512.png',
  'images/ui/active.png',
  'images/ui/aff-bludgeon.png',
  'images/ui/aff-bludgeon-mask.png',
  'images/ui/aff-dark.png',
  'images/ui/aff-dark-mask.png',
  'images/ui/aff-elec.png',
  'images/ui/aff-elec-mask.png',
  'images/ui/aff-fire.png',
  'images/ui/aff-fire-mask.png',
  'images/ui/aff-force.png',
  'images/ui/aff-force-mask.png',
  'images/ui/aff-ice.png',
  'images/ui/aff-ice-mask.png',
  'images/ui/aff-light.png',
  'images/ui/aff-light-mask.png',
  'images/ui/aff-nuclear.png',
  'images/ui/aff-nuclear-locked.png',
  'images/ui/aff-nuclear-mask.png',
  'images/ui/aff-psy.png',
  'images/ui/aff-psy-locked.png',
  'images/ui/aff-psy-mask.png',
  'images/ui/aff-slash.png',
  'images/ui/aff-slash-mask.png',
  'images/ui/aff-thrust.png',
  'images/ui/aff-thrust-mask.png',
  'images/ui/chart-bludgeon.png',
  'images/ui/chart-dark.png',
  'images/ui/chart-elec.png',
  'images/ui/chart-fire.png',
  'images/ui/chart-force.png',
  'images/ui/chart-ice.png',
  'images/ui/chart-light.png',
  'images/ui/chart-nuclear.png',
  'images/ui/chart-psy.png',
  'images/ui/chart-slash.png',
  'images/ui/chart-thrust.png',
  'images/ui/frame.png',
  'images/ui/frame-mask.png',
  'images/ui/inactive.png',
  'images/ui/stat-ag.png',
  'images/ui/stat-lu.png',
  'images/ui/stat-ma.png',
  'images/ui/stat-st.png',
  'images/ui/stat-vi.png',
  'images/ui/wedge.png',
  'index.html',
  'js/app.js',
  'js/apply.js',
  'js/commands.js',
  'js/config.js',
  'js/engine/dice.js',
  'js/engine/effects.js',
  'js/engine/oocheck.js',
  'js/engine/reach.js',
  'js/engine/resolve.js',
  'js/essences.js',
  'js/levelup.js',
  'js/mailbox.js',
  'js/model.js',
  'js/rules/check.js',
  'js/rules/constants.js',
  'js/rules/markdown.js',
  'js/rules/parse.js',
  'js/store.js',
  'js/summary.js',
  'js/sync.js',
  'js/ui/admin.js',
  'js/ui/bag.js',
  'js/ui/boot.js',
  'js/ui/create.js',
  'js/ui/detail.js',
  'js/ui/dom.js',
  'js/ui/levelup.js',
  'js/ui/login.js',
  'js/ui/offers.js',
  'js/ui/party.js',
  'js/ui/skillpanel.js',
  'manifest.webmanifest',
  'rules/cards.md',
  'rules/core-rules.md',
  'rules/demons.md',
  'rules/gm-notes.md',
  'rules/skills.md',
];
// @files-end

const PICTURES = 'comp-pictures';

self.addEventListener('install', event => {
  // cache: 'reload' skips the browser's own short-term cache, so a new version never stores an old file.
  event.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    // Stored pictures go too: a picture replaced in a new version is fetched fresh the next time it shows.
    for (const key of await caches.keys()) if (key !== VERSION) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return; // mailbox and anything else: straight to the network
  const path = url.pathname;
  // On the development PC, always try for fresh files first (the stored copy is only the fallback).
  if (self.location.hostname === 'localhost' && !/\/images\/(demons|elements)\//.test(path)) { event.respondWith(networkFirst(req)); return; }
  if (/\/rules\/[^/]+\.md$/.test(path)) { event.respondWith(networkFirst(req)); return; }
  if (/\/images\/(demons|elements)\//.test(path)) { event.respondWith(pictures(req)); return; }
  event.respondWith(cacheFirst(req));
});

async function networkFirst(req) {
  const cache = await caches.open(VERSION);
  try {
    const res = await fetch(req, { cache: 'no-cache' });
    if (res.ok) cache.put(req, res.clone());
    return res;
  } catch {
    return (await cache.match(req, { ignoreSearch: true })) || new Response('Offline and not stored yet', { status: 503 });
  }
}

async function cacheFirst(req) {
  const cache = await caches.open(VERSION);
  const hit = await cache.match(req, { ignoreSearch: true });
  if (hit) return hit;
  try {
    const res = await fetch(req);
    if (res.ok) cache.put(req, res.clone());
    return res;
  } catch {
    if (req.mode === 'navigate') return (await cache.match('./')) || (await cache.match('index.html'));
    return new Response('Offline', { status: 503 });
  }
}

async function pictures(req) {
  const cache = await caches.open(PICTURES);
  const hit = await cache.match(req);
  if (hit) return hit;
  try {
    const res = await fetch(req);
    if (res.ok) cache.put(req, res.clone()); // missing pictures (404) aren't stored, so added ones show up later
    return res;
  } catch {
    return new Response('', { status: 404 });
  }
}
