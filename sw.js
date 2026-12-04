/* Offline-First Service Worker fuer IHK Lern-Hub v2 (GitHub Pages Subpath-tauglich) */
const CACHE_NAME = "lernhub-v2-6fdb85d4";
const PRECACHE_ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./sm2.js",
  "./app.js",
  "./public_bundle.json",
  "./manifest.json",
  "./icon.svg"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key.startsWith("lernhub-") && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === "navigate") {
    event.respondWith(
      caches.match("./index.html", { ignoreSearch: true }).then((cached) => {
        const networkFetch = fetch(req)
          .then((resp) => {
            const ctype = (resp && resp.headers && resp.headers.get("content-type")) || "";
            if (resp && resp.ok && resp.type === "basic" && ctype.includes("text/html")) {
              const copy = resp.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put("./index.html", copy));
            }
            return resp;
          })
          .catch(() => cached);
        return cached || networkFetch;
      })
    );
    return;
  }

  // Stale-While-Revalidate fuer schnelle Antwort auch bei schwachem Mobilnetz
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((cached) => {
      const networkPromise = fetch(req)
        .then((resp) => {
          if (resp && resp.ok && resp.type === "basic") {
            const copy = resp.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
          }
          return resp;
        })
        .catch(() => cached);
      return cached || networkPromise;
    })
  );
});
