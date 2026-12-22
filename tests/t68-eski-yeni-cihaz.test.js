// Eski ve yeni programın (cihazların) birlikte çalışması: gerçek eski program (canlıdaki ce86735 sürümü, tests/fixtures)
// ve yeni program aynı sahte veritabanını (028 kuralı, tests/_surum_sahte.js) paylaşır.
// Kombinasyonlar: iki yeni, iki eski, eski+yeni (iki yön), eşzamanlı satış (stok), en düşük sürüm, kaydedilemeyen değişikliğin saklanması.
const { JSDOM } = require("jsdom");
const fs = require("fs"), path = require("path"), zlib = require("zlib");
const { yeniTablo } = require("./_surum_sahte.js");
const YENI = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
// Eski programın davranışı değiştirilmez; yalnız test için kendi put/stokEtkisiUygula fonksiyonları __test'e açılır
const ESKI_HAM = zlib.gunzipSync(fs.readFileSync(path.join(__dirname, "fixtures", "eski-istemci-ce86735.html.gz"))).toString("utf8");
const ESKI = ESKI_HAM.replace("window.__test={", "window.__test={put,stokEtkisiUygula,");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const sonuc = []; let hata = 0;
  const ok = (a, k, d) => { const s = (k ? "OK   " : "HATA ") + a + (d !== undefined && !k ? " :: " + d : ""); console.log(s); sonuc.push(s); if (!k) hata++; };
  const t = yeniTablo();
  const ac = async (html, kim, ad) => {
    const dom = new JSDOM(html, { runScripts: "dangerously", url: "https://x.test/#panel", pretendToBeVisual: true });
    const w = dom.window; w.scrollTo = () => {}; w.__hatalar = []; w.addEventListener("error", (e) => w.__hatalar.push(e.message));
    await sleep(120);
    w.__test.setSb(t.istemci(kim)); w.__test.setRol("yonetici"); w.__ad = ad;
    return w;
  };
  // Önbelleği veritabanından doldur (program açılışı / gerçek zamanlı güncelleme)
  const yukle = (w, col, id) => { w.__test.S[col][id] = t.al(col, id); };
  const S = (w) => w.__test.S;
  const yaz = async (w, col, id, obj) => { try { await w.__test.put(col, id, obj); return null; } catch (e) { return String((e && e.message) || e); } };
  const cak = (h) => /AKCAN_CAKISMA/.test(h || "");

  t.koy("isemirleri", "I1", { no: "SRV-1", durum: "İşlemde", kalemler: [], tahsilatlar: [], not: "" });
  t.koy("stok", "P1", { ad: "Fren balatası", tur: "urun", miktar: { Sultanbeyli: 10 }, hareketler: [], kritik: 2 });
  t.koy("musteriler", "M1", { ad: "Ali", tel: "1", odemeler: [] });

  const N1 = await ac(YENI, "u-yonetici", "yeni-1"), N2 = await ac(YENI, "u-kasiyer", "yeni-2");
  const E1 = await ac(ESKI, "u-usta", "eski-1"), E2 = await ac(ESKI, "u-enes", "eski-2");
  ok("eski program dosyası gerçekten eski sürüm (sürüm bilgisi göndermiyor), yalnız test erişimi eklendi", !ESKI_HAM.includes("_istemci") && YENI.includes("_istemci") && ESKI.length - ESKI_HAM.length === "put,stokEtkisiUygula,".length);
  for (const w of [N1, N2, E1, E2]) for (const [c, i] of [["isemirleri", "I1"], ["stok", "P1"], ["musteriler", "M1"]]) yukle(w, c, i);

  // --- İki yeni cihaz: aynı iş emri
  const f1 = JSON.parse(JSON.stringify(S(N1).isemirleri.I1)), f2 = JSON.parse(JSON.stringify(S(N2).isemirleri.I1));
  let h1 = await yaz(N1, "isemirleri", "I1", Object.assign(f1, { not: "yonetici notu" }));
  let h2 = await yaz(N2, "isemirleri", "I1", Object.assign(f2, { tahsilatlar: [{ t: 5, tutar: 200, yontem: "Nakit" }] }));
  ok("iki yeni cihaz: ilk kayıt geçti, ikinci (eski kopya) reddedildi", h1 === null && cak(h2), h2);
  ok("iki yeni cihaz: ilk cihazın değişikliği veritabanında duruyor", t.al("isemirleri", "I1").not === "yonetici notu" && t.al("isemirleri", "I1").tahsilatlar.length === 0);
  ok("ikinci cihazın önbelleği güncel hâle getirildi, kullanıcıya açıklayıcı mesaj", S(N2).isemirleri.I1.not === "yonetici notu" && /başka bir cihazda değiştirildi/.test(N2.__test.hataMesaj({ message: h2 })) && /üzerine yazılır/.test(N2.__test.hataMesaj({ message: h2 })));
  ok("kaydedilemeyen değişiklik bu cihazda saklandı (kurtarma)", JSON.parse(N2.localStorage.getItem("akcan_kurtarma") || "[]").some((x) => x.id === "I1" && x.obj.tahsilatlar.length === 1));
  // Kullanıcı uyarıyı görüp bilerek yeniden kaydeder (ekrandaki kopya ile): geçer, kurtarma kaydı silinir
  h2 = await yaz(N2, "isemirleri", "I1", f2);
  ok("uyarıdan sonra bilerek yeniden kaydetmek geçiyor ve saklanan kopya temizleniyor", h2 === null && t.al("isemirleri", "I1").tahsilatlar.length === 1 && !JSON.parse(N2.localStorage.getItem("akcan_kurtarma") || "[]").some((x) => x.id === "I1"), h2);
  // Yeni cihaz kendi ardışık kayıtlarında çakışmaz (dönen sürümü önbelleğe alır)
  h1 = await yaz(N2, "isemirleri", "I1", Object.assign({}, S(N2).isemirleri.I1, { durum: "Tamamlandı" }));
  h2 = await yaz(N2, "isemirleri", "I1", Object.assign({}, S(N2).isemirleri.I1, { not: "ardışık" }));
  ok("yeni cihaz kendi ardışık kayıtlarında çakışmıyor", h1 === null && h2 === null && t.al("isemirleri", "I1").durum === "Tamamlandı" && t.al("isemirleri", "I1").not === "ardışık", (h1 || "") + (h2 || ""));

  // --- İki eski cihaz
  for (const w of [E1, E2]) yukle(w, "isemirleri", "I1");
  h1 = await yaz(E1, "isemirleri", "I1", Object.assign({}, S(E1).isemirleri.I1, { not: "usta (eski)" }));
  h2 = await yaz(E2, "isemirleri", "I1", Object.assign({}, S(E2).isemirleri.I1, { kalemler: [{ tip: "iscilik", ad: "x", adet: 1, fiyat: 1 }] }));
  ok("iki eski cihaz: ikinci eski cihazın kaydı reddedildi, ilkinin değişikliği duruyor", h1 === null && cak(h2) && t.al("isemirleri", "I1").not === "usta (eski)" && t.al("isemirleri", "I1").kalemler.length === 0, h2);
  ok("eski program da reddi anlaşılır mesajla gösteriyor", /başka bir cihazda değiştirildi/.test(E2.__test.hataMesaj({ message: h2 })));
  // Eski programın kendi ardışık kaydı (gerçek zamanlı güncelleme gelmeden): geçer
  h1 = await yaz(E1, "isemirleri", "I1", Object.assign({}, S(E1).isemirleri.I1, { durum: "Teslim Edildi" }));
  ok("eski cihaz kendi ardışık kaydında çakışmıyor", h1 === null && t.al("isemirleri", "I1").durum === "Teslim Edildi" && t.al("isemirleri", "I1").not === "usta (eski)", h1);

  // --- Eski + yeni (iki yön)
  for (const w of [N1, E2]) yukle(w, "musteriler", "M1");
  h1 = await yaz(N1, "musteriler", "M1", Object.assign({}, S(N1).musteriler.M1, { tel: "yeni-tel" }));
  h2 = await yaz(E2, "musteriler", "M1", Object.assign({}, S(E2).musteriler.M1, { ad: "Ali (eski)" }));
  ok("yeni yazdıktan sonra eski cihazın eski kopyası reddedildi", h1 === null && cak(h2) && t.al("musteriler", "M1").tel === "yeni-tel" && t.al("musteriler", "M1").ad === "Ali", h2);
  for (const w of [N1, E2]) yukle(w, "musteriler", "M1");
  h1 = await yaz(E2, "musteriler", "M1", Object.assign({}, S(E2).musteriler.M1, { ad: "Ali Veli" }));
  h2 = await yaz(N1, "musteriler", "M1", Object.assign({}, JSON.parse(JSON.stringify(S(N1).musteriler.M1)), { tel: "ikinci" }));
  // N1'in önbelleği E2'nin yazımından önce yüklendi; yeni program önbellekteki sürümü kullanır → reddedilmeli
  ok("eski yazdıktan sonra yeni cihazın eski kopyası reddedildi", h1 === null && cak(h2) && t.al("musteriler", "M1").ad === "Ali Veli" && t.al("musteriler", "M1").tel === "yeni-tel", h2);

  // --- Eşzamanlı satış: iki yeni kasa aynı ürünü aynı anda satar
  for (const w of [N1, N2]) yukle(w, "stok", "P1");
  const satis = (w, no) => ({ id: "S-" + no, no, depo: "Sultanbeyli", kalemler: [{ tip: "parca", stokId: "P1", ad: "Fren balatası", adet: 1, fiyat: 100, kdv: 20 }], tahsilatlar: [], iptal: false, stokEtkisi: {}, bhAktarildi: false });
  const sat = async (w, no) => { const s = satis(w, no); const u = w.__test.stokEtkisiHazirla(s, "satis"); await w.__test.put("satislar", s.id, s); await u(); };
  const [r1, r2] = await Promise.allSettled([sat(N1, "STS-A"), sat(N2, "STS-B")]);
  const p = t.al("stok", "P1");
  ok("eşzamanlı satış: iki satış da kaydedildi", r1.status === "fulfilled" && r2.status === "fulfilled" && t.al("satislar", "S-STS-A") && t.al("satislar", "S-STS-B"), JSON.stringify([r1.reason, r2.reason]));
  ok("eşzamanlı satış: stok iki kez düştü (10 → 8), iki hareket de var, kritik seviye korundu", p.miktar.Sultanbeyli === 8 && p.hareketler.length === 2 && p.kritik === 2, JSON.stringify(p));
  ok("satış belgesi stok kartından önce yazıldı (belge asıl kayıt)", (() => { const g = t.gunluk.map((x) => x[1] + "/" + x[2]); return g.indexOf("satislar/S-STS-A") < g.lastIndexOf("stok/P1") && g.indexOf("satislar/S-STS-B") < g.lastIndexOf("stok/P1"); })());
  ok("satış belgesinde stok etkisi kayıtlı (senkron miktarı belgelerden yeniden hesaplar)", t.al("satislar", "S-STS-A").stokEtkisi["P1|Sultanbeyli"] === 1);
  // Eski kasa aynı anda satarsa: kendi eski kopyasıyla stok kartına yazamaz (sessiz ezme yok), hata alır
  yukle(E1, "stok", "P1"); yukle(N1, "stok", "P1");
  await sat(N1, "STS-C");
  let he = null; try { const s = satis(E1, "STS-D"); await E1.__test.stokEtkisiUygula(s, "satis"); await E1.__test.put("satislar", s.id, s); } catch (e) { he = String(e.message || e); }
  ok("eski kasa: eski kopyayla stok kartı yazımı reddedildi, yeni kasanın düşümü korundu", cak(he) && t.al("stok", "P1").miktar.Sultanbeyli === 7 && t.al("stok", "P1").hareketler.length === 3, he);

  // --- Yeni cihaz: satış belgesi kaydedilemezse stok kartına dokunulmaz ve belgenin stok etkisi geri alınır
  yukle(N2, "stok", "P1");
  const once = t.al("stok", "P1");
  const s9 = satis(N2, "STS-9"); t.enaz = 9; // belge yazımı reddedilsin (sürüm zorlaması)
  const u9 = N2.__test.stokEtkisiHazirla(s9, "satis");
  let h9 = null; try { await N2.__test.put("satislar", s9.id, s9).catch((e) => { u9.geri(); throw e; }); await u9(); } catch (e) { h9 = String(e.message || e); }
  t.enaz = 0;
  ok("belge kaydedilemezse stok kartına dokunulmadı, belgenin stok etkisi geri alındı", /AKCAN_ESKI_SURUM/.test(h9 || "") && JSON.stringify(t.al("stok", "P1")) === JSON.stringify(once) && Object.keys(s9.stokEtkisi).length === 0, h9);

  // --- En düşük program sürümü: eski cihazlar kayıt yapamaz, yeniler yapar; yeni cihazın bilgisi saklanır
  t.enaz = 2;
  yukle(E1, "musteriler", "M1"); yukle(N1, "musteriler", "M1");
  h1 = await yaz(E1, "musteriler", "M1", Object.assign({}, S(E1).musteriler.M1, { not: "eski program" }));
  h2 = await yaz(N1, "musteriler", "M1", Object.assign({}, S(N1).musteriler.M1, { not: "yeni program" }));
  ok("en düşük sürüm 2: eski program kayıt yapamıyor, yeni program yapıyor", /AKCAN_ESKI_SURUM/.test(h1 || "") && h2 === null && t.al("musteriler", "M1").not === "yeni program", h1);
  ok("eski program kullanıcıya yenileme mesajı gösteriyor", /sayfayı yenileyin/.test(E1.__test.hataMesaj({ message: h1 })));
  t.enaz = 3;
  yukle(N1, "musteriler", "M1");
  h2 = await yaz(N1, "musteriler", "M1", Object.assign({}, S(N1).musteriler.M1, { not: "çok yeni gerekiyor" }));
  ok("yeni program da yetersiz kalırsa: kayıt yok, değişiklik saklandı, yenileme bandı çıktı", /AKCAN_ESKI_SURUM/.test(h2 || "") && JSON.parse(N1.localStorage.getItem("akcan_kurtarma") || "[]").some((x) => x.id === "M1" && x.obj.not === "çok yeni gerekiyor") && !!N1.document.querySelector(".surum-uyari"), h2);
  t.enaz = 0;
  N1.__test.ACT.kurtarmaGoster(); await sleep(20);
  ok("saklanan değişiklik penceresi açılıyor ve içeriği gösteriyor", /Kaydedilemeyen değişiklikler/.test(N1.document.querySelector("#modal").textContent) && /Müşteri/.test(N1.document.querySelector("#modal").textContent));

  // --- Sunucu (BizimHesap senkronu) okuyup yazarken araya program girerse yazamaz; yama ve sunucuya ait kayıtlar serbest
  const okunan = t.al("stok", "P1");
  yukle(N1, "stok", "P1"); await yaz(N1, "stok", "P1", Object.assign({}, S(N1).stok.P1, { kritik: 4 }));
  const hs = t.yaz("sunucu", "stok", "P1", Object.assign({}, okunan, { miktar: { Sultanbeyli: 50 } }));
  ok("sunucu okuduktan sonra programda değişen stok kartını ezemiyor", hs && /AKCAN_CAKISMA/.test(hs.message) && t.al("stok", "P1").kritik === 4);
  ok("sunucunun sürümsüz yazımı serbest", t.yaz("sunucu", "ayarlar", "senkron", { son: 1 }) === null);

  ok("sayfalarda hata yok", [N1, N2, E1, E2].every((w) => w.__hatalar.length === 0), [N1, N2, E1, E2].map((w) => w.__hatalar.join(";")).join(" | "));
  if (hata) { console.log("FAIL " + hata); process.exit(1); }
  console.log("✓ t68 eski/yeni cihaz birlikteliği");
  process.exit(0);
})().catch((e) => { console.error("FAIL", e); process.exit(1); });
