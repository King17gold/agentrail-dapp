const SCOPE = new URL(self.registration.scope);
const CACHE_PREFIX = 'agentrail-' + SCOPE.href + '-';
const CACHE = CACHE_PREFIX + 'shell-v5';
const SHELL = new Set([
  '', 'index.html', 'app.mjs', 'evm.mjs', 'views.mjs', 'visuals.mjs', 'mobile.mjs',
  'mobile-config.mjs', 'checkout.mjs', 'pilot.mjs', 'live-pilot.mjs', 'supabase-config.mjs', 'keccak.mjs', 'styles.css', 'manifest.webmanifest', 'icons/icon-192.png',
  'icons/icon-512.png', 'icons/apple-touch.png'
].map(path => new URL(path, SCOPE).href));

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll([...SHELL])));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE)
    .map(key => caches.delete(key)))));
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || !SHELL.has(event.request.url)) return;
  event.respondWith(fetch(event.request).catch(async () => {
    const cache = await caches.open(CACHE);
    return await cache.match(event.request) ?? Response.error();
  }));
});
