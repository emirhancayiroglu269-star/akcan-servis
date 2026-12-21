// Akcan Aktaran — BizimHesap sekmesinde (eklenti tarafında) çalışır.
// 1) sayfa.js'in (MAIN world) ilettiği JSON yanıtlarını arka plana gönderir.
// 2) Ekran tablolarını (sunucuda oluşturulan listeler: kasa/banka hareketleri, masraf, ekstre) okur.
// 3) Taramada arka planın istediği adımı yürütür (belge listesini sayfalamak, bağlantıları toplamak).
(function () {
  "use strict";
  const A = globalThis.AKTARAN;
  const giris = /\/bhlogin/i.test(location.pathname);

  const arkaya = (mesaj) => { try { return chrome.runtime.sendMessage(mesaj).catch(() => null); } catch { return Promise.resolve(null); } };

  if (giris) { arkaya({ tip: "oturumKapali", url: location.href }); return; }

  window.addEventListener("message", (e) => {
    if (e.source !== window || e.origin !== location.origin) return;
    const m = e.data;
    if (!m) return;
    if (m.tip === "akcan-aktaran:yanit") {
      if (!A.jsonOkunur(m.url)) return;
      arkaya({ tip: "json", url: m.url, yontem: m.yontem, istek: m.istek, yanit: m.yanit, sayfa: location.pathname });
    } else if (m.tip === "akcan-aktaran:cevap" && bekleyen.has(m.no)) {
      bekleyen.get(m.no)(m.sonuc); bekleyen.delete(m.no);
    }
  });

  // MAIN world'e komut gönder, cevabını bekle
  const bekleyen = new Map(); let sayac = 0;
  function komut(is, ek, sure = 30 * 60_000) {
    return new Promise((coz) => {
      const no = ++sayac + ":" + Date.now();
      bekleyen.set(no, coz);
      setTimeout(() => { if (bekleyen.has(no)) { bekleyen.delete(no); coz({ hata: "zaman aşımı" }); } }, sure);
      window.postMessage(Object.assign({ tip: "akcan-aktaran:komut", is, no }, ek), location.origin);
    });
  }

  function tablolariTopla() {
    const tablolar = [];
    document.querySelectorAll("table").forEach((tb) => {
      if (tb.closest("form[action*='login' i], .modal:not(.in)")) return;
      const baslikHucre = tb.querySelectorAll("thead th, thead td");
      let baslik = [...(baslikHucre.length ? baslikHucre : (tb.querySelector("tr") || { querySelectorAll: () => [] }).querySelectorAll("th"))].map((h) => h.innerText);
      // DataTables başlığı ayrı bir tabloda tutar: boşsa kardeş başlık tablosundan al
      if (!baslik.some((x) => String(x || "").trim())) {
        const kap = tb.closest(".dataTables_wrapper, .dataTables_scroll");
        const bas = kap && kap.querySelectorAll(".dataTables_scrollHead thead th, .dataTables_scrollHead thead td");
        if (bas && bas.length) baslik = [...bas].map((h) => h.innerText);
      }
      if (tb.closest(".dataTables_scrollHead")) return; // yalnız başlık tablosu
      const govdeSatir = tb.querySelectorAll(baslikHucre.length ? "tbody tr" : "tr");
      const satirlar = [];
      govdeSatir.forEach((tr) => {
        const hucreler = [...tr.querySelectorAll("td")];
        if (!hucreler.length) return;
        if (tr.querySelector("input[type=password]")) return;
        satirlar.push({ hucreler: hucreler.map((td) => (td.innerText || "").slice(0, 2000)), baglantilar: [...tr.querySelectorAll("a[href]")].map((a) => a.href).slice(0, 10) });
      });
      if (satirlar.length) tablolar.push({ baslik, satirlar });
    });
    return tablolar;
  }
  // Hesap hareket ekranında başlıktaki hesap adı ve "Bakiye : 1.234,56" satırı
  function hesapBasligi() {
    if (!/\/web\/ngn\/acc\/ngnaccount$/i.test(location.pathname)) return null;
    const satirlar = (document.body.innerText || "").split("\n").map((x) => x.trim()).filter(Boolean);
    const i = satirlar.findIndex((x) => /^Bakiye\s*:\s*-?[\d.]+(,\d+)?$/i.test(x));
    if (i < 1) return null;
    return { ad: satirlar[i - 1], bakiye: satirlar[i].replace(/^Bakiye\s*:\s*/i, "") };
  }
  function tablolariOku() {
    if (!A.sayfaOkunur(location.href)) return Promise.resolve();
    const hb = hesapBasligi();
    if (hb) arkaya({ tip: "hesapBaslik", url: location.href, ad: hb.ad, bakiye: hb.bakiye });
    const tablolar = tablolariTopla();
    return tablolar.length ? arkaya({ tip: "tablo", url: location.href, tablolar, sayfa: location.pathname }) : Promise.resolve();
  }

  // Listeler sonradan dolduğu için birkaç kez ve değişiklik olunca oku (aynı içerik tekrar yazılmaz)
  let zamanlayici = null;
  const planla = (ms) => { clearTimeout(zamanlayici); zamanlayici = setTimeout(tablolariOku, ms); };
  const basla = () => {
    planla(2500);
    setTimeout(tablolariOku, 9000);
    try { new MutationObserver(() => planla(3000)).observe(document.body, { childList: true, subtree: true }); } catch { /* yok */ }
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", basla); else basla();

  // ---- Tarama adımları ----
  const bekle = (ms) => new Promise((r) => setTimeout(r, ms));
  let adimSuruyor = false;
  chrome.runtime.onMessage.addListener((m) => {
    if (!m || m.tip !== "adim" || adimSuruyor) return;
    adimSuruyor = true;
    (async () => {
      await bekle(4000);
      await tablolariOku();
      const sonuc = { ok: true, baglantilar: [] };
      if (m.eylem === "belgeler") {
        const b = await komut("belgeler", { maxSayfa: m.maxSayfa, tumu: !!m.tumu });
        if (b.hata) sonuc.hata = b.hata;
        const liste = b.liste || [];
        sonuc.belge = liste.length;
        if (liste.length) {
          const istenen = await arkaya({ tip: "belgeListesi", liste: liste.map((x) => ({ guid: x.guid, iz: A.iz(x.satir) })), sinir: m.detaySiniri });
          const guidler = (istenen && istenen.guidler) || [];
          if (guidler.length) { const d = await komut("detaylar", { guidler }); sonuc.detay = d.n || 0; if (d.hata) sonuc.hata = d.hata; }
        }
      } else if (m.eylem === "hesaplar") {
        sonuc.baglantilar = [...document.querySelectorAll("a[href*='ngnaccount?']")].map((a) => a.href).filter((h) => /[?&]guid=[0-9a-f]{32}/i.test(h));
      }
      await bekle(1500);
      await tablolariOku();
      return sonuc;
    })().catch((e) => ({ hata: String(e && e.message || e), baglantilar: [] }))
      .then((sonuc) => { adimSuruyor = false; arkaya({ tip: "adimBitti", sonuc }); });
  });
})();
