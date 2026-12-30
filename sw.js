// Ouverture hors réseau. La page est demandée au réseau d'abord : une mise à jour
// publiée est visible au prochain chargement. Le cache ne sert que sans réseau.
// La grille tarifaire n'est jamais mise en cache ici : elle passe par /api/ et
// l'application en garde sa propre copie, datée, dans localStorage.
const CACHE = "cj-application-v12";
const COQUILLE = ["./", "./index.html", "./devis.html", "./connexion.html", "./app/commun.css", "./app/commun.js", "./app/illustration-maison.png", "./manifest.webmanifest", "./logo.jpg", "./logo-cj.png", "./logo-cj-baseline.png",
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
  if (e.request.method !== "GET" || u.origin !== location.origin || u.pathname.startsWith("/api/")) return;
  e.respondWith(
    fetch(e.request)
      .then(rep => {
        if (rep.ok) { const copie = rep.clone(); caches.open(CACHE).then(c => c.put(e.request, copie)); }
        return rep;
      })
      .catch(() => caches.match(e.request).then(hit => hit || caches.match("./index.html")))
  );
});
