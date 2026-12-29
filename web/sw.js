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
const VERSION = "kcms-v33";
const STATIC = "kcms-static-v1";
const MEDIA = "kcms-media-v1";
const MAX_PHOTOS_CACHED = 500;

const SHELL = [
  "./", "index.html", "home.html", "club.html", "club-admin.html", "admin.html", "news.html", "campus.html", "other-clubs.html", "scholarships.html", "me.html", "help.html",
  "css/style.css",
  "js/config.js", "js/core.js", "js/login.js", "js/home.js", "js/club.js", "js/club-card.js", "js/reach.js", "js/team.js", "js/others-page.js", "js/scholarships-page.js",
  "js/club-admin.js", "js/club-admin-features.js", "js/admin.js", "js/media.js", "js/showcase.js",
  "js/news.js", "js/news-page.js", "js/charity.js", "js/club-admin-charity.js",
  "js/campus-places.js", "js/campus-model.js", "js/campus-trees.js", "js/campus-light.js", "js/campus-view.js", "js/trace.js", "js/campus-page.js", "js/club-admin-trace.js",
  "js/health.js", "js/club-admin-health.js", "js/girls.js", "js/club-admin-girls.js", "js/sport.js", "js/sport-manager.js", "js/club-admin-sport.js", "js/tournament.js",
  "js/kit.js", "js/boards.js", "js/science.js", "js/civics.js", "js/english.js", "js/club-admin-boards.js", "js/club-admin-more.js",
  "js/photos.js", "js/art.js", "js/welcome.js", "js/live.js", "js/search.js", "js/calendar.js", "js/charts.js", "js/events.js", "js/club-admin-live.js", "js/jump.js", "js/safety.js", "js/sample.js", "js/look.js", "js/me.js", "js/help.js", "js/help-page.js",
  "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png", "icons/favicon.png", "img/kcms-logo.svg", "img/kcms-mark.svg", "img/photos/kshs-sky.webp",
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

  if (url.pathname.includes("/storage/v1/object/public/") || url.hostname === "images.unsplash.com") {
    event.respondWith(cacheFirst(req, MEDIA, MAX_PHOTOS_CACHED));
  } else if (["fonts.gstatic.com", "fonts.googleapis.com", "cdn.jsdelivr.net"].includes(url.hostname)) {
    event.respondWith(cacheFirst(req, STATIC));
  } else if (url.origin === self.location.origin && url.hostname === "localhost") {
    event.respondWith(networkFirst(req));          // on your own computer, changes show at once
  } else if (url.origin === self.location.origin) {
    event.respondWith(staleWhileRevalidate(event, req));
  }
  // Everything else (Supabase database, logins) goes straight to the network.
});

async function cacheFirst(req, cacheName, maxEntries) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(req);
  if (hit) return hit;
  // Ask in "cors" mode first: the phone then counts the real size of the
  // file, not a much bigger guess, so far more photos fit.
  let res = null;
  if (req.mode === "no-cors") res = await fetch(req.url, { mode: "cors", credentials: "omit" }).catch(() => null);
  res ??= await fetch(req);
  if (res.ok || res.type === "opaque") {
    try { await cache.put(req, res.clone()); if (maxEntries) trim(cache, maxEntries); } catch { /* the phone is full: still show it */ }
  }
  return res;
}

async function networkFirst(req) {
  const cache = await caches.open(VERSION);
  try {
    const res = await fetch(req);
    if (res.ok) cache.put(req, res.clone());
    return res;
  } catch {
    return (await cache.match(req, { ignoreSearch: req.mode === "navigate" })) ?? new Response("Offline", { status: 503, headers: { "Content-Type": "text/plain" } });
  }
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

// ---- Phone notifications ----------------------------------------------
// The notify function sends { title, body, link }.
self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { title: event.data?.text() }; }
  event.waitUntil(self.registration.showNotification(data.title || "KCMS", {
    body: data.body || "",
    icon: "icons/icon-192.png",
    badge: "icons/icon-192.png",
    tag: data.id ? `n${data.id}` : undefined,
    data: { link: data.link || "home.html" },
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const link = event.notification.data?.link || "home.html";
  const url = new URL(link.startsWith("/") || /^[a-z][a-z0-9+.-]*:/i.test(link) ? "home.html" : link, self.registration.scope).href;
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const same = wins.find((w) => w.url === url) ?? wins[0];
    if (same) { await same.focus(); if (same.url !== url) return same.navigate(url); return; }
    return self.clients.openWindow(url);
  })());
});
