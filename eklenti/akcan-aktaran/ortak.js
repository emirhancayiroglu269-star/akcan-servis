// Akcan Aktaran — ortak (saf) yardımcılar. Hem eklentide (service worker, importScripts) hem Node testlerinde kullanılır.
// Kurallar:
//  * BizimHesap'a HİÇBİR ŞEY yazılmaz; yalnız ekranın zaten yüklediği veri okunur.
//  * Giriş, kullanıcı, firma, ayar, entegrasyon gibi adresler hiç okunmaz (gizli bilgi taşıyabilirler).
//  * Parola, anahtar, kart, IBAN gibi alanlar veritabanına gitmeden "[gizli]" yapılır.
(function (kok) {
  "use strict";

  // Okunmayacak adresler (küçük harfe çevrilmiş yol üzerinde aranır)
  const ENGEL = /(bhlogin|login|logout|signin|signup|register|auth|token|password|parola|sifre|şifre|captcha|\/users?\b|\/user\/|\/account\/|firms?\/|\/firm|ecommerce|integration|entegrasyon|apikey|api-key|settings|ayarlar|\/set\/|\/sec\/|\/usr\/|subscription|abonelik|license|lisans|session|sms|smtp|mail|notification|payment\/(card|pos|token)|virtualpos|sanalpos)/i;

  // Değeri gizlenecek alan adları
  const GIZLI_ALAN = /(token|password|passwd|parola|sifre|şifre|secret|apikey|api_key|firmid|firm_id|cookie|session|iban|accountno|account_no|hesapno|hesap_no|cardno|card_no|cardnumber|kartno|kart_no|cvv|cvc|expir|tckn|tcno|tc_no|identityno|identity_no|kimlikno|kimlik_no|pin\b|otp)/i;

  const BH_KOK = "https://uygulama.bizimhesap.com";

  function yolAl(url) {
    try { const u = new URL(url, BH_KOK); return u.origin === BH_KOK ? u.pathname : null; } catch { return null; }
  }

  const KIMLIK_PARCA = /^([0-9a-f]{32}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\d+)$/i;
  const GUID = /^[0-9a-f]{32}$|^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  /** "/api/AngularControllers/retails/getdocumentdetails/ABC..." → { kaynak: "retails/getdocumentdetails/:id", kimlikler: ["ABC..."] } */
  function kaynakAyir(yol) {
    const parcalar = yol.replace(/^\/api\/(AngularControllers\/)?/i, "").split("/").filter(Boolean);
    const kimlikler = [];
    const ad = parcalar.map((p) => { if (KIMLIK_PARCA.test(p)) { kimlikler.push(p.replace(/-/g, "").toUpperCase()); return ":id"; } return p.toLowerCase(); });
    return { kaynak: ad.join("/"), kimlikler };
  }

  /** Bu adresten gelen JSON okunabilir mi? */
  function jsonOkunur(url) {
    const yol = yolAl(url);
    if (!yol) return false;
    if (!/^\/api\//i.test(yol)) return false;
    return !ENGEL.test(yol);
  }

  /** Bu ekranın tabloları okunabilir mi? */
  function sayfaOkunur(url) {
    const yol = yolAl(url);
    if (!yol) return false;
    if (!/^\/web\/ngn\//i.test(yol)) return false;
    return !ENGEL.test(yol);
  }

  /** Gizli alanları "[gizli]" yapar (derin kopya döner). */
  function temizle(v, derinlik = 0) {
    if (derinlik > 40) return null;
    if (Array.isArray(v)) return v.map((x) => temizle(x, derinlik + 1));
    if (v && typeof v === "object") {
      const o = {};
      for (const [k, x] of Object.entries(v)) o[k] = GIZLI_ALAN.test(k) && x !== null && x !== "" ? "[gizli]" : temizle(x, derinlik + 1);
      return o;
    }
    return v;
  }

  /** Sıralı anahtarlı JSON (aynı içerik → aynı metin) */
  function kanon(v) {
    if (Array.isArray(v)) return "[" + v.map(kanon).join(",") + "]";
    if (v && typeof v === "object") return "{" + Object.keys(v).sort().map((k) => JSON.stringify(k) + ":" + kanon(v[k])).join(",") + "}";
    return JSON.stringify(v === undefined ? null : v);
  }

  /** Hızlı, kararlı 64 bit iz (FNV-1a, iki tur) — güvenlik için değil, değişiklik tespiti için */
  function iz(metin) {
    let h1 = 0x811c9dc5, h2 = 0x01000193 ^ 0x5bd1e995;
    for (let i = 0; i < metin.length; i++) {
      const c = metin.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
      h2 = Math.imul(h2 ^ c, 0x5bd1e995) >>> 0;
    }
    return h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0");
  }

  const KIMLIK_ADLARI = ["guid", "Guid", "GUID", "id", "Id", "ID", "documentGuid", "DocumentGuid", "documentId", "DocumentId"];
  function kimlikBul(o) {
    if (!o || typeof o !== "object") return null;
    for (const k of KIMLIK_ADLARI) if (o[k] !== undefined && o[k] !== null && o[k] !== "") return String(o[k]);
    for (const k of Object.keys(o)) if (/guid$/i.test(k) && o[k]) return String(o[k]);
    return null;
  }

  /** Yanıttaki en büyük nesne dizisini bulur (derinlik ≤ 4) */
  function enBuyukDizi(v, yol = [], derinlik = 0, en = { dizi: null, yol: [] }) {
    if (derinlik > 4 || !v || typeof v !== "object") return en;
    if (Array.isArray(v)) {
      const nesne = v.filter((x) => x && typeof x === "object" && !Array.isArray(x)).length;
      const satir = v.filter((x) => Array.isArray(x) && x.length && GUID.test(String(x[0] || ""))).length;
      if ((nesne && nesne >= v.length / 2) || (satir && satir >= v.length / 2)) {
        if (!en.dizi || v.length > en.dizi.length) { en.dizi = v; en.yol = yol; }
      }
      return en;
    }
    for (const [k, x] of Object.entries(v)) enBuyukDizi(x, yol.concat(k), derinlik + 1, en);
    return en;
  }

  function istekAyristir(govde) {
    if (govde === undefined || govde === null || govde === "") return null;
    if (typeof govde === "object") return govde;
    try { return JSON.parse(govde); } catch { return String(govde).slice(0, 2000); }
  }

  const KAYIT_SINIRI = 150000; // tek kaydın en büyük JSON boyu (karakter)

  function sinirla(data) {
    const s = JSON.stringify(data);
    if (s.length <= KAYIT_SINIRI) return data;
    return { kesildi: true, boy: s.length, ozet: s.slice(0, 2000) };
  }

  /**
   * Bir JSON yanıtını bh_veri satırlarına böler.
   * @returns [{kaynak,id,iz,sayfa,data}]
   */
  function jsonKayitlari({ url, yontem, istek, yanit, sayfa, zaman }) {
    const yol = yolAl(url);
    if (!yol || !jsonOkunur(url)) return [];
    const { kaynak, kimlikler } = kaynakAyir(yol);
    const temizIstek = temizle(istekAyristir(istek));
    const temizYanit = temizle(yanit);
    // Adreste kimlik varsa (ör. belge ayrıntısı) yanıtın tamamı o kimliğin tek kaydıdır
    if (kimlikler.length) {
      return [{ kaynak, id: kimlikler.join("/"), iz: iz(kanon(temizYanit)), sayfa: sayfa || null,
        data: sinirla({ kayit: temizYanit, istek: temizIstek, url: yol, yontem: yontem || "GET", zaman }) }];
    }
    const { dizi, yol: diziYolu } = enBuyukDizi(temizYanit);
    const satirlar = [];
    if (dizi && dizi.length) {
      dizi.forEach((kayit, sira) => {
        if (!kayit || typeof kayit !== "object") return;
        const icerik = kanon(kayit);
        const satirKimlik = Array.isArray(kayit) && GUID.test(String(kayit[0] || "")) ? String(kayit[0]).replace(/-/g, "").toUpperCase() : null;
        const id = satirKimlik || kimlikBul(kayit) || ("iz:" + iz(kaynak + "|" + icerik));
        const data = sinirla({ kayit, istek: temizIstek, url: yol, yontem: yontem || "GET", alan: diziYolu.join("."), sira, zaman });
        satirlar.push({ kaynak, id, iz: iz(icerik), sayfa: sayfa || null, data });
      });
      // Dizi dışındaki bilgiler (toplam sayfa, toplam tutar vb.) ayrı bir özet satırı olarak
      const ozet = Object.assign({}, temizYanit);
      let hedef = ozet; for (let i = 0; i < diziYolu.length - 1; i++) { hedef[diziYolu[i]] = Object.assign({}, hedef[diziYolu[i]]); hedef = hedef[diziYolu[i]]; }
      if (diziYolu.length) hedef[diziYolu[diziYolu.length - 1]] = "[" + dizi.length + " kayıt]";
      const ozetMetin = kanon({ ozet, istek: temizIstek });
      satirlar.push({ kaynak: kaynak + "#ozet", id: "istek:" + iz(kanon(temizIstek)), iz: iz(ozetMetin), sayfa: sayfa || null, data: sinirla({ ozet, istek: temizIstek, url: yol, yontem: yontem || "GET", zaman }) });
    } else {
      const icerik = kanon({ yanit: temizYanit, istek: temizIstek });
      const tekId = kimlikBul(temizYanit && temizYanit.data) || kimlikBul(temizYanit) || ("istek:" + iz(kanon(temizIstek) + "|" + yol));
      satirlar.push({ kaynak, id: tekId, iz: iz(icerik), sayfa: sayfa || null, data: sinirla({ kayit: temizYanit, istek: temizIstek, url: yol, yontem: yontem || "GET", zaman }) });
    }
    return satirlar;
  }

  /**
   * Ekrandan okunan tabloları bh_veri satırlarına böler.
   * tablolar: [{baslik:[...], satirlar:[{hucreler:[...], baglantilar:[...]}]}]
   */
  function tabloKayitlari({ url, tablolar, sayfa, zaman }) {
    const yol = yolAl(url);
    if (!yol || !sayfaOkunur(url)) return [];
    let arama = ""; try { arama = new URL(url, BH_KOK).search; } catch { /* yok */ }
    const temizArama = arama.replace(/(token|key|sifre|password)=[^&]*/gi, "$1=[gizli]");
    const satirlar = [];
    (tablolar || []).forEach((t, ti) => {
      const kaynak = ("sayfa" + yol + (ti ? "#t" + ti : "")).toLowerCase();
      const baslik = (t.baslik || []).map((x) => String(x || "").trim());
      const baslikMetin = baslik.join("|");
      let ust = null;
      (t.satirlar || []).forEach((s, sira) => {
        const kayit = {};
        const hucreler = (s.hucreler || []).map((h) => String(h ?? "").replace(/\s+/g, " ").trim());
        if (baslik.length && hucreler.slice(0, baslik.length).join("|") === baslikMetin) return; // tablo içinde tekrar eden başlık
        if (!hucreler.some((h) => h)) return; // boş satır
        hucreler.forEach((h, i) => { kayit[baslik[i] || "s" + i] = h; });
        // Ekstredeki kalem satırları gibi ilk hücresi boş alt satırlar, üstteki satırla ilişkilendirilir
        if (hucreler[0]) ust = kayit; else if (ust) kayit._ust = ust;
        const temiz = temizle(kayit);
        const baglantilar = (s.baglantilar || []).filter((b) => yolAl(b) && !ENGEL.test(yolAl(b) || ""));
        let id = null;
        for (const b of baglantilar) { const m = /[?&](guid|id)=([0-9a-f-]{8,})/i.exec(b); if (m) { id = m[2].replace(/-/g, "").toUpperCase(); break; } }
        const icerik = kanon(temiz);
        if (!Object.values(temiz).some((x) => x)) return; // boş satır
        satirlar.push({ kaynak, id: id || ("iz:" + iz(kaynak + temizArama + "|" + icerik)), iz: iz(icerik + "|" + baglantilar.join(" ")),
          sayfa: sayfa || yol, data: sinirla({ kayit: temiz, baglantilar, url: yol + temizArama, sira, zaman }) });
      });
    });
    return satirlar;
  }

  /** Hesap hareket ekranının başlığı (hesap adı ve bakiyesi): BizimHesap'ın hesap listesinde olmayan POS hesapları için */
  function hesapBaslikKaydi({ url, ad, bakiye, zaman }) {
    const yol = yolAl(url);
    if (!yol || !/^\/web\/ngn\/acc\/ngnaccount$/i.test(yol) || !sayfaOkunur(url)) return [];
    const m = /[?&]guid=([0-9a-f]{32})/i.exec(String(url));
    const temizAd = String(ad || "").replace(/\s+/g, " ").trim().slice(0, 200);
    if (!m || !temizAd) return [];
    const kayit = { ad: temizAd, bakiye: String(bakiye || "").trim().slice(0, 40) };
    return [{ kaynak: "bh/hesap", id: m[1].toUpperCase(), iz: iz(kanon(kayit)), sayfa: yol, data: { kayit, url: yol, zaman } }];
  }

  /** Aynı (kaynak,id) bir partide bir kez bulunmalı (PostgREST upsert kuralı) — sonuncusu kalır */
  function tekille(satirlar) {
    const m = new Map();
    for (const s of satirlar) m.set(s.kaynak + "\u0000" + s.id, s);
    return [...m.values()];
  }

  /**
   * Tarama adımları. eylem:
   *  belgeler  — ekranın kendi belge listesi isteğini sayfa sayfa tekrarlar, değişen belgelerin ayrıntısını (kalemler) okur
   *  hesaplar  — Hesaplarım'daki kasa/banka/POS hesaplarının hareket ekranlarını sıraya ekler
   * Tüm geçmiş taramasında ayrıca her tedarikçinin ayrıntılı ekstresi (kalemleriyle) okunur;
   * tedarikçi listesi Akcan veritabanından alınır (kimlikler BizimHesap kimlikleriyle aynı).
   */
  const ADIMLAR = [
    { yol: "/web/ngn/doc/ngnretailsales", eylem: "belgeler" },
    { yol: "/web/ngn/doc/ngnretailpurchases", eylem: "belgeler" },
    { yol: "/web/ngn/doc/ngnretailproposals", eylem: "belgeler" },
    { yol: "/web/ngn/acc/ngnaccounts", eylem: "hesaplar" },
    { yol: "/web/ngn/acc/ngncostss" },
    { yol: "/web/ngn/acc/ngncredits" },
    { yol: "/web/ngn/acc/ngnchequeportfolio" },
    { yol: "/web/ngn/acc/ngnbondportfolio" },
    { yol: "/web/ngn/acc/ngnprojects" },
    { yol: "/web/ngn/app/ngneinvoices" },
    { yol: "/web/ngn/org/ngnassets" },
    { yol: "/web/ngn/pos/ngncustomers" },
    { yol: "/web/ngn/org/ngnsuppliers" },
    { yol: "/web/ngn/org/ngnemployees" },
    { yol: "/web/ngn/sto/ngnwarehouses" },
  ];
  /** Taranacak BizimHesap ekranları (yalnız liste/okuma ekranları) */
  const TUR = [
    "/web/ngn/doc/ngnretailsales",
    "/web/ngn/doc/ngnretailpurchases",
    "/web/ngn/doc/ngnretailproposals",
    "/web/ngn/acc/ngnaccounts",
    "/web/ngn/acc/ngncostss",
    "/web/ngn/acc/ngncredits",
    "/web/ngn/acc/ngnchequeportfolio",
    "/web/ngn/acc/ngnbondportfolio",
    "/web/ngn/acc/ngnprojects",
    "/web/ngn/pos/ngncustomers",
    "/web/ngn/org/ngnsuppliers",
    "/web/ngn/org/ngnemployees",
    "/web/ngn/sto/ngnwarehouses",
    "/web/ngn/app/ngneinvoices",
    "/web/ngn/org/ngnassets",
  ];

  const api = { ENGEL, GIZLI_ALAN, BH_KOK, TUR, ADIMLAR, GUID, kaynakAyir, yolAl, jsonOkunur, sayfaOkunur, temizle, kanon, iz, kimlikBul, enBuyukDizi, jsonKayitlari, tabloKayitlari, hesapBaslikKaydi, tekille, KAYIT_SINIRI };
  kok.AKTARAN = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
