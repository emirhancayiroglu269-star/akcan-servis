// Panel 360: Yönetim / Operasyon / Finans sekmeleri, kişi izinlerine göre görünüm, BizimHesap satışlarının iki kez sayılmaması.
const { JSDOM } = require("jsdom");
const html = require("fs").readFileSync(require("path").join(__dirname, "..", "index.html"), "utf8");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const sonuc = []; let hata = 0; const ok = (a, k, d) => { sonuc.push((k ? "OK   " : "HATA ") + a + (d !== undefined ? " :: " + d : "")); if (!k) hata++; };
  const dom = new JSDOM(html, { runScripts: "dangerously", url: "https://x.test/#panel", pretendToBeVisual: true });
  const w = dom.window; w.scrollTo = () => {}; const errs = []; w.addEventListener("error", (e) => errs.push(e.message));
  await sleep(150);
  const T = w.__test, d = w.document, S = T.S, now = Date.now();
  const kal = (fiyat, tip, ad) => [{ ad: ad || "Fren balatası", kod: "FB1", tip: tip || "parca", adet: 1, fiyat, kdv: 20 }];
  S.satislar["s1"] = { id: "s1", no: "STS-1", tarih: now - 1000, musteriAd: "Ali Veli", kalemler: kal(1000) };
  S.satislar["s2"] = { id: "s2", no: "STS-2", tarih: now - 2000, iptal: true, kalemler: kal(5000) };
  S.isemirleri["i1"] = { id: "i1", no: "SRV-1", plaka: "34ABC1", durum: "Tamamlandı", giris: now - 5000, kapanis: now - 3000, musteriAd: "Ali Veli", kalemler: kal(400, "iscilik", "Bakım işçiliği").concat(kal(600)) };
  S.bhhareket = S.bhhareket || {};
  S.bhhareket["h1"] = { id: "h1", tip: "Satış", yon: "borc", tarih: now - 1000, tutar: 2500, musteriAd: "Veli Can" };
  S.bhhareket["h2"] = { id: "h2", tip: "Satış", yon: "borc", tarih: now - 1000, tutar: 1000, musteriAd: "Ali Veli", programNo: "STS-1" };
  S.giderler["g1"] = { id: "g1", tarih: now - 1000, tutar: 700, kategori: "Kira" };
  S.tedarikciler["t1"] = { id: "t1", ad: "Dinamik", bakiye: -3000 };
  S.stok["k1"] = { id: "k1", ad: "Yağ filtresi", tur: "urun", kritik: 5, alis: 100, satis: 150, miktar: { Merkez: 2 }, hareketler: [{ t: now - 100, depo: "Merkez", degisim: -1, aciklama: "Satış STS-1" }, { t: now - 200, depo: "Merkez", degisim: 3, aciklama: "Alış A1" }] };
  S.stok["k2"] = { id: "k2", ad: "Bitmiş parça", tur: "urun", alis: 50, miktar: { Merkez: 0 } };
  const main = () => d.querySelector("#main"), sek = () => [...d.querySelectorAll(".panel-sek .chip")].map((b) => b.textContent).join(",");
  const git = async (h) => { w.location.hash = "#stok"; await sleep(20); w.location.hash = h; await sleep(60); };

  T.setIzin(null); T.setRol("yonetici"); await git("#panel");
  ok("yönetici üç sekmeyi görür", sek() === "Yönetim,Operasyon,Finans", sek());
  ok("yönetimde mevcut panel kartları durur", /Teslime hazır/.test(main().textContent) && /Periyodik bakım/.test(main().textContent));
  ok("hızlı işlem düğmeleri", ["satisGit", "isYeni", "musYeni", "panelTahsilat", "tedOdemeYeni", "ozetAc"].every((a) => d.querySelector(`.hizli-islem [data-act="${a}"]`)));
  ok("uyarılar: kritik stok ve teslim bekleyen", /1 kritik stok/.test(d.querySelector(".uyari-bar").textContent) && /araç teslim bekliyor/.test(d.querySelector(".uyari-bar").textContent));
  const grafikTop = main().querySelector(".card h2 .sub").textContent;
  ok("satış grafiği BizimHesap'tan gelen program satışını iki kez saymaz", grafikTop.replace(/\s/g, "") === "4.500,00₺", grafikTop); // 1000 servis + 1000 perakende + 2500 BH
  await T.ACT.panelGrafik({ v: "ay" }); await sleep(20);
  ok("aylık grafiğe geçilir", main().querySelectorAll("svg.chart rect").length >= 3);

  await T.ACT.panelSek({ v: "operasyon" }); await sleep(20);
  const o = main().textContent;
  ok("operasyon: servis, satış, stok bölümleri", /Servis/.test(o) && /Bugün satış adedi/.test(o) && /Ürün çeşidi/.test(o));
  ok("iptal satış sayılmaz (bugün 1 satış)", /Bugünsatışadedi1/.test(o.replace(/\s/g, "")));
  ok("stokta olmayan ve depo değeri", /Stoktaolmayan1/.test(o.replace(/\s/g, "")) && /Depostokdeğeri\(alış\)200,00₺/.test(o.replace(/\s/g, "")));
  ok("son giriş ve çıkış listeleri", /Alış A1/.test(o) && /Satış STS-1/.test(o));
  ok("en çok işlem yapılan müşteri", /Ali Veli/.test(o) && /Veli Can/.test(o));

  await T.ACT.panelSek({ v: "finans" }); await sleep(20);
  const f = main().textContent.replace(/\s/g, "");
  ok("finans: tedarikçi borcu", /Tedarikçiborcumuz3.000,00₺/.test(f));
  ok("finans: bu ay satış ve gider", /Buaysatış4.500,00₺/.test(f) && /Buaygider\(1\)700,00₺/.test(f));
  ok("finans: kasa/banka uyarısı", /BizimHesapbunlarıprogramavermez/.test(f));

  // Usta: finans yok, para kutucukları yok
  T.setIzin(["araclar", "isemirleri", "musteriler", "randevular", "stok"]); T.setRol("usta"); w.__test.ACT.panelSek({ v: "finans" }); await git("#panel");
  ok("usta finans sekmesini görmez", sek() === "Genel,Operasyon", sek());
  ok("usta yetkisiz sekmeden genele düşer", /Teslime hazır/.test(main().textContent));
  ok("usta için satış grafiği yok", !main().querySelector("svg.chart"));
  ok("usta hızlı işlemde tahsilat ve satış görmez", !d.querySelector('.hizli-islem [data-act="panelTahsilat"]') && !d.querySelector('.hizli-islem [data-act="satisGit"]'));
  await T.ACT.panelSek({ v: "operasyon" }); await sleep(20);
  ok("usta operasyonda para tutarı görmez", !/işçilik geliri/.test(main().textContent) && !/Depo stok değeri/.test(main().textContent) && !/Bugün satış/.test(main().textContent));

  // Kasa izinli kasiyer: finans var, alacak ve BizimHesap kalemleri yok
  T.setIzin(["araclar", "isemirleri", "musteriler", "randevular", "satislar", "stok", "kasa"]); T.setRol("kasiyer"); await git("#panel");
  ok("kasa izniyle finans sekmesi", sek() === "Genel,Operasyon,Finans", sek());
  await T.ACT.panelSek({ v: "finans" }); await sleep(20);
  const k = main().textContent;
  ok("kasiyer toplam alacak ve BizimHesap satışını görmez", !/Toplam alacak/.test(k) && !/BizimHesap'ta girilen satış/.test(k));
  ok("sayfa hatası yok", errs.length === 0, errs.join(" | "));
  console.log(sonuc.join("\n"));
  if (hata) { console.log(hata + " hata"); process.exit(1); }
  process.exit(0);
})();
