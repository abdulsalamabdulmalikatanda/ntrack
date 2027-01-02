const CACHE = "ntrack-shell-v4";
const SHELL = [
  "/",
  "/manifest.webmanifest",
  "/favicon.png",
  "/ntrack-192.png",
  "/ntrack-512.png",
  "/ntrack-logo.svg"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(SHELL))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key.startsWith("ntrack-shell-") && key !== CACHE)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);

  // Do not intercept writes, cross-origin traffic, or non-HTTP requests.
  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  // Network-first navigation keeps the app current and falls back to its shell.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () => (await caches.match("/")) || Response.error())
    );
    return;
  }

  // Network-first for named CSS/JS so deployed UI fixes are not hidden by
  // stale installed-app assets. Keep a cached fallback for offline use.
  if (/\.(?:css|js|mjs)$/i.test(url.pathname)) {
    event.respondWith((async () => {
      const cached = await caches.match(request);
      try {
        const response = await fetch(request, { cache: "no-store" });
        if (response.ok && response.type === "basic") {
          const cache = await caches.open(CACHE);
          await cache.put(request, response.clone());
        }
        return response;
      } catch {
        return cached || Response.error();
      }
    })());
    return;
  }

  // Stale-while-revalidate for images, fonts, and other static assets.
  if (/\.(?:png|jpg|jpeg|svg|webp|woff2?|ico|webmanifest)$/i.test(url.pathname)) {
    event.respondWith((async () => {
      const cached = await caches.match(request);
      const refresh = fetch(request).then(async (response) => {
        if (response.ok && response.type === "basic") {
          const cache = await caches.open(CACHE);
          await cache.put(request, response.clone());
        }
        return response;
      }).catch(() => cached);

      return cached || refresh;
    })());
  }
});
