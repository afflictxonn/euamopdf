// Service worker do EuAmoPDF: deixa o app disponível offline.
//
// - Páginas (navegação): rede primeiro, com a última versão em cache como
//   reserva — assim uma atualização publicada aparece na próxima visita.
// - Arquivos de /assets/ (nomes com hash, nunca mudam): cache primeiro.
// - Demais arquivos e fontes do Google: devolve o cache e atualiza em segundo plano.
//
// Na instalação, se existir precache.json (gerado no build estático), todos
// os arquivos do app são baixados de uma vez — inclusive os carregados sob
// demanda, como o leitor de PDF — para funcionar offline desde a 1ª visita.

const CACHE = "euamopdf-v1";
const BASE = new URL(self.registration.scope).pathname; // ex.: "/euamopdf/"
const CORE = [BASE, `${BASE}favicon.svg`, `${BASE}manifest.webmanifest`, `${BASE}icon-192.png`];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await cache.addAll(CORE);
      try {
        const res = await fetch(`${BASE}precache.json`, { cache: "no-cache" });
        if (res.ok) {
          const files = await res.json();
          await cache.addAll(files.map((file) => `${BASE}${file}`));
        }
      } catch {
        // Sem lista (ex.: build com servidor): os arquivos entram no cache conforme o uso.
      }
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith("euamopdf-") && key !== CACHE)
          .map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});

async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    // Guarda a página inicial como reserva para qualquer navegação offline.
    if (response.ok) await cache.put(BASE, response.clone());
    return response;
  } catch {
    return (await cache.match(BASE)) ?? Response.error();
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) await cache.put(request, response.clone());
  return response;
}

async function staleWhileRevalidate(request, event) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);
  const update = fetch(request)
    .then(async (response) => {
      if (response.ok || response.type === "opaque") await cache.put(request, response.clone());
      return response;
    })
    .catch(() => undefined);
  if (cached) {
    event.waitUntil(update);
    return cached;
  }
  return (await update) ?? Response.error();
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  const fonts = url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com";
  if (url.origin !== self.location.origin && !fonts) return;
  if (url.origin === self.location.origin && !url.pathname.startsWith(BASE)) return;

  if (request.mode === "navigate") event.respondWith(networkFirst(request));
  else if (url.pathname.startsWith(`${BASE}assets/`)) event.respondWith(cacheFirst(request));
  else event.respondWith(staleWhileRevalidate(request, event));
});
