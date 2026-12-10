/* TercihLab — yerel sunucu (bağımlılıksız)
   Neden gerekli: service worker yalnızca http(s) üzerinden çalışır,
   file:// ile açılan sayfada PWA kurulamaz.
   Çalıştır: node sunucu.js   veya   start.bat */

const http = require("http");
const fs = require("fs");
const path = require("path");

const KOK = path.resolve(__dirname);
const PORT = Number(process.env.PORT) || 8765;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8"
};

http.createServer((istek, yanit) => {
  let yol;
  try {
    yol = decodeURIComponent(istek.url.split("?")[0]);
  } catch {
    yanit.writeHead(400); yanit.end("Kötü istek"); return;
  }
  if (yol.endsWith("/")) yol += "index.html";
  if (path.basename(yol) === "") yol = "index.html";

  const dosya = path.normalize(path.join(KOK, yol));
  if (dosya !== KOK && !dosya.startsWith(KOK + path.sep)) {
    yanit.writeHead(403); yanit.end("Yasak"); return;
  }

  fs.readFile(dosya, (hata, veri) => {
    if (hata) {
      yanit.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      yanit.end("404 — bulunamadı: " + yol);
      return;
    }
    yanit.writeHead(200, {
      "Content-Type": MIME[path.extname(dosya).toLowerCase()] || "application/octet-stream",
      "Cache-Control": "no-cache"
    });
    yanit.end(veri);
  });
}).listen(PORT, () => {
  console.log("TercihLab çalışıyor →  http://localhost:" + PORT);
  console.log("Durdurmak için: Ctrl+C");
});
