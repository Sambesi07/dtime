/* Service Worker von DTime. Dateiliste und Version setzt der Build ein (siehe vite.config.ts). */
const VERSION = '__VERSION__';
const FILES = __FILES__;
const SCOPE = self.registration.scope;
/* Auf github.io teilen sich alle Repositories eines Kontos den Speicher, daher der Pfad im Namen */
const PREFIX = `dtime:${new URL(SCOPE).pathname}:`;
const CACHE = PREFIX + VERSION;
const INDEX = new URL('index.html', SCOPE).href;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(new URL(f, SCOPE), { cache: 'reload' })))),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(names.filter((n) => n.startsWith(PREFIX) && n !== CACHE).map((n) => caches.delete(n)));
      await self.clients.claim();
    })(),
  );
});

/* Eine neue Version übernimmt erst, wenn der Nutzer auf „Aktualisieren“ tippt */
self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || !request.url.startsWith(SCOPE)) return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(request.mode === 'navigate' ? INDEX : request, { ignoreSearch: true });
      return hit ?? fetch(request);
    })(),
  );
});
