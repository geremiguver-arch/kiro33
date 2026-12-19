/*
 * SmetaMaster service worker (§9.1, OFF-01): the app shell AND the full
 * build output are precached on install — every hashed asset including the
 * lazily loaded PDF render chunk, icons and fonts — so offline launch,
 * estimates and PDF generation never touch the network. Navigations go
 * network-first with a hard timeout (NAV-03: lie-fi must never hang the
 * offline-first app — after 2.5 s, or on any error, the cached shell
 * answers); other assets go cache-first. A new worker waits until the user
 * confirms the update notice (SKIP_WAITING).
 *
 * CACHE-VER: the cache name carries the app version from package.json, the
 * build variant ("demo" when VITE_DEMO=1, else "full") and a build-injected
 * content hash of the precache list (see the precache-service-worker plugin
 * in vite.config.ts) — `smetamaster-cache-5.1-demo-<hash>` /
 * `smetamaster-cache-5.1-full-<hash>`. The variant prefix is REQUIRED when the
 * demo and the full build ship on ONE hosting domain under different paths:
 * sw.js sits at every scope root, and without the variant in the name two
 * workers could fight over one cache. Every build owns its cache and
 * activate deletes the previous ones — caches never accumulate between
 * updates.
 *
 * The Vite build (see the precache-service-worker plugin in vite.config.ts)
 * replaces the marker line below with the cache version and the asset list
 * taken from the build manifest; in dev the shell list alone is used under
 * the "dev" cache version.
 */

// __PRECACHE_INJECT__

const CACHE_VERSION =
  typeof self.__CACHE_VERSION__ === "undefined"
    ? "dev"
    : self.__CACHE_VERSION__;
const CACHE = `smetamaster-cache-${CACHE_VERSION}`;
const PRECACHE_MARKER = "/__precache-complete";

// NAV-03: a navigation waits for the network at most this long.
const NAVIGATION_TIMEOUT_MS = 2500;

const PRECACHE = ["/", "/index.html", "/manifest.webmanifest"].concat(
  typeof self.__PRECACHE_ASSETS__ === "undefined"
    ? []
    : self.__PRECACHE_ASSETS__,
);

/**
 * NAV-03: fetch that gives up after NAVIGATION_TIMEOUT_MS — a stalled
 * connection (lie-fi) rejects like a network error instead of hanging.
 */
function fetchNetworkWithTimeout(request) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), NAVIGATION_TIMEOUT_MS);
  return fetch(request, { signal: controller.signal }).finally(() =>
    clearTimeout(timer),
  );
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then(async (cache) => {
      await cache.addAll(PRECACHE);
      // OFF-01: addAll rejects if ANY file fails, so the marker — the
      // "all precached" flag reported to the app — exists only after the
      // complete list succeeded.
      await cache.put(PRECACHE_MARKER, new Response(String(PRECACHE.length)));
      const clients = await self.clients.matchAll();
      for (const client of clients) {
        client.postMessage({
          type: "PRECACHE_COMPLETE",
          count: PRECACHE.length,
        });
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
      .then((keys) =>
        Promise.all(
          keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)),
        ),
      )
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
          port.postMessage({
            type: "PRECACHE_STATUS",
            complete: false,
            count: 0,
          });
          return;
        }
        return marker.text().then((count) => {
          port.postMessage({
            type: "PRECACHE_STATUS",
            complete: true,
            count: Number(count),
          });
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
      fetchNetworkWithTimeout(request)
        .then((response) => {
          // Cache only a genuine app-shell page (v4): a captive portal or a
          // hosting error page can answer 200 with a non-HTML body — caching
          // it would poison the offline shell. Anything else is shown but
          // never stored; the cached shell keeps serving offline.
          const contentType = response.headers.get("content-type") ?? "";
          if (response.ok && contentType.startsWith("text/html")) {
            caches.open(CACHE).then((cache) => cache.put("/", response.clone()));
          }
          return response;
        })
        .catch(() =>
          caches.match("/").then((cached) => cached || Response.error()),
        ),
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response.ok) {
          caches
            .open(CACHE)
            .then((cache) => cache.put(request, response.clone()));
        }
        return response;
      });
    }),
  );
});
