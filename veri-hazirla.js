/* TercihLab — veri hazırlama
   Kaynak: kadroatlasi.com.tr per-kadre JSON (ÖSYM sonuç PDF'lerinden derlenmiştir).
   (kurum, unvan, düzey) düzeyinde toplulaştırır ve data.js üretir.
   Çalıştır: node veri-hazirla.js   [çıktı: data.js, veri-ozet.json]

   Toplanan alanlar (kaynakta hepsi mevcut):
     min/max   -> puanlar[dönem]   (taban = min)
     kontenjan -> kontenjan[dönem]
     yerlesen  -> yerlesen[dönem]  (doluluuk oranı için)
     il        -> iller[]          (şehir filtresi)
     puanTuru  -> puanTuru         (P3 / P93 / P94 — düzeyden TÜRETİLMEZ)
     kod       -> kodlar[]         (ÖSYM kadro kodu, kılavuzda arama için)
     nitelik   -> nitelik[]        (ÖSYM mesleki nitelik kodları)
     istihdam / hizmetSinifi -> istihdam, hizmet

   NOT 1: KPSS-2023 dönemleri bilinçli olarak kapsam DIŞI.
          veri-kaynak.json'daki 2023 kayıtları yalnızca "unvan" düzeyinde (kurum yok),
          oysa simülasyon kurum bazlı. Unvan genel minimumunu bir kurumun tabanına
          karıştırmak yanıltıcı olurdu. 2024/1'den itibaren 5 dönem trend için yeterli.

   NOT 2: "nitelik" kodları KPSS ALAN (A/B/C/D/E) kodları DEĞİLDİR; ÖSYM'nin
          mesleki nitelik kodlarıdır (4669=Mühendis, 4419=Avukat, 4747=Mimar...).
          Dolayısıyla "alan" nitelikten TÜRETİLMEDİ, doğrulanabilir bir unvan
          tablosundan verildi; nitelik kodları ham olarak saklandı. */

const fs = require("fs");
const path = require("path");

const DONEMLER = ["2024-1", "2024-2", "2025-1", "2025-2", "2026-1"];

const DUYEM = {
  lisans: "Lisans",
  onlisans: "Önlisans",
  ortaogretim: "Ortaöğretim"
};

/* -------------------------------------------------------------------------
   Alan (mezuniyet dalı) tablosu.
   Yalnızca ÖSYM'nin alan uygulamasında açıkça eşleşen unvanlar işaretlendi;
   geri kalanı "Genel" — çünkü merkezi yerleştirme kadrolarının büyük kısmında
   alan şartı YOKTUR. Emin olmadığımız unvanı "Genel" bırakmak yanıltıcı filtrelerden
   daha güvenlidir.
   ------------------------------------------------------------------------- */
const ALAN_TABLOSU = [
  ["C", /(mühendis|şehir planla|mimar|peyzaj mimar)/],
  ["A", /(avukat|hukuk|ekonomist|maliye|iktisat|kamu yönetimi|siyaset bilimi|uluslararası ilişki|çalışma ekonom)/],
  ["B", /(muhasebe|bankacılık|sigorta|finans)/],
  ["D", /(istatistikçi|çözümleyici|aktüer|kimyager|biyolog|matematik)/],
  ["E", /(çocuk geliş|rehberlik ve psikolojik|öğretmenlik)/]
];

function alanCikar(unvan) {
  // tr-TR küçük harfe çevirme "İ" harfini "i" + birleşik nokta (U+0307) yapar;
  // o noktayı atmadan desenler eşleşmez.
  const u = String(unvan).toLocaleLowerCase("tr-TR").replace(/\u0307/g, "");
  for (const [alan, kalip] of ALAN_TABLOSU) if (kalip.test(u)) return alan;
  return "Genel";
}

async function donemCek(donem) {
  const url = `https://kadroatlasi.com.tr/veri/kpss-${donem}.json`;
  const yanit = await fetch(url, { headers: { "user-agent": "TercihLab-veri/1.0" } });
  if (!yanit.ok) throw new Error(`HTTP ${yanit.status}`);
  return yanit.json();
}

const enCok = (sayim) => {
  let en = null, adet = 0;
  for (const [k, v] of Object.entries(sayim)) if (v > adet) { en = k; adet = v; }
  return adet > 0 ? en : null;
};

(async () => {
  const kum = new Map();          // "kurum|unvan|duzey" -> kayıt
  const erisilen = [], basarisiz = [];

  for (const donem of DONEMLER) {
    const anahtar = donem.replace("-", "/");
    let veri;
    try {
      veri = await donemCek(donem);
    } catch (e) {
      basarisiz.push(`${donem} (${e.message})`);
      continue;
    }
    if (!Array.isArray(veri.satirlar)) { basarisiz.push(`${donem} (satır yok)`); continue; }

    let satirSay = 0;
    for (const s of veri.satirlar) {
      const duzey = DUYEM[String(s.duzey || "").toLowerCase()];
      if (!duzey || !s.kurum || !s.unvan) continue;
      const key = `${s.kurum}|${s.unvan}|${duzey}`;
      if (!kum.has(key)) {
        kum.set(key, {
          kurum: s.kurum.trim(),
          kadro: s.unvan.trim(),
          duzey,
          puanlar: {},
          kontenjan: {},
          yerlesen: {},
          iller: new Set(),
          puanTuruSay: {},
          istihdamSay: {},
          hizmetSay: {},
          kodDonem: {},     // dönem -> kod[]
          nitelikDonem: {}, // dönem -> nitelik[]
          donemler: new Set()
        });
      }
      const k = kum.get(key);
      k.donemler.add(anahtar);

      if (typeof s.kontenjan === "number" && s.kontenjan > 0)
        k.kontenjan[anahtar] = (k.kontenjan[anahtar] || 0) + s.kontenjan;
      if (typeof s.yerlesen === "number")
        k.yerlesen[anahtar] = (k.yerlesen[anahtar] || 0) + s.yerlesen;
      if (typeof s.min === "number") {
        const m = k.puanlar[anahtar];
        k.puanlar[anahtar] = m == null ? s.min : Math.min(m, s.min);
      }

      if (s.il) k.iller.add(String(s.il).trim().toLocaleUpperCase("tr-TR"));
      if (s.puanTuru) k.puanTuruSay[s.puanTuru] = (k.puanTuruSay[s.puanTuru] || 0) + 1;
      if (s.istihdam) k.istihdamSay[s.istihdam] = (k.istihdamSay[s.istihdam] || 0) + 1;
      if (s.hizmetSinifi) k.hizmetSay[s.hizmetSinifi] = (k.hizmetSay[s.hizmetSinifi] || 0) + 1;
      if (s.kod) {
        const d = k.kodDonem[anahtar] || (k.kodDonem[anahtar] = new Set());
        d.add(String(s.kod));
      }
      if (Array.isArray(s.nitelik) && s.nitelik.length) {
        const d = k.nitelikDonem[anahtar] || (k.nitelikDonem[anahtar] = new Set());
        s.nitelik.forEach(n => d.add(String(n)));
      }
      satirSay++;
    }
    erisilen.push(`${donem}: ${veri.satirlar.length} kadro kodu → ${satirSay} satır işlendi`);
  }

  const kayitlar = [...kum.values()];

  // Aynı (kurum, unvan) birden fazla düzeydeyse adı ayır ki liste çakışmasın
  const cift = new Map();
  kayitlar.forEach(k => {
    const key = k.kurum + "|" + k.kadro;
    if (!cift.has(key)) cift.set(key, []);
    cift.get(key).push(k);
  });
  let ayrilan = 0;
  cift.forEach(liste => {
    if (liste.length > 1) {
      liste.forEach(k => { k.kadro = `${k.kadro} (${k.duzey})`; ayrilan++; });
    }
  });

  /** En güncel dönemin kod / nitelik listesi. */
  const sonDonem = (donemMap) => {
    const donemler = Object.keys(donemMap).sort();
    if (!donemler.length) return [];
    return [...donemMap[donemler[donemler.length - 1]]];
  };

  // En az bir dönemde taban puanı olanları tut (trend + simülasyon için gerekli)
  const puanli = kayitlar.filter(k => Object.keys(k.puanlar).length >= 1);
  const puansiz = kayitlar.filter(k => Object.keys(k.puanlar).length === 0);
  const ikiUzeri = puanli.filter(k => Object.keys(k.puanlar).length >= 2);
  const guncel = puanli.filter(k => k.puanlar["2026/1"] != null);

  // ---- data.js üret ----
  const donemAnahtarlar = erisilen.map(e => e.split(":")[0].replace("-", "/"));
  const toplamKodu = erisilen.reduce((t, e) => t + Number(e.split(":")[0].match(/\d+/) ? e.split(":")[1].match(/\d+/)[0] : 0), 0);
  const kaynakMetni = "ÖSYM yerleştirme sonuçları (en küçük/en büyük puanlar), kadroatlasi.com.tr üzerinden derlenmiştir";

  const ILLER_LIMIT = 0;    // 0 = iller sınırsız saklanır (şehir filtresi doğru çalışsın)
  const KOD_LIMIT = 6;

  const satirlar = puanli
    .sort((a, b) => a.kurum.localeCompare(b.kurum, "tr") ||
                    a.kadro.localeCompare(b.kadro, "tr") ||
                    a.duzey.localeCompare(b.duzey, "tr"))
    .map(k => {
      const alan = alanCikar(k.kadro);
      const iller = [...k.iller].sort((a, b) => a.localeCompare(b, "tr"));
      const yaygin = ILLER_LIMIT > 0 && iller.length > ILLER_LIMIT;
      const puanTuru = enCok(k.puanTuruSay);
      const istihdam = enCok(k.istihdamSay);
      const hizmet = enCok(k.hizmetSay);
      const kodlar = sonDonem(k.kodDonem).slice(0, KOD_LIMIT);
      const nitelik = sonDonem(k.nitelikDonem).sort();

      const parcalar = [
        "kurum: " + JSON.stringify(k.kurum),
        "kadro: " + JSON.stringify(k.kadro),
        "turler: [" + JSON.stringify(k.duzey) + "]",
        "alan: " + JSON.stringify(alan),
        "puanTuru: " + JSON.stringify(puanTuru || ""),
        // kısa liste doğrudan yazılır; çok yaygın kadrolarda sehir boş kalır
        "sehir: " + JSON.stringify(!yaygin && iller.length <= 3 ? iller.join(", ") : ""),
        "iller: " + JSON.stringify(yaygin ? [] : iller),
        "puanlar: " + JSON.stringify(k.puanlar),
        "kontenjan: " + JSON.stringify(k.kontenjan),
        "yerlesen: " + JSON.stringify(k.yerlesen)
      ];
      if (istihdam) parcalar.push("istihdam: " + JSON.stringify(istihdam));
      if (hizmet) parcalar.push("hizmet: " + JSON.stringify(hizmet));
      if (kodlar.length) parcalar.push("kodlar: " + JSON.stringify(kodlar));
      if (nitelik.length) parcalar.push("nitelik: " + JSON.stringify(nitelik));

      return "  { " + parcalar.join(", ") + " }";
    });

  const alanSayim = {};
  let tekIl = 0, cokIllu = 0, kodlu = 0, istihdamli = 0, hizmetli = 0, nitelikli = 0;
  puanli.forEach(k => {
    const a = alanCikar(k.kadro);
    alanSayim[a] = (alanSayim[a] || 0) + 1;
    if (k.iller.size === 1) tekIl++;
    else if (k.iller.size > 3) cokIllu++;
    if (sonDonem(k.kodDonem).length) kodlu++;
    if (enCok(k.istihdamSay)) istihdamli++;
    if (enCok(k.hizmetSay)) hizmetli++;
    if (sonDonem(k.nitelikDonem).length) nitelikli++;
  });

  const baslik = `// ---------------------------------------------------------------------------
// TercihLab — GERÇEK ÖSYM yerleştirme verisi
//
// Kaynak  : ÖSYM "Bazı Kamu Kurum ve Kuruluşlarının Kadro ve Pozisyonlarına
//           Yerleştirme Sonuçlarına İlişkin Sayısal Bilgiler" PDF'leri;
//           kadroatlasi.com.tr üzerinden ÖSYM PDF'lerinden satır satır derlenmiştir.
// Kapsam  : KPSS-2024/1, 2024/2, 2025/1, 2025/2 ve 2026/1 — ${toplamKodu} kadro kodu,
//           (kurum, unvan, öğrenim düzeyi) düzeyinde toplulaştırıldı → ${puanli.length} kayıt.
// Üretim  : node veri-hazirla.js   (güncelleme: ${new Date().toISOString().slice(0, 10)})
//
// puanlar    : dönem -> o dönemdeki EN KÜÇÜK (taban) puan, ÖSYM baskı değeri
// kontenjan  : dönem -> o dönemdeki toplam kontenjan
// yerlesen   : dönem -> o dönemdeki yerleşen sayısı (doluluuk = yerlesen/kontenjan)
// iller      : kadronun açıldığı iller (tam liste; şehir filtresi bununla çalışır)
// puanTuru   : ÖSYM'nin ilan ettiği puan türü (P3 / P93 / P94) — düzeyden türetilmedi
// kodlar     : ÖSYM kadro kodları (en güncel dönem, en fazla 6 tanesi)
// nitelik    : ÖSYM mesleki nitelik kodları (alan A/B/C/D/E kodları DEĞİLDİR)
// istihdam   : MEMUR / SÖZLEŞMELİ PERSONEL / KİT SÖZLEŞMELİ PERSONEL
// hizmet     : hizmet sınıfı (GİH, TH, AH, ...) — yalnızca ilan edilmişse
//
// NOT: KPSS-2026/2 tercih kılavuzu henüz yayımlanmadığı için bu dönemin verisi yok.
//       Kesin modda Kadrolar sekmesinden kontenjanı (varsa tabanı) girerek güncelleyin.
// ---------------------------------------------------------------------------

const VERI_BILGI = {
  kaynak: ${JSON.stringify(kaynakMetni)},
  guncelleme: ${JSON.stringify(new Date().toISOString().slice(0, 10))},
  donemler: ${JSON.stringify(donemAnahtarlar)},
  kadroSayisi: ${puanli.length},
  kadroKodSayisi: ${toplamKodu},
  kadroKoduOlan: ${kodlu},
  istihdamOlan: ${istihdamli},
  hizmetOlan: ${hizmetli},
  nitelikOlan: ${nitelikli},
  tekIlOlan: ${tekIl},
  osymSayfasi: "https://www.osym.gov.tr"
};

// Hedef dönem: KPSS-2026/2 tercih kılavuzu henüz YAYIMLANMADI (${new Date().toISOString().slice(0, 10)} itibarıyla).
// Kılavuz çıktığında Kadrolar sekmesinden bu dönemin kontenjanlarını girin ve Kesin modu açın.
const HEDEF_DONEM = "2026/2";

const TERCIH_TARIHLERI = {
  donem: "KPSS-2026/2",
  baslangic: "2026-12-17",
  bitis: "2026-12-24"
};

const DONEM_NOTLARI = {
  "2026/2": "KPSS-2026/2, 2026-KPSS puanlarıyla yapılacak (Lisans 7 Eki, Ön lisans 30 Eki, Ortaöğretim 19 Kas 2026 sonuçları). " +
            "Geçmiş dönem tabanları 2024-KPSS dönemine ait olduğu için arada sapma olabilir."
};

const ALANLAR = {
  "Genel": "Alan şartı yok — kadronun yalnızca öğrenim düzeyi şartı var",
  "A": "Hukuk, İktisat, İşletme, Kamu Yönetimi, Siyaset Bilimi, Uluslararası İlişkiler, MalİYE",
  "B": "Muhasebe, Bankacılık, Sigortacılık, Finans",
  "C": "Mühendislik ve Mimarlık",
  "D": "Fen Bilimleri, Matematik, İstatistik",
  "E": "Eğitim Bilimleri, Öğretmenlik"
};

const KPSS_TURLERI = ["Ortaöğretim", "Önlisans", "Lisans"];

const KADROLAR_BASLANGIC = [
${satirlar.join(",\n")}
];
`;

  fs.writeFileSync(path.join(__dirname, "data.js"), baslik, "utf8");

  const ozet = {
    erisilen,
    basarisiz,
    toplamKombinasyon: kayitlar.length,
    ikiDonemUzeri: ikiUzeri.length,
    puansiz: puansiz.length,
    dataJSYazilan: puanli.length,
    guncel2026_1: guncel.length,
    ayrikAd: ayrilan,
    alanDagilimi: alanSayim,
    kadroKoduOlan: kodlu,
    istihdamOlan: istihdamli,
    hizmetOlan: hizmetli,
    nitelikOlan: nitelikli,
    tekIlOlan: tekIl,
    ucIlveFazla: cokIllu
  };

  fs.writeFileSync(path.join(__dirname, "veri-ozet.json"),
    JSON.stringify({ ozet, donemSayilari: erisilen }, null, 2));

  console.log(JSON.stringify(ozet, null, 2));
})();
