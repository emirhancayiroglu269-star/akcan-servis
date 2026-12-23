// Satış yönetimi: satır iskontosu, parçalı ödeme (kalan açık hesap), yetersiz stok uyarısı, iskonto sınırı,
// satışı yapan personel, satış listesi, müşteri geçmişi, kâr yalnızca yetkiliye.
const { JSDOM } = require("jsdom");
const html = require("fs").readFileSync(require("path").join(__dirname, "..", "index.html"), "utf8");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const sonuc = []; let hata = 0; const ok = (a, k, d) => { sonuc.push((k ? "OK   " : "HATA ") + a + (d !== undefined ? " :: " + d : "")); if (!k) hata++; };
  const dom = new JSDOM(html, { runScripts: "dangerously", url: "https://x.test/#panel", pretendToBeVisual: true });
  const w = dom.window; w.scrollTo = () => {}; const errs = []; w.addEventListener("error", (e) => errs.push(e.message));
  await sleep(150);
  const T = w.__test, S = T.S, d = w.document, A = T.ACT;
  const click = (sel) => { const el = d.querySelector(sel); if (!el) throw new Error("yok " + sel); el.dispatchEvent(new w.MouseEvent("click", { bubbles: true })); };
  const type = (sel, v, ev = "input") => { const el = d.querySelector(sel); if (!el) throw new Error("yok " + sel); el.value = v; el.dispatchEvent(new w.Event(ev, { bubbles: true })); };
  const evet = async () => { await sleep(20); const b = d.querySelector('[data-act="onayEvet"]'); if (b) b.dispatchEvent(new w.MouseEvent("click", { bubbles: true })); await sleep(150); };
  T.setRol("yonetici");
  S.ayarlar.depolar = "Sultanbeyli,Velibaba"; S.ayarlar.iskontoSiniri = 10;
  S.stok.P1 = { id: "P1", kod: "P-1", ad: "Yağ filtresi", oem: "OEM-77", tur: "urun", kdv: 20, alis: 100, satis: 1000, miktar: { Sultanbeyli: 5 }, hareketler: [] };
  S.stok.P2 = { id: "P2", kod: "P-2", ad: "Fren diski", tur: "urun", kdv: 20, alis: 500, satis: 2000, miktar: { Sultanbeyli: 1 }, hareketler: [] };
  S.musteriler.M1 = { id: "M1", ad: "Örnek Müşteri", tel: "05000000000" };
  const git = async (h) => { w.location.hash = "#panel"; await sleep(20); w.location.hash = h; await sleep(60); };

  // 1) Satır iskontosu + parçalı ödeme, kalan açık hesap
  await git("#satis");
  A.sepetEkle({ id: "P1" }); A.sepetEkle({ id: "P1" }); await sleep(20);
  type("#s-depo", "Sultanbeyli", "change"); await sleep(20);
  type("#si-0", "10"); await sleep(10);
  ok("iskonto satır tutarına yansır", /1\.800,00/.test(d.querySelector("#s-net-0").textContent), d.querySelector("#s-net-0").textContent);
  ok("yönetici kârı görür", /Brüt kâr/.test(d.querySelector("#s-tot").textContent));
  type("#s-yon", "Parçalı", "change"); await sleep(30);
  type("#so-t-0", "500"); await sleep(10);
  click('[data-act="sOdEkle"]'); await sleep(20);
  type("#so-y-1", "Kredi Kartı", "change"); await sleep(20);
  type("#so-t-1", "700"); await sleep(10);
  ok("kalan açık hesap uyarısı", /600,00/.test(d.querySelector("#s-kalan").textContent) && /Müşteri seçin/.test(d.querySelector("#s-kalan").textContent), d.querySelector("#s-kalan").textContent);
  click('[data-act="satisTamamla"]'); await sleep(50);
  ok("müşteri yokken açık hesaplı satış kaydedilmez", Object.keys(S.satislar).length === 0);
  type("#s-mus", "Örnek Müşteri", "change"); await sleep(30);
  ok("müşteri geçmişi kartı çıkar", /Örnek Müşteri/.test(d.querySelector("#main").textContent));
  click('[data-act="satisTamamla"]'); await sleep(200);
  const s1 = Object.values(S.satislar)[0];
  ok("satış kaydedildi", !!s1);
  ok("iskontolu fiyat ve liste fiyatı saklanır", s1 && s1.kalemler[0].fiyat === 900 && s1.kalemler[0].liste === 1000 && s1.kalemler[0].isk === 10, s1 && JSON.stringify(s1.kalemler[0]));
  ok("parçalı tahsilat: nakit + kart + açık hesap", s1 && s1.tahsilatlar.map((t) => t.yontem + ":" + t.tutar).join(",") === "Nakit:500,Kredi Kartı:700,Veresiye:600", s1 && JSON.stringify(s1.tahsilatlar.map((t) => [t.yontem, t.tutar])));
  ok("tahsilat anahtarları ayrı", s1 && new Set(s1.tahsilatlar.map((t) => t.t)).size === 3);
  ok("yönetici iskonto aşımı işaretlenmez", s1 && !s1.iskontoAsim);
  ok("müşteriye bağlandı", s1 && s1.musteriId === "M1");

  // 2) Yetersiz stok uyarısı + kasiyer iskonto sınırı + satan kaydı + kâr görünmez
  T.setIzin(["araclar", "isemirleri", "musteriler", "randevular", "satislar", "stok"]); T.setRol("kasiyer");
  T.setKullanici({ eposta: "kasiyer@ornek.test", ad: "", rol: "kasiyer" });
  await git("#satis");
  A.sepetEkle({ id: "P2" }); A.sepetEkle({ id: "P2" }); await sleep(20);
  ok("depoda yetersiz stok satırda gösterilir", /deposunda 1 var/.test(d.querySelector("#main").textContent));
  ok("kasiyer kârı görmez", !/Brüt kâr/.test(d.querySelector("#s-tot").textContent) && !/alış/.test(d.querySelector("#s-kalemler").textContent));
  type("#si-0", "20"); await sleep(10);
  ok("iskonto sınırı uyarısı", /İskonto sınırı aşıldı/.test(d.querySelector("#s-tot").textContent));
  type("#s-yon", "Nakit", "change"); await sleep(20);
  // 029: negatif stoğa izin yok — "Yine de sat" seçeneği kaldırıldı, satış kaydedilmez
  click('[data-act="satisTamamla"]'); await sleep(30);
  ok("yetersiz stokta satış engellenir (negatif stok yok)", !Object.values(S.satislar).some((z) => z.id !== s1.id) && /yetersiz stok/i.test(d.body.textContent));
  S.stok.P2.miktar.Sultanbeyli = 2; await sleep(10);
  click('[data-act="satisTamamla"]'); await evet();
  const s2 = Object.values(S.satislar).find((z) => z.id !== s1.id);
  ok("stok yeterli olunca, iskonto onayından sonra satış kaydedilir", !!s2);
  ok("iskonto aşımı satışa işlenir", s2 && s2.iskontoAsim && s2.iskontoAsim.oran === 20 && s2.iskontoAsim.sinir === 10, s2 && JSON.stringify(s2.iskontoAsim));
  ok("satışı yapan kaydedilir", s2 && s2.satan === "kasiyer@ornek.test", s2 && s2.satan);

  // 3) Satış listesi ve panel uyarısı
  T.setIzin(null); T.setRol("yonetici");
  await git("#satis"); await A.satisSekme({ v: "liste" }); await sleep(20);
  const L = d.querySelector("#main").textContent;
  ok("satış listesi iki satışı gösterir", (L.match(/STS-/g) || []).length >= 2 && /İskonto sınırı aşan/.test(L));
  ok("personel filtresi", !!d.querySelector("#s-liste-per")); if (!d.querySelector("#s-liste-per")) { console.log(sonuc.join("\n")); process.exit(1); }
  type("#s-liste-per", "kasiyer@ornek.test", "change"); await sleep(40);
  ok("personel filtresi çalışır", (d.querySelector("#main .card .list").textContent.match(/STS-/g) || []).length === 1);
  await git("#panel");
  ok("panelde iskonto aşımı uyarısı", /iskonto sınırı aşıldı/.test(d.querySelector(".uyari-bar").textContent));
  // detay
  A.satisAc({ id: s1.id }); await sleep(20);
  ok("detayda liste fiyatı ve iskonto", /İsk\./.test(d.querySelector("#modal").textContent) && /Açık hesap/.test(d.querySelector("#modal").textContent));
  ok("sayfa hatası yok", errs.length === 0, errs.join(" | "));
  console.log(sonuc.join("\n"));
  if (hata) { console.log(hata + " hata"); process.exit(1); }
  process.exit(0);
})();
