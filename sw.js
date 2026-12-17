/* PULSO service worker.

   Network-first for the app shell. The previous version answered from the cache and
   refreshed afterwards, which meant a reload always rendered the PREVIOUS build and the
   fresh one only appeared on the launch after that — the reason a phone kept showing an
   old PULSO at rehearsal no matter how often it was reloaded.

   Now the network decides whenever it answers in time, so one ordinary reload is enough.
   The cache is strictly a fallback for being offline or on a stalled connection, which
   also means correctness no longer depends on remembering to bump CACHE_NAME: a deploy
   reaches the band whether or not this file changed. */

const CACHE_NAME = 'pulso-shell-v7';
const APP_FILES = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png'
];
// Venue wifi tends to hang rather than fail outright. Past this, serve what we have and
// let the request finish in the background to refresh the cache for next time.
const NETWORK_TIMEOUT = 4000;
const TIMED_OUT = Symbol('timed-out');

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(APP_FILES))
      // Never block activation on a single file that failed to precache: the fetch
      // handler can fill the cache later, and a half-warm cache beats a stuck worker.
      .catch(() => {})
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

// Lets the page ask a waiting worker to take over without a reload loop.
self.addEventListener('message', event => {
  if (event.data === 'skip-waiting') self.skipWaiting();
});

function storeable(response) {
  return response && response.ok && response.type === 'basic';
}

async function respond(request, network, cache) {
  const cached = await cache.match(request);
  if (!cached) {
    try {
      return await network;
    } catch (error) {
      // A navigation with nothing cached for this exact URL can still be answered with
      // the shell, which is what makes the app open offline from the home screen.
      if (request.mode === 'navigate') {
        const shell = await cache.match('./index.html') || await cache.match('./');
        if (shell) return shell;
      }
      throw error;
    }
  }
  const raced = await Promise.race([
    network.catch(() => TIMED_OUT),
    new Promise(resolve => setTimeout(() => resolve(TIMED_OUT), NETWORK_TIMEOUT))
  ]);
  return raced === TIMED_OUT ? cached : raced;
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // Shared setlists are live data, not shell. They are never cached here: a stale list
  // would hide a setlist the band published minutes ago.
  if (url.pathname.startsWith('/api/')) return;

  const network = caches.open(CACHE_NAME).then(cache =>
    fetch(request).then(response => {
      if (storeable(response)) cache.put(request, response.clone()).catch(() => {});
      return response;
    })
  );
  // Keeps the worker alive long enough to finish writing the cache even when the race
  // above already answered from it.
  event.waitUntil(network.catch(() => {}));
  event.respondWith(
    caches.open(CACHE_NAME).then(cache => respond(request, network, cache))
  );
});
