/* TercihLab — service worker
   Uygulama kabuğunu önbelleğe alır; çevrimdışı çalışmayı sağlar. */

const ONMEK = "tercihlab-v2";

const KABUK = [
  "./",
  "./index.html",
  "./style.css",
  "./app.js",
  "./data.js",
  "./manifest.json",
  "./icon-192.png",
  "./icon-512.png",
  "./apple-touch-icon.png"
];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(ONMEK)
      .then((c) => Promise.all(KABUK.map((u) => c.add(u).catch(() => null))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((anahtarlar) => Promise.all(
        anahtarlar.filter((k) => k !== ONMEK).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const istek = e.request;
  if (istek.method !== "GET") return;
  if (new URL(istek.url).origin !== self.location.origin) return;

  // Sayfa gezinmeleri: önce ağ, çevrimdışıysa önbellekten kabuk
  if (istek.mode === "navigate") {
    e.respondWith(
      fetch(istek)
        .then((yanit) => {
          const kopya = yanit.clone();
          caches.open(ONMEK).then((c) => c.put("./index.html", kopya));
          return yanit;
        })
        .catch(() => caches.match("./index.html").then((b) => b || caches.match("./")))
    );
    return;
  }

  // Diğer her şey: stale-while-revalidate — önce önbellekten anında ver,
  // arka planda ağı sorgulayıp önbelleği tazele. Böylece güncelleme bir sonraki
  // açılışta gelir ama açılış hiçbir zaman önbelleğe bağlı gecikmez.
  e.respondWith(
    caches.match(istek).then((bulunan) => {
      const ag = fetch(istek).then((yanit) => {
        if (yanit && yanit.status === 200 && yanit.type === "basic") {
          const kopya = yanit.clone();
          caches.open(ONMEK).then((c) => c.put(istek, kopya));
        }
        return yanit;
      }).catch(() => bulunan);
      return bulunan || ag;
    })
  );
});
