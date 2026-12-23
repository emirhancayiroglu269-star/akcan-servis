// Günlük ciro grafiği: her gün 00:00 (dahil) – ertesi gün 00:00 (hariç). Gece yarısından hemen sonraki satış önceki güne yazılmaz.
const { JSDOM } = require("jsdom");
const html = require("fs").readFileSync(require("path").join(__dirname, "..", "index.html"), "utf8");
const dom = new JSDOM(html, { runScripts: "dangerously", url: "https://x.test/#panel", pretendToBeVisual: true });
const w = dom.window; w.scrollTo = () => {}; const errs = []; w.addEventListener("error", (e) => errs.push(e.message));
setTimeout(() => {
  const sonuc = []; let hata = 0; const ok = (a, k, d) => { sonuc.push((k ? "OK   " : "HATA ") + a + (d !== undefined && !k ? " :: " + d : "")); if (!k) hata++; };
  const T = w.__test, D = (y, m, g, h = 0, dk = 0) => new w.Date(y, m - 1, g, h, dk).getTime();
  const b = D(2026, 12, 1), e = D(2026, 12, 4);
  const satis = (t, tutar) => ({ tarih: t, kalemler: [{ tip: "parca", adet: 1, fiyat: tutar, kdv: 20 }], indirim: 0 });
  const is = (t, tutar) => ({ kapanis: t, kalemler: [{ tip: "iscilik", adet: 1, fiyat: tutar, kdv: 20 }], indirim: 0 });
  const G = T.gunlukCiro(b, e,
    [is(D(2026, 12, 2, 0, 15), 300), is(D(2026, 12, 1, 23, 59), 30)],
    [satis(D(2026, 12, 2, 0, 0), 100), satis(D(2026, 12, 2, 0, 30), 200), satis(D(2026, 12, 1, 23, 59), 10), satis(D(2026, 12, 3, 23, 59), 7), satis(D(2026, 12, 4, 0, 10), 999)]);
  ok("3 gün", G.length === 3, G.length);
  ok("1 Aralık: yalnız 23:59 kayıtları (perakende 10, servis 30)", G[0].p === 10 && G[0].s === 30, JSON.stringify(G[0]));
  ok("2 Aralık: 00:00, 00:15 ve 00:30 kayıtları bu günde (perakende 300, servis 300)", G[1].p === 300 && G[1].s === 300, JSON.stringify(G[1]));
  ok("3 Aralık: 23:59 satışı; aralık dışındaki 4 Aralık 00:10 sayılmadı", G[2].p === 7, JSON.stringify(G[2]));
  ok("günler bitişik, çakışma yok", G[0].bit === G[1].t && G[1].bit === G[2].t && G[2].bit === e);
  ok("sayfa hatası yok", errs.length === 0, errs.join("|"));
  console.log(sonuc.join("\n")); console.log(hata ? "FAIL" : "✓ t75 günlük ciro"); process.exit(hata ? 1 : 0);
}, 300);
