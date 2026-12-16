// Personel: yalnız yönetici görür; maaş/avans/kesinti/izin özeti ve iş emrinden prim tahmini doğru hesaplanır.
const { JSDOM } = require("jsdom");
const html = require("fs").readFileSync(require("path").join(__dirname, "..", "index.html"), "utf8");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const sonuc = []; let hata = 0; const ok = (a, k, d) => { sonuc.push((k ? "OK   " : "HATA ") + a + (d !== undefined ? " :: " + d : "")); if (!k) hata++; };
  const dom = new JSDOM(html, { runScripts: "dangerously", url: "https://x.test/#panel", pretendToBeVisual: true });
  const w = dom.window; w.scrollTo = () => {}; w.confirm = () => true; const errs = []; w.addEventListener("error", (e) => errs.push(e.message));
  await sleep(150);
  const T = w.__test, d = w.document, $ = (q) => d.querySelector(q);
  const g = (y, m, gun) => new Date(y, m - 1, gun, 12).getTime();
  T.S.ayarlar.primOrani = 10; T.S.ayarlar.teknisyenler = "ENES, BERAT";
  T.S.isemirleri.i1 = { id: "i1", durum: "Teslim Edildi", kapanis: g(2026, 12, 5), teknisyen: "ENES", kalemler: [{ tip: "iscilik", ad: "Mekanik", adet: 1, fiyat: 3000 }, { tip: "parca", ad: "Filtre", adet: 1, fiyat: 500 }] };
  T.S.isemirleri.i2 = { id: "i2", durum: "İşlemde", kapanis: null, teknisyen: "ENES", kalemler: [{ tip: "iscilik", ad: "x", adet: 1, fiyat: 9000 }] };
  T.S.isemirleri.i3 = { id: "i3", durum: "Tamamlandı", kapanis: g(2026, 11, 28), teknisyen: "ENES", kalemler: [{ tip: "iscilik", ad: "y", adet: 1, fiyat: 7000 }] };
  const p = { id: "p1", ad: "Enes", maas: 30000, teknisyenAdi: "ENES", aktif: true,
    hareketler: [{ id: "h1", t: g(2026, 12, 3), tur: "Avans", tutar: 5000 }, { id: "h2", t: g(2026, 12, 10), tur: "Kesinti", tutar: 1000 }, { id: "h3", t: g(2026, 11, 20), tur: "Avans", tutar: 4000 }],
    izinler: [{ id: "z1", bas: g(2026, 11, 30) - 12 * 3600000, bit: g(2026, 12, 2) - 12 * 3600000, gun: 3, tur: "Yıllık izin" }] };
  T.S.personel.p1 = p;
  const o = T.perOzet(p, "2026-12");
  ok("kalan maaş = maaş − kesinti − avans (yalnız bu ay)", o.kalan === 24000, o.kalan);
  ok("avans yalnız seçili ayın", o.avans === 5000 && T.perOzet(p, "2026-11").avans === 4000);
  ok("ay sınırını aşan iznin yalnız bu aya düşen günleri sayılır", o.izinGun === 2 && T.perOzet(p, "2026-11").izinGun === 1, o.izinGun);
  ok("prim tahmini: bu ay kapanan iş emrindeki işçilik × %10 (açık iş ve geçen ay sayılmaz)", o.prim.is === 1 && o.prim.isc === 3000 && o.prim.prim === 300, JSON.stringify(o.prim));

  T.setRol("usta"); w.location.hash = "#personel"; await sleep(80);
  ok("usta Personel sayfasını göremez", !d.querySelector('a[href="#personel"]') && !/Personel<\/h1>/.test($("#main").innerHTML));
  T.setRol("kasiyer"); w.location.hash = "#panel"; await sleep(30); w.location.hash = "#personel"; await sleep(80);
  ok("kasiyer Personel sayfasını göremez", !d.querySelector('a[href="#personel"]') && !/Personel<\/h1>/.test($("#main").innerHTML));
  T.setRol("yonetici"); w.location.hash = "#panel"; await sleep(30); w.location.hash = "#personel"; await sleep(80);
  ok("yönetici Personel sayfasını görür ve kişi listelenir", /Personel<\/h1>/.test($("#main").innerHTML) && $("#main").textContent.includes("Enes"));

  // Yeni personel ekle, avans ve izin ekle, kaydet
  T.ACT.perYeni(); await sleep(20);
  T.getF().ad = "Hamza"; T.getF().maas = "20000"; T.getF().gorev = "Çırak";
  $("#ph-tutar").value = "2500"; T.ACT.perHareketEkle(); await sleep(10);
  $("#pz-bas").value = "2026-12-14"; $("#pz-bit").value = "2026-12-16"; T.ACT.perIzinEkle(); await sleep(10);
  await T.ACT.perKaydet(); await sleep(40);
  const h = Object.values(T.S.personel).find((x) => x.ad === "Hamza");
  ok("yeni personel kaydedildi (avans ve 3 günlük izinle)", h && h.maas === 20000 && h.hareketler.length === 1 && h.hareketler[0].tutar === 2500 && h.izinler[0].gun === 3, h && JSON.stringify(h.izinler));
  ok("sayfa hatası yok", errs.length === 0, errs.join(" | "));
  console.log(sonuc.join("\n"));
  if (hata) { console.log("FAIL " + hata); process.exit(1); }
  console.log("✓ t55 personel takibi");
  process.exit(0);
})();
