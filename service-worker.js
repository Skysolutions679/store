const CACHE_NAME = "otarafiles-shell-v4";
const CACHE_PREFIX = "otarafiles-shell-";
const ASSETS = [
  "./",
  "./index.html",
  "./auth.html",
  "./inventory.html",
  "./add-item.html",
  "./analytics.html",
  "./reports.html",
  "./style.css",
  "./config.js",
  "./app.js",
  "./data.js",
  "./dashboard.js",
  "./inventory.js",
  "./add-item.js",
  "./analytics.js",
  "./reports.js",
  "./manifest.json",
  "./icons/icon.svg",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
          .map((key) => caches.delete(key)),
      ),
    ),
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const requestUrl = new URL(event.request.url);
  if (event.request.method !== "GET" || requestUrl.origin !== self.location.origin) return;
  if (requestUrl.pathname.includes("/api/")) {
    event.respondWith(
      fetch(event.request).catch(
        () => new Response(JSON.stringify({ error: "API is unavailable offline." }), {
          status: 503,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );
    return;
  }

  if (event.request.mode === "navigate") {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          const copy = response.clone();
          void caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          return response;
        })
        .catch(async () => (await caches.match(event.request)) || caches.match("./index.html")),
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then((cached) => {
      const fresh = fetch(event.request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          void caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return response;
      }).catch((error) => {
        if (cached) return cached;
        throw error;
      });
      return cached || fresh;
    }),
  );
});

self.addEventListener("sync", (event) => {
  if (event.tag !== "otarafiles-sync") return;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      clients.forEach((client) => client.postMessage({ type: "otarafiles:sync-requested" }));
    }),
  );
});
