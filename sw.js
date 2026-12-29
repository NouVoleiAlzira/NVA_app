// Service Worker - Nou Volei Alzira
// Sube el número de versión cada vez que quieras forzar una renovación completa de la caché.
const VERSION = "nva-v291";

const SHELL_CACHE = VERSION + "-shell";
const CDN_CACHE = VERSION + "-cdn";

// Archivos de la app que se guardan al instalar (rutas relativas: funciona en /NVA_app/)
const SHELL_FILES = [
  "./",
  "index.html",
  "dialogos.js",
  "selector.js",
  "atras.js",
  "vendor/supabase.js",
  "supabase-config.js",
  "nva-supabase.js",
  "styles.css",
  "animaciones.css",
  "animaciones.js",
  "inicio.css",
  "sistema.css",
  "inicio.js",
  "instagram.js",
  "eventos-estilos.js",
  "eventos-cartel.js",
  "historia-editor.js",
  "historia-semana.js",
  "app.js",
  "registro.js",
  "avisos.js",
  "anulaciones.js",
  "modificar-entrenos.js",
  "supabase/functions/_shared/lectura-calendarios.js",
  "supabase/functions/_shared/pdf-resultados.js",
  "calendario-partidos.js",
  "escudos.js",
  "importar-datos.js",
  "carga-avisos.js",
  "partidos-semana.js",
  "calendario-ics.js",
  "suscribir-calendario.js",
  "cuadrante-pdf.js",
  "drive-pdfs.js",
  "info-publica.js",
  "avisos-publica.js",
  "fichas-federacion.js",
  "kilometraje.js",
  "manifest.json",
  "LOGO-NVA.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "fonts/barlow-latin-400-normal.woff2",
  "fonts/barlow-latin-600-normal.woff2",
  "fonts/barlow-latin-700-normal.woff2",
  "fonts/barlow-condensed-latin-700-normal.woff2",
  "fonts/barlow-condensed-latin-800-italic.woff2"
];

// Librerías externas que app.js carga bajo demanda (PDF y gráficos)
const CDN_HOSTS = ["cdnjs.cloudflare.com", "cdn.jsdelivr.net"];

// Instalación «todo o nada»: si algún archivo no llega (poca red), la versión nueva no se
// instala y sigue la anterior con su copia completa; el navegador lo reintenta al abrir otra vez.
// Antes se instalaba igual con huecos y, al borrar la copia anterior, la app tenía que bajar
// de la red lo que faltaba: con wifi lenta llegó a tardar 90 s en abrir.
async function guardarArchivo(cache, f) {
  for (let intento = 1; ; intento++) {
    try {
      // «reload»: siempre del servidor, nunca de la caché del navegador (GitHub Pages
      // la deja 10 min), para que cada versión guarde sus archivos de verdad.
      const res = await fetch(new Request(f, { cache: "reload" }));
      if (!res.ok) throw new Error(f + ": HTTP " + res.status);
      await cache.put(f, res);
      return;
    } catch (e) {
      if (intento >= 3) throw e;
      await new Promise((r) => setTimeout(r, 1500 * intento));
    }
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    try {
      await Promise.all(SHELL_FILES.map((f) => guardarArchivo(cache, f)));
    } catch (e) {
      await caches.delete(SHELL_CACHE);
      throw e;   // instalación fallida: se queda la versión anterior
    }
    await self.skipWaiting();
  })());
});

// La app pide activar ya una versión nueva que se haya quedado esperando
// (al recargar desde el encabezado, animaciones.js)
self.addEventListener("message", (event) => {
  if (event.data === "skipWaiting") self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k.startsWith("nva-") && ![SHELL_CACHE, CDN_CACHE].includes(k))
            .map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

// Archivos de la app (la página, sus scripts, estilos y fuentes): de la copia guardada al
// instalar esta versión, sin esperar a la red. Con poca red antes cada archivo esperaba
// a la red hasta 4 s y la app se quedaba ~30 s en la pantalla de arranque.
// Las versiones nuevas llegan con un sw.js nuevo (VERSION): el navegador lo comprueba
// al abrir, guarda los archivos nuevos y index.html recarga la app si se acaba de abrir.
// Lo que no está en la copia se pide a la red y se guarda; si ya estaba guardado,
// se sirve la copia y se actualiza por detrás para la próxima vez.
// Diagnóstico del arranque: cada apertura de la app anota de dónde salió la página, cuánto
// tardó el service worker en contestar y si acababa de arrancar. Se ve al tocar «Online».
const SW_INICIO = Date.now();
const DIAG_CACHE = "diag-sw", DIAG_URL = "https://nva-diag.local/arranques";
async function anotarArranque(d) {
  try {
    const c = await caches.open(DIAG_CACHE);
    const r = await c.match(DIAG_URL);
    const lista = r ? await r.json() : [];
    lista.unshift(d);
    await c.put(DIAG_URL, new Response(JSON.stringify(lista.slice(0, 8)), { headers: { "Content-Type": "application/json" } }));
  } catch (e) { /* sin diagnóstico */ }
}

async function shellFirst(request, cacheName) {
  const t0 = Date.now();
  const cache = await caches.open(cacheName);
  // Solo la propia app (/NVA_app/ o index.html); otras páginas (un PDF abierto aparte…) se piden tal cual
  const navegar = request.mode === "navigate" && /\/(index\.html)?$/.test(new URL(request.url).pathname);
  const shell = (await cache.match(navegar ? "index.html" : request, { ignoreSearch: true })) ||
    // Por si acaso: copia de cualquier versión guardada antes que esperar a la red
    (navegar ? await caches.match("index.html", { ignoreSearch: true }) : null);
  const anotar = (origen) => navegar && anotarArranque({ t: t0, origen, ms: Date.now() - t0, vivo: t0 - SW_INICIO, v: VERSION });
  if (shell) {
    anotar("copia");
    if (!navegar && !esShell(request.url)) {
      fetch(new Request(request.url, { cache: "no-cache", credentials: "same-origin" }))
        .then((res) => { if (res && res.ok) cache.put(request, res); })
        .catch(() => {});
    }
    return shell;
  }
  const res = await networkFirst(request, cacheName, 4000);
  anotar("red");
  return res;
}
const SHELL_URLS = new Set(SHELL_FILES.map((f) => new URL(f, self.location.href).href));
const esShell = (url) => SHELL_URLS.has(url.split(/[?#]/)[0]);

// Red primero (con límite de tiempo) y, si falla, caché.
function networkFirst(request, cacheName, timeoutMs) {
  return new Promise((resolve) => {
    let settled = false;
    const fromCache = () => caches.match(request, { ignoreSearch: true });
    const timer = setTimeout(async () => {
      const cached = await fromCache();
      if (cached && !settled) { settled = true; resolve(cached); }
    }, timeoutMs);

    // «no-cache»: se pregunta siempre al servidor (GitHub Pages deja los
    // archivos 10 min en la caché del navegador y el móvil seguía con la versión vieja)
    fetch(new Request(request.url, { cache: "no-cache", credentials: "same-origin" })).then(async (res) => {
      clearTimeout(timer);
      if (res && res.ok) {
        const copy = res.clone();
        caches.open(cacheName).then((c) => c.put(request, copy));
      }
      if (!settled) { settled = true; resolve(res); }
    }).catch(async () => {
      clearTimeout(timer);
      const cached = await fromCache();
      if (!settled) {
        settled = true;
        resolve(cached || new Response("Sin conexión", { status: 503, statusText: "Offline" }));
      }
    });
  });
}

// Caché primero para librerías externas (no cambian: versión fija)
async function cacheFirst(request, cacheName) {
  const cached = await caches.match(request);
  // Una copia "opaca" (sin CORS) no sirve para scripts con integrity: se ignora.
  if (cached && !(cached.type === "opaque" && request.mode === "cors")) return cached;
  const res = await fetch(request);
  // Solo se guardan respuestas correctas y verificables (nada de opacas).
  if (res && res.ok) {
    const copy = res.clone();
    caches.open(cacheName).then((c) => c.put(request, copy));
  }
  return res;
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);

  // La API de GitHub NUNCA se toca: datos siempre en directo (app.js ya gestiona su cola offline)
  if (url.hostname === "api.github.com") return;
  // Supabase tampoco: datos y login siempre en directo
  if (url.hostname.endsWith(".supabase.co")) return;

  // Librerías CDN
  if (CDN_HOSTS.includes(url.hostname)) {
    event.respondWith(cacheFirst(req, CDN_CACHE));
    return;
  }

  // La página pública de partidos (partidos/) va por libre: siempre en directo
  if (url.pathname.includes("/partidos/")) return;

  // Archivos propios de la app
  if (url.origin === self.location.origin) {
    event.respondWith(shellFirst(req, SHELL_CACHE));
  }
});
