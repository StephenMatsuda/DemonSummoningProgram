// Service worker: keeps the Demon Summoning Program working offline from its own copy.
// - The app's files are stored on first visit (the list below).
// - Rules files: fresh from the network when online, the stored copy when offline.
// - Demon and element pictures: stored the first time they load, cleared with each new version.
// - The mailbox (script.google.com) is never touched here.
// tools/update-sw.ps1 refreshes the file list and the version; a new version makes phones update.

// @version-start
const VERSION = 'comp-2026-12-07-0145';
// @version-end

// @files-start
const FILES = [
  './',
  'css/app.css',
  'fonts/GildaDisplay-Regular.ttf',
  'fonts/Oranienbaum-Regular.ttf',
  'fonts/SourceSans3-BoldIt.ttf',
  'images/affinities/drain.png',
  'images/affinities/null.png',
  'images/affinities/repel.png',
  'images/affinities/resist.png',
  'images/affinities/weak.png',
  'images/boot/emblem.png',
  'images/boot/title.png',
  'images/detail/frame-all.webp',
  'images/detail/frame-none.webp',
  'images/detail/frame-nuclear.webp',
  'images/detail/frame-psy.webp',
  'images/detail/sheet-all.webp',
  'images/detail/sheet-none.webp',
  'images/detail/sheet-nuclear.webp',
  'images/detail/sheet-psy.webp',
  'images/detail/tri-all.webp',
  'images/detail/tri-none.webp',
  'images/detail/tri-nuclear.webp',
  'images/detail/tri-psy.webp',
  'images/detail/win-all.webp',
  'images/detail/win-none.webp',
  'images/detail/win-nuclear.webp',
  'images/detail/win-psy.webp',
  'images/home/bar-1.webp',
  'images/home/bar-1-mask.webp',
  'images/home/bar-2.webp',
  'images/home/bar-2-mask.webp',
  'images/home/bar-3.webp',
  'images/home/bar-3-mask.webp',
  'images/home/bar-4.webp',
  'images/home/bar-4-mask.webp',
  'images/home/bg.webp',
  'images/home/bg-plain.webp',
  'images/home/circle-animal.webp',
  'images/home/circle-demon.webp',
  'images/home/circle-fiend.webp',
  'images/home/circle-human.webp',
  'images/home/circle-nahobino.webp',
  'images/home/mid.webp',
  'images/home/name-cursor.webp',
  'images/home/name-field.webp',
  'images/home/rain-glyphs.png',
  'images/icons/apple-touch-icon.png',
  'images/icons/icon-192.png',
  'images/icons/icon-512.png',
  'images/icons/maskable-512.png',
  'images/skill-types/ailment.png',
  'images/skill-types/heal.png',
  'images/skill-types/support.png',
  'images/ui/blank.webp',
  'images/ui/enter.webp',
  'images/ui/gm.webp',
  'images/ui/help.webp',
  'images/ui/minus.webp',
  'images/ui/panel-1.webp',
  'images/ui/panel-1-mask.webp',
  'images/ui/panel-2.webp',
  'images/ui/panel-2-mask.webp',
  'images/ui/panel-3.webp',
  'images/ui/panel-3-mask.webp',
  'images/ui/plus.webp',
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
  'js/notes.js',
  'js/rules/check.js',
  'js/rules/constants.js',
  'js/rules/markdown.js',
  'js/rules/parse.js',
  'js/store.js',
  'js/summary.js',
  'js/sync.js',
  'js/ui/admin.js',
  'js/ui/bag.js',
  'js/ui/bars.js',
  'js/ui/boot.js',
  'js/ui/create.js',
  'js/ui/detail.js',
  'js/ui/dom.js',
  'js/ui/fusion.js',
  'js/ui/levelup.js',
  'js/ui/login.js',
  'js/ui/login-v3.js',
  'js/ui/notes.js',
  'js/ui/offers.js',
  'js/ui/party.js',
  'js/ui/rain.js',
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
    // no-cache: ask the server whether the file changed, never take the browser's short-term copy (it can be an old version)
    const res = await fetch(req, { cache: 'no-cache' });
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
    const res = await fetch(req, { cache: 'no-cache' }); // never the browser's short-term copy (a replaced icon would stay old)
    if (res.ok) cache.put(req, res.clone()); // missing pictures (404) aren't stored, so added ones show up later
    return res;
  } catch {
    return new Response('', { status: 404 });
  }
}
