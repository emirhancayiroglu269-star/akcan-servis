// Dış servis: ücret maliyete/kâra yansır, müşteriye yansıtma kalemi, dönüş tarihi geçince uyarı, dış servise ödeme akışı.
const { JSDOM } = require("jsdom");
const html = require("fs").readFileSync(require("path").join(__dirname, "..", "index.html"), "utf8");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const sonuc = []; let hata = 0; const ok = (a, k, d) => { sonuc.push((k ? "OK   " : "HATA ") + a + (d !== undefined ? " :: " + d : "")); if (!k) hata++; };
  const dom = new JSDOM(html, { runScripts: "dangerously", url: "https://x.test/#panel", pretendToBeVisual: true });
  const w = dom.window; w.scrollTo = () => {}; const errs = []; w.addEventListener("error", (e) => errs.push(e.message));
  await sleep(150);
  const T = w.__test, S = T.S, d = w.document, A = T.ACT;
  T.setRol("yonetici"); S.ayarlar.disServisKar = "20";
  const n = Date.now(), D = 864e5;
  S.tedarikciler.T1 = { id: "T1", ad: "Örnek Şanzıman Atölyesi", bakiye: 0, odemeler: [] };
  S.isemirleri.X = { id: "X", no: "SRV-X", plaka: "34DIS1", durum: "Dış Serviste", giris: n - 5 * D, teknisyen: "ENES", musteriAd: "Örnek",
    kalemler: [{ tip: "iscilik", ad: "Söküm takım", adet: 1, fiyat: 1200, kdv: 20 }], tahsilatlar: [],
    dis: { firma: "Örnek Şanzıman Atölyesi", gonderim: n - 4 * D, donus: n - 2 * D, ucret: "3600", tedarikciId: "T1" } };
  // panel uyarısı
  w.location.hash = "#isemirleri"; await sleep(30); w.location.hash = "#panel"; await sleep(60);
  ok("dönüş tarihi geçince panel uyarısı", /dış servisten dönmedi/.test(d.querySelector(".uyari-bar").textContent));
  ok("dış serviste kartında ücret", /3\.600,00/.test(d.querySelector("#main").textContent));
  // formda özet + yansıt
  A.isAc({ id: "X" }); await sleep(40);
  const oz = d.querySelector("#f-dis-ozet").textContent;
  ok("formda geç kalma uyarısı ve maliyet", /dönmedi/.test(oz) && /3\.000,00/.test(oz), oz.replace(/\s+/g, " ").slice(0, 160));
  await A.disYansit(); await sleep(20);
  let k = T.getF().kalemler.filter((x) => x.disServis);
  ok("müşteriye yansıt: %20 kârla işçilik kalemi", k.length === 1 && k[0].fiyat === 4320 && k[0].tip === "iscilik", JSON.stringify(k));
  await A.disYansit(); await sleep(20);
  ok("ikinci tıklamada kalem çoğalmaz", T.getF().kalemler.filter((x) => x.disServis).length === 1);
  // kaydet, kapat; kâr hesabı
  T.getF().durum = "Tamamlandı"; S.ayarlar.kkMaddeler = "";
  await A.isKaydet(); await sleep(120);
  const r = S.isemirleri.X;
  const h = T.hesap(r.kalemler, r.indirim);
  ok("kayıt yansıtılan kalemle kaydedildi", r.kalemler.length === 2 && h.genel === 5520, h.genel);
  w.location.hash = "#raporlar"; await sleep(60);
  const rap = d.querySelector("#main").textContent.replace(/\s/g, "");
  // brüt kâr: matrah 5520/1.2 = 4600; maliyet = 3600/1.2 = 3000 => 1600
  ok("raporda brüt kâr dış servis maliyeti düşülmüş", /Brütkâr\(KDVhariç\)1\.600,00₺/.test(rap), (rap.match(/Brütkâr\(KDVhariç\)[^₺]*₺/) || [])[0]);
  // ödeme akışı
  A.isAc({ id: "X" }); await sleep(40);
  await A.disOdeme({}, null); await sleep(80);
  ok("ödeme penceresi tedarikçiyle açılır, tutar ve açıklama dolu", /Örnek Şanzıman Atölyesi/.test(d.querySelector("#modal").textContent) && d.querySelector("#t-od-tutar").value === "3600" && /SRV-X/.test(d.querySelector("#t-od-not").value), d.querySelector("#t-od-tutar").value + " | " + d.querySelector("#t-od-not").value);
  S.tedarikciler.T1.odemeler = [{ t: n, tutar: 3600, yontem: "Havale/EFT", not: "SRV-X 34 DIS 1 dış servis" }];
  A.kapat(); await sleep(20); A.isAc({ id: "X" }); await sleep(40);
  ok("ödenen tutar iş emrinde görünür", /ödenen 3\.600,00 ₺ ✓/.test(d.querySelector("#f-dis-ozet").textContent), d.querySelector("#f-dis-ozet").textContent.replace(/\s+/g, " ").slice(0, 200));
  ok("sayfa hatası yok", errs.length === 0, errs.join(" | "));
  console.log(sonuc.join("\n"));
  if (hata) { console.log(hata + " hata"); process.exit(1); }
  process.exit(0);
})();
