/* TercihLab — KPSS tercih simülasyonu */

const ANAHTAR = "tercihlab.v1";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const norm = (s) => String(s ?? "").toLocaleLowerCase("tr-TR").trim();

function sayiOku(s) {
  const n = parseFloat(String(s ?? "").replace(/\s/g, "").replace(",", "."));
  return Number.isNaN(n) ? null : n;
}
function sayiYaz(n, basamak = 2) {
  if (n == null || Number.isNaN(n)) return "—";
  return n.toFixed(basamak).replace(".", ",");
}
/** Olasılığı yüzde olarak yazar; uç değerlerde yuvarlama yanılgısını önlemek için
 *  %0,5–%99,5 aralığının dışında bir basamak gösterir. */
function yuzde(n) {
  const y = n * 100;
  if (y >= 99.95) return "%100";       // 99,9999 → "%100,0" gibi yanıltıcı yazılmasın
  if (y <= 0.05) return "%0";
  if ((y > 99.4 && y < 100) || (y > 0 && y < 0.6))
    return "%" + y.toFixed(1).replace(".", ",");
  return "%" + Math.round(y);
}

/* ---------------- Durum ---------------- */
let db = null;

/** data.js sürümü. Değiştiğinde (yeni alan/kolon eklendiğinde) kayıtlı kadrolar
 *  otomatik olarak taze ÖSYM verisiyle değiştirilir; profil/tercih/ayarlar korunur. */
const VERI_SURUMU = 2;

function varsayilanDB() {
  return {
    profil: { turu: "Önlisans", puan: 75.63, alan: "Genel", yil: "", sehir: "", belgeler: ["6225", "6506"], program: "makine" },
    ayarlar: {
      donem: (typeof HEDEF_DONEM !== "undefined" ? HEDEF_DONEM : "2026/2"),
      hazirlik: false,        // tercih penceresi kapalıyken araçları yine de açma
      tema: "acik",
      sonYedek: null,
      veriSurumu: VERI_SURUMU
    },
    kadrolar: KADROLAR_BASLANGIC.map((k, i) => ({ id: "k" + (i + 1), ...k })),
    tercih: []
  };
}

/** Eski yıl anahtarlı (2023/2024/2025) temsilî kaydı algılar → yenisiyle değiştirir. */
function eskiFormatMi(kadrolar) {
  return (kadrolar || []).some(k =>
    Object.keys(k.puanlar || {}).some(a => /^\d{4}$/.test(a)));
}

function yukle() {
  try {
    const ham = localStorage.getItem(ANAHTAR);
    if (ham) {
      const v = JSON.parse(ham);
      if (v && Array.isArray(v.kadrolar)) {
        const bos = varsayilanDB();
        const eskiSurum = v.ayarlar ? v.ayarlar.veriSurumu : null;   // kayıtlı sürüm
        db = { ...bos, ...v };
        if (!db.profil) db.profil = bos.profil;
        else {
          // Kullanıcı hiç puan girmemişse → TercihLab varsayılan profilini uygula
          // (Önlisans · 75.63 · Bilg. İşletmenliği 6225 · B ehliyet 6506 · Makine 3366)
          if (db.profil.puan == null) {
            db.profil.turu = bos.profil.turu;
            db.profil.puan = bos.profil.puan;
            db.profil.sehir = bos.profil.sehir;
            if (!db.profil.belgeler) db.profil.belgeler = bos.profil.belgeler;
            if (db.profil.program === undefined) db.profil.program = bos.profil.program;
          } else {
            if (!db.profil.belgeler) db.profil.belgeler = bos.profil.belgeler;     // eski profile belgeleri ekle
            if (db.profil.program === undefined) db.profil.program = bos.profil.program;
          }
        }
        db.profil = { ...bos.profil, ...(v.profil || {}) };
        db.ayarlar = { ...bos.ayarlar, ...(v.ayarlar || {}) };
        delete db.ayarlar.mod;          // tek mod: mod seçimi artık yok
        db.tercih = Array.isArray(v.tercih) ? v.tercih : [];

        // Eski temsilî veri varsa gerçek ÖSYM verisiyle değiştir (profil/tercih korunur)
        if (eskiFormatMi(db.kadrolar)) {
          db.kadrolar = bos.kadrolar;
          db.tercih = db.tercih.filter(id => db.kadrolar.some(k => k.id === id));
        }

        // Veri dosyası yeni alanlarla güncellendiyse (kodlar, istihdam, iller...) kadroları tazele
        if (eskiSurum !== VERI_SURUMU) {
          db.kadrolar = bos.kadrolar;
          db.tercih = db.tercih.filter(id => db.kadrolar.some(k => k.id === id));
          db.ayarlar.veriSurumu = VERI_SURUMU;
          localStorage.setItem(ANAHTAR, JSON.stringify(db));   // taze veriyi hemen yaz
        }
        return;
      }
    }
  } catch (e) { /* bozuk kayıt → örnek veriye dön */ }
  db = varsayilanDB();
}

function kaydet() {
  localStorage.setItem(ANAHTAR, JSON.stringify(db));
}

function kadroBul(id) { return db.kadrolar.find(k => k.id === id) || null; }

function yeniId() {
  let n = db.kadrolar.length + 1;
  while (db.kadrolar.some(k => k.id === "k" + n)) n++;
  return "k" + n;
}

/* ---------------- Simülasyon motoru ---------------- */
const KISIT = (v, alt, ust) => Math.max(alt, Math.min(ust, v));

/** Bir kadro için geçme olasılığını hesaplar — TEK akıllı mod.
 *
 *  Kural: hedef dönemde gerçek değer varsa o kullanılır, yoksa geçmişten projekte edilir.
 *    · Taban puanı girildiyse  → eşik gibi davranır (sigma 0,9 → neredeyse kesin)
 *    · Yalnız kontenjan girildiyse → kontenjan etkisi gerçek değerle hesaplanır, taban tahmin edilir
 *    · Hiç veri yoksa           → son dönem + eğilim × 0,6, geçmiş kontenjan trendiyle
 *
 *  Hedef dönem, geçmiş seriden HER ZAMAN çıkarılır; aksi halde tahmin kendi kendini besler.
 */
function hesapla(kadro, puan) {
  const hedef = db.ayarlar.donem;

  const tumYillar = Object.keys(kadro.puanlar || {}).sort();
  const yillar = tumYillar.filter(y => y !== hedef);
  const degerler = yillar.map(y => kadro.puanlar[y]).filter(v => typeof v === "number");
  if (!degerler.length) return null;

  const ilk = degerler[0];
  const son = degerler[degerler.length - 1];
  const ort = degerler.reduce((a, b) => a + b, 0) / degerler.length;
  const std = Math.sqrt(degerler.reduce((a, b) => a + (b - ort) ** 2, 0) / degerler.length);

  // Yıllık ortalama değişim → hafif trend projeksiyonu
  const egilim = degerler.length > 1 ? (son - ilk) / (degerler.length - 1) : 0;
  const tahminTaban = son + egilim * 0.6;

  // Hedef dönemin bilinen değerleri (varsa)
  const hedefPuan = kadro.puanlar ? kadro.puanlar[hedef] : null;
  const hedefKont = kadro.kontenjan ? kadro.kontenjan[hedef] : null;
  const hedefPuanVar = typeof hedefPuan === "number";
  const hedefKontVar = typeof hedefKont === "number";

  // Geçmiş kontenjan serisi (hedef dönem hariç)
  const kYillar = Object.keys(kadro.kontenjan || {}).filter(y => y !== hedef).sort();
  const kDegerler = kYillar.map(y => kadro.kontenjan[y]).filter(v => typeof v === "number" && v > 0);
  const kOrt = kDegerler.length ? kDegerler.reduce((a, b) => a + b, 0) / kDegerler.length : 0;

  let kontEtkisi = 0;
  if (hedefKontVar && kOrt > 0) {
    // Kontenjan gerçek → geçmiş ortalamasına göre düzelt (artan kontenjan tabanı düşürür)
    kontEtkisi = KISIT((hedefKont - kOrt) / kOrt * 8, -8, 8);
  } else if (kDegerler.length >= 2) {
    const kSon = kDegerler[kDegerler.length - 1];
    const kOnceki = kDegerler[kDegerler.length - 2];
    if (kOnceki > 0) kontEtkisi = KISIT(((kSon - kOnceki) / kOnceki) * 8, -4, 4);
  }

  let beklenenTaban, sigma;
  // KPSS taban puanı 0–100 aralığındadır; trend projeksiyonu bu sınırların
  // dışına çıkarsa (ör. sert düşüş serisi) sınırda tut ki olasılık anlamsızlaşmasın.
  const projeksiyon = KISIT(tahminTaban, 0, 100);
  if (hedefPuanVar) {
    beklenenTaban = KISIT(hedefPuan, 0, 100);   // gerçek taban → eşik gibi davran
    sigma = 0.9;
  } else {
    beklenenTaban = KISIT(projeksiyon - kontEtkisi, 0, 100);
    sigma = 3.2 + std * 0.6;        // oynak kadrolarda belirsizlik artar
  }

  const esikDegeri = KISIT(beklenenTaban + tabanKaydir, 0, 100);   // rekabet senaryosu
  const delta = puan - esikDegeri;
  const p = 1 / (1 + Math.exp(-delta / sigma));
  const kesinMi = hedefPuanVar;
  const eksik = !hedefPuanVar && !hedefKontVar;

  return {
    p, beklenenTaban, esikDegeri, delta, sigma, son, ilk, std, egilim, kontEtkisi,
    yillar, tahminTaban: projeksiyon, kesinMi, eksik,
    hedefPuanVar, hedefKontVar, hedefKont, hedefPuan: hedefPuanVar ? hedefPuan : null
  };
}

function kategori(p) {
  if (p >= 0.75) return { kod: "garanti", ad: "Garanti", rozet: "yesil" };
  if (p >= 0.45) return { kod: "gercekci", ad: "Gerçekçi", rozet: "sari" };
  return { kod: "riskli", ad: "Riskli", rozet: "kirmizi" };
}

/* ---------------- Geri sayım ---------------- */
function tarihCoz(s) {
  const p = String(s || "").split("-").map(Number);
  if (p.length !== 3 || p.some(n => !Number.isFinite(n))) return null;
  return new Date(p[0], p[1] - 1, p[2]);
}

function geriSayimKur() {
  const t = (typeof TERCIH_TARIHLERI !== "undefined") ? TERCIH_TARIHLERI : null;
  const gun = 86400000;
  const bugun = new Date();
  bugun.setHours(0, 0, 0, 0);

  const bas = t ? tarihCoz(t.baslangic) : null;
  const bit = t ? tarihCoz(t.bitis) : null;
  if (!bas || !bit) return;

  const aylar = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran",
    "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
  const kisa = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];
  const aralik = bas.getDate() === bit.getDate() && bas.getMonth() === bit.getMonth()
    ? `${bas.getDate()} ${aylar[bas.getMonth()]}`
    : bas.getMonth() === bit.getMonth()
      ? `${bas.getDate()}–${bit.getDate()} ${aylar[bas.getMonth()]}`
      : `${bas.getDate()} ${kisa[bas.getMonth()]} – ${bit.getDate()} ${kisa[bit.getMonth()]}`;

  const donemAdi = t.donem || "";
  $("geriSayimEtiket").textContent = `${donemAdi} Tercihleri · ${aralik}`;

  let hedef, etiket;
  if (bugun < bas) {
    hedef = bas; etiket = "başlamasına";
  } else if (bugun <= bit) {
    hedef = bit; etiket = "bitmesine";
  } else {
    // Tarih geçti → bir sonraki yılın aynı dönemine sar (yeni takvim gelene kadar)
    hedef = new Date(bas.getFullYear() + 1, bas.getMonth(), bas.getDate());
    etiket = "başlamasına";
  }

  const kalan = Math.round((hedef - bugun) / gun);
  $("geriSayimGun").textContent = (kalan === 0 && etiket === "bitmesine") ? "Bugün" : String(kalan);
  $("geriSayimMetin").textContent = (kalan === 0 && etiket === "bitmesine")
    ? "son gün"
    : "gün " + etiket;
  $("geriSayim").classList.toggle("bitti", etiket === "bitmesine");
}

/* ---------------- Sekmeler ---------------- */
function sekmeAc(ad) {
  document.querySelectorAll("nav button").forEach(b => b.classList.toggle("active", b.dataset.tab === ad));
  document.querySelectorAll(".tab").forEach(s => s.classList.toggle("active", s.id === "tab-" + ad));
  if (ad === "simulasyon") simCiz();
  if (ad === "tercih") tercihCiz();
  if (ad === "kadrolar") kadroCiz();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

document.querySelectorAll("nav button").forEach(b => b.addEventListener("click", () => sekmeAc(b.dataset.tab)));
document.addEventListener("click", (e) => {
  const l = e.target.closest("[data-tab-link]");
  if (l) { e.preventDefault(); sekmeAc(l.dataset.tabLink); }
});

/* ---------------- Profil ---------------- */
function selectDoldur(el, degerler, secili) {
  el.innerHTML = degerler.map(d =>
    `<option value="${esc(d)}"${d === secili ? " selected" : ""}>${esc(d)}</option>`).join("");
}

/* ---------------- Öncelikli şehir seçici ---------------- */
/** Verideki tüm iller (küçük/büyük harf tekilli). */
function illerListesi() {
  const kum = new Set();
  db.kadrolar.forEach(k => (k.iller || []).forEach(i => kum.add(i)));
  return [...kum].sort(trSirala);
}

function pSehirSecimleri() {
  return ($("pSehir").value || "").split(/[,;]/).map(s => s.trim()).filter(Boolean);
}

function pSehirYaz(secimler) {
  $("pSehir").value = secimler.join(", ");
  pSehirCiz();
}

/** Seçili illeri rozet olarak çiz + ızgaradaki butonları eşitle. */
function pSehirCiz() {
  const secimler = pSehirSecimleri();
  $("pSehirSecilen").innerHTML = secimler.length
    ? secimler.map(s =>
        `<span class="chip-sec">${esc(s)}<button type="button" data-cikar="${esc(s)}" aria-label="${esc(s)} şehrini kaldır">×</button></span>`).join("")
    : `<span class="sehir-bos">Henüz il seçilmedi — tüm iller gösterilecek.</span>`;
  $("pSehirTemizle").hidden = !secimler.length;

  const kum = new Set(secimler.map(norm));
  $("pSehirIzgara").querySelectorAll("button[data-il]").forEach(b => {
    const secili = kum.has(norm(b.dataset.il));
    b.classList.toggle("secili", secili);
    b.setAttribute("aria-pressed", secili ? "true" : "false");
  });
}

/** Iller ızgarasını kur (profil formu her açıldığında çağrılır). */
function pSehirKur() {
  $("pSehirIzgara").innerHTML = illerListesi()
    .map(i => `<button type="button" class="sehir-btn" data-il="${esc(i)}" aria-pressed="false">${esc(i)}</button>`).join("");
  pSehirCiz();
}

$("pSehirAc").addEventListener("click", () => {
  const panel = $("pSehirPanel");
  const acik = panel.hidden;
  panel.hidden = !acik;
  $("pSehirAc").setAttribute("aria-expanded", acik ? "true" : "false");
  if (acik) $("pSehirAra").focus();
});

$("pSehirAra").addEventListener("input", (e) => {
  const q = norm(e.target.value);
  $("pSehirIzgara").querySelectorAll("button[data-il]").forEach(b => {
    b.hidden = q ? !norm(b.dataset.il).includes(q) : false;
  });
});

$("pSehirIzgara").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-il]");
  if (!b) return;
  const il = b.dataset.il;
  const secimler = pSehirSecimleri();
  const i = secimler.findIndex(s => norm(s) === norm(il));
  if (i >= 0) secimler.splice(i, 1);
  else secimler.push(il);
  pSehirYaz(secimler);
});

$("pSehirSecilen").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-cikar]");
  if (!b) return;
  pSehirYaz(pSehirSecimleri().filter(s => s !== b.dataset.cikar));
});

$("pSehirTemizle").addEventListener("click", () => pSehirYaz([]));

function profilFormKur() {
  const p = db.profil;
  selectDoldur($("pTuru"), KPSS_TURLERI, p.turu);
  $("pAlan").innerHTML = Object.entries(ALANLAR)
    .map(([k, v]) => `<option value="${k}"${k === p.alan ? " selected" : ""}>${k === "Genel" ? "Genel" : k + " — " + esc(v)}</option>`).join("");
  $("pPuan").value = p.puan != null ? sayiYaz(p.puan) : "";
  $("pYil").value = p.yil || "";
  $("pSehir").value = p.sehir || "";
  pSehirKur();                                  // şehir ızgarası + rozetler
  const belgeler = p.belgeler || [];
  $("pBilgisayar").checked = belgeler.includes("6225");
  $("pEhliyet").checked = belgeler.includes("6506");
  $("pProgram").value = p.program || "";
  alanGuncelle();
}

function alanGuncelle() {
  const lisans = $("pTuru").value === "Lisans";
  $("pAlan").disabled = !lisans;
  $("pAlan").style.opacity = lisans ? 1 : 0.5;
  // Mezuniyet programı yalnızca Önlisans'ta anlamlı (3xxx kodları)
  const onl = $("pTuru").value === "Önlisans";
  $("pProgram").disabled = !onl;
  $("pProgram").style.opacity = onl ? 1 : 0.5;
}

$("pTuru").addEventListener("change", alanGuncelle);

$("profilForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const puan = sayiOku($("pPuan").value);
  const msg = $("profilMsg");

  if (puan == null || puan < 0 || puan > 100) {
    msg.textContent = "Geçerli bir puan girin (0–100).";
    msg.className = "msg hata";
    return;
  }

  const belgeler = [];
  if ($("pBilgisayar").checked) belgeler.push("6225");
  if ($("pEhliyet").checked) belgeler.push("6506");

  db.profil = {
    turu: $("pTuru").value,
    puan,
    alan: $("pAlan").disabled ? "Genel" : $("pAlan").value,
    yil: $("pYil").value,
    sehir: $("pSehir").value.trim(),
    belgeler,
    program: $("pProgram").disabled ? "" : $("pProgram").value
  };
  kaydet();
  // Filtre varsayılanını yeni KPSS türüne eşitle (puan türleri kıyaslanamaz)
  if ($("fTuru")) $("fTuru").value = db.profil.turu;
  msg.textContent = "Profil kaydedildi. Simülasyona geçebilirsiniz ✓";
  msg.className = "msg ok";
  simOzetGuncelle();
  simCiz();
  tercihCiz();
});

function gecerliPuan() {
  if (db.profil && db.profil.puan != null) return db.profil.puan;
  return null;
}

function simOzetGuncelle(gerceklenen) {
  const p = gecerliPuan();
  const el = $("simOzet");
  const adet = gerceklenen ?? db.kadrolar.length;
  const hedef = db.ayarlar.donem;
  const { verili, toplam } = hedefVeriSay();
  const veriDurum = verili === 0
    ? `hedef ${hedef}: veri yok — tahmin`
    : `hedef ${hedef}: ${verili}/${toplam} kadro gerçek veriyle`;

  if (p == null) {
    el.innerHTML = `<strong>Puanınız girilmemiş.</strong> <a href="#" data-tab-link="profil">Profil sekmesinden</a> puanınızı yazın — simülasyon çalışmaya başlasın.`;
  } else {
    el.innerHTML = `KPSS <strong>${esc(db.profil.turu)}</strong> puanınız: <strong>${sayiYaz(p)}</strong>` +
      (artisDegeri() > 0 ? ` (+${sayiYaz(artisDegeri(), 1)} senaryo)` : "") +
      ` — ${adet} uygun kadro için olasılık hesaplandı.` +
      ` <span class="ozet-mod">${esc(veriDurum)}</span>`;
  }
}

/* ---------------- Senaryo ---------------- */
let artis = 0;
let tabanKaydir = 0;        // rekabet senaryosu: tüm beklenen tabanlar ±X puan
function artisDegeri() { return artis; }

function senaryoKur() {
  const guncelle = (v, diger) => {
    artis = parseFloat(v);
    $("senaryoDeger").textContent = "+" + sayiYaz(artis, 1);
    $("senaryoDeger2").textContent = "+" + sayiYaz(artis, 1);
    $("senaryo").value = v;
    $("senaryo2").value = v;
    simCiz();
    tercihCiz();
  };
  $("senaryo").addEventListener("input", e => guncelle(e.target.value));
  $("senaryo2").addEventListener("input", e => guncelle(e.target.value));

  const tabanGuncelle = (v) => {
    tabanKaydir = parseFloat(v) || 0;
    $("tabanSenDeger").textContent =
      (tabanKaydir > 0 ? "+" : tabanKaydir < 0 ? "−" : "±") + sayiYaz(Math.abs(tabanKaydir), 1);
    simCiz();
    tercihCiz();
  };
  $("tabanSenaryo").addEventListener("input", e => tabanGuncelle(e.target.value));
}

/* ---------------- Simülasyon modu + hedef dönem ---------------- */
function donemAnahtarlari() {
  const kum = new Set();
  db.kadrolar.forEach(k => {
    Object.keys(k.puanlar || {}).forEach(y => kum.add(y));
    Object.keys(k.kontenjan || {}).forEach(y => kum.add(y));
  });
  kum.add(db.ayarlar.donem);
  return [...kum].sort();
}

function hedefDonemDoldur() {
  const el = $("hedefDonem");
  const list = donemAnahtarlari();
  el.innerHTML = list.map(d =>
    `<option value="${esc(d)}"${d === db.ayarlar.donem ? " selected" : ""}>${esc(d)}</option>`).join("");
}

/** Kesin modda hedef döneme ait veri olan kadro sayısı. */
function hedefVeriSay() {
  const h = db.ayarlar.donem;
  let verili = 0;
  db.kadrolar.forEach(k => {
    const p = k.puanlar && typeof k.puanlar[h] === "number";
    const c = k.kontenjan && typeof k.kontenjan[h] === "number";
    if (p || c) verili++;
  });
  return { verili, toplam: db.kadrolar.length };
}

function durumNotGuncelle() {
  const el = $("modNot");
  if (!el) return;
  const hedef = db.ayarlar.donem;
  const { verili, toplam } = hedefVeriSay();
  const dip = (typeof DONEM_NOTLARI !== "undefined" && DONEM_NOTLARI[hedef]) ? " " + DONEM_NOTLARI[hedef] : "";

  if (verili === 0) {
    el.className = "mod-not uyari";
    el.innerHTML = `<strong>${esc(hedef)} için henüz veri girilmedi.</strong> Taban puanlar geçmiş ` +
      `dönemlerden projekte ediliyor. Kılavuz çıktıktan sonra Kadrolar sekmesinden kontenjanları ` +
      `girin — hesaplama otomatik olarak gerçek değerlere geçer.` + esc(dip);
  } else if (verili < toplam) {
    el.className = "mod-not uyari";
    el.innerHTML = `<strong>${verili}/${toplam} kadro için ${esc(hedef)} verisi girildi.</strong> ` +
      `Verisi olmayan kadrolar tahminle hesaplanıyor ve listede işaretleniyor.` + esc(dip);
  } else {
    el.className = "mod-not iyi";
    el.innerHTML = `<strong>✔ Tüm kadrolar için ${esc(hedef)} verisi mevcut.</strong> ` +
      `Hesaplamalar bu dönemin gerçek kontenjan/taban değerleriyle yapılıyor.` + esc(dip);
  }
}

/* ---------------- Merkezi atama penceresi (aktif / pasif) ---------------- */
function pencereDurumu() {
  const t = (typeof TERCIH_TARIHLERI !== "undefined") ? TERCIH_TARIHLERI : null;
  const bas = t ? tarihCoz(t.baslangic) : null;
  const bit = t ? tarihCoz(t.bitis) : null;
  if (!bas || !bit) return { durum: "acik", t };

  const gun = 86400000;
  const bugun = new Date(); bugun.setHours(0, 0, 0, 0);
  const bitisAni = new Date(bit); bitisAni.setHours(23, 59, 59, 999);

  if (bugun < bas) return { durum: "oncesi", kalan: Math.ceil((bas - bugun) / gun), bas, bit, t };
  if (bugun <= bitisAni) {
    const kalanSaat = Math.max(0, Math.ceil((bitisAni - new Date()) / 3600000));
    return { durum: "acik", kalanSaat, kalanGun: Math.ceil(kalanSaat / 24), bas, bit, t };
  }
  return { durum: "sonrasi", kalan: 0, bas, bit, t };
}

const AYLAR = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran",
  "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const KISA_AYLAR = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];

function tarihYaz(d) { return `${d.getDate()} ${AYLAR[d.getMonth()]} ${d.getFullYear()}`; }

function pencereCiz() {
  const kutu = $("pencereKutu");
  const arac = $("simArac");
  if (!kutu || !arac) return;

  const d = pencereDurumu();
  const hazirlik = !!db.ayarlar.hazirlik;
  const serit = $("pencereSerit");

  if (d.durum === "acik") {
    kutu.className = "pencere acik";
    kutu.innerHTML = `
      <strong>✅ Merkezi yerleştirme tercih dönemi açık.</strong>
      ${d.t ? `${esc(d.t.donem)} · ${tarihYaz(d.bas)} – ${tarihYaz(d.bit)}` : ""}
      ${d.kalanSaat != null ? ` — <strong>${d.kalanSaat} saat</strong> kaldı.` : ""}
      Tüm sıralama araçları aktif; listenizi oluşturup kopyalayabilirsiniz.`;
    if (serit) serit.hidden = true;
  } else {
    kutu.className = "pencere kapali";
    const kapanis = d.durum === "oncesi"
      ? `Tercihler <strong>${tarihYaz(d.bas)}</strong> tarihinde başlıyor — <strong>${d.kalan} gün</strong> kaldı.`
      : `Bu dönemin tercihleri <strong>${tarihYaz(d.bit)}</strong> tarihinde sona erdi.`;
    kutu.innerHTML = `
      <h2>${d.durum === "oncesi" ? "⏳ Merkezi atama penceresi henüz açılmadı" : "🔒 Merkezi atama penceresi kapandı"}</h2>
      <p class="pencere-metin">${kapanis}</p>
      <ul class="pencere-adimlar">
        <li><strong>1.</strong> ÖSYM tercih kılavuzu yayımlanınca Kadrolar sekmesinden hedef dönemin
            kontenjanlarını (sonuçlar çıktıysa taban puanlarını) girin — hesaplama kesin veriye geçer.</li>
        <li><strong>2.</strong> Profilinize puanınızı yazın, ardından Simülasyon sekmesinden
            dengeli listeyi tek tıkla oluşturun.</li>
        <li><strong>3.</strong> Listenizi <strong>${d.durum === "oncesi" ? "pencere açılmadan önce" : "bir sonraki dönemde"}
            </strong> hazırlayabilir, JSON olarak yedekleyebilirsiniz.</li>
      </ul>
      <div class="aksiyon">
        <button type="button" id="hazirlikBtn" class="${hazirlik ? "secondary" : "primary"}">
          ${hazirlik ? "Hazırlık modunu kapat" : "Yine de simülasyonu göster (hazırlık)"}
        </button>
        <a class="btn-link" href="https://www.osym.gov.tr" target="_blank" rel="noopener">ÖSYM kılavuz sayfası ↗</a>
      </div>`;
    if (serit) {
      serit.hidden = false;
      serit.innerHTML = `⏳ Tercih dönemi ${d.durum === "oncesi"
        ? `${tarihYaz(d.bas)}'de başlıyor (${d.kalan} gün kaldı)`
        : "kapandı"} — sıralama araçları hazırlık modunda.`;
    }
  }

  const goster = d.durum === "acik" || hazirlik;
  arac.hidden = !goster;

  const hb = $("hazirlikBtn");
  if (hb) hb.addEventListener("click", () => {
    db.ayarlar.hazirlik = !db.ayarlar.hazirlik;
    kaydet();
    pencereCiz();
  }, { once: true });
}

function durumKur() {
  geriSayimKur();          // başlık geri sayımı pencere durumuyla hep uyumlu kalsın
  hedefDonemDoldur();
  durumNotGuncelle();
  pencereCiz();
}

$("hedefDonem").addEventListener("change", (e) => {
  db.ayarlar.donem = e.target.value;
  kaydet();
  durumKur(); simCiz(); tercihCiz(); kadroCiz(); kohortUyariGuncelle();
});

/* ---------------- Filtreler ---------------- */
function trSirala(a, b) { return String(a).localeCompare(String(b), "tr"); }

function filtrelerKur() {
  // KPSS puan türleri birbiriyle kıyaslanamaz → varsayılan, profilin türü
  selectDoldur($("fTuru"), ["Tüm KPSS türleri", ...KPSS_TURLERI], db.profil.turu);
  $("fAlan").innerHTML = `<option value="">Tüm alanlar</option>` +
    Object.keys(ALANLAR).map(a => `<option value="${a}">${a === "Genel" ? "Genel (alan şartı yok)" : a}</option>`).join("");

  // İstihdam türleri ve iller doğrudan ÖSYM verisinden
  const istKum = new Set(), ilKum = new Set();
  db.kadrolar.forEach(k => {
    if (k.istihdam) istKum.add(k.istihdam);
    (k.iller || []).forEach(i => ilKum.add(i));
  });
  $("fIstihdam").innerHTML = `<option value="">Tüm istihdam türleri</option>` +
    [...istKum].sort(trSirala).map(i => `<option value="${esc(i)}">${esc(i)}</option>`).join("");
  $("fSehir").innerHTML = `<option value="">Tüm iller</option>` +
    [...ilKum].sort(trSirala).map(i => `<option value="${esc(i)}">${esc(i)}</option>`).join("");

  ["fArama", "fTuru", "fAlan", "fIstihdam", "fSehir", "fOzelKosul", "fSirala"].forEach(id =>
    $(id).addEventListener(id === "fArama" ? "input" : "change", simCiz));
}

/** Profil ile kadronun uyuşup uyuşmadığı (KPSS türü + alan şartı). */
function uygunluk(k) {
  const p = db.profil;
  if (!p) return { uygun: true, sebep: "" };
  if (p.turu && !k.turler.includes(p.turu)) return { uygun: false, sebep: "KPSS türü " + k.turler.join("/") };
  if (p.turu === "Lisans" && p.alan && p.alan !== "Genel" &&
      k.alan && k.alan !== "Genel" && k.alan !== p.alan) {
    return { uygun: false, sebep: "Alan " + k.alan };
  }
  return { uygun: true, sebep: "" };
}

let gizlenenSayi = 0;
let sehirGizlenen = 0;

/** Profilin öncelikli şehirleriyle kadronun uyuşup uyuşmadığı (yumuşak tercih filtresi). */
function sehirUyumlu(k) {
  const ham = db.profil && db.profil.sehir ? db.profil.sehir : "";
  const istenen = ham.split(/[,;]/).map(s => norm(s)).filter(Boolean);
  if (!istenen.length) return true;
  const kadroIller = (k.iller || []).map(norm);
  if (!kadroIller.length) return true;          // il bilgisi olmayan kadro elenmez
  return istenen.some(i => kadroIller.some(x => x === i || x.includes(i) || i.includes(x)));
}

/* ---------------- Belge / özel koşul eşleşmesi ---------------- */
/** Sahip olunan belgelerin ÖSYM nitelik kodu → kısa adı. */
const BELGI_ADLARI = { "6225": "Bilg. İşletmenliği sertifikası", "6506": "B sınıfı ehliyet" };

/** Önlisans mezuniyet programı grupları → ÖSYM 3xxx öğrenim kodları.
 *  3001 ("herhangi bir önlisans") her zaman ayrıca eşleşir. */
const PROGRAM_SETLERI = {
  makine: { ad: "Makine / Makine Teknolojisi", kodlar: ["3366"] },
  "makine-konstruksiyon": { ad: "Makine Resim ve Konstrüksiyon", kodlar: ["3359"] },
  "is-makineleri": { ad: "İş Makineleri Operatörlüğü", kodlar: ["3368"] },
  tarim: { ad: "Tarım Makineleri / Aletleri", kodlar: ["3069"] },
  gemi: { ad: "Gemi Makineleri", kodlar: ["3312"] }
};

/** Özel koşul kodu mu? 1xxx cinsiyet · 6xxx sertifika/ehliyet · 7xxx kurum/dil/tecrübe.
 *  (2xxx/3xxx/4xxx = öğrenim/program şartı, ayrıca değerlendirilir.) */
function ozelKosulMu(kod) { return /^[167]/.test(String(kod)); }

/** Kadronun öğrenim (3xxx) şartları ile profilin mezuniyet programının eşleşmesi. */
function ogrenimDurumu(k) {
  const kodlar = (k.nitelik || []).filter(n => String(n).startsWith("3"));
  if (!kodlar.length) return { eslesen: [], diger: [] };
  const benim = new Set();
  if (db.profil && db.profil.turu === "Önlisans") {
    benim.add("3001");   // herhangi bir önlisans programı
    const set = PROGRAM_SETLERI[db.profil.program];
    if (set) set.kodlar.forEach(c => benim.add(c));
  }
  const eslesen = kodlar.filter(c => benim.has(c));
  // Kadroda tek bir öğrenim şartı bile bize uymuyorsa uygun değiliz;
  // en az biri tutuyorsa (farklı alt kadrolar) uyarıyı gizle.
  return { eslesen, diger: eslesen.length ? [] : kodlar };
}

/** Kadronun özel koşulları ile profilin belgelerinin eşleşmesi. */
function belgeDurumu(k) {
  const belgelerim = (db.profil && db.profil.belgeler) || [];
  const nitelik = k.nitelik || [];
  const eslesen = belgelerim.filter(b => nitelik.includes(b));
  const diger = nitelik.filter(n => ozelKosulMu(n) && !eslesen.includes(n));
  const ogrenim = ogrenimDurumu(k);
  return { eslesen, diger, ogrenimEslesen: ogrenim.eslesen, ogrenimDiger: ogrenim.diger, var: nitelik.some(ozelKosulMu) };
}

function filtreliKadrolar() {
  const arama = norm($("fArama").value);
  const tur = $("fTuru").value;
  const alan = $("fAlan").value;
  const istihdam = $("fIstihdam").value;
  const il = $("fSehir").value;
  const kosul = $("fOzelKosul").value;
  const profiliAtla = tur === "Tüm KPSS türleri";   // kullanıcı açıkça tümünü istiyorsa

  gizlenenSayi = 0;
  sehirGizlenen = 0;

  let liste = db.kadrolar.filter(k => {
    if (!profiliAtla && tur && !k.turler.includes(tur)) { gizlenenSayi++; return false; }
    if (!profiliAtla && !uygunluk(k).uygun) { gizlenenSayi++; return false; }
    if (alan && (k.alan || "Genel") !== alan) return false;
    if (istihdam && (k.istihdam || "") !== istihdam) return false;
    if (il && !(k.iller || []).includes(il)) return false;
    if (!sehirUyumlu(k)) { sehirGizlenen++; return false; }
    if (kosul) {
      const bd = belgeDurumu(k);
      if (kosul === "yok" && (bd.var || bd.ogrenimDiger.length)) return false;
      if (kosul === "belge" && !bd.eslesen.length && !bd.ogrenimEslesen.length) return false;
      if (kosul === "diger" && !bd.diger.length && !bd.ogrenimDiger.length) return false;
    }
    if (arama) {
      const hedef = norm([
        k.kurum, k.kadro, k.sehir, k.istihdam, k.puanTuru, k.hizmet,
        (k.kodlar || []).join(" "), (k.nitelik || []).join(" "), (k.iller || []).join(" ")
      ].join(" "));
      if (!hedef.includes(arama)) return false;
    }
    return true;
  });

  const puan = (gecerliPuan() ?? 0) + artis;
  const anahtar = $("fSirala").value;

  liste = liste.map(k => ({ k, h: hesapla(k, puan) })).filter(x => x.h);

  // Başvurabileceği kadrolar önce gelsin: mezuniyet şartı tutmayanlar en sonda,
  // başka özel koşulu olanlar ortada, şartsız / şartları eşleşenler en başta.
  const kosulSirasi = (x) => {
    const bd = belgeDurumu(x.k);
    if (bd.ogrenimDiger.length) return 2;
    if (bd.diger.length) return 1;
    return 0;
  };
  const once = (a, b) => kosulSirasi(a) - kosulSirasi(b);

  if (anahtar === "olasilik") liste.sort((a, b) => once(a, b) || b.h.p - a.h.p);
  else if (anahtar === "taban") liste.sort((a, b) => once(a, b) || b.h.beklenenTaban - a.h.beklenenTaban);
  else if (anahtar === "kontenjan") liste.sort((a, b) => once(a, b) ||
    (b.k.kontenjan ? Math.max(...Object.values(b.k.kontenjan)) : 0) -
    (a.k.kontenjan ? Math.max(...Object.values(a.k.kontenjan)) : 0));
  else if (anahtar === "sehir") liste.sort((a, b) => trSirala(a.k.sehir || "zz", b.k.sehir || "zz") ||
    trSirala(a.k.kurum, b.k.kurum));
  else liste.sort((a, b) => a.k.kurum.localeCompare(b.k.kurum, "tr") || a.k.kadro.localeCompare(b.k.kadro, "tr"));

  return liste;
}

/* ---------------- Simülasyon çizimi ---------------- */
function kadroHTML(k, h, ekstra = "") {
  const kat = kategori(h.p);
  const puanVar = gecerliPuan() != null;
  const hedef = db.ayarlar.donem;
  const hedefKont = k.kontenjan ? k.kontenjan[hedef] : null;
  const kont = typeof hedefKont === "number"
    ? hedefKont
    : (k.kontenjan && Object.values(k.kontenjan).length ? Math.max(...Object.values(k.kontenjan)) : null);
  const sonYil = h.yillar[h.yillar.length - 1];

  // Veri durumu rozeti: gerçek taban mı, tahmin mi?
  let modRozet = "";
  if (h.kesinMi) {
    modRozet = `<span class="rozet yesil">✔ ${esc(hedef)} gerçek taban: ${sayiYaz(h.hedefPuan)}</span>`;
  } else if (h.hedefKontVar) {
    modRozet = `<span class="rozet yesil">✔ ${esc(hedef)} kontenjanı: ${h.hedefKont} (taban tahmin)</span>`;
  } else if (h.eksik) {
    modRozet = `<span class="rozet kirmizi">⚠ ${esc(hedef)} verisi yok — tahminle</span>`;
  }

  const kontRozet = modRozet ? "" :
    `<span class="rozet ${h.kontEtkisi > 0.5 ? "yesil" : h.kontEtkisi < -0.5 ? "kirmizi" : "gri"}">` +
    `Kontenjan ${h.kontEtkisi > 0.5 ? "artıyor ↗" : h.kontEtkisi < -0.5 ? "azalıyor ↘" : "sabit"}</span>`;

  const senaryoRozet = tabanKaydir !== 0
    ? `<span class="rozet sari">Rekabet senaryosu: tabanlar ${tabanKaydir > 0 ? "+" : "−"}${sayiYaz(Math.abs(tabanKaydir), 1)}</span>`
    : "";

  // Belge / özel koşul eşleşmesi (6225 Bilg. İşletmenliği · 6506 B ehliyet)
  // ve öğrenim/program şartı (3xxx — ör. 3366 Makine)
  const bd = belgeDurumu(k);
  const belgeRozet = bd.eslesen.length
    ? `<span class="rozet yesil" title="ÖSYM nitelik kodu: ${bd.eslesen.join(", ")}">✓ Şartı karşılıyorsun: ${bd.eslesen.map(c => BELGI_ADLARI[c] || c).join(" + ")}</span>`
    : "";
  const ogrenimRozet = bd.ogrenimEslesen.length
    ? `<span class="rozet yesil" title="ÖSYM öğrenim kodu: ${bd.ogrenimEslesen.join(", ")}">✓ Mezuniyet şartı tutuyor${bd.ogrenimEslesen.length > 1 ? ` (${bd.ogrenimEslesen.join(", ")})` : ""}</span>`
    : "";
  const kosulRozet = bd.diger.length
    ? `<span class="rozet sari" title="Özel koşul kodları — tercih öncesi kılavuzu kontrol et">⚠ Özel koşul: ${bd.diger.join(", ")}</span>`
    : "";
  const ogrenimUyari = bd.ogrenimDiger.length
    ? `<span class="rozet sari" title="ÖSYM öğrenim kodları — bu kadro senin mezuniyet programınla uyuşmuyor, tercih edemezsin">⚠ Öğrenim şartı: ${bd.ogrenimDiger.join(", ")} uyuşmuyor</span>`
    : "";

  const rozetler = [
    `<span class="rozet gri">KPSS ${esc(k.turler.join(" / "))}</span>`,
    k.puanTuru ? `<span class="rozet gri">${esc(k.puanTuru)}</span>` : "",
    k.alan && k.alan !== "Genel" ? `<span class="rozet">Alan ${esc(k.alan)}</span>` : "",
    k.istihdam ? `<span class="rozet gri">${esc(k.istihdam)}</span>` : "",
    k.sehir ? `<span class="rozet">${esc(k.sehir)}</span>` :
      ((k.iller || []).length ? `<span class="rozet gri">${k.iller.length} il</span>` : ""),
    modRozet,
    kontRozet,
    senaryoRozet,
    belgeRozet,
    ogrenimRozet,
    kosulRozet,
    ogrenimUyari
  ].filter(Boolean).join("");

  // Doluluk: son dönemin yerleşen/kontenjan oranı
  const kYillar = Object.keys(k.kontenjan || {}).sort();
  let doluluk = "";
  if (kYillar.length) {
    const y = kYillar[kYillar.length - 1];
    const kn = k.kontenjan[y], yr = k.yerlesen && typeof k.yerlesen[y] === "number" ? k.yerlesen[y] : null;
    if (kn > 0 && yr != null) {
      const o = Math.round((yr / kn) * 100);
      doluluk = `<span>${y} doluluk: <strong>%${o}</strong> (${yr}/${kn})</span>`;
    }
  }

  // Ters analiz: p belirli olasılıklar için gereken puan (senaryo eşiğine göre)
  const esik50 = h.esikDegeri;
  const esik85 = h.esikDegeri + 1.735 * h.sigma;
  const kodlar = (k.kodlar || []).length ? k.kodlar.join(", ") : "";

  return `
    <div class="kadro ${puanVar ? kat.kod : ""}">
      <div class="kadro-head">
        <div>
          <h3>${esc(k.kadro)}</h3>
          <div class="kurum">${esc(k.kurum)}</div>
          <div class="rozetler">${rozetler}</div>
        </div>
        <div class="kadro-sag">
          ${sparkline(k)}
          <div class="olasilik ${puanVar ? kat.kod : ""}">
            <span class="olasilik-sayi">${puanVar ? yuzde(h.p) : "—"}</span>
            <span class="olasilik-etiket">${puanVar ? "geçme olasılığı · " + kat.ad : "puan bekleniyor"}</span>
            <div class="cubuk"><i style="width:${puanVar ? Math.round(h.p * 100) : 0}%"></i></div>
          </div>
        </div>
      </div>
      <div class="meta">
        <span>📊 ${h.kesinMi ? "Gerçek taban" : "Tahmini taban"}: <strong>${sayiYaz(h.beklenenTaban)}</strong></span>
        <span>Senin puanın: <strong>${puanVar ? sayiYaz((gecerliPuan() ?? 0) + artis) : "—"}</strong>${puanVar ? ` (${h.delta >= 0 ? "+" : ""}${sayiYaz(h.delta)})` : ""}</span>
        <span>${sonYil} son taban: ${sayiYaz(h.son)}</span>
        ${kont != null ? `<span>${typeof hedefKont === "number" ? esc(hedef) + " kontenjanı" : "En yüksek kontenjan"}: ${kont}</span>` : ""}
        ${doluluk}
        <span>Yıllık oynaklık: ±${sayiYaz(h.std, 1)}</span>
        <span class="esik">Geçmek için: %50 → <strong>${sayiYaz(esik50)}</strong> · %85 → <strong>${sayiYaz(esik85)}</strong></span>
        ${kodlar ? `<span class="kod" data-kod="${esc(kodlar)}" title="Kopyalamak için tıklayın">ÖSYM kodu: ${esc(kodlar)} 📋</span>` : ""}
      </div>
      ${ekstra}
    </div>`;
}

/** Taban puanı zaman serisi — küçük SVG grafik. */
function sparkline(k) {
  const yillar = Object.keys(k.puanlar || {}).sort();
  if (yillar.length < 2) return "";
  const deger = yillar.map(y => k.puanlar[y]);
  const min = Math.min(...deger), max = Math.max(...deger);
  const w = 108, hgt = 34, pad = 4;
  const span = (max - min) || 1;
  const nokta = deger.map((v, i) => {
    const x = pad + i * (w - 2 * pad) / (deger.length - 1);
    const y = hgt - pad - ((v - min) / span) * (hgt - 2 * pad);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const sonNokta = nokta[nokta.length - 1].split(",");
  const baslik = yillar.map((y, i) => `${y}: ${sayiYaz(deger[i])}`).join(" · ");
  return `<svg class="spark" viewBox="0 0 ${w} ${hgt}" width="${w}" height="${hgt}" role="img" aria-label="${esc(baslik)}">
    <title>${esc(baslik)}</title>
    <polyline points="${nokta.join(" ")}" fill="none" stroke="currentColor" stroke-width="2"
      stroke-linejoin="round" stroke-linecap="round" opacity="0.85"/>
    <circle cx="${sonNokta[0]}" cy="${sonNokta[1]}" r="2.6" fill="currentColor"/>
  </svg>`;
}

function simCiz() {
  const liste = filtreliKadrolar();
  simOzetGuncelle(liste.length);
  const puan = gecerliPuan();
  const belgeEslesen = liste.filter(x => {
    const b = belgeDurumu(x.k);
    return b.eslesen.length || b.ogrenimEslesen.length;
  }).length;

  $("simSayi").textContent = `${liste.length} kadro gösteriliyor.` +
    (belgeEslesen ? ` ${belgeEslesen} kadroda belgelerinizle/mezuniyetinizle eşleşen şart var — bu kadrolarda rakip havuzu daha dardır.` : "") +
    (gizlenenSayi ? ` ${gizlenenSayi} kadro KPSS türü/alan uyuşmazlığı nedeniyle gizlendi.` : "") +
    (sehirGizlenen ? ` ${sehirGizlenen} kadro öncelikli şehirlerinizin dışında diye gizlendi (Profil → öncelikli şehirler).` : "") +
    (puan == null ? " ⚠ Puan girilmediği için olasılıklar varsayılan hesaplandı." : "");

  dagilimCiz(liste, puan);

  if (!liste.length) {
    $("simList").innerHTML = `<div class="card"><p class="bos">Filtrelere uyan kadro bulunamadı.</p></div>`;
    return;
  }

  $("simList").innerHTML = liste.map(({ k, h }) => {
    const listemde = db.tercih.includes(k.id);
    const kiyasta = kivas.includes(k.id);
    const buton = listemde
      ? `<button class="aktif" data-ekle="${k.id}">✓ Listemde</button>`
      : `<button data-ekle="${k.id}">+ Tercih listeme ekle</button>`;
    return kadroHTML(k, h, `<div class="kadro-actions">
        ${buton}
        <button data-detay="${k.id}">🔍 Detaylı grafik</button>
        <button data-kivas="${k.id}" class="${kiyasta ? "aktif" : ""}">${kiyasta ? "⚖ Kıyas ✓" : "⚖ Kıyasla"}</button>
      </div>`);
  }).join("");
}

/* ---------------- Beklenen taban dağılımı (histogram) ---------------- */
function dagilimCiz(liste, puan) {
  const kutu = $("dagilimKutu");
  if (!kutu) return;
  if (!liste.length || puan == null) { kutu.hidden = true; return; }
  kutu.hidden = false;

  const degerler = liste.map(x => x.h.esikDegeri);
  const min = Math.min(...degerler), max = Math.max(...degerler);
  const alt = Math.max(0, Math.floor(min / 5) * 5);
  const ust = Math.min(100, Math.ceil(max / 5) * 5);
  const aralik = Math.max(5, ust - alt);
  const kutuSay = Math.min(20, Math.max(5, Math.round(aralik / 5)));
  const genislik = aralik / kutuSay;

  const sayim = new Array(kutuSay).fill(0);
  degerler.forEach(v => {
    let i = Math.floor((v - alt) / genislik);
    if (i < 0) i = 0;
    if (i >= kutuSay) i = kutuSay - 1;
    sayim[i]++;
  });

  const enBuyuk = Math.max(...sayim, 1);
  const W = 640, H = 170, padL = 34, padR = 12, padT = 12, padB = 30;
  const cW = (W - padL - padR) / kutuSay;
  const cizgiler = sayim.map((s, i) => {
    const y = padT + (H - padT - padB) * (1 - s / enBuyuk);
    const x = padL + i * cW;
    return `<rect x="${(x + 1).toFixed(1)}" y="${y.toFixed(1)}" width="${(cizgiler_genislik(cW))}" height="${(H - padB - y).toFixed(1)}" rx="2" fill="#4a86c8"><title>${(alt + i * genislik).toFixed(0)}–${(alt + (i + 1) * genislik).toFixed(0)}: ${s} kadro</title></rect>`;
  }).join("");

  function cizgiler_genislik(c) { return Math.max(1, c - 2).toFixed(1); }

  // Puan işareti
  const puanX = padL + ((puan - alt) / aralik) * (W - padL - padR);
  const puanVar = puan >= alt && puan <= ust;
  const puanCizgisi = puanVar ? `
    <line x1="${puanX.toFixed(1)}" y1="${padT}" x2="${puanX.toFixed(1)}" y2="${H - padB}"
      stroke="#c62828" stroke-width="2" stroke-dasharray="5 4"/>
    <text x="${(puanX + 6).toFixed(1)}" y="${padT + 12}" font-size="12" fill="#c62828" font-weight="700"
      stroke="#ffffff" stroke-width="3" paint-order="stroke" stroke-linejoin="round">
      Senin puanın ${sayiYaz(puan)}</text>` : "";

  // Eksen etiketleri
  const etiketler = [];
  for (let i = 0; i <= kutuSay; i += Math.max(1, Math.round(kutuSay / 6))) {
    const x = padL + i * cW;
    etiketler.push(`<text x="${x.toFixed(1)}" y="${H - padB + 16}" font-size="11" fill="#667" text-anchor="middle">${(alt + i * genislik).toFixed(0)}</text>`);
  }

  const sirali = [...degerler].sort((a, b) => a - b);
  const medyan = sirali[Math.floor(sirali.length / 2)];
  const ustunde = degerler.filter(v => puan >= v).length;
  const yuzdeUst = Math.round((ustunde / degerler.length) * 100);

  $("dagilimGrafik").innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" class="histogram" role="img"
      aria-label="Beklenen taban puanı dağılımı">
      <line x1="${padL}" y1="${H - padB}" x2="${W - padR}" y2="${H - padB}" stroke="#c8d1dd"/>
      ${cizgiler}
      ${puanCizgisi}
      ${etiketler.join("")}
    </svg>`;

  $("dagilimNot").innerHTML =
    `Puanınız (${sayiYaz(puan)}) gösterilen kadroların <strong>%${yuzdeUst}'inde</strong> ` +
    `beklenen tabanın üstünde — yani bu kadroların çoğunu geçebilirsiniz. ` +
    `Dağılımın ortası (medyan beklenen taban): <strong>${sayiYaz(medyan)}</strong>. ` +
    `Aralık: ${sayiYaz(min, 1)} – ${sayiYaz(max, 1)}.`;
}

/* ---------------- Tercih listesi ---------------- */
function tercihCiz() {
  $("tercihSayi").textContent = db.tercih.length;
  const liste = db.tercih.map(id => kadroBul(id)).filter(Boolean);
  const kutu = $("tercihBos");
  const puan = gecerliPuan();

  if (!liste.length) {
    kutu.style.display = "block";
    $("tercihList").innerHTML = "";
    $("yerlesimKutu").style.display = "none";
    $("dengeKutu").style.display = "none";
    return;
  }
  kutu.style.display = "none";

  // Puan girilmemişse analiz yerine yönlendirme göster
  if (puan == null) {
    $("yerlesimKutu").style.display = "block";
    $("yerlesimKutu").innerHTML = `
      <h3>🎯 Muhtemel yerleşim noktanız</h3>
      <p class="buyuk">Önce profilinize KPSS puanınızı girin.</p>
      <p>Olasılık, denge ve yerleşim analizi puanınızla çalışır.</p>
      <div class="aksiyon"><button class="primary" data-tab-link="profil">Profilime git →</button></div>`;
    $("dengeKutu").style.display = "none";
    $("tercihList").innerHTML = liste.map((k, i) => `
      <li draggable="true" data-sira="${i}">
        <div class="kadro secili-liste">
          <span class="sira-rozet">${i + 1}</span>
          <div class="govde">
            <h3>${esc(k.kadro)}</h3>
            <div class="kurum">${esc(k.kurum)}</div>
            <div class="kadro-actions">
              <button data-yukari="${i}" ${i === 0 ? "disabled" : ""}>↑ Yukarı</button>
              <button data-asagi="${i}" ${i === liste.length - 1 ? "disabled" : ""}>↓ Aşağı</button>
              <button class="sil" data-sil="${k.id}">Çıkar</button>
            </div>
          </div>
        </div>
      </li>`).join("");
    return;
  }

  const adimlar = liste.map(k => ({ k, h: hesapla(k, puan + artis) })).filter(x => x.h);

  // Erişim / yerleşme olasılığı (sıralı yürüyüş)
  let ulasilma = 1;
  adimlar.forEach(a => {
    a.ulasilma = ulasilma;
    a.yerlesme = ulasilma * a.h.p;
    ulasilma *= (1 - a.h.p);
  });
  const toplamYerlesme = 1 - ulasilma;

  let maxIdx = 0, maxVal = -1;
  adimlar.forEach((a, i) => { if (a.yerlesme > maxVal) { maxVal = a.yerlesme; maxIdx = i; } });

  // Puanın taban puana yettiği ilk tercih (senaryo eşiğiyle)
  const esikIdx = adimlar.findIndex(a => puan + artis >= a.h.esikDegeri);

  // ---- Yerleşme kutusu ----
  const yKutu = $("yerlesimKutu");
  yKutu.style.display = "block";
  if (esikIdx === -1) {
    yKutu.innerHTML = `
      <h3>🎯 Muhtemel yerleşim noktanız</h3>
      <p class="buyuk">Listenin hiçbir tercihi için taban puana yetmiyor.</p>
      <p>En yüksek olasılıklı tercihiniz bile <strong>${yuzde(adimlar[adimlar.length - 1].h.p)}</strong>.
         Puanınızı yükseltmeli ya da listenin altına daha düşük tabanlı kadrolar eklemelisiniz.</p>
      <div class="istatistik">
        <div><strong>${yuzde(toplamYerlesme)}</strong>listenin birine yerleşebilme</div>
        <div><strong>${adimlar.length}</strong>toplam tercih</div>
      </div>`;
  } else {
    const a = adimlar[esikIdx];
    yKutu.innerHTML = `
      <h3>🎯 Muhtemel yerleşim noktanız</h3>
      <p class="buyuk">${esikIdx + 1}. tercih: ${esc(a.k.kadro)} — ${esc(a.k.kurum)}</p>
      <p>Puanınız (${sayiYaz(puan + artis)}) bu kadronun beklenen tabanına
         (<strong>${sayiYaz(a.h.beklenenTaban)}</strong>) yetiyor. ÖSYM sizi sırayla ilerlediği için
         bu noktada yerleşme olasılığınız <strong>${yuzde(adimlar.slice(0, esikIdx + 1).reduce((s, x) => s + x.yerlesme, 0))}</strong>.
         ${esikIdx > 0 ? `Önceki ${esikIdx} tercihe yerleşirseniz buraya ulaşamazsınız.` : ""}</p>
      <div class="istatistik">
        <div><strong>${yuzde(toplamYerlesme)}</strong>listenin birine yerleşebilme</div>
        <div><strong>${yuzde(adimlar[maxIdx].yerlesme)}</strong>en yüksek tekil olasılık</div>
        <div><strong>${adimlar.length}</strong>toplam tercih</div>
      </div>`;
  }

  // ---- Denge kutusu ----
  const sayim = { garanti: 0, gercekci: 0, riskli: 0 };
  adimlar.forEach(a => sayim[kategori(a.h.p).kod]++);
  const n = adimlar.length;
  const oran = k => (sayim[k] / n) * 100;

  let uyari, tip;
  const uygunsuz = adimlar.filter(a => !uygunluk(a.k).uygun);
  if (uygunsuz.length) {
    uyari = `Listenizde <strong>${uygunsuz.length} tercih için başvuramazsınız</strong> (${uygunsuz.map(a => esc(a.k.kadro)).join(", ")}). KPSS türünüz veya alanınız bu kadrolarla uyuşmuyor — çıkarın.`;
    tip = "kotu";
  } else if (n < 3) {
    uyari = "Anlamlı bir denge analizi için en az 3 tercih önerilir. KPSS'de genellikle 10–25 tercih yapılır."; tip = "uyari";
  } else if (sayim.riskli === 0) {
    uyari = "Listenizde hiç riskli tercih yok. Puanınızın üstünde kalma ihtimali olan kadroları atlıyor olabilirsiniz — üst puanlı birkaç tercih ekleyin."; tip = "uyari";
  } else if (sayim.garanti === 0) {
    uyari = "Listenizde hiç garanti tercih yok. Puan düşüşü ihtimaline karşı en az 2–3 garanti tercih eklemeniz önerilir."; tip = "kotu";
  } else if (oran("riskli") > 45) {
    uyari = `Riskli tercih oranı çok yüksek (%${Math.round(oran("riskli"))}). Açıkta kalma riskiniz artar; garanti tercihleri artırın.`; tip = "kotu";
  } else if (oran("garanti") > 50) {
    uyari = `Garanti tercih oranı çok yüksek (%${Math.round(oran("garanti"))}). Puanınızın hakkını vermiyor olabilirsiniz; gerçekçi tercihlere ağırlık verin.`; tip = "uyari";
  } else if (oran("gercekci") < 30) {
    uyari = "Gerçekçi (hedef) tercihleriniz az. Listenin belkemiğini bu kadrolar oluşturmalı."; tip = "uyari";
  } else {
    uyari = "Denge uygun: garanti, gerçekçi ve riskli tercihler sağlıklı dağılmış. ✔"; tip = "iyi";
  }

  const dKutu = $("dengeKutu");
  dKutu.style.display = "block";
  dKutu.innerHTML = `
    <h3>⚖️ Liste dengesi</h3>
    <div class="denge-cubuk">
      <span class="d-garanti" style="width:${oran("garanti")}%">${sayim.garanti ? sayim.garanti : ""}</span>
      <span class="d-gercekci" style="width:${oran("gercekci")}%">${sayim.gercekci ? sayim.gercekci : ""}</span>
      <span class="d-riskli" style="width:${oran("riskli")}%">${sayim.riskli ? sayim.riskli : ""}</span>
    </div>
    <div class="denge-legend">
      <span><i class="d-garanti"></i>Garanti ${sayim.garanti} (${Math.round(oran("garanti"))}%)</span>
      <span><i class="d-gercekci"></i>Gerçekçi ${sayim.gercekci} (${Math.round(oran("gercekci"))}%)</span>
      <span><i class="d-riskli"></i>Riskli ${sayim.riskli} (${Math.round(oran("riskli"))}%)</span>
      <span>Önerilen: Garanti %15–35 · Gerçekçi %40–65 · Riskli %15–35</span>
    </div>
    <div class="denge-uyari ${tip}">${uyari}</div>`;

  // ---- Liste ----
  $("tercihList").innerHTML = adimlar.map((a, i) => {
    const kat = katagoriSafe(a.h.p);
    const erisilemez = esikIdx !== -1 && i > esikIdx;
    const uy = uygunluk(a.k);
    return `
      <li draggable="true" data-sira="${i}">
        <div class="kadro ${kat.kod} ${erisilemez ? "erisilemez" : ""} secili-liste">
          <span class="sira-rozet">${i + 1}</span>
          <div class="govde">
            <h3>${esc(a.k.kadro)}</h3>
            <div class="kurum">${esc(a.k.kurum)}</div>
            <div class="meta">
              <span>Bu tercihe ulaşma: <strong>${yuzde(a.ulasilma)}</strong></span>
              <span>Yerleşme olasılığı: <strong>${yuzde(a.yerlesme)}</strong></span>
              <span>Beklenen taban: <strong>${sayiYaz(a.h.beklenenTaban)}</strong></span>
            </div>
            <div class="cubuk"><i style="width:${Math.round(a.h.p * 100)}%"></i></div>
            <div class="kadro-actions">
              ${!uy.uygun ? `<span class="rozet kirmizi">⚠ Başvuramazsınız: ${esc(uy.sebep)}</span>` : ""}
              ${erisilemez ? `<span class="rozet gri">⚠ Önceki tercihlere yerleşirseniz ulaşılamaz</span>` : ""}
              <span class="tut" title="Sürükleyerek sıralayın">⠿ Sürükle</span>
              <button data-yukari="${i}" ${i === 0 ? "disabled" : ""}>↑ Yukarı</button>
              <button data-asagi="${i}" ${i === adimlar.length - 1 ? "disabled" : ""}>↓ Aşağı</button>
              <button class="sil" data-sil="${a.k.id}">Çıkar</button>
            </div>
          </div>
        </div>
      </li>`;
  }).join("");
}

/* ---------------- Sürükle-bırak sıralama ---------------- */
let suruklenen = null;

$("tercihList").addEventListener("dragstart", (e) => {
  const li = e.target.closest("li[data-sira]");
  if (!li) return;
  suruklenen = +li.dataset.sira;
  li.classList.add("surukleniyor");
  e.dataTransfer.effectAllowed = "move";
  try { e.dataTransfer.setData("text/plain", String(suruklenen)); } catch { /* yoksay */ }
});

$("tercihList").addEventListener("dragover", (e) => {
  if (suruklenen == null) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = "move";
  const li = e.target.closest("li[data-sira]");
  document.querySelectorAll("#tercihList li").forEach(x => x.classList.remove("hedef-sira"));
  if (li && +li.dataset.sira !== suruklenen) li.classList.add("hedef-sira");
});

$("tercihList").addEventListener("drop", (e) => {
  if (suruklenen == null) return;
  e.preventDefault();
  const li = e.target.closest("li[data-sira]");
  document.querySelectorAll("#tercihList li").forEach(x => x.classList.remove("hedef-sira", "surukleniyor"));
  if (!li) return;
  const hedef = +li.dataset.sira;
  if (hedef === suruklenen) { suruklenen = null; return; }
  const [tasinacak] = db.tercih.splice(suruklenen, 1);
  db.tercih.splice(hedef, 0, tasinacak);
  suruklenen = null;
  kaydet(); tercihCiz();
  mesaj("tercihMsg", "Sıra güncellendi ✓", "ok");
});

$("tercihList").addEventListener("dragend", () => {
  suruklenen = null;
  document.querySelectorAll("#tercihList li").forEach(x => x.classList.remove("hedef-sira", "surukleniyor"));
});

function katagoriSafe(p) { return kategori(p); }

/* ---------------- Otomatik optimum liste önerisi ---------------- */
const ONERI_PLANLARI = {
  dengeli: { ad: "Dengeli", garanti: 4, gercekci: 8, riskli: 3,
    not: "Önerilen dağılım: garanti %15–35 · gerçekçi %40–65 · riskli %15–35." },
  garanti: { ad: "Garanti ağırlıklı", garanti: 8, gercekci: 6, riskli: 1,
    not: "Açıkta kalmayı neredeyse imkânsız kılar, ama puanınızın hakkını tam vermez." },
  iddiali: { ad: "İddialı (hedefli)", garanti: 2, gercekci: 7, riskli: 6,
    not: "Yüksek tabanlı hedeflere ağırlık verir; puanınız yükselirse en iyi sonuca ulaşır." }
};

/** Öneri havuzu: filtreleri geçebilen, uygun ve listede olmayan kadrolar. */
function adayKadrolar() {
  const puan = (gecerliPuan() ?? 0) + artis;
  return db.kadrolar
    .filter(k => !db.tercih.includes(k.id))
    .filter(k => uygunluk(k).uygun && sehirUyumlu(k))
    .map(k => ({ k, h: hesapla(k, puan) }))
    .filter(x => x.h && Number.isFinite(x.h.p));
}

function listeOner(planAdi) {
  const plan = ONERI_PLANLARI[planAdi] || ONERI_PLANLARI.dengeli;
  if (gecerliPuan() == null) {
    mesaj("oneriMsg", "Önce profilinize KPSS puanınızı girin — öneri puanınıza göre kurulur.", "hata");
    return;
  }

  const havuz = adayKadrolar();
  if (havuz.length < 3) {
    mesaj("oneriMsg", "Öneri için yeterli uygun kadro yok. Filtreleri gevşetin ya da kadro ekleyin.", "hata");
    return;
  }

  // Kategoriler: garanti p ≥ 0,75 · gerçekçi 0,45–0,75 · riskli 0,05–0,45
  const grupla = (alt, ust) => havuz.filter(x => x.h.p >= alt && x.h.p < ust)
    .sort((a, b) => b.h.p - a.h.p);          // en yüksek olasılıktan başla
  const garanti = grupla(0.75, 1.01);
  const gercekci = grupla(0.45, 0.75);
  const riskli = grupla(0.05, 0.45);

  // Her kurumdan en fazla 2 kadro → tek kuruma yığılma riski önlenir
  const sec = (liste, adet) => {
    const sayim = new Map(), cikti = [];
    for (const x of liste) {
      const ka = norm(x.k.kurum);
      if ((sayim.get(ka) || 0) >= 2) continue;
      sayim.set(ka, (sayim.get(ka) || 0) + 1);
      cikti.push(x);
      if (cikti.length >= adet) break;
    }
    return cikti;
  };

  const hedefToplam = plan.riskli + plan.gercekci + plan.garanti;
  const secilen = [
    ...sec(riskli, plan.riskli),
    ...sec(gercekci, plan.gercekci),
    ...sec(garanti, plan.garanti)
  ];
  const secilenId = new Set(secilen.map(x => x.k.id));

  // Hedef sayıya ulaşamadıysa (o kategoriden az kadro vardı) kalan havuzdan tamamla
  if (secilen.length < hedefToplam) {
    const kalan = havuz.filter(x => !secilenId.has(x.k.id))
      .sort((a, b) => Math.abs(a.h.p - 0.6) - Math.abs(b.h.p - 0.6));
    for (const x of kalan) {
      secilen.push(x);
      secilenId.add(x.k.id);
      if (secilen.length >= hedefToplam) break;
    }
  }

  // Sıra: iddialı (riskli) en üstte — puanınız yeterse oraya yerleşirsiniz,
  // yetmezse alttakilere düşersiniz. Yerleşebilme olasılığı sıradan bağımsızdır.
  const sayim = { garanti: 0, gercekci: 0, riskli: 0 };
  secilen.forEach(x => sayim[kategori(x.h.p).kod]++);

  const uygula = () => {
    db.tercih = secilen.map(x => x.k.id);
    kaydet();
    tercihCiz(); simCiz();
    mesaj("oneriMsg",
      `${plan.ad} öneri kuruldu: ${secilen.length} tercih ` +
      `(${sayim.riskli} riskli · ${sayim.gercekci} gerçekçi · ${sayim.garanti} garanti). ` +
      `${plan.not} İstediğiniz kadroları listeden çıkarıp yenilerini ekleyebilirsiniz.`, "ok");
    sekmeAc("tercih");
  };

  if (db.tercih.length) {
    if (!confirm(`Listenizde ${db.tercih.length} tercih var. ${plan.ad} öneriyle değiştirilsin mi?`)) return;
  }
  uygula();
}

/* ---------------- Monte Carlo ---------------- */
function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

function gauss(rnd) {
  let u = 0, v = 0;
  while (u === 0) u = rnd();
  while (v === 0) v = rnd();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** Rastgele çekilişler.
 *
 *  Analitik hesap kadroları bağımsız kabul eder; oysa gerçek yerleştirmede taban
 *  puanları aynı piyasa koşullarına tepki verir (kontenjan/artış, aday profili...).
 *  Bu yüzden her çekilişte ortak bir "piyasa şoku" çizilir ve kadro bazlı gürültüyle
 *  birleştirilir (rho = 0,45 korelasyon). Sonuç, analitiğin verdiği bağımsız
 *  olasılığın gerçekçi bir doğrulamasıdır.
 */
function monteCarlo(adimlar, puan, deneme = 5000) {
  const rnd = mulberry32(20261217);
  const RHO = 0.45;
  const karekok = Math.sqrt(RHO);
  const kalanKok = Math.sqrt(1 - RHO);

  const siralar = new Array(adimlar.length + 1).fill(0);   // 0 = yerleşemedi
  for (let d = 0; d < deneme; d++) {
    const sok = gauss(rnd);                                // ortak piyasa şoku
    let bulunan = 0;
    for (let i = 0; i < adimlar.length; i++) {
      const h = adimlar[i].h;
      const gurultu = karekok * sok + kalanKok * gauss(rnd);
      const taban = Math.max(0, Math.min(100, (h.esikDegeri ?? h.beklenenTaban) + h.sigma * gurultu));
      if (puan >= taban) { bulunan = i + 1; break; }
    }
    siralar[bulunan]++;
  }

  const yerlesen = siralar.slice(1).reduce((a, b) => a + b, 0);
  let toplamSira = 0;
  siralar.forEach((s, i) => { if (i > 0) toplamSira += s * i; });

  let enIyi = 0, enIyiSay = -1;
  siralar.forEach((s, i) => { if (s > enIyiSay) { enIyiSay = s; enIyi = i; } });

  return {
    deneme,
    yerlesmeOrani: yerlesen / deneme,
    ilkTercih: siralar[1] / deneme,
    enOlasiliSira: enIyi,
    enOlasiliOran: enIyiSay / deneme,
    ortSira: yerlesen ? toplamSira / yerlesen : 0,
    dagilim: siralar.slice(1)
  };
}

document.addEventListener("click", (e) => {
  const o = e.target.closest("[data-oneri]");
  if (o) { listeOner(o.dataset.oneri); return; }

  const mc = e.target.closest("#mcBtn");
  if (mc) {
    const puan = gecerliPuan();
    const sonuc = $("mcSonuc");
    if (puan == null) {
      sonuc.innerHTML = `<p class="msg hata">Önce profilinize puanınızı girin.</p>`;
      return;
    }
    const adimlar = db.tercih.map(id => kadroBul(id)).filter(Boolean)
      .map(k => ({ k, h: hesapla(k, puan + artis) })).filter(x => x.h);
    if (adimlar.length < 2) {
      sonuc.innerHTML = `<p class="msg hata">En az 2 tercih ekleyin.</p>`;
      return;
    }
    mc.disabled = true;
    mc.textContent = "Çekilişler yapılıyor…";
    // arayüz donmasın diye bir sonraki çerçevede çalıştır
    requestAnimationFrame(() => {
      const r = monteCarlo(adimlar, puan + artis, 5000);

      // Analitik karşılaştırma (bağımsız kabul)
      let ulasilma = 1;
      adimlar.forEach(a => { ulasilma *= (1 - a.h.p); });
      const analitik = 1 - ulasilma;

      const fark = (r.yerlesmeOrani - analitik) * 100;
      const bant = Math.abs(fark) < 1.5 ? "✔ Analitikle uyumlu"
        : fark > 0 ? "Gerçek korelasyon sayesinde biraz daha yüksek"
        : "Korelasyon olasılığı biraz düşürüyor";

      const enCok = r.dagilim
        .map((s, i) => ({ sira: i + 1, oran: s / r.deneme }))
        .filter(x => x.oran >= 0.03)
        .sort((a, b) => a.sira - b.sira);

      sonuc.innerHTML = `
        <div class="istatistik mc">
          <div><strong>${yuzde(r.yerlesmeOrani)}</strong>listenin birine yerleşebilme</div>
          <div><strong>${yuzde(analitik)}</strong>analitik hesap</div>
          <div><strong>${yuzde(r.ilkTercih)}</strong>ilk tercihte yerleşim</div>
          <div><strong>${r.ortSira ? sayiYaz(r.ortSira, 1) : "—"}</strong>ort. yerleşen tercih sırası</div>
        </div>
        <p class="aciklama"><strong>${bant}.</strong> ${r.deneme.toLocaleString("tr-TR")} çekilişte
          en olası nokta <strong>${r.enOlasiliSira}. tercih</strong>
          (${yuzde(r.enOlasiliOran)}).</p>
        ${enCok.length ? `<p class="aciklama">Olası yerleşim dağılımı:
          ${enCok.map(x => `${x.sira}. tercih ${yuzde(x.oran)}`).join(" · ")}</p>` : ""}
        <p class="aciklama iyi-not">Tahmini değerlerdir; ÖSYM kılavuzu ve kesin taban puanları esastır.</p>`;
      mc.disabled = false;
      mc.textContent = "5.000 çekiliş yap";
    });
    return;
  }

  const kod = e.target.closest("[data-kod]");
  if (kod && navigator.clipboard) {
    navigator.clipboard.writeText(kod.dataset.kod)
      .then(() => { kod.textContent = "ÖSYM kodu kopyalandı ✓"; })
      .catch(() => {});
  }

  const detay = e.target.closest("[data-detay]");
  if (detay) { detayAc(detay.dataset.detay); return; }

  const kiv = e.target.closest("[data-kivas]");
  if (kiv) { kivasEkle(kiv.dataset.kivas); return; }

  if (e.target.closest("#kivasTemizle")) { kivas = []; kivasCiz(); simCiz(); return; }
  if (e.target.closest("#detayKapat")) { detayKapat(); return; }
  if (e.target.closest("#csvBtn")) { tercihCsv(); return; }
  if (e.target.closest("#csvKadro")) { kadroCsv(); return; }
});

/* ---------------- Tercih işlemleri ---------------- */
document.addEventListener("click", (e) => {
  const ekle = e.target.closest("[data-ekle]");
  if (ekle) {
    const id = ekle.dataset.ekle;
    if (db.tercih.includes(id)) return;
    db.tercih.push(id);
    kaydet();
    tercihCiz();
    simCiz();
    $("tercihMsg").textContent = "Tercih listeye eklendi ✓";
    $("tercihMsg").className = "msg ok";
    return;
  }

  const sil = e.target.closest("[data-sil]");
  if (sil) {
    db.tercih = db.tercih.filter(x => x !== sil.dataset.sil);
    kaydet(); tercihCiz(); simCiz();
    return;
  }

  const yukari = e.target.closest("[data-yukari]");
  if (yukari) {
    const i = +yukari.dataset.yukari;
    if (i > 0) {
      [db.tercih[i - 1], db.tercih[i]] = [db.tercih[i], db.tercih[i - 1]];
      kaydet(); tercihCiz();
    }
    return;
  }

  const asagi = e.target.closest("[data-asagi]");
  if (asagi) {
    const i = +asagi.dataset.asagi;
    if (i < db.tercih.length - 1) {
      [db.tercih[i + 1], db.tercih[i]] = [db.tercih[i], db.tercih[i + 1]];
      kaydet(); tercihCiz();
    }
    return;
  }
});

$("temizleBtn").addEventListener("click", () => {
  if (!db.tercih.length) return;
  if (!confirm("Tercih listesi tamamen silinsin mi?")) return;
  db.tercih = [];
  kaydet(); tercihCiz(); simCiz();
});

/* ---------------- Analiz kopyalama ---------------- */
$("kopyalaBtn").addEventListener("click", async () => {
  const puan = (gecerliPuan() ?? 0) + artis;
  const liste = db.tercih.map(id => kadroBul(id)).filter(Boolean);
  if (!liste.length) { mesaj("tercihMsg", "Kopyalanacak liste yok.", "hata"); return; }

  const adimlar = liste.map(k => ({ k, h: hesapla(k, puan) })).filter(x => x.h);
  let ulasilma = 1;
  adimlar.forEach(a => { a.ulasilma = ulasilma; a.yerlesme = ulasilma * a.h.p; ulasilma *= (1 - a.h.p); });
  const toplam = 1 - ulasilma;
  const esikIdx = adimlar.findIndex(a => puan >= a.h.beklenenTaban);

  const satirlar = [
    "📋 TERÇİHLAB ANALİZİ",
    `KPSS ${db.profil.turu} puanı: ${sayiYaz(gecerliPuan())}${artis > 0 ? ` (+${sayiYaz(artis, 1)} senaryo)` : ""}`,
    `Toplam tercih: ${adimlar.length}`,
    `Bir yere yerleşebilme olasılığı: ${yuzde(toplam)}`,
    esikIdx === -1
      ? "Muhtemel nokta: Puan hiçbir tercihin tabanına yetmiyor."
      : `Muhtemel nokta: ${esikIdx + 1}. tercih — ${adimlar[esikIdx].k.kadro} (${adimlar[esikIdx].k.kurum})`,
    "",
    ...adimlar.map((a, i) =>
      `${i + 1}. ${a.k.kadro} — ${a.k.kurum} | beklenen taban ${sayiYaz(a.h.beklenenTaban)} | geçme ${yuzde(a.h.p)} | yerleşme ${yuzde(a.yerlesme)}`),
    "",
    "Tahmini değerlerdir; ÖSYM kılavuzu esastır."
  ];

  const metin = satirlar.join("\n");
  try {
    await navigator.clipboard.writeText(metin);
    mesaj("tercihMsg", "Analiz panoya kopyalandı ✓", "ok");
  } catch {
    // Yedek1: eski kopyalama yöntemi
    const gecici = document.createElement("textarea");
    gecici.value = metin;
    gecici.setAttribute("readonly", "");
    gecici.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0";
    document.body.appendChild(gecici);
    gecici.select();
    let kopyalandi = false;
    try { kopyalandi = document.execCommand("copy"); } catch (_) { /* yoksay */ }
    document.body.removeChild(gecici);

    if (kopyalandi) {
      mesaj("tercihMsg", "Analiz panoya kopyalandı ✓ (yedek yöntem)", "ok");
    } else {
      // Yedek2: metni ekranda seçili bir kutuda göster
      let kutu = document.getElementById("kopyaKutu");
      if (!kutu) {
        kutu = document.createElement("textarea");
        kutu.id = "kopyaKutu";
        kutu.readOnly = true;
        kutu.rows = 8;
        kutu.style.cssText = "width:100%;margin-top:8px;font-size:0.85rem;border:1px solid var(--cizgi);border-radius:8px;padding:8px";
        $("tercihMsg").insertAdjacentElement("afterend", kutu);
      }
      kutu.value = metin;
      kutu.hidden = false;
      kutu.focus();
      kutu.select();
      mesaj("tercihMsg", "Otomatik kopyalama engellendi — aşağıdaki metin seçili, Ctrl/Cmd+C ile kopyalayın.", "hata");
    }
  }
});

function mesaj(id, metin, tip) {
  $(id).textContent = metin;
  $(id).className = "msg " + tip;
}

/* ---------------- Kadro yönetimi ---------------- */
function donemSatiriHTML(anahtar, puan, kont) {
  return `
    <div class="donem-satir${anahtar === db.ayarlar.donem ? " hedef" : ""}">
      ${anahtar === db.ayarlar.donem ? `<span class="d-etiket">Hedef dönem — kesin mod bu satırı kullanır</span>` : ""}
      <input type="text" class="d-anahtar" value="${esc(anahtar)}" placeholder="ör. 2025/2" aria-label="Yerleştirme dönemi">
      <input type="text" class="d-puan" inputmode="decimal" value="${puan != null ? sayiYaz(puan) : ""}" placeholder="taban puan" aria-label="Taban puanı">
      <input type="text" class="d-kont" inputmode="numeric" value="${kont != null ? String(kont) : ""}" placeholder="kontenjan" aria-label="Kontenjan">
      <button type="button" class="d-sil" title="Bu dönemi sil" aria-label="Dönemi sil">×</button>
    </div>`;
}

function donemSatiriEkle(anahtar, puan, kont) {
  $("donemSatirlar").insertAdjacentHTML("beforeend", donemSatiriHTML(anahtar, puan, kont));
  hedefSatirlariIsaretle();
}

function donemFormuDoldur(kadro) {
  const hedef = db.ayarlar.donem;
  if (!kadro) { $("donemSatirlar").innerHTML = donemSatiriHTML(hedef, null, null); return; }
  const anahtarlar = [...new Set([
    ...Object.keys(kadro.puanlar || {}),
    ...Object.keys(kadro.kontenjan || {}),
    hedef
  ])].sort();
  $("donemSatirlar").innerHTML = anahtarlar.map(a =>
    donemSatiriHTML(a,
      kadro.puanlar ? kadro.puanlar[a] : null,
      kadro.kontenjan ? kadro.kontenjan[a] : null)).join("");
  hedefSatirlariIsaretle();
}

/** Anahtarı hedef dönemle eşleşen satırı işaretle (yazarken de çalışır). */
function hedefSatirlariIsaretle() {
  const h = db.ayarlar.donem;
  document.querySelectorAll("#donemSatirlar .donem-satir").forEach(s => {
    const mi = s.querySelector(".d-anahtar").value.trim() === h;
    s.classList.toggle("hedef", mi);
    let et = s.querySelector(".d-etiket");
    if (mi && !et) {
      et = document.createElement("span");
      et.className = "d-etiket";
      et.textContent = "Hedef dönem — kesin mod bu satırı kullanır";
      s.prepend(et);
    } else if (!mi && et) {
      et.remove();
    }
  });
}

function donemleriOku() {
  const puanlar = {}, kontenjan = {};
  document.querySelectorAll("#donemSatirlar .donem-satir").forEach(s => {
    const a = s.querySelector(".d-anahtar").value.trim();
    if (!a) return;
    const p = sayiOku(s.querySelector(".d-puan").value);
    const c = sayiOku(s.querySelector(".d-kont").value);
    if (p != null) puanlar[a] = p;
    if (c != null) kontenjan[a] = Math.round(c);
  });
  return { puanlar, kontenjan };
}

$("donemEkle").addEventListener("click", () => donemSatiriEkle("", null, null));

$("donemSatirlar").addEventListener("input", hedefSatirlariIsaretle);

$("donemSatirlar").addEventListener("click", (e) => {
  const sil = e.target.closest(".d-sil");
  if (!sil) return;
  sil.closest(".donem-satir").remove();
  hedefSatirlariIsaretle();
});

function kadroFormKur() {
  $("kTurler").innerHTML = KPSS_TURLERI.map(t => `<option value="${t}">${t}</option>`).join("");
  $("kAlan").innerHTML = Object.entries(ALANLAR)
    .map(([k, v]) => `<option value="${k}">${k === "Genel" ? "Genel (alan şartı yok)" : k + " — " + esc(v)}</option>`).join("");
  donemFormuDoldur(null);
}

function kadroCiz() {
  $("kadroListeBaslik").textContent = `Kayıtlı kadrolar (${db.kadrolar.length})`;
  const hedef = db.ayarlar.donem;

  $("kadroList").innerHTML = db.kadrolar.map(k => {
    const yillar = Object.keys(k.puanlar || {}).sort();
    const sonYil = yillar[yillar.length - 1];
    const kYillar = Object.keys(k.kontenjan || {}).sort();

    const hPuan = k.puanlar ? k.puanlar[hedef] : null;
    const hKont = k.kontenjan ? k.kontenjan[hedef] : null;
    const hVar = typeof hPuan === "number" || typeof hKont === "number";

    const buyuk = typeof hPuan === "number" ? hPuan : (sonYil ? k.puanlar[sonYil] : null);
    const buyukEtiket = typeof hPuan === "number"
      ? `${hedef} kesin taban`
      : (sonYil ? `${sonYil} son taban` : "");

    const puanYazi = yillar.map(y => `${y}: ${sayiYaz(k.puanlar[y])}`).join(" · ") || "veri yok";
    const kontYazi = kYillar.map(y => `${y}: ${k.kontenjan[y]}`).join(" · ") || "—";

    const hedefRozet = hVar
      ? `<span class="rozet yesil">✔ ${esc(hedef)}: ${typeof hPuan === "number" ? "taban " + sayiYaz(hPuan) : ""}${typeof hPuan === "number" && typeof hKont === "number" ? " · " : ""}${typeof hKont === "number" ? "kontenjan " + hKont : ""}</span>`
      : `<span class="rozet kirmizi">⚠ ${esc(hedef)} verisi yok</span>`;

    return `
      <li>
        <div class="kadro">
          <div class="kadro-head">
            <div>
              <h3>${esc(k.kadro)}</h3>
              <div class="kurum">${esc(k.kurum)}${k.sehir ? " · " + esc(k.sehir) : ""}</div>
              <div class="rozetler">
                <span class="rozet gri">${esc(k.turler.join(" / "))}</span>
                ${k.puanTuru ? `<span class="rozet gri">${esc(k.puanTuru)}</span>` : ""}
                ${k.alan && k.alan !== "Genel" ? `<span class="rozet">Alan ${esc(k.alan)}</span>` : ""}
                ${k.istihdam ? `<span class="rozet gri">${esc(k.istihdam)}</span>` : ""}
                ${(k.kodlar || []).length ? `<span class="rozet gri">Kod ${esc(k.kodlar[0])}${k.kodlar.length > 1 ? " +" + (k.kodlar.length - 1) : ""}</span>` : ""}
                ${hedefRozet}
              </div>
            </div>
            <div class="olasilik">
              <span class="olasilik-sayi">${buyuk != null ? sayiYaz(buyuk) : "—"}</span>
              <span class="olasilik-etiket">${esc(buyukEtiket)}</span>
            </div>
          </div>
          <div class="meta">
            <span>Taban: ${puanYazi}</span>
            <span>Kontenjan: ${kontYazi}</span>
          </div>
          <div class="kadro-actions">
            <button data-kduzenle="${k.id}">Düzenle</button>
            <button class="sil" data-ksil="${k.id}">Sil</button>
          </div>
        </div>
      </li>`;
  }).join("");

  // Kadro verisi değişti → kesin/tahmin modu durum notunu tazele
  durumNotGuncelle();
}

function kadroFormuTemizle() {
  $("kadroForm").reset();
  $("kId").value = "";
  $("kadroFormBaslik").textContent = "Yeni kadro ekle";
  donemFormuDoldur(null);
}

$("kadroIptal").addEventListener("click", kadroFormuTemizle);

$("kadroForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const kurum = $("kKurum").value.trim();
  const kadroAdi = $("kKadro").value.trim();
  if (!kurum || !kadroAdi) { mesaj("kadroMsg", "Kurum ve kadro adı zorunludur.", "hata"); return; }

  const turler = [...$("kTurler").selectedOptions].map(o => o.value);
  if (!turler.length) { mesaj("kadroMsg", "En az bir KPSS türü seçin.", "hata"); return; }

  const { puanlar, kontenjan } = donemleriOku();
  if (!Object.keys(puanlar).length && !Object.keys(kontenjan).length) {
    mesaj("kadroMsg", "En az bir dönem için taban puanı veya kontenjan girin.", "hata");
    return;
  }

  const kayit = {
    kurum: $("kKurum").value.trim(),
    kadro: $("kKadro").value.trim(),
    turler,
    alan: $("kAlan").value,
    sehir: $("kSehir").value.trim(),
    puanlar,
    kontenjan
  };

  // Künye alanları (opsiyonel — yalnız gösterim/doğrulama)
  const puanTuru = $("kPuanTuru").value;
  const istihdam = $("kIstihdam").value;
  const hizmet = $("kHizmet").value.trim();
  const kodlar = $("kKodlar").value.split(/[,;\s]+/).filter(Boolean);
  const nitelik = $("kNitelik").value.split(/[,;\s]+/).filter(Boolean);
  if (puanTuru) kayit.puanTuru = puanTuru;
  if (istihdam) kayit.istihdam = istihdam;
  if (hizmet) kayit.hizmet = hizmet;
  if (kodlar.length) kayit.kodlar = kodlar;
  if (nitelik.length) kayit.nitelik = nitelik;

  const id = $("kId").value;
  if (id) {
    const mevcut = kadroBul(id);
    ["puanTuru", "istihdam", "hizmet", "kodlar", "nitelik"].forEach(alan =>
      delete mevcut[alan]);           // temizlenen künye alanı gerçekten kalksın
    Object.assign(mevcut, kayit);
    mesaj("kadroMsg", "Kadro güncellendi ✓", "ok");
  } else {
    db.kadrolar.push({ id: yeniId(), ...kayit });
    mesaj("kadroMsg", "Kadro eklendi ✓", "ok");
  }

  kaydet();
  kadroFormuTemizle();
  kadroCiz();
  simCiz();
  durumNotGuncelle();
  donemOzetCiz();
});

document.addEventListener("click", (e) => {
  const d = e.target.closest("[data-kduzenle]");
  if (d) {
    const k = kadroBul(d.dataset.kduzenle);
    if (!k) return;
    $("kId").value = k.id;
    $("kKurum").value = k.kurum;
    $("kKadro").value = k.kadro;
    [...$("kTurler").options].forEach(o => o.selected = k.turler.includes(o.value));
    $("kAlan").value = k.alan || "Genel";
    $("kSehir").value = k.sehir || "";
    $("kPuanTuru").value = k.puanTuru || "";
    $("kIstihdam").value = k.istihdam || "";
    $("kHizmet").value = k.hizmet || "";
    $("kKodlar").value = (k.kodlar || []).join(", ");
    $("kNitelik").value = (k.nitelik || []).join(", ");
    $("kunyeKutu").open = !!((k.puanTuru || k.istihdam || k.hizmet || (k.kodlar || []).length));
    donemFormuDoldur(k);
    $("kadroFormBaslik").textContent = "Kadroyu düzenle: " + k.kadro;
    $("kadroForm").scrollIntoView({ behavior: "smooth", block: "center" });
    return;
  }

  const s = e.target.closest("[data-ksil]");
  if (s) {
    const k = kadroBul(s.dataset.ksil);
    if (!k) return;
    if (!confirm(`"${k.kadro}" kadrosu silinsin mi?`)) return;
    db.kadrolar = db.kadrolar.filter(x => x.id !== k.id);
    db.tercih = db.tercih.filter(x => x !== k.id);
    kaydet(); kadroCiz(); simCiz(); tercihCiz(); donemOzetCiz();
    mesaj("kadroMsg", "Kadro silindi.", "ok");
  }
});

/* ---------------- Dışa / içe aktarım ---------------- */
function disaAktar() {
  const veri = JSON.stringify({ kadrolar: db.kadrolar, tercih: db.tercih, profil: db.profil }, null, 2);
  const blob = new Blob([veri], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "tercihlab-yedek.json";
  a.click();
  URL.revokeObjectURL(a.href);
  db.ayarlar.sonYedek = new Date().toISOString();
  kaydet(); yedekNotGuncelle();
  mesaj("kadroMsg", "JSON indirildi ✓", "ok");
}

$("disaAktar").addEventListener("click", disaAktar);
const disaAktar2 = $("disaAktar2");
if (disaAktar2) disaAktar2.addEventListener("click", () => { disaAktar(); mesaj("kadroMsg", "Yedek indirildi ✓", "ok"); });

$("iceAktar").addEventListener("change", (e) => {
  const dosya = e.target.files[0];
  if (!dosya) return;
  const okuyucu = new FileReader();
  okuyucu.onload = () => {
    try {
      const v = JSON.parse(okuyucu.result);
      const liste = Array.isArray(v) ? v : v.kadrolar;
      if (!Array.isArray(liste)) throw new Error("biçim");
      let say = 0;
      liste.forEach(k => {
        if (!k.kurum || !k.kadro || !k.puanlar) return;
        const ayni = db.kadrolar.find(x => norm(x.kurum) === norm(k.kurum) && norm(x.kadro) === norm(k.kadro));
        if (ayni) Object.assign(ayni, k);
        else db.kadrolar.push({ id: yeniId(), turler: ["Lisans"], alan: "Genel", sehir: "", ...k });
        say++;
      });
      kaydet(); kadroCiz(); simCiz();
      mesaj("kadroMsg", `${say} kayıt içe aktarıldı ✓`, "ok");
    } catch {
      mesaj("kadroMsg", "Dosya okunamadı. Geçerli bir TercihLab JSON'u seçin.", "hata");
    }
    e.target.value = "";
  };
  okuyucu.readAsText(dosya);
});

$("ornekDon").addEventListener("click", () => {
  if (!confirm("Kadrolar özgün ÖSYM verisine sıfırlanacak (eklediğiniz kayıtlar silinir). Devam edilsin mi?")) return;
  const tercih = [...db.tercih];
  const ayarlar = { ...db.ayarlar };
  db = varsayilanDB();
  db.ayarlar = ayarlar;
  db.tercih = tercih.filter(id => db.kadrolar.some(k => k.id === id));
  kaydet(); kadroCiz(); simCiz(); tercihCiz(); profilFormKur(); durumKur();
  mesaj("kadroMsg", "Özgün ÖSYM verisine dönüldü ✓", "ok");
});

/* ---------------- Veri kaynak bilgisi ---------------- */
function veriBilgiYaz() {
  const v = (typeof VERI_BILGI !== "undefined") ? VERI_BILGI : null;
  if (!v) return;
  const sayi = (n) => (n == null ? "—" : n.toLocaleString("tr-TR"));

  const metin = `${sayi(v.kadroSayisi)} kadro · ${sayi(v.kadroKodSayisi)} kadro kodu · ` +
    `${(v.donemler || []).join(", ")} dönemleri · güncelleme: ${v.guncelleme}`;
  const el = $("veriUyariMetin");
  if (el) el.textContent = metin;

  const bilgi = $("veriBilgi");
  if (bilgi) {
    bilgi.innerHTML =
      `<strong>Gerçek ÖSYM verisi:</strong> ${esc(v.kaynak)}. ` +
      `Kapsam: ${esc((v.donemler || []).join(", "))} — ${sayi(v.kadroSayisi)} kadro, ` +
      `${sayi(v.kadroKodSayisi)} kadro kodu. Son güncelleme: <strong>${esc(v.guncelleme)}</strong>.`;
  }
}

/** Hedef dönem 2026-KPSS ile yapılacaksa uyarı bandını göster. */
function kohortUyariGuncelle() {
  const el = $("kohortUyari");
  if (!el) return;
  const h = String(db.ayarlar.donem || "");
  const hedefYeniPuan = /^20(2[6-9]|[3-9]\d)\//.test(h);
  el.hidden = !hedefYeniPuan;
}

/* ---------------- Dönem özeti (grafik tablo) ---------------- */
function donemOzetCiz() {
  const el = $("donemOzet");
  if (!el) return;
  const kum = new Map();

  db.kadrolar.forEach(k => {
    const yillar = new Set([
      ...Object.keys(k.kontenjan || {}),
      ...Object.keys(k.yerlesen || {}),
      ...Object.keys(k.puanlar || {})
    ]);
    yillar.forEach(y => {
      if (!kum.has(y)) kum.set(y, { kont: 0, yer: 0, kadro: 0, puanli: 0, puanTop: 0 });
      const d = kum.get(y);
      d.kadro++;
      if (k.kontenjan && typeof k.kontenjan[y] === "number") d.kont += k.kontenjan[y];
      if (k.yerlesen && typeof k.yerlesen[y] === "number") d.yer += k.yerlesen[y];
      if (k.puanlar && typeof k.puanlar[y] === "number") { d.puanli++; d.puanTop += k.puanlar[y]; }
    });
  });

  const satirlar = [...kum.entries()]
    .sort((a, b) => a[0].localeCompare(b[0], "tr"))
    .map(([y, d]) => {
      const dol = d.kont ? Math.round((d.yer / d.kont) * 100) : null;
      const ort = d.puanli ? d.puanTop / d.puanli : null;
      const hedefMi = y === db.ayarlar.donem;
      const veriMi = hedefMi && d.puanli > 0;
      return `<tr class="${hedefMi ? "hedef-satir" : ""}">
        <td>${esc(y)} ${hedefMi ? `<span class="rozet ${veriMi ? "yesil" : "kirmizi"}">hedef</span>` : ""}</td>
        <td>${d.kadro}</td>
        <td>${d.kont.toLocaleString("tr-TR")}</td>
        <td>${d.yer.toLocaleString("tr-TR")}</td>
        <td>${dol != null ? "%" + dol : "—"}</td>
        <td>${ort != null ? sayiYaz(ort) : "—"}</td>
      </tr>`;
    }).join("");

  el.innerHTML = `
    <table class="ozet-tablo">
      <thead><tr><th>Dönem</th><th>Kadro</th><th>Kontenjan</th><th>Yerleşen</th><th>Doluluk</th><th>Ort. taban</th></tr></thead>
      <tbody>${satirlar}</tbody>
    </table>`;
}

/* ---------------- Toplu dönem girişi ---------------- */
$("topluOrnek").addEventListener("click", () => {
  // Örnek satırlar veride gerçekten bulunan kadrolardan üretilir → eşleşme hep tutar
  const aday = db.kadrolar
    .filter(k => k.puanlar && Object.keys(k.puanlar).length)
    .sort((a, b) =>
      (b.kontenjan ? Math.max(...Object.values(b.kontenjan)) : 0) -
      (a.kontenjan ? Math.max(...Object.values(a.kontenjan)) : 0));
  if (!aday.length) { mesaj("topluMsg", "Örnek üretilecek kadro bulunamadı.", "hata"); return; }

  $("topluGiris").value = aday.slice(0, 3).map(k => {
    const d = Object.keys(k.puanlar).sort().pop();
    const kont = k.kontenjan ? k.kontenjan[d] : null;
    return [k.kurum, k.kadro, sayiYaz(k.puanlar[d]), kont != null ? String(kont) : ""].join("; ");
  }).join("\n");
  mesaj("topluMsg", "Örnek dolduruldu — değerleri 2026/2 için değiştirip “Satırları uygula” deyin.", "ok");
});

$("topluUygula").addEventListener("click", () => {
  const ham = $("topluGiris").value;
  const hedef = db.ayarlar.donem;
  const satirlar = ham.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  if (!satirlar.length) { mesaj("topluMsg", "Önce satırları yapıştırın.", "hata"); return; }

  let guncellenen = 0;
  const eslesmeyen = [];
  const norm2 = s => norm(s).replace(/\s+/g, " ");

  satirlar.forEach((satir, no) => {
    const parca = satir.includes("\t") ? satir.split("\t")
      : satir.includes(";") ? satir.split(";")
      : satir.split(",");
    if (parca.length < 3) { eslesmeyen.push(no + 1); return; }

    const kurum = parca[0].trim();
    const kadro = parca[1].trim();
    const puan = sayiOku(parca[2]);
    const kont = parca[3] != null ? sayiOku(parca[3]) : null;

    // 1) kurum + kadro eşleşmesi, 2) kadro tekilse yalnız kadro
    let k = db.kadrolar.find(x => norm2(x.kurum) === norm2(kurum) && norm2(x.kadro) === norm2(kadro));
    if (!k) {
      const aday = db.kadrolar.filter(x => norm2(x.kadro) === norm2(kadro));
      if (aday.length === 1) k = aday[0];
    }
    if (!k) { eslesmeyen.push(no + 1); return; }

    if (puan != null) { k.puanlar = k.puanlar || {}; k.puanlar[hedef] = puan; }
    if (kont != null) { k.kontenjan = k.kontenjan || {}; k.kontenjan[hedef] = Math.round(kont); }
    if (puan != null || kont != null) guncellenen++;
  });

  kaydet(); kadroCiz(); simCiz(); durumNotGuncelle(); donemOzetCiz();
  mesaj("topluMsg", `${guncellenen} kadro için ${hedef} güncellendi ✓` +
    (eslesmeyen.length
      ? ` · ${eslesmeyen.length} satır eşleşmedi (satır no: ${eslesmeyen.join(", ")} — kurum/kadro adı veridekiyle birebir olmalı)`
      : ""), eslesmeyen.length && !guncellenen ? "hata" : "ok");
  $("topluGiris").value = "";
});

/* ---------------- Yedek hatırlatması ---------------- */
function yedekNotGuncelle() {
  const el = $("yedekNot");
  if (!el) return;
  const s = db.ayarlar.sonYedek;
  if (s) {
    const d = new Date(s);
    el.innerHTML = `Son yedek: <strong>${d.getDate()} ${AYLAR[d.getMonth()]} ${d.getFullYear()}</strong>. ` +
      `Kadrolar tarayıcıda saklanır — tarayıcı verileri temizlenirse kaybolur. Düzenli olarak JSON indirin.`;
  } else {
    el.innerHTML = `Henüz yedek almadınız. Kadro/tercih verileri yalnızca bu cihazda saklanır; ` +
      `<strong>JSON indir</strong> ile yedekleyin.`;
  }
}

/* ---------------- Tema ---------------- */
function temaUygula() {
  const karanlik = db.ayarlar.tema === "karanlik";
  document.documentElement.dataset.tema = karanlik ? "karanlik" : "acik";
  const b = $("temaBtn");
  if (b) {
    b.textContent = karanlik ? "☀️ Açık tema" : "🌙 Karanlık";
    b.setAttribute("aria-pressed", karanlik ? "true" : "false");
  }
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = karanlik ? "#0d1420" : "#1f4e79";
  const cs = document.querySelector('meta[name="color-scheme"]');
  if (cs) cs.content = karanlik ? "dark" : "light";
}

$("temaBtn").addEventListener("click", () => {
  db.ayarlar.tema = db.ayarlar.tema === "karanlik" ? "acik" : "karanlik";
  kaydet(); temaUygula();
});

/* ---------------- Rehber + klavye kısayolları ---------------- */
function rehberAc() { $("rehber").hidden = false; }
function rehberKapat() {
  $("rehber").hidden = true;
  if (db && !db.ayarlar.rehber) { db.ayarlar.rehber = true; kaydet(); }
}

$("rehberKapat") && $("rehberKapat").addEventListener("click", rehberKapat);
$("rehber") && $("rehber").addEventListener("click", (e) => { if (e.target.id === "rehber") rehberKapat(); });

document.addEventListener("keydown", (e) => {
  const hedef = e.target;
  if (hedef && typeof hedef.matches === "function" &&
      hedef.matches("input, textarea, select, [contenteditable]")) return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const harita = { "1": "profil", "2": "simulasyon", "3": "tercih", "4": "kadrolar" };
  if (harita[e.key]) { sekmeAc(harita[e.key]); return; }
  if (e.key === "?" || e.key === "h") { e.preventDefault(); rehberAc(); }
  if (e.key === "Escape") {
    if ($("kadroDetay") && !$("kadroDetay").hidden) detayKapat();
    else rehberKapat();
  }
});

/* ---------------- Kadro detayı + grafik ---------------- */
function donemAnahtarlariKadro(k) {
  return [...new Set([
    ...Object.keys(k.puanlar || {}),
    ...Object.keys(k.kontenjan || {}),
    ...Object.keys(k.yerlesen || {})
  ])].sort((a, b) => a.localeCompare(b, "tr"));
}

/** Taban puanı (çizgi) + kontenjan (çubuk) zaman serisi grafiği. */
function cizgiGrafik(k) {
  const yillar = donemAnahtarlariKadro(k);
  const puanli = yillar.filter(y => typeof (k.puanlar || {})[y] === "number");
  if (puanli.length < 2 && yillar.length < 2) return "";

  const W = 560, H = 210, padL = 42, padR = 46, padT = 16, padB = 36;
  const cW = W - padL - padR, cH = H - padT - padB;
  const x = i => padL + (yillar.length === 1 ? cW / 2 : (i * cW) / (yillar.length - 1));

  const pDeger = yillar.map(y => (k.puanlar || {})[y]);
  const gecerliPuanlar = pDeger.filter(v => typeof v === "number");
  const pMin = gecerliPuanlar.length ? Math.min(...gecerliPuanlar) : 0;
  const pMax = gecerliPuanlar.length ? Math.max(...gecerliPuanlar) : 100;
  const pSpan = (pMax - pMin) || 1;
  const yPuan = v => padT + cH - ((v - (pMin - pSpan * 0.15)) / (pSpan * 1.3)) * cH;

  const kDeger = yillar.map(y => (k.kontenjan || {})[y]);
  const kMax = Math.max(...kDeger.filter(v => typeof v === "number"), 1);
  const yKont = v => padT + cH - (v / kMax) * cH * 0.55;

  const cubuklar = yillar.map((y, i) => {
    const v = kDeger[i];
    if (typeof v !== "number") return "";
    const g = 14;
    return `<rect x="${(x(i) - g / 2).toFixed(1)}" y="${yKont(v).toFixed(1)}" width="${g}"
      height="${(padT + cH - yKont(v)).toFixed(1)}" rx="2" fill="#9fc4e4" opacity="0.75">
      <title>${esc(y)} kontenjan: ${v}</title></rect>`;
  }).join("");

  const cizgiNokta = [];
  yillar.forEach((y, i) => {
    const v = pDeger[i];
    if (typeof v === "number") cizgiNokta.push(`${x(i).toFixed(1)},${yPuan(v).toFixed(1)}`);
  });
  const cizgi = cizgiNokta.length > 1
    ? `<polyline points="${cizgiNokta.join(" ")}" fill="none" stroke="#1f4e79" stroke-width="2.5"
        stroke-linejoin="round" stroke-linecap="round"/>` : "";

  const noktalar = yillar.map((y, i) => {
    const v = pDeger[i];
    if (typeof v !== "number") return "";
    const hedefMi = y === db.ayarlar.donem;
    return `<circle cx="${x(i).toFixed(1)}" cy="${yPuan(v).toFixed(1)}" r="${hedefMi ? 5 : 3.5}"
      fill="${hedefMi ? "#c62828" : "#1f4e79"}"><title>${esc(y)}: ${sayiYaz(v)}</title></circle>
      <text x="${x(i).toFixed(1)}" y="${(yPuan(v) - 9).toFixed(1)}" font-size="10.5"
        fill="${hedefMi ? "#c62828" : "#1f4e79"}" text-anchor="middle" font-weight="700">${sayiYaz(v, 1)}</text>`;
  }).join("");

  const etiketler = yillar.map((y, i) =>
    `<text x="${x(i).toFixed(1)}" y="${H - padB + 16}" font-size="10.5" fill="#667"
      text-anchor="middle">${esc(y)}</text>`).join("");

  const hedefIdx = yillar.indexOf(db.ayarlar.donem);
  const hedefCizgi = hedefIdx >= 0 ? `
    <line x1="${x(hedefIdx).toFixed(1)}" y1="${padT}" x2="${x(hedefIdx).toFixed(1)}" y2="${padT + cH}"
      stroke="#c62828" stroke-width="1.5" stroke-dasharray="4 4" opacity="0.7"/>
    <text x="${(x(hedefIdx) + 5).toFixed(1)}" y="${padT + 10}" font-size="10" fill="#c62828">hedef</text>` : "";

  return `
    <svg viewBox="0 0 ${W} ${H}" class="cizgi-grafik" role="img"
      aria-label="${esc(k.kadro)} taban puanı ve kontenjan grafiği">
      <line x1="${padL}" y1="${padT + cH}" x2="${W - padR}" y2="${padT + cH}" stroke="#c8d1dd"/>
      <text x="${padL}" y="${padT - 4}" font-size="10.5" fill="#1f4e79">taban puanı</text>
      <text x="${W - padR}" y="${padT - 4}" font-size="10.5" fill="#7db8ea" text-anchor="end">kontenjan (mavi çubuk)</text>
      ${cubuklar}
      ${hedefCizgi}
      ${cizgi}
      ${noktalar}
      ${etiketler}
    </svg>`;
}

function detayAc(id) {
  const k = kadroBul(id);
  if (!k) return;
  const h = hesapla(k, (gecerliPuan() ?? 0) + artis);
  const yillar = donemAnahtarlariKadro(k);
  const puan = gecerliPuan();

  const satirlar = yillar.map(y => {
    const p = (k.puanlar || {})[y];
    const c = (k.kontenjan || {})[y];
    const yer = (k.yerlesen || {})[y];
    const dol = typeof c === "number" && c > 0 && typeof yer === "number"
      ? "%" + Math.round((yer / c) * 100) : "—";
    const hedefMi = y === db.ayarlar.donem;
    return `<tr class="${hedefMi ? "hedef-satir" : ""}">
      <td>${esc(y)}${hedefMi ? ' <span class="rozet gri">hedef</span>' : ""}</td>
      <td>${typeof p === "number" ? "<strong>" + sayiYaz(p) + "</strong>" : "—"}</td>
      <td>${typeof c === "number" ? c : "—"}</td>
      <td>${typeof yer === "number" ? yer : "—"}</td>
      <td>${dol}</td>
    </tr>`;
  }).join("");

  const listemde = db.tercih.includes(k.id);
  const dbelge = belgeDurumu(k);

  $("detayIcerik").innerHTML = `
    <h2>${esc(k.kadro)}</h2>
    <div class="kurum" style="margin-bottom:8px">${esc(k.kurum)}</div>
    <div class="rozetler">
      <span class="rozet gri">KPSS ${esc(k.turler.join(" / "))}</span>
      ${k.puanTuru ? `<span class="rozet gri">${esc(k.puanTuru)}</span>` : ""}
      ${k.alan && k.alan !== "Genel" ? `<span class="rozet">Alan ${esc(k.alan)}</span>` : ""}
      ${k.istihdam ? `<span class="rozet gri">${esc(k.istihdam)}</span>` : ""}
      ${k.hizmet ? `<span class="rozet gri">${esc(k.hizmet)}</span>` : ""}
      ${k.sehir ? `<span class="rozet">${esc(k.sehir)}</span>` :
        ((k.iller || []).length ? `<span class="rozet gri">${k.iller.length} il</span>` : "")}
      ${dbelge.eslesen.map(c => `<span class="rozet yesil" title="ÖSYM nitelik kodu ${c}">✓ ${esc(BELGI_ADLARI[c] || c)}</span>`).join("")}
      ${dbelge.ogrenimEslesen.length ? `<span class="rozet yesil" title="ÖSYM öğrenim kodu ${dbelge.ogrenimEslesen.join(", ")}">✓ Mezuniyet şartı tutuyor</span>` : ""}
      ${dbelge.diger.length ? `<span class="rozet sari" title="Tercih öncesi kılavuzu kontrol et">⚠ Özel koşul: ${esc(dbelge.diger.join(", "))}</span>` : ""}
      ${dbelge.ogrenimDiger.length ? `<span class="rozet sari" title="Bu kadro senin mezuniyet programınla uyuşmuyor">⚠ Öğrenim şartı: ${esc(dbelge.ogrenimDiger.join(", "))} uyuşmuyor</span>` : ""}
    </div>

    <div class="detay-blok">
      <h3>Taban puanı ve kontenjan</h3>
      ${cizgiGrafik(k) || `<p class="aciklama">Grafik için en az iki dönem verisi gerekir.</p>`}
    </div>

    <div class="detay-blok">
      <h3>Dönem tablosu</h3>
      <div class="donem-ozet">
        <table class="ozet-tablo">
          <thead><tr><th>Dönem</th><th>Taban</th><th>Kontenjan</th><th>Yerleşen</th><th>Doluluk</th></tr></thead>
          <tbody>${satirlar}</tbody>
        </table>
      </div>
    </div>

    ${h ? `
    <div class="detay-blok esik-hesap">
      <h3>Kaç puan lazım?</h3>
      <p class="aciklama">
        Beklenen taban <strong>${sayiYaz(h.beklenenTaban)}</strong>${h.kesinMi ? " (gerçek)" : " (tahmin)"},
        oynaklık ±${sayiYaz(h.sigma, 1)}. Aşağıdaki kutuya puanınızı yazın, bu kadro için
        geçme olasılığınızı anında görün.
      </p>
      <div class="row">
        <label>Puanınız
          <input type="text" id="detayPuan" inputmode="decimal"
            value="${puan != null ? sayiYaz(puan + artis) : ""}" placeholder="ör. 84,50">
        </label>
        <div class="detay-sonuc" id="detaySonuc"></div>
      </div>
      <p class="aciklama" style="margin-bottom:0">
        Bu kadroya geçmek için gereken puan: <strong>%50 olasılık → ${sayiYaz(h.esikDegeri)}</strong> ·
        <strong>%85 → ${sayiYaz(h.esikDegeri + 1.735 * h.sigma)}</strong> ·
        <strong>%95 → ${sayiYaz(h.esikDegeri + 2.96 * h.sigma)}</strong>
      </p>
    </div>` : ""}

    <div class="detay-blok">
      <h3>Künye</h3>
      <p class="aciklama" style="margin-bottom:0">
        ${(k.kodlar || []).length ? `<strong>ÖSYM kadro kodu:</strong> ${esc(k.kodlar.join(", "))}<br>` : ""}
        ${(k.nitelik || []).length ? `<strong>Nitelik kodları:</strong> ${esc(k.nitelik.join(", "))}<br>` : ""}
        ${(k.iller || []).length ? `<strong>İller (${k.iller.length}):</strong> ${esc(k.iller.join(", "))}` : ""}
      </p>
    </div>

    <div class="aksiyon">
      <button class="primary" data-ekle="${k.id}">${listemde ? "✓ Listemde" : "+ Tercih listeme ekle"}</button>
      <button class="secondary" data-kivas="${k.id}">⚖ Kıyasla</button>
    </div>`;

  $("kadroDetay").hidden = false;
  document.body.classList.add("modal-acik");

  const puanGir = $("detayPuan");
  const sonucGuncelle = () => {
    const v = sayiOku(puanGir.value);
    const el = $("detaySonuc");
    if (v == null || !h) { el.innerHTML = ""; return; }
    const p = 1 / (1 + Math.exp(-(v - h.esikDegeri) / h.sigma));
    const kat = kategori(p);
    el.innerHTML = `<span class="olasilik ${kat.kod}"><span class="olasilik-sayi">${yuzde(p)}</span>
      <span class="olasilik-etiket">geçme olasılığı · ${kat.ad}</span></span>`;
  };
  puanGir.addEventListener("input", sonucGuncelle);
  sonucGuncelle();
}

function detayKapat() {
  $("kadroDetay").hidden = true;
  document.body.classList.remove("modal-acik");
}

$("kadroDetay").addEventListener("click", (e) => { if (e.target.id === "kadroDetay") detayKapat(); });

/* ---------------- Kadro kıyası ---------------- */
let kivas = [];

function kivasEkle(id) {
  const i = kivas.indexOf(id);
  if (i >= 0) kivas.splice(i, 1);
  else {
    if (kivas.length >= 3) kivas.shift();       // en fazla 3 kadro
    kivas.push(id);
  }
  kivasCiz();
  simCiz();
}

function kivasCiz() {
  const kutu = $("kivasKutu");
  if (!kutu) return;
  if (kivas.length < 1) { kutu.hidden = true; return; }
  kutu.hidden = false;

  const puan = (gecerliPuan() ?? 0) + artis;
  const satirlar = kivas.map(id => kadroBul(id)).filter(Boolean)
    .map(k => ({ k, h: hesapla(k, puan) }));

  if (satirlar.length < 2) {
    $("kivasIcerik").innerHTML = `<p class="aciklama" style="margin-bottom:0">
      Karşılaştırmak için kartlardaki <strong>⚖ Kıyasla</strong> düğmesiyle en az 2 kadro seçin
      (en fazla 3).</p>`;
    return;
  }

  const alanlar = [
    ["Beklenen taban", x => sayiYaz(x.h.esikDegeri)],
    ["Geçme olasılığı", x => yuzde(x.h.p)],
    ["Son dönem tabanı", x => sayiYaz(x.h.son)],
    ["Yıllık oynaklık", x => "±" + sayiYaz(x.h.std, 1)],
    ["Kontenjan (son dönem)", x => {
      const y = Object.keys(x.k.kontenjan || {}).sort().pop();
      return y ? `${x.k.kontenjan[y]} (${y})` : "—";
    }],
    ["Doluluk", x => {
      const y = Object.keys(x.k.kontenjan || {}).sort().pop();
      const c = y ? x.k.kontenjan[y] : null;
      const yer = y && x.k.yerlesen ? x.k.yerlesen[y] : null;
      return typeof c === "number" && c > 0 && typeof yer === "number" ? "%" + Math.round(yer / c * 100) : "—";
    }],
    ["Puan türü", x => x.k.puanTuru || "—"],
    ["İstihdam", x => x.k.istihdam || "—"],
    ["İl sayısı", x => (x.k.iller || []).length || "—"],
    ["ÖSYM kodu", x => (x.k.kodlar || []).join(", ") || "—"]
  ];

  const basliklar = satirlar.map(x =>
    `<th><span class="kivas-ad">${esc(x.k.kadro)}</span><br><small>${esc(x.k.kurum)}</small></th>`).join("");

  const govde = alanlar.map(([ad, getir]) =>
    `<tr><td>${ad}</td>${satirlar.map(x => `<td>${getir(x)}</td>`).join("")}</tr>`).join("");

  $("kivasIcerik").innerHTML = `
    <div class="donem-ozet">
      <table class="ozet-tablo kivas-tablo">
        <thead><tr><th>Özellik</th>${basliklar}</tr></thead>
        <tbody>${govde}</tbody>
      </table>
    </div>
    <p class="aciklama" style="margin-bottom:0">Kartlardaki <strong>⚖ Kıyasla</strong> ile kadro ekleyip çıkarabilirsiniz.</p>`;
}

/* ---------------- CSV dışa aktarım ---------------- */
function csvIndir(dosya, satirlar) {
  const icerik = "\uFEFF" + satirlar.map(satir =>
    satir.map(h => {
      const t = String(h ?? "");
      return /[";\r\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
    }).join(";")
  ).join("\r\n");

  const blob = new Blob([icerik], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = dosya;
  a.click();
  URL.revokeObjectURL(a.href);
}

function tercihCsv() {
  const puan = gecerliPuan();
  const liste = db.tercih.map(id => kadroBul(id)).filter(Boolean);
  if (!liste.length) { mesaj("tercihMsg", "Kopyalanacak liste yok.", "hata"); return; }

  const adimlar = liste.map(k => ({ k, h: hesapla(k, (puan ?? 0) + artis) })).filter(x => x.h);
  let ul = 1;
  adimlar.forEach(a => { a.ulasilma = ul; a.yerlesme = ul * a.h.p; ul *= (1 - a.h.p); });

  const satirlar = [
    ["Sıra", "Kadro", "Kurum", "KPSS türü", "Alan", "İller", "Beklenen taban",
     "Geçme olasılığı", "Ulaşılma", "Yerleşme", "ÖSYM kodu"],
    ...adimlar.map((a, i) => [
      i + 1, a.k.kadro, a.k.kurum, a.k.turler.join("/"), a.k.alan || "Genel",
      (a.k.iller || []).join(" "), sayiYaz(a.h.esikDegeri),
      yuzde(a.h.p), yuzde(a.ulasilma), yuzde(a.yerlesme),
      (a.k.kodlar || []).join(" ")
    ])
  ];
  csvIndir("tercihlab-tercih-listesi.csv", satirlar);
  mesaj("tercihMsg", "Liste CSV olarak indirildi ✓ (Excel'de açmak için çift tıklayın)", "ok");
}

function kadroCsv() {
  const donemler = [...new Set(db.kadrolar.flatMap(k => donemAnahtarlariKadro(k)))]
    .sort((a, b) => a.localeCompare(b, "tr"));
  const baslik = ["Kurum", "Kadro", "KPSS türü", "Alan", "Puan türü", "İstihdam", "Hizmet sınıfı",
    "İller", "ÖSYM kodu", "Nitelik",
    ...donemler.flatMap(d => [`Taban ${d}`, `Kontenjan ${d}`])];

  const satirlar = [baslik, ...db.kadrolar.map(k => [
    k.kurum, k.kadro, k.turler.join("/"), k.alan || "Genel", k.puanTuru || "",
    k.istihdam || "", k.hizmet || "", (k.iller || []).join(" "),
    (k.kodlar || []).join(" "), (k.nitelik || []).join(" "),
    ...donemler.flatMap(d => [
      typeof (k.puanlar || {})[d] === "number" ? sayiYaz(k.puanlar[d]) : "",
      typeof (k.kontenjan || {})[d] === "number" ? k.kontenjan[d] : ""
    ])
  ])];
  csvIndir("tercihlab-kadrolar.csv", satirlar);
  mesaj("kadroMsg", `${db.kadrolar.length} kadro CSV olarak indirildi ✓`, "ok");
}

/* ---------------- Çevrimdışı durumu ---------------- */
function cevrimdisiGuncelle() {
  const el = $("cevrimdisi");
  if (el) el.hidden = navigator.onLine !== false;
}
window.addEventListener("online", cevrimdisiGuncelle);
window.addEventListener("offline", cevrimdisiGuncelle);

/* ---------------- PWA ---------------- */
function pwaKur() {
  if (!("serviceWorker" in navigator)) return;
  const guvenli = location.protocol === "https:" ||
    ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
  if (!guvenli) return;                    // file:// ile service worker çalışmaz
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  });
}

let kurIstek = null;

function kurKur() {
  const btn = $("kurBtn");
  if (!btn) return;

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    kurIstek = e;
    btn.hidden = false;
  });

  btn.addEventListener("click", async () => {
    if (!kurIstek) { btn.hidden = true; return; }
    kurIstek.prompt();
    try { await kurIstek.userChoice; } catch (err) { /* kullanıcı kapattı */ }
    kurIstek = null;
    btn.hidden = true;
  });

  window.addEventListener("appinstalled", () => { btn.hidden = true; });
}

/* ---------------- Başlat ---------------- */
function baslat() {
  yukle();
  veriBilgiYaz();
  kohortUyariGuncelle();
  geriSayimKur();
  profilFormKur();
  kadroFormKur();
  filtrelerKur();
  senaryoKur();
  durumKur();
  temaUygula();
  simCiz();
  tercihCiz();
  kadroCiz();
  simOzetGuncelle();
  donemOzetCiz();
  yedekNotGuncelle();
  kivasCiz();
  cevrimdisiGuncelle();

  // İlk çalıştırma rehberi
  if (!db.ayarlar.rehber) setTimeout(rehberAc, 400);

  // Uzun açık kalan sekmede gün değişince başlık + pencere durumu kendiliğinden tazelenir
  setInterval(() => { geriSayimKur(); pencereCiz(); }, 60000);

  // ?sekme=simulasyon gibi kısayollar (manifest shortcuts)
  const sekme = new URLSearchParams(location.search).get("sekme");
  if (sekme && document.getElementById("tab-" + sekme)) sekmeAc(sekme);

  pwaKur();
  kurKur();
}

baslat();
