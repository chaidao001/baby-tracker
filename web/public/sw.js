// Everything needed offline lives next to the app. Never cache profiles or external requests.
const version = "cubby-v13";
const files = [
  "./", "./index.html", "./manifest.webmanifest", "./app.css", "./app.js", "./updates.js",
  "./growth.js", "./store.js", "./sharing.js","./vault.js","./access.js", "./nara.js", "./activities.js", "./tracker.js", "./assets/nara-example.csv", "./chart.js", "./icons.js",
  "./assets/standards.csv", "./assets/mark.svg",
  "./assets/icon-180.png", "./assets/icon-192.png", "./assets/icon-512.png"
];
self.addEventListener("install", event => event.waitUntil((async () => {
  const cache = await caches.open(version);
  await cache.addAll(files.map(path => new Request(path, {cache:"reload"})));
  // Switch only after every file has downloaded. Open pages decide when
  // they can safely reload without discarding an in-progress form.
  await self.skipWaiting();
})()));
self.addEventListener("activate", event => event.waitUntil((async () => {
  for (const key of await caches.keys()) {
    if (key.startsWith("cubby-v") && key !== version) await caches.delete(key);
  }
  await self.clients.claim();
})()));
// Fetch each page, stylesheet, script and asset from the site first. Only
// the complete installation is used for fallback, never partial downloads.
const appFiles = new Set(files.map(path => new URL(path,self.registration.scope).href));
self.addEventListener("message",event => {
  if (event.data === "cubby-load-policy") event.ports[0]?.postMessage("network-first");
});

async function liveOrOffline(request) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(),8000);
  try {
    const live = await fetch(request,{cache:"no-store",signal:controller.signal});
    if (live.status < 500) return live;
    const cache = await caches.open(version);
    return await cache.match(request,{ignoreSearch:true}) || live;
  } catch (err) {
    const cache = await caches.open(version);
    const saved = await cache.match(request,{ignoreSearch:true});
    if (saved) return saved;
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}
self.addEventListener("fetch", event => {
  const {request} = event;
  if (request.method !== "GET" || !appFiles.has(request.url.split("?")[0])) return;
  event.respondWith(liveOrOffline(request));
});
