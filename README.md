# TercihLab — KPSS Tercih Simülasyonu

**Canlı uygulama: [ozdemirahmetyusuf73-beep.github.io/tercihlab](https://ozdemirahmetyusuf73-beep.github.io/tercihlab/)**

KPSS merkezi yerleştirme için tercih simülasyonu. Gerçek ÖSYM kadro/kesin yerleştirme verisiyle
çalışır; hedef döneme ait veri yoksa geçmiş dönemlerden projekte eder (tek akıllı mod).

## Özellikler

- **Gerçek ÖSYM verisi** — 695 kadro, 5 dönem (2024/1 … 2026/1), kadro kodu · nitelik · istihdam ·
  hizmet sınıfı · iller dahil
- **Geçme olasılığı** — beklenen taban + oynaklık + kontenjan trendinden lojistik tahmin;
  "kaç puan lazım" eşik analizi (%50 / %85 / %95)
- **Tek tık optimum liste** — dengeli / garanti / iddialı planlar; riskli → gerçekçi → garanti sırası,
  kurum başına en fazla 2 tercih
- **Monte Carlo** — 5.000 çekiliş, ortak piyasa şoku (ρ = 0,45); analitik hesapla karşılaştırmalı
- **Rekabet senaryosu** — taban puanları ±X kaydırılabilir; puan artışı senaryosu
- **Kadro detayı** — zaman serisi grafiği, dönem tablosu, canlı eşik hesabı
- **Kadro kıyası** — 3 kadroya kadar karşılaştırma tablosu
- **Beklenen taban histogramı** — puanınızın dağılımdaki yeri
- **Tercih yönetimi** — sürükle-bırak sıralama, toplu dönem girişi, JSON yedek, CSV indirme
- **PWA** — mobilde Ana ekrana ekle, masaüstünde uygulama olarak kur; çevrimdışı çalışır
- Karanlık tema · klavye kısayolları (1–4, ?, Esc) · ilk çalıştırma rehberi

## Kurulum (son kullanıcı)

### Telefonda (Android / iPhone)
1. Uygulamayı **Chrome/Samsung Internet/Safari** ile aç
2. Android Chrome → sağ üstteki **⋮ → Ana ekrana ekle / Uygulamayı yükle**
3. iPhone Safari → **Paylaş → Ana Ekrana Ekle**

### Bilgisayarda (Chrome / Edge)
1. Adres çubuğundaki **kurulum simgesine** (⊕) veya **⋮ → Uygulama olarak yükle**

## Teknik

| Dosya | Görev |
|---|---|
| `index.html` + `style.css` | Arayüz, `#1f4e79` teması, karanlık mod |
| `app.js` | Tüm mantık: olasılık, öneri, Monte Carlo, senaryolar |
| `data.js` | Üretilmiş ÖSYM veri seti (veri-hazirla.js ile) |
| `veri-hazirla.js` | `kadroatlasi.com.tr` kaynaklarından veri hattı |
| `sw.js` + `manifest.json` | PWA kabuğu (stale-while-revalidate önbellek) |
| `sunucu.js` + `start.bat` | Yerel test sunucusu (port 8765) |

Yerel test: `start.bat` → http://localhost:8765/

Veri güncelleme: `node veri-hazirla.js` → `data.js` yeniden üretilir.

## Gizlilik

Verileriniz yalnızca **kendi cihazınızda** (localStorage) saklanır; hiçbir sunucuya gönderilmez,
hiçbir izleyici/analiz çipi yoktur. Ayrıntılar: uygulama içindeki künye.

## Lisans

MIT
