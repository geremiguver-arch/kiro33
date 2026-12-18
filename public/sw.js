/*
 * SmetaMaster service worker (§9.1, OFF-01): the app shell AND the full
 * build output are precached on install — every hashed asset including the
 * lazily loaded PDF render chunk, icons and fonts — so offline launch,
 * estimates and PDF generation never touch the network. Navigations go
 * network-first (so an update lands on the next online visit) with a cache
 * fallback; other assets go cache-first. A new worker waits until the user
 * confirms the update notice (SKIP_WAITING).
 *
 * The Vite build (see the precache-service-worker plugin in vite.config.ts)
 * replaces the // __PRECACHE_INJECT__ marker below with the asset list taken
 * from the build manifest; in dev the shell list alone is used.
 */

const CACHE = "smetamaster-v2";
const PRECACHE_MARKER = "/__precache-complete";

// __PRECACHE_INJECT__
const PRECACHE = ["/", "/index.html", "/manifest.webmanifest"].concat(
  typeof self.__PRECACHE_ASSETS__ === "undefined" ? [] : self.__PRECACHE_ASSETS__,
);

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .then(async (cache) => {
        // OFF-01: addAll rejects if ANY file fails, so the marker — the
        // "all precached" flag reported to the app — exists only after the
        // complete list succeeded.
        await cache.put(PRECACHE_MARKER, new Response(String(PRECACHE.length)));
        const clients = await self.clients.matchAll();
        for (const client of clients) {
          client.postMessage({ type: "PRECACHE_COMPLETE", count: PRECACHE.length });
        }
        // First install only: an update must wait for the user-confirmed
        // SKIP_WAITING message so the notice is never bypassed.
        if (!self.navigator.serviceWorker.controller) self.skipWaiting();
      }),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
  if (event.data && event.data.type === "PRECACHE_STATUS") {
    const port = event.ports[0];
    caches
      .open(CACHE)
      .then((cache) => cache.match(PRECACHE_MARKER))
      .then((marker) => {
        if (!marker) {
          port.postMessage({ type: "PRECACHE_STATUS", complete: false, count: 0 });
          return;
        }
        return marker.text().then((count) => {
          port.postMessage({ type: "PRECACHE_STATUS", complete: true, count: Number(count) });
        });
      });
  }
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          caches.open(CACHE).then((cache) => cache.put("/", response.clone()));
          return response;
        })
        .catch(() => caches.match("/").then((cached) => cached || Response.error())),
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response.ok) {
          caches.open(CACHE).then((cache) => cache.put(request, response.clone()));
        }
        return response;
      });
    }),
  );
});
