const prefix = 'frameforge:' + self.registration.scope + ':';
const cacheName = prefix + '__VERSION__';
const assets = /*__ASSETS__*/ [];
const local = name => new URL(name, self.registration.scope).href;
const paths = new Set(assets.map(local));

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await cache.addAll(assets.map(name => new Request(local(name), { cache: 'reload' })));
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(prefix) && key !== cacheName) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  const home = request.mode === 'navigate' && [local('./'), local('index.html')].includes(url.origin + url.pathname);
  if (!home && !paths.has(request.url)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    return await cache.match(home ? local('index.html') : request) || await fetch(request);
  })());
});
