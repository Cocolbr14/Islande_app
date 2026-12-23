// Service Worker Islande 2027 — v13
// - Précache résilient de l'app shell (HTML, CSS, JS, partials, icônes).
// - NE CACHE JAMAIS les appels Supabase Auth/REST/Storage, Open-Meteo, OSRM
//   ni les fichiers du coffre-fort (stockés chiffrés dans IndexedDB uniquement).
// - Mise à jour propre déclenchée par l'utilisateur via message SKIP_WAITING.

const CACHE_SHELL = "islande-shell-v13";
const CACHE_VENDOR = "islande-vendor-v13";
const CACHE_MEDIA = "islande-media-v13";
const CACHE_TILES = "islande-tiles-v13";
const ALL_CACHES = [CACHE_SHELL, CACHE_VENDOR, CACHE_MEDIA, CACHE_TILES];

const MAX_TILES = 220;
const MAX_MEDIA = 60;

const APP_SHELL = [
  "./",
  "./index.html",
  "./styles.css",
  "./css/budget.css",
  "./css/lock.css",
  "./css/vault.css",
  "./fx.js",
  "./manifest.json",
  "./partials/decor.html",
  "./partials/lock.html",
  "./partials/navigation.html",
  "./partials/hero.html",
  "./partials/compte-a-rebours.html",
  "./partials/change.html",
  "./partials/aujourdhui.html",
  "./partials/meteo.html",
  "./partials/carte.html",
  "./partials/jours.html",
  "./partials/nuits.html",
  "./partials/vols.html",
  "./partials/sac.html",
  "./partials/vault.html",
  "./partials/budget.html",
  "./partials/epilogue.html",
  "./partials/modale-hebergement.html",
  "./partials/modale-repas.html",
  "./partials/visionneuse.html",
  "./js/pwa.js",
  "./js/boot.js",
  "./js/socle.js",
  "./js/auth.js",
  "./js/lightbox.js",
  "./js/sync.js",
  "./js/vols.js",
  "./js/compte-a-rebours.js",
  "./js/change.js",
  "./js/sac.js",
  "./js/vault.js",
  "./js/budget.js",
  "./js/menus.js",
  "./js/etapes.js",
  "./js/nuits.js",
  "./js/aujourdhui.js",
  "./js/jours.js",
  "./js/carte.js",
  "./js/meteo.js",
  "./images/icon-192.png",
  "./images/icon-512.png",
  "./images/icon-maskable-512.png",
  "./images/apple-touch-icon.png"
];

const OPTIONAL_VENDOR = [
  "./vendor/supabase.min.js",
  "./vendor/Sortable.min.js",
  "./vendor/lucide.min.js",
  "./vendor/leaflet/leaflet.js",
  "./vendor/leaflet/leaflet.css",
  "./vendor/leaflet/images/marker-icon.png",
  "./vendor/leaflet/images/marker-icon-2x.png",
  "./vendor/leaflet/images/marker-shadow.png"
];

const CRITICAL_PHOTOS = [
  "./images/diamond-beach.jpg",
  "./images/jokulsarlon.jpg",
  "./images/reynisfjara.jpg"
];

async function cacheAllResilient(cacheName, urls) {
  const cache = await caches.open(cacheName);
  await Promise.allSettled(
    urls.map(async (url) => {
      try {
        const res = await fetch(url, { cache: "no-cache" });
        if (res && res.ok) await cache.put(url, res);
      } catch (e) {
        // Asset optionnel ou absent : ne bloque jamais l'installation
      }
    })
  );
}

async function trimCache(cacheName, maxItems) {
  try {
    const cache = await caches.open(cacheName);
    const keys = await cache.keys();
    if (keys.length > maxItems) {
      const toDelete = keys.slice(0, keys.length - maxItems);
      await Promise.all(toDelete.map((k) => cache.delete(k)));
    }
  } catch (e) {}
}

function isNeverCached(url, request) {
  if (request.headers.has("Authorization") || request.headers.has("apikey")) return true;
  const host = url.hostname.toLowerCase();
  const path = url.pathname.toLowerCase();
  if (host.endsWith(".supabase.co") || host.endsWith(".supabase.in")) return true;
  if (path.includes("/rest/v1/") || path.includes("/auth/v1/") || path.includes("/storage/v1/")) return true;
  if (host === "api.open-meteo.com") return true;
  if (host === "router.project-osrm.org") return true;
  if (host === "open.er-api.com") return true;
  if (path.startsWith("/supabase/") || path.startsWith("/scripts/")) return true;
  return false;
}

function isMapTile(url) {
  const host = url.hostname.toLowerCase();
  return (
    host.endsWith("tile.openstreetmap.org") ||
    host.endsWith("basemaps.cartocdn.com")
  );
}

function isVendorCdn(url) {
  const host = url.hostname.toLowerCase();
  return (
    host === "cdn.jsdelivr.net" ||
    host === "unpkg.com" ||
    host === "fonts.googleapis.com" ||
    host === "fonts.gstatic.com"
  );
}

function isImageAsset(request, url) {
  if (request.destination === "image") return true;
  return /\.(jpe?g|png|webp|gif|avif|svg)$/i.test(url.pathname);
}

async function fetchWithTimeout(request, ms) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(request, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    Promise.all([
      cacheAllResilient(CACHE_SHELL, APP_SHELL),
      cacheAllResilient(CACHE_VENDOR, OPTIONAL_VENDOR),
      cacheAllResilient(CACHE_MEDIA, CRITICAL_PHOTOS)
    ]).then(() => {
      // Sur toute première installation (pas encore de contrôleur), activer tout de suite
      if (!self.registration.active) return self.skipWaiting();
    })
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith("islande-") && !ALL_CACHES.includes(k))
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || typeof data !== "object") return;
  if (data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
  if (data.type === "CLEAR_MEDIA_CACHE") {
    event.waitUntil(Promise.all([caches.delete(CACHE_MEDIA), caches.delete(CACHE_TILES)]));
  }
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  let url;
  try {
    url = new URL(req.url);
  } catch (e) {
    return;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return;
  if (isNeverCached(url, req)) return;

  // 1) Navigation HTML : network-first prudent (timeout 4s) puis cache
  const isHtmlNav =
    req.mode === "navigate" ||
    (url.origin === self.location.origin && (url.pathname.endsWith(".html") || url.pathname === "/"));
  if (isHtmlNav && !url.pathname.includes("/partials/")) {
    event.respondWith(
      fetchWithTimeout(req, 4000)
        .then((res) => {
          if (res && res.ok && res.type === "basic") {
            const copy = res.clone();
            caches.open(CACHE_SHELL).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(async () => {
          const cached = await caches.match(req);
          if (cached) return cached;
          return caches.match("./index.html");
        })
    );
    return;
  }

  // 2) Tuiles cartographiques : cache-first plafonné
  if (isMapTile(url)) {
    event.respondWith(
      caches.open(CACHE_TILES).then(async (cache) => {
        const cached = await cache.match(req);
        if (cached) return cached;
        try {
          const res = await fetch(req);
          if (res && (res.ok || res.type === "opaque")) {
            cache.put(req, res.clone()).then(() => trimCache(CACHE_TILES, MAX_TILES));
          }
          return res;
        } catch (e) {
          return new Response("", { status: 504, statusText: "Offline tile" });
        }
      })
    );
    return;
  }

  // 3) CDNs de libs/polices (si vendor/ absent) : cache-first versionné
  if (isVendorCdn(url)) {
    event.respondWith(
      caches.open(CACHE_VENDOR).then(async (cache) => {
        const cached = await cache.match(req);
        if (cached) return cached;
        const res = await fetch(req);
        if (res && (res.ok || res.type === "opaque")) {
          cache.put(req, res.clone());
        }
        return res;
      })
    );
    return;
  }

  // 4) Même origine uniquement pour le reste
  if (url.origin !== self.location.origin) return;

  // Photos locales : cache-first plafonné
  if (isImageAsset(req, url) && !url.pathname.includes("icon-")) {
    event.respondWith(
      caches.open(CACHE_MEDIA).then(async (cache) => {
        const cached = await cache.match(req);
        if (cached) return cached;
        try {
          const res = await fetch(req);
          if (res && res.ok) {
            cache.put(req, res.clone()).then(() => trimCache(CACHE_MEDIA, MAX_MEDIA));
          }
          return res;
        } catch (e) {
          return new Response("", { status: 404, statusText: "Offline media" });
        }
      })
    );
    return;
  }

  // Assets statiques app shell (JS, CSS, partials, vendor, icônes) : cache-first versionné
  event.respondWith(
    caches.open(CACHE_SHELL).then(async (cache) => {
      const cached = await cache.match(req, { ignoreSearch: false });
      if (cached) return cached;
      try {
        const res = await fetch(req);
        if (res && res.ok) {
          cache.put(req, res.clone());
        }
        return res;
      } catch (e) {
        return new Response("", { status: 503, statusText: "Offline" });
      }
    })
  );
});
