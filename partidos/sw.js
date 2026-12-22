// Service worker de la página pública de partidos (solo para /partidos/).
// Permite instalarla como app y verla sin conexión: siempre intenta la red primero
// y, si no hay conexión, enseña lo último que se guardó.
const CACHE = "nva-publica-v24";

self.addEventListener("install", e => { self.skipWaiting(); });
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("nva-publica-") && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin || !url.pathname.startsWith(new URL("./", self.registration.scope).pathname)) return;
  // Escudos (su nombre cambia si cambia la imagen) y logo: primero lo guardado, así no se bajan en cada visita
  const rel = url.pathname.slice(new URL("./", self.registration.scope).pathname.length);
  if (/^escudos\/[^/]+$/.test(rel) || rel === "logo-nva.webp") {
    e.respondWith(caches.match(req).then(r => r || fetch(req).then(res => {
      if (res.ok && res.type === "basic") { const copia = res.clone(); caches.open(CACHE).then(c => c.put(req, copia)); }
      return res;
    })));
    return;
  }
  e.respondWith(fetch(req).then(res => {
    if (res.ok && res.type === "basic") { const copia = res.clone(); caches.open(CACHE).then(c => c.put(req, copia)); }
    return res;
  }).catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || (req.mode === "navigate" ? caches.match("./") : undefined))
    .then(r => r || new Response("Sin conexión", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } }))));
});
