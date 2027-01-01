/* Service Worker：讓網站可離線開啟最近一次的資料，並加快載入。
   頁面與程式：優先連網，沒網路才用快取；data/ 資料亦優先連網，沒網路才用快取。 */
const V = "v4", SHELL = "shell-" + V, DATA = "data-" + V;
const FILES = ["./", "index.html", "analysis.html", "portfolio.html", "track.html", "status.html", "base.css", "judge.js", "adj.js", "tech.js", "pwa.js", "theme.css", "theme.js",
  "manifest.webmanifest", "icon-192.png", "icon-512.png", "apple-touch-icon.png"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(SHELL).then(c => Promise.allSettled(FILES.map(f => c.add(f)))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== SHELL && k !== DATA).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("message", e => {
  if (e.data && e.data.type === "UPDATE")
    e.waitUntil(self.registration.update());
});
self.addEventListener("fetch", e => {
  const r = e.request;
  if (r.method !== "GET") return;
  const u = new URL(r.url);
  if (u.origin !== location.origin) return;
  e.respondWith(u.pathname.includes("/data/") ? netFirst(r) : shellNetworkFirst(r));
});
async function netFirst(req) {
  const c = await caches.open(DATA);
  try {
    const res = await fetch(req, { cache: "no-cache" });
    if (res.ok) c.put(req, res.clone());
    return res;
  } catch (err) {
    const hit = await c.match(req);
    if (hit) return hit;
    throw err;
  }
}
async function shellNetworkFirst(req) {
  const c = await caches.open(SHELL);
  const hit = await c.match(req, { ignoreSearch: true });
  try {
    const res = await fetch(req);
    if (res.ok) c.put(req, res.clone());
    return res;
  } catch (_) {
    if (hit) return hit;
    return new Response("目前離線，而且這個頁面還沒有被快取。", { status: 503, headers: { "Content-Type": "text/plain;charset=utf-8" } });
  }
}
