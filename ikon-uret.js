/* TercihLab ikon üretici — harici bağımlılık yok (sadece Node zlib).
   Çalıştır: node ikon-uret.js
   Çıktı: icon-192.png, icon-512.png, apple-touch-icon.png */

const zlib = require("zlib");
const fs = require("fs");
const path = require("path");

const KALIP = 4;            // 4x örnekleyerek kenarları yumuşat
const TEMEL = 512;          // nihai ikon boyutu

/* ---------------- PNG编码 ---------------- */
const CRC_TAB = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(b) {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = CRC_TAB[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function parca(tip, veri) {
  const t = Buffer.from(tip, "ascii");
  const govde = Buffer.concat([t, veri]);
  const uz = Buffer.alloc(4);
  uz.writeUInt32BE(veri.length, 0);
  const cr = Buffer.alloc(4);
  cr.writeUInt32BE(crc32(govde), 0);
  return Buffer.concat([uz, govde, cr]);
}

function pngYaz(genislik, yukseklik, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(genislik, 0);
  ihdr.writeUInt32BE(yukseklik, 4);
  ihdr[8] = 8;   // bit derinliği
  ihdr[9] = 6;   // RGBA
  ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;

  const satirlar = Buffer.alloc((genislik * 4 + 1) * yukseklik);
  for (let y = 0; y < yukseklik; y++) {
    satirlar[y * (genislik * 4 + 1)] = 0; // filtre: none
    rgba.copy(satirlar, y * (genislik * 4 + 1) + 1, y * genislik * 4, (y + 1) * genislik * 4);
  }

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    parca("IHDR", ihdr),
    parca("IDAT", zlib.deflateSync(satirlar, { level: 9 })),
    parca("IEND", Buffer.alloc(0))
  ]);
}

/* ---------------- Çizim ---------------- */
const G = TEMEL * KALIP;
const tuval = Buffer.alloc(G * G * 4);

function karistir(x, y, r, g, b, a) {
  if (x < 0 || y < 0 || x >= G || y >= G || a <= 0) return;
  const i = (y * G + x) * 4;
  const na = a / 255;
  const oa = tuval[i + 3] / 255;
  const ya = na + oa * (1 - na);
  if (ya <= 0) return;
  tuval[i]     = Math.round((r * na + tuval[i]     * oa * (1 - na)) / ya);
  tuval[i + 1] = Math.round((g * na + tuval[i + 1] * oa * (1 - na)) / ya);
  tuval[i + 2] = Math.round((b * na + tuval[i + 2] * oa * (1 - na)) / ya);
  tuval[i + 3] = Math.round(ya * 255);
}

function dikdortgen(x0, y0, w, h, r, [R, Gc, B]) {
  const x1 = x0 + w, y1 = y0 + h;
  const py0 = Math.max(0, Math.floor(y0 * KALIP)), py1 = Math.min(G, Math.ceil(y1 * KALIP));
  const px0 = Math.max(0, Math.floor(x0 * KALIP)), px1 = Math.min(G, Math.ceil(x1 * KALIP));
  const rr = r * KALIP;
  for (let y = py0; y < py1; y++) {
    for (let x = px0; x < px1; x++) {
      // köşe yarıçapı testi (üstel yumuşaklık ~1px)
      let ix = 0, iy = 0;
      if (rr > 0) {
        const cx = x / KALIP, cy = y / KALIP;
        const lx = Math.min(Math.max(cx, x0), x1);
        const ly = Math.min(Math.max(cy, y0), y1);
        let dx = 0, dy = 0;
        if (cx < x0 + r && cy < y0 + r) { dx = x0 + r - cx; dy = y0 + r - cy; }
        else if (cx > x1 - r && cy < y0 + r) { dx = cx - (x1 - r); dy = y0 + r - cy; }
        else if (cx < x0 + r && cy > y1 - r) { dx = x0 + r - cx; dy = cy - (y1 - r); }
        else if (cx > x1 - r && cy > y1 - r) { dx = cx - (x1 - r); dy = cy - (y1 - r); }
        if (dx || dy) {
          const d = Math.sqrt(dx * dx + dy * dy);
          if (d > r + 1) continue;
          if (d > r - 1) { ix = (d - (r - 1)) * 255; }
        }
      }
      karistir(x, y, R, Gc, B, 255 - ix);
    }
  }
}

function cizgi(x0, y0, x1, y1, kalinlik, renk) {
  const hx = x1 - x0, hy = y1 - y0;
  const len = Math.hypot(hx, hy) || 1;
  const adim = 0.5 / (len * KALIP);   // süper piksel uzayında ~0.5 px adımla
  for (let t = 0; t <= 1 + adim; t += adim)
    daire(x0 + hx * t, y0 + hy * t, kalinlik / 2, renk);   // uçlar da yuvarlanır
}

function ucgen(a, b, c, [R, Gc, B]) {
  const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]) * KALIP));
  const x1 = Math.min(G, Math.ceil(Math.max(a[0], b[0], c[0]) * KALIP));
  const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]) * KALIP));
  const y1 = Math.min(G, Math.ceil(Math.max(a[1], b[1], c[1]) * KALIP));
  const kenar = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const p = [x / KALIP, y / KALIP];
      const w0 = kenar(a, b, p), w1 = kenar(b, c, p), w2 = kenar(c, a, p);
      const ic = (w0 >= 0 && w1 >= 0 && w2 >= 0) || (w0 <= 0 && w1 <= 0 && w2 <= 0);
      if (ic) karistir(x, y, R, Gc, B, 255);
    }
  }
}

function daire(cx, cy, r, [R, Gc, B]) {
  const rad = r * KALIP;
  const mx = Math.round(cx * KALIP), my = Math.round(cy * KALIP);
  for (let oy = -Math.ceil(rad); oy <= Math.ceil(rad); oy++)
    for (let ox = -Math.ceil(rad); ox <= Math.ceil(rad); ox++)
      if (ox * ox + oy * oy <= rad * rad) karistir(mx + ox, my + oy, R, Gc, B, 255);
}

/* --- Tasarım: #1f4e79 zemin + yükselen çubuklar ve trend çizgisi --- */
const ZEMIN = [0x1f, 0x4e, 0x79];
const BEYAZ = [0xff, 0xff, 0xff];

dikdortgen(0, 0, TEMEL, TEMEL, 0, ZEMIN);

// çubuklar (taban çizgisi y=379)
dikdortgen(124, 299, 72, 80, 22, BEYAZ);
dikdortgen(220, 255, 72, 124, 22, BEYAZ);
dikdortgen(316, 207, 72, 172, 22, BEYAZ);

// trend çizgisi — çubukların üzerinde yükselen kırıklı çizgi
(() => {
  const N = [[148, 287], [256, 241], [364, 169]];
  for (let i = 0; i < N.length - 1; i++)
    cizgi(N[i][0], N[i][1], N[i + 1][0], N[i + 1][1], 15, BEYAZ);
  daire(364, 169, 17, BEYAZ);   // son değer vurgusu
})();

/* ---------------- Örnekleme + yaz ---------------- */
function kucult(sifir, boyut) {
  const oran = G / boyut;
  const cikti = Buffer.alloc(boyut * boyut * 4);
  for (let y = 0; y < boyut; y++) {
    for (let x = 0; x < boyut; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let j = 0; j < oran; j++) {
        for (let i = 0; i < oran; i++) {
          const si = ((y * oran + j) * G + (x * oran + i)) * 4;
          const sa = sifir[si + 3] / 255;
          r += sifir[si] * sa; g += sifir[si + 1] * sa; b += sifir[si + 2] * sa; a += sa;
        }
      }
      const n = oran * oran;
      const di = (y * boyut + x) * 4;
      if (a > 0) {
        cikti[di] = Math.round(r / a);
        cikti[di + 1] = Math.round(g / a);
        cikti[di + 2] = Math.round(b / a);
        cikti[di + 3] = Math.round((a / n) * 255);
      }
    }
  }
  return cikti;
}

const ciktilar = [
  ["icon-512.png", 512],
  ["icon-192.png", 192],
  ["apple-touch-icon.png", 180]
];

// --- görsel doğrulama: çizgi ve vurgu noktası gerçekten çizildi mi? ---
{
  const p = kucult(tuval, 512);
  const beyaz = (x, y) => { const i = (y * 512 + x) * 4; return p[i] > 200 && p[i + 1] > 200 && p[i + 2] > 200; };
  let cizgiPiksel = 0;
  for (let y = 250; y < 340; y++) for (let x = 140; x < 210; x++) if (beyaz(x, y)) cizgiPiksel++;
  let nokta = 0;
  for (let y = 155; y < 185; y++) for (let x = 350; x < 380; x++) if (beyaz(x, y)) nokta++;
  console.log("çizgi bölgesi beyaz piksel:", cizgiPiksel, "| vurgu noktası:", nokta);
  let minX = 1e9, minY = 1e9, maxX = -1, maxY = -1;
  for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) if (beyaz(x, y)) {
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  console.log(`beyaz sınır kutusu: x ${minX}..${maxX}  y ${minY}..${maxY}  (merkez: ${Math.round((minX + maxX) / 2)}, ${Math.round((minY + maxY) / 2)})`);
  if (cizgiPiksel < 50 || nokta < 200) { console.error("HATA: trend çizgisi çizilmemiş"); process.exit(1); }
}

ciktilar.forEach(([dosya, boyut]) => {
  const piksel = kucult(tuval, boyut);
  fs.writeFileSync(path.join(__dirname, dosya), pngYaz(boyut, boyut, piksel));
  console.log("yazıldı:", dosya, boyut + "x" + boyut);
});
