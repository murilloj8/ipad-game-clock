// Offline cache for the Game Clock. Everything the app needs is precached on
// install so it works in gyms without Wi-Fi.
//
// The cache name is versioned. The deploy workflow replaces BUILD_ID with the
// commit SHA, so each deploy installs a fresh cache and deletes the old one.
const BUILD_ID = 'dev';
const CACHE = `gameclock-${BUILD_ID}`;

const PRECACHE = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/style.css',
  'js/app.js',
  'js/timer.js',
  'js/segments.js',
  'js/audio.js',
  'js/settings.js',
  'js/ambience.js',
  'js/recorder.js',
  'js/keepawake.js',
  'js/keepawake-video.js',
  'icons/icon-180.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'sounds/buzzer.m4a',
  'sounds/airhorn.m4a',
  'sounds/whistle.m4a',
  'sounds/foghorn.m4a',
  'sounds/trombone.m4a',
  'sounds/boing.m4a',
  'sounds/clownhorn.m4a',
  'sounds/duck.m4a',
  'sounds/rooster.m4a',
  'sounds/goat.m4a',
  'sounds/slidewhistle.m4a',
  'sounds/ambience/applause.m4a',
  'sounds/ambience/bed-aggressive.m4a',
  'sounds/ambience/bed-bored.m4a',
  'sounds/ambience/bed-defense.m4a',
  'sounds/ambience/bed-excited.m4a',
  'sounds/ambience/boo-1.m4a',
  'sounds/ambience/boo-2.m4a',
  'sounds/ambience/boo-3.m4a',
  'sounds/ambience/cheer-1.m4a',
  'sounds/ambience/cheer-2.m4a',
  'sounds/ambience/cheer-3.m4a',
  'sounds/ambience/defense-chant.m4a',
  'sounds/ambience/dribble.m4a',
  'sounds/ambience/shout.m4a',
  'sounds/ambience/sneakers.m4a',
  'sounds/ambience/whistle-wolf.m4a',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // Add one by one so a single missing file can't break the whole install.
    await Promise.all(PRECACHE.map(async (url) => {
      try {
        const res = await fetch(new Request(url, { cache: 'reload' }));
        if (res.ok) await cache.put(url, res);
      } catch { /* offline during install; will be cached on first use */ }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('gameclock-') && k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(req, { ignoreSearch: true });
    if (cached) return cached;
    try {
      const res = await fetch(req);
      if (res.ok && res.type === 'basic') cache.put(req, res.clone());
      return res;
    } catch (err) {
      if (req.mode === 'navigate') {
        const shell = await cache.match('index.html');
        if (shell) return shell;
      }
      throw err;
    }
  })());
});
