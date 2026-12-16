// İç cariler (şirket aracı, personel) alacak toplamına ve vadesi geçen listesine katılmaz; ayrıca gösterilir.
const { JSDOM } = require("jsdom");
const html = require("fs").readFileSync(require("path").join(__dirname, "..", "index.html"), "utf8");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const sonuc = []; let hata = 0; const ok = (a, k, d) => { sonuc.push((k ? "OK   " : "HATA ") + a + (d !== undefined ? " :: " + d : "")); if (!k) hata++; };
  const dom = new JSDOM(html, { runScripts: "dangerously", url: "https://x.test/#panel", pretendToBeVisual: true });
  const w = dom.window; w.scrollTo = () => {}; const errs = []; w.addEventListener("error", (e) => errs.push(e.message));
  await sleep(150);
  const T = w.__test, eski = Date.now() - 90 * 86400000;
  const mus = { L: "L200 ŞİRKET ARACI (SATILACAK)", P: "EMİRHAN ÇAYIROĞLU (PERSONEL)", A: "AUTOVOS", B: "Burak Yolcu" };
  for (const [id, ad] of Object.entries(mus)) T.S.musteriler["m" + id] = { id: "m" + id, ad, bhId: id };
  for (const id of Object.keys(mus)) T.S.bhhareket["h" + id] = { id: "h" + id, musteriId: id, musteriAd: mus[id], yon: "borc", tip: "Satış", tutar: 50000, tarih: eski };
  T.setAY({ bhhareket: { bakiye: { L: 475042.39, P: 6170, A: 28045, B: 27020 } } });
  const L = T.vadeAnaliz(), adlar = L.map((x) => x.ad);
  ok("şirket aracı vadesi geçen listesinde yok", !adlar.some((a) => /ARACI/.test(a)), adlar.join(","));
  ok("personel carisi vadesi geçen listesinde yok", !adlar.some((a) => /PERSONEL/.test(a)));
  ok("gerçek müşteriler listede ve toplam doğru", adlar.length === 2 && Math.abs(L.reduce((t, x) => t + x.gecen, 0) - 55065) < 0.01, L.reduce((t, x) => t + x.gecen, 0));
  const I = T.icCariAlacak();
  ok("iç cariler ayrıca listeleniyor", I.length === 2 && I[0].bakiye === 475042.39, I.map((x) => x.ad + ":" + x.bakiye).join(","));
  T.S.ayarlar.icCariler = ["B"];
  ok("Ayarlar'daki iç cari listesi de hariç tutuluyor", T.vadeAnaliz().length === 1);
  delete T.S.ayarlar.icCariler;
  ok("büyük/küçük harf farkıyla da tanınıyor", T.icCariMi("Şirket Aracı Transit", "x") && T.icCariMi("Ali Veli (Personel)", "y") && !T.icCariMi("Personel Oto", "z"));
  ok("sayfa hatası yok", errs.length === 0, errs.join(" | "));
  console.log(sonuc.join("\n"));
  if (hata) { console.log("FAIL " + hata); process.exit(1); }
  console.log("✓ t54 iç cariler alacak toplamına katılmıyor");
  process.exit(0);
})();
