// look.html?as=student opens the sample school without the login (see sample.js).
// A browser that was here before may keep older files, so those go first.
const who = new URLSearchParams(location.search).get("as") || "student";
try {
  if ("serviceWorker" in navigator && !(await caches.match(new URL("js/look.js", document.baseURI)))) {
    for (const reg of await navigator.serviceWorker.getRegistrations()) await reg.unregister();
    for (const key of await caches.keys()) if (key.startsWith("kcms-")) await caches.delete(key);
  }
} catch { /* private window: nothing kept */ }
location.replace(`index.html?look=${encodeURIComponent(who)}`);
