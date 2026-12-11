/*
 * Safe offline service worker for a personal portal.
 *
 * This worker caches the portal's own same-origin app shell and static assets.
 * It does not proxy, rewrite, tunnel, or fetch third-party websites.
 *
 * Serve this file from the site root over HTTPS (or localhost).
 */

const CACHE_NAME = "my-portal-shell-v1";

const APP_SHELL = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./favicon.svg"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith("my-portal-shell-") &&
                             key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);

  // Only handle safe, same-origin GET requests.
  if (
    request.method !== "GET" ||
    url.origin !== self.location.origin
  ) {
    return;
  }

  // Leave API requests and explicitly dynamic routes to the network.
  if (url.pathname.startsWith("/api/")) {
    return;
  }

  // App navigations: network first, then cached app shell offline.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) =>
              cache.put("./index.html", copy)
            );
          }
          return response;
        })
        .catch(async () => {
          const cache = await caches.open(CACHE_NAME);
          return (await cache.match("./index.html")) ||
                 (await cache.match("./")) ||
                 new Response("You are offline.", {
                   status: 503,
                   headers: { "Content-Type": "text/plain; charset=utf-8" }
                 });
        })
    );
    return;
  }

  // Static same-origin assets: cache first, then network and cache.
  event.respondWith(
    caches.match(request).then(async (cached) => {
      if (cached) return cached;

      const response = await fetch(request);

      if (response.ok && response.type === "basic") {
        const copy = response.clone();
        const cache = await caches.open(CACHE_NAME);
        await cache.put(request, copy);
      }

      return response;
    })
  );
});
