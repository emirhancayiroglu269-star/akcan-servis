// Net kâr: giderler sınıflandırılır. Maaş/SGK personel (işletme gideri içinde, tek kaynak: giderler), faiz/banka finansman,
// KDV ödemesi kârdan düşülmez, demirbaş/kuruluş yatırım olarak ayrı, kurumlar vergisi/stopaj vergi öncesi kârdan sonra düşülür.
// Personel modülündeki maaş/avans kayıtları net kâra ikinci kez girmez. Raporlar ekranı bu dökümü gösterir.
const { JSDOM } = require("jsdom");
const html = require("fs").readFileSync(require("path").join(__dirname, "..", "index.html"), "utf8");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const sonuc = []; let hata = 0; const ok = (a, k, d) => { sonuc.push((k ? "OK   " : "HATA ") + a + (d !== undefined && !k ? " :: " + d : "")); if (!k) hata++; };
  const dom = new JSDOM(html, { runScripts: "dangerously", url: "https://x.test/#panel", pretendToBeVisual: true });
  const w = dom.window; w.scrollTo = () => {}; const errs = []; w.addEventListener("error", (e) => errs.push(e.message));
  await sleep(150);
  const T = w.__test, S = T.S, d = w.document;
  const sinif = (k) => T.giderSinif(k);
  ok("1. sınıflar: Maaş, Vergi/SSK → personel", sinif("Maaş") === "personel" && sinif(" vergi/ssk ") === "personel" && sinif("Personel / maaş") === "personel");
  ok("   Faiz, Banka Masrafları → finansman", sinif("Faiz") === "finansman" && sinif("Banka Masrafları") === "finansman");
  ok("   KDV → kdv; DEMİRBAŞLAR, Çelik Kasa, Tadilat/Demirbaş, KURULUŞ MASRAF → yatırım", sinif("KDV") === "kdv" && ["DEMİRBAŞLAR", "Çelik Kasa", "Tadilat/Demirbaş", "KURULUŞ MASRAF"].every((k) => sinif(k) === "yatirim"));
  ok("   Kurumlar Vergisi, Stopaj → vergi; Kira, Yemek, bilinmeyen → işletme", sinif("Kurumlar Vergisi") === "vergi" && sinif("Stopaj") === "vergi" && ["Kira", "Yemek", "Yeni kategori", ""].every((k) => sinif(k) === "isletme"));
  const G = [["Kira", 10000], ["Yemek", 2000], ["Maaş", 30000], ["Vergi/SSK", 5000], ["Faiz", 1000], ["KDV", 8000], ["DEMİRBAŞLAR", 20000], ["Kurumlar Vergisi", 4000], ["Stopaj", 1000]].map(([kategori, tutar]) => ({ kategori, tutar }));
  const N = T.netKarHesap(100000, G);
  ok("2. işletme toplamı = işletme + personel + finansman (48.000)", N.isletme === 12000 && N.personel === 35000 && N.finansman === 1000 && N.isletmeTop === 48000, JSON.stringify(N));
  ok("   vergi öncesi = brüt − işletme toplamı (52.000); KDV ve yatırım düşülmedi", N.vergiOncesi === 52000 && N.kdv === 8000 && N.yatirim === 20000);
  ok("   vergi sonrası = vergi öncesi − kurumlar vergisi − stopaj (47.000)", N.vergi === 5000 && N.vergiSonrasi === 47000);

  // 3) Raporlar ekranı: bu ay bir satış + giderler + personel modülünde maaş/avans kaydı
  T.setRol("yonetici");
  const simdi = Date.now();
  S.satislar.S1 = { id: "S1", no: "STS-1", tarih: simdi, depo: "Sultanbeyli", iptal: false, kalemler: [{ tip: "parca", ad: "Balata", adet: 1, fiyat: 12000, kdv: 20, alis: 0 }], tahsilatlar: [] };
  G.forEach((g, i) => { S.giderler["G" + i] = Object.assign({ id: "G" + i, tarih: simdi }, g); });
  S.personel.P1 = { id: "P1", ad: "Usta", maas: 99999, aktif: true, hareketler: [{ id: "h1", t: simdi, tur: "Maaş ödemesi", tutar: 99999 }, { id: "h2", t: simdi, tur: "Avans", tutar: 5000 }] };
  w.location.hash = "#raporlar"; await sleep(200);
  const kart = d.getElementById("net-kar-dokum"), metin = kart ? kart.textContent : "";
  const tl = (n) => n.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  // brüt kâr = 12.000 KDV dahil → 10.000 matrah, maliyet 0
  ok("3. raporlarda net kâr dökümü var", !!kart, d.body.textContent.slice(0, 200));
  ok("   vergi öncesi: 10.000 − 48.000 = −38.000", metin.includes(tl(-38000)), metin);
  ok("   vergi sonrası: −43.000", metin.includes(tl(-43000)), metin);
  ok("   KDV ödemesi ve yatırım 'kârdan düşülmez' satırında", /Kârdan düşülmez · KDV ödemesi/.test(metin) && metin.includes(tl(8000)) && metin.includes(tl(20000)));
  ok("   personel modülündeki maaş/avans (99.999 / 5.000) net kâra girmedi", !metin.includes(tl(99999)) && !metin.includes(tl(104999)));
  const tiles = [...d.querySelectorAll(".tile")].map((t) => t.textContent).join(" | ");
  ok("   kutucuklar: vergi öncesi ve vergi sonrası net kâr", /Vergi öncesi net kâr/.test(tiles) && /Vergi sonrası net kâr/.test(tiles) && !/brüt kâr − gider/.test(tiles), tiles);
  ok("sayfa hatası yok", errs.length === 0, errs.join(" | "));
  console.log(sonuc.join("\n"));
  if (hata) { console.log("FAIL " + hata); process.exit(1); }
  console.log("✓ t74 net kâr"); process.exit(0);
})();
