// Coquille en cache : l'application s'ouvre sans réseau.
// La grille tarifaire n'est jamais mise en cache ici : elle passe par /api/ et
// l'application en garde sa propre copie, datée, dans localStorage.
const CACHE = "cj-simulations-v4";
const COQUILLE = ["./", "./index.html", "./manifest.webmanifest", "./logo.jpg",
  "./icone-192.png", "./icone-512.png", "./apple-touch-icon.png"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(COQUILLE)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(k => Promise.all(k.filter(x => x !== CACHE).map(x => caches.delete(x))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.pathname.startsWith("/api/")) return;
  e.respondWith(caches.match(e.request).then(hit => hit || fetch(e.request)
    .catch(() => caches.match("./index.html"))));
});
