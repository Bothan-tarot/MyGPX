/**
 * Service worker de la version web : garde l'application (pas les cartes) pour
 * l'utiliser sans réseau. Généré dans dist/sw.js par vite.config.ts, qui remplace
 * __VERSION__ et __FILES__ d'après le contenu du build.
 *
 * L'empreinte de chaque fichier est vérifiée : pendant un déploiement, Cloudflare peut
 * servir un instant l'ancienne version, ou index.html à la place d'un fichier manquant.
 * L'installation échoue alors, la version en place est gardée et le navigateur réessaiera.
 */
const CACHE = 'mygpx-__VERSION__';
/** [adresse, empreinte SHA-256][] */
const FILES = __FILES__;

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      try {
        await Promise.all(FILES.map(([url, integrity]) => cache.add(new Request(url, { integrity, cache: 'no-cache' }))));
      } catch (e) {
        await caches.delete(CACHE);
        throw e;
      }
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const old = (await caches.keys()).filter((k) => k.startsWith('mygpx-') && k !== CACHE);
      await Promise.all(old.map((k) => caches.delete(k)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  // Cartes et calcul d'itinéraire (autres domaines) : le navigateur s'en charge.
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const cached = await cache.match(request.mode === 'navigate' ? './' : request, { ignoreVary: true });
      return cached ?? fetch(request);
    })(),
  );
});
