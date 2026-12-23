// KCMS service worker: makes the site open fast and use less data.
//
//   App files (HTML, CSS, JS, icons): shown instantly from the cache,
//     then quietly refreshed in the background, so the next visit has
//     the newest version.
//   Photos, fonts, the Supabase library: kept after the first load and
//     never downloaded again (photo files never change).
//   Database requests: always go to the network (always fresh).
//
// To force everyone to drop old copies, change VERSION.
const VERSION = "kcms-v5";
const STATIC = "kcms-static-v1";
const MEDIA = "kcms-media-v1";
const MAX_PHOTOS_CACHED = 500;

const SHELL = [
  "./", "index.html", "home.html", "club.html", "club-admin.html", "admin.html", "news.html",
  "css/style.css",
  "js/config.js", "js/core.js", "js/login.js", "js/home.js", "js/club.js",
  "js/club-admin.js", "js/club-admin-features.js", "js/admin.js", "js/media.js", "js/showcase.js",
  "js/news.js", "js/news-page.js", "js/charity.js", "js/club-admin-charity.js",
  "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(VERSION)
      .then((cache) => Promise.allSettled(SHELL.map((url) => cache.add(url))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => ![VERSION, STATIC, MEDIA].includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  if (url.pathname.includes("/storage/v1/object/public/")) {
    event.respondWith(cacheFirst(req, MEDIA, MAX_PHOTOS_CACHED));
  } else if (["fonts.gstatic.com", "fonts.googleapis.com", "cdn.jsdelivr.net"].includes(url.hostname)) {
    event.respondWith(cacheFirst(req, STATIC));
  } else if (url.origin === self.location.origin) {
    event.respondWith(staleWhileRevalidate(event, req));
  }
  // Everything else (Supabase database, logins) goes straight to the network.
});

async function cacheFirst(req, cacheName, maxEntries) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok || res.type === "opaque") {
    await cache.put(req, res.clone());
    if (maxEntries) trim(cache, maxEntries);
  }
  return res;
}

async function staleWhileRevalidate(event, req) {
  const cache = await caches.open(VERSION);
  const hit = await cache.match(req, { ignoreSearch: req.mode === "navigate" });
  const refresh = fetch(req)
    .then((res) => { if (res.ok) cache.put(req, res.clone()); return res; })
    .catch(() => null);
  if (hit) {
    event.waitUntil(refresh);
    return hit;
  }
  const res = await refresh;
  return res ?? new Response("Offline", { status: 503, headers: { "Content-Type": "text/plain" } });
}

async function trim(cache, maxEntries) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - maxEntries; i++) await cache.delete(keys[i]);
}
