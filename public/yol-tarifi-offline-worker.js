const cachePrefix = 'hizliulasim:offline-transit:';
const cacheName = `${cachePrefix}v1`;
const viewerPath = '/yol-tarifi/cevrimdisi.html';
const viewerAssets = [viewerPath, '/yol-tarifi/cevrimdisi.js'];

self.addEventListener('install', (event) => {
  // Finish precaching the whole viewer before any tab can use this version.
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await cache.addAll(viewerAssets.map((path) => new Request(path, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith(cachePrefix) && key !== cacheName)
      .map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

async function matchViewerAsset(path) {
  const cache = await caches.open(cacheName);
  return cache.match(path);
}

async function navigateWithOfflineRoute(request) {
  try {
    return await fetch(request);
  } catch {
    return await matchViewerAsset(viewerPath) ?? Response.error();
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;

  if (viewerAssets.includes(url.pathname)) {
    event.respondWith(matchViewerAsset(url.pathname).then((response) => response ?? fetch(request)));
  } else if (request.mode === 'navigate' && request.destination === 'document'
      && ['/', '/yol-tarifi', '/yol-tarifi/'].includes(url.pathname)) {
    event.respondWith(navigateWithOfflineRoute(request));
  }
});
