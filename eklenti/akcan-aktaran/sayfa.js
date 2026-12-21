// Akcan Aktaran — BizimHesap sayfasının içinde (MAIN world) çalışır.
// 1) Sayfanın KENDİ yaptığı veri isteklerinin (/api/ altındaki JSON) yanıtlarını okuyup eklentiye iletir.
// 2) Eklenti isterse YALNIZ OKUMA amaçlı iki isteği tekrarlar: belge listesi (sayfa sayfa) ve belge ayrıntısı.
//    Başka hiçbir adrese istek atılmaz; BizimHesap'a veri yazan hiçbir istek yapılmaz.
(function () {
  "use strict";
  if (window.__akcanAktaran) return;
  window.__akcanAktaran = true;
  const ILET = "akcan-aktaran:yanit", KOMUT = "akcan-aktaran:komut", CEVAP = "akcan-aktaran:cevap";
  const ilgili = (url) => {
    try { const u = new URL(url, location.href); return u.origin === location.origin && /^\/api\//i.test(u.pathname); } catch { return false; }
  };
  const ilet = (m) => window.postMessage(m, location.origin);
  const gonder = (url, yontem, istek, durum, metin) => {
    if (durum !== 200 || !metin || metin.length > 20_000_000) return null;
    const t = metin.trimStart()[0];
    if (t !== "{" && t !== "[") return null;
    let yanit; try { yanit = JSON.parse(metin); } catch { return null; }
    ilet({ tip: ILET, url: new URL(url, location.href).href, yontem, istek: typeof istek === "string" ? istek : null, yanit });
    return yanit;
  };

  // Sayfanın API isteklerinde kullandığı başlıklar (ör. doğrulama başlığı) yalnız bellekte tutulur, dışarı gönderilmez
  const basliklar = {};
  let belgeSablonu = null; // sayfanın son belge listesi isteği (gövde)

  const eskiFetch = window.fetch;
  window.fetch = async function (girdi, ayar) {
    const cevap = await eskiFetch.apply(this, arguments);
    try {
      const url = typeof girdi === "string" ? girdi : girdi && girdi.url;
      if (url && ilgili(url)) {
        const yontem = (ayar && ayar.method) || (girdi && girdi.method) || "GET";
        const istek = ayar && typeof ayar.body === "string" ? ayar.body : null;
        if (ayar && ayar.headers) { try { new Headers(ayar.headers).forEach((v, k) => { if (!/^content-length$/i.test(k)) basliklar[k] = v; }); } catch { /* yok */ } }
        if (/\/retails\/getalldocuments$/i.test(new URL(url, location.href).pathname) && istek) belgeSablonu = istek;
        cevap.clone().text().then((m) => gonder(url, yontem, istek, cevap.status, m)).catch(() => {});
      }
    } catch { /* sayfanın işine karışma */ }
    return cevap;
  };

  const X = XMLHttpRequest.prototype, ac = X.open, yolla = X.send, baslikKoy = X.setRequestHeader;
  X.open = function (yontem, url) { this.__akcan = { yontem, url, basliklar: {} }; return ac.apply(this, arguments); };
  X.setRequestHeader = function (k, v) { if (this.__akcan) this.__akcan.basliklar[k] = v; return baslikKoy.apply(this, arguments); };
  X.send = function (govde) {
    const bilgi = this.__akcan;
    if (bilgi && ilgili(bilgi.url) && !bilgi.bizim) {
      Object.assign(basliklar, bilgi.basliklar);
      try { if (/\/retails\/getalldocuments$/i.test(new URL(bilgi.url, location.href).pathname) && typeof govde === "string") belgeSablonu = govde; } catch { /* yok */ }
      this.addEventListener("load", () => {
        try {
          if (this.responseType && this.responseType !== "text" && this.responseType !== "json") return;
          const metin = this.responseType === "json" ? JSON.stringify(this.response) : this.responseText;
          gonder(bilgi.url, bilgi.yontem, typeof govde === "string" ? govde : null, this.status, metin);
        } catch { /* yok say */ }
      });
    }
    return yolla.apply(this, arguments);
  };

  // ---- Yalnız okuma: eklentinin istediği tekrarlar ----
  const bekle = (ms) => new Promise((r) => setTimeout(r, ms));
  function oku(yontem, yol, govde) {
    return new Promise((coz) => {
      const x = new XMLHttpRequest();
      ac.call(x, yontem, yol, true);
      x.__akcan = { bizim: true };
      for (const [k, v] of Object.entries(basliklar)) { try { baslikKoy.call(x, k, v); } catch { /* yok */ } }
      if (govde && !Object.keys(basliklar).some((k) => /^content-type$/i.test(k))) baslikKoy.call(x, "Content-Type", "application/json;charset=UTF-8");
      x.onload = () => coz(gonder(yol, yontem, govde, x.status, x.responseText));
      x.onerror = () => coz(null);
      x.timeout = 60000; x.ontimeout = () => coz(null);
      yolla.call(x, govde || null);
    });
  }
  const GUID = /^[0-9a-f]{32}$/i;

  async function belgeler(k) {
    // Sayfanın kendi isteği gelene kadar en çok 20 sn bekle
    for (let i = 0; i < 40 && !belgeSablonu; i++) await bekle(500);
    if (!belgeSablonu) return { hata: "belge listesi isteği görülmedi" };
    let sablon; try { sablon = JSON.parse(belgeSablonu); } catch { return { hata: "şablon okunamadı" }; }
    const boy = 100, enCok = Math.max(1, Math.min(200, Number(k.maxSayfa) || 3));
    const liste = [];
    for (let s = 0; s < enCok; s++) {
      // Tüm geçmişte dönem filtresi en geniş seçenek (8); kısa taramada ekranın kendi dönemi
      const govde = Object.assign({}, sablon, { start: s * boy, length: boy, includeCanceled: "1" }, k.tumu ? { documentSearchCalendarType: 8 } : {});
      const y = await oku("POST", "/api/AngularControllers/retails/GetAllDocuments", JSON.stringify(govde));
      const satirlar = y && Array.isArray(y.data) ? y.data : null;
      if (!satirlar) return { hata: "liste okunamadı", liste };
      for (const r of satirlar) if (Array.isArray(r) && GUID.test(String(r[0]))) liste.push({ guid: String(r[0]).toUpperCase(), satir: JSON.stringify(r) });
      if (satirlar.length < boy) break;
      await bekle(700);
    }
    return { ok: true, liste };
  }

  async function detaylar(k) {
    let n = 0;
    for (const g of (k.guidler || []).slice(0, 1000)) {
      if (!GUID.test(g)) continue;
      await oku("GET", "/api/AngularControllers/retails/getdocumentdetails/" + g.toLowerCase(), null);
      n++;
      await bekle(600);
    }
    return { ok: true, n };
  }

  window.addEventListener("message", async (e) => {
    if (e.source !== window || e.origin !== location.origin) return;
    const m = e.data;
    if (!m || m.tip !== KOMUT) return;
    let sonuc;
    try {
      if (m.is === "belgeler") sonuc = await belgeler(m);
      else if (m.is === "detaylar") sonuc = await detaylar(m);
      else sonuc = { hata: "bilinmeyen komut" };
    } catch (err) { sonuc = { hata: String(err && err.message || err) }; }
    ilet({ tip: CEVAP, no: m.no, sonuc });
  });
})();
