// Akcan Aktaran — BizimHesap sayfasının içinde çalışır. Sayfanın KENDİ yaptığı veri isteklerinin yanıtlarını
// (yalnız /api/ altındaki JSON) okuyup eklentiye iletir. Hiçbir istek değiştirilmez, yeni istek atılmaz.
(function () {
  "use strict";
  if (window.__akcanAktaran) return;
  window.__akcanAktaran = true;
  const ILET = "akcan-aktaran:yanit";
  const ilgili = (url) => {
    try { const u = new URL(url, location.href); return u.origin === location.origin && /^\/api\//i.test(u.pathname); } catch { return false; }
  };
  const gonder = (url, yontem, istek, durum, metin) => {
    if (durum !== 200 || !metin || metin.length > 20_000_000) return;
    const t = metin.trimStart()[0];
    if (t !== "{" && t !== "[") return;
    let yanit; try { yanit = JSON.parse(metin); } catch { return; }
    window.postMessage({ tip: ILET, url: new URL(url, location.href).href, yontem, istek: typeof istek === "string" ? istek : null, yanit }, location.origin);
  };

  const eskiFetch = window.fetch;
  window.fetch = async function (girdi, ayar) {
    const cevap = await eskiFetch.apply(this, arguments);
    try {
      const url = typeof girdi === "string" ? girdi : girdi && girdi.url;
      if (url && ilgili(url)) {
        const yontem = (ayar && ayar.method) || (girdi && girdi.method) || "GET";
        const istek = ayar && typeof ayar.body === "string" ? ayar.body : null;
        cevap.clone().text().then((m) => gonder(url, yontem, istek, cevap.status, m)).catch(() => {});
      }
    } catch { /* sayfanın işine karışma */ }
    return cevap;
  };

  const X = XMLHttpRequest.prototype, ac = X.open, yolla = X.send;
  X.open = function (yontem, url) { this.__akcan = { yontem, url }; return ac.apply(this, arguments); };
  X.send = function (govde) {
    const bilgi = this.__akcan;
    if (bilgi && ilgili(bilgi.url)) {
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
})();
