// KASTHIVO lightweight PWA Service Worker
// Network-first for HTML pages; stale-while-revalidate for static CSS/JS/fonts/images.
// Never caches Google Apps Script API requests, admin assets, or non-200/cross-origin responses.
const CACHE = "kasthivo-v2";
const CORE = [
  "./style.css?v=15",
  "./config.js?v=15",
  "./fonts/manrope.woff2",
  "./images/logo-mark.svg",
  "./favicon.svg"
];

const isExcludedPath = pathname => (
  /\/admin(?:\.html|\.js|\.css|-manifest\.webmanifest|\/)?$/i.test(pathname)
);

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).catch(() => {}));
  self.skipWaiting();
});

self.addEventListener("activate", e => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
  );
  self.clients.claim();
});

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (isExcludedPath(url.pathname)) return;

  if (req.mode === "navigate" || req.headers.get("accept")?.includes("text/html")) {
    e.respondWith(
      fetch(req).then(res => {
        if (res.ok && res.type === "basic") {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {});
        }
        return res;
      }).catch(() => caches.match(req).then(m => m || caches.match("./404.html")))
    );
    return;
  }

  e.respondWith(
    caches.match(req).then(cached => {
      const fresh = fetch(req).then(res => {
        if (res.ok && res.type === "basic") {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {});
        }
        return res;
      }).catch(() => cached);
      return cached || fresh;
    })
  );
});
