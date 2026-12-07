const BUILD_VERSION = "__BUILD_VERSION__";
const CACHE_PREFIX = "cantilounge-offline-";
const APP_CACHE = `${CACHE_PREFIX}app-${BUILD_VERSION}`;
const RUNTIME_CACHE = `${CACHE_PREFIX}runtime-${BUILD_VERSION}`;

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const response = await fetch("/offline-precache.json", { cache: "no-store" });
      if (!response.ok) throw new Error("Offline asset manifest could not be loaded.");
      const manifest = await response.json();
      if (manifest.version !== BUILD_VERSION || !Array.isArray(manifest.assets)) {
        throw new Error("Offline asset manifest does not match this service worker.");
      }

      const cache = await caches.open(APP_CACHE);
      await cache.addAll([
        ...manifest.assets,
        "/manifest.webmanifest",
        "/pwa-icon-192.png",
        "/pwa-icon-512.png",
        "/cantilounge-logo.png",
        "/cafee.avif",
        "/cafe-interior.jpg",
        "/favicon.ico",
        "/offline.html",
      ]);

      try {
        const shell = await fetch("/pos", { cache: "no-store", credentials: "omit" });
        if (shell.ok && shell.headers.get("content-type")?.includes("text/html")) {
          await cache.put("/pos", shell);
        }
      } catch (error) {
        console.warn("Could not cache the POS app shell during installation.", error);
      }
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const cacheNames = await caches.keys();
      await Promise.all(
        cacheNames
          .filter((name) => name.startsWith(CACHE_PREFIX) && ![APP_CACHE, RUNTIME_CACHE].includes(name))
          .map((name) => caches.delete(name)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate" && ["/pos", "/pos/"].includes(url.pathname)) {
    event.respondWith(
      (async () => {
        try {
          const response = await fetch(request);
          if (response.ok && response.headers.get("content-type")?.includes("text/html")) {
            const cache = await caches.open(APP_CACHE);
            await cache.put("/pos", response.clone());
          }
          return response;
        } catch {
          const cache = await caches.open(APP_CACHE);
          return (await cache.match("/pos")) ?? (await cache.match("/offline.html"));
        }
      })(),
    );
    return;
  }

  if (!["script", "style", "font", "image"].includes(request.destination)) return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(RUNTIME_CACHE);
      const cached = await cache.match(request);
      if (cached) return cached;

      const response = await fetch(request);
      if (response.ok && response.type === "basic") {
        await cache.put(request, response.clone());
        if (request.destination === "image") {
          const keys = await cache.keys();
          if (keys.length > 80) await cache.delete(keys[0]);
        }
      }
      return response;
    })(),
  );
});
