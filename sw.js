/* Atlas service worker — offline-first app shell.
   Cache-first for the shell/CSS/JS; network-first (cache fallback) for data,
   so the co-pilot's fresh `intel` wins online but you're never stranded offline.

   NAVIGATIONS are special-cased: we always serve the cached app shell ("./") and
   never a redirect. The host (Cloudflare Pages) 307-redirects "/index.html" → "/",
   and a service worker that returns a *redirected* response to a navigation makes
   the installed PWA fail to launch (net::ERR_FAILED). Serving "./" sidesteps that
   entirely — and rescues already-installed apps whose start_url was "/index.html". */
const CACHE = "atlas-v27";   // bump on any shell change (index.html / css / js) so clients re-cache
const SHELL = [
  "./",                       // canonical document — NOT "./index.html" (the host redirects it)
  "./css/app.css",
  "./js/app.js", "./js/core.js", "./js/today.js", "./js/trips.js", "./js/wizard.js", "./js/journey.js", "./js/geo.js", "./js/money.js", "./js/copilot.js", "./js/sync.js", "./js/survive.js", "./js/plan.js", "./js/phrasebook.js", "./js/prep.js", "./js/docs.js", "./js/push.js",
  "./js/discovery.js", "./js/borders.js", "./js/journal.js", "./js/wrapped.js", "./js/settings.js", "./js/share.js",
  "./data/trips.js",
  "./manifest.webmanifest", "./icons/icon.svg"
];

self.addEventListener("install", e => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).catch(() => {})); // tolerate a missing file during dev
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;

  // Page navigations (incl. the installed PWA's launch): serve the cached shell,
  // falling back to the canonical "./" on the network — never the redirecting URL.
  if (req.mode === "navigate") {
    e.respondWith(caches.match("./").then(c => c || fetch("./")).catch(() => caches.match("./")));
    return;
  }

  const isData = req.url.includes("/data/");
  if (isData) {
    // network-first: fresh intel wins online, cache covers you offline
    e.respondWith(fetch(req)
      .then(r => { if (r && r.ok) { const cp = r.clone(); caches.open(CACHE).then(c => c.put(req, cp)); } return r; })
      .catch(() => caches.match(req)));
  } else {
    // cache-first for the shell; only ever cache clean (ok, non-redirected) responses
    e.respondWith(caches.match(req).then(c => c || fetch(req).then(r => {
      if (r && r.ok && !r.redirected && r.type === "basic") { const cp = r.clone(); caches.open(CACHE).then(ca => ca.put(req, cp)); }
      return r;
    })));
  }
});

/* ---- Web Push: show the co-pilot's notification, focus the app on tap ---- */
self.addEventListener("push", e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { body: e.data ? e.data.text() : "" }; }
  const title = d.title || "Atlas";
  e.waitUntil(self.registration.showNotification(title, {
    body: d.body || "",
    icon: "./icons/icon.svg", badge: "./icons/icon.svg",
    tag: d.tag, data: { url: d.url || "./" }
  }));
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || "./";
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(cs => {
    for (const c of cs) if ("focus" in c) return c.focus();
    if (self.clients.openWindow) return self.clients.openWindow(url);
  }));
});
