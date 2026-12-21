// Akcan Aktaran — BizimHesap sekmesinde (eklenti tarafında) çalışır.
// 1) sayfa.js'i sayfaya ekler, onun ilettiği JSON yanıtlarını arka plana gönderir.
// 2) Ekran tablolarını (sunucuda oluşturulan listeler: kasa/banka, masraf, çek/senet, belge ayrıntısı) okur.
(function () {
  "use strict";
  const A = globalThis.AKTARAN;
  const giris = /\/bhlogin/i.test(location.pathname);

  const arkaya = (mesaj) => { try { chrome.runtime.sendMessage(mesaj).catch(() => {}); } catch { /* eklenti yenilendi */ } };

  if (giris) { arkaya({ tip: "oturumKapali", url: location.href }); return; }

  // sayfa.js'i mümkün olan en erken anda ekle
  try {
    const s = document.createElement("script");
    s.src = chrome.runtime.getURL("sayfa.js");
    s.onload = () => s.remove();
    (document.head || document.documentElement).appendChild(s);
  } catch { /* yok */ }

  window.addEventListener("message", (e) => {
    if (e.source !== window || e.origin !== location.origin) return;
    const m = e.data;
    if (!m || m.tip !== "akcan-aktaran:yanit") return;
    if (!A.jsonOkunur(m.url)) return;
    arkaya({ tip: "json", url: m.url, yontem: m.yontem, istek: m.istek, yanit: m.yanit, sayfa: location.pathname });
  });

  function tablolariOku() {
    if (!A.sayfaOkunur(location.href)) return;
    const tablolar = [];
    document.querySelectorAll("table").forEach((tb) => {
      if (tb.closest("form[action*='login' i], .modal:not(.in)")) return;
      const baslikHucre = tb.querySelectorAll("thead th, thead td");
      const baslik = [...(baslikHucre.length ? baslikHucre : (tb.querySelector("tr") || { querySelectorAll: () => [] }).querySelectorAll("th"))].map((h) => h.innerText);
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
    if (tablolar.length) arkaya({ tip: "tablo", url: location.href, tablolar, sayfa: location.pathname });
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
})();
