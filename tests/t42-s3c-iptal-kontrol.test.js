// S-3c: iptal isteğinden önce zorunlu faturalaşma kontrolü (BizimHesap hesap hareketleri). Rapor senaryoları
// T12–T16 + ekler. Sahte BizimHesap + sahte veritabanı; canlı Supabase'e ve BizimHesap'a bağlanmaz.
// T15 ve T16'da canlıdaki eski kod (main dalı) da aynı sahte ortamda çalıştırılıp karşılaştırılır.
// main dalındaki (canlıdaki) bh-push kodu. CI'daki sığ checkout'ta yerel "main" dalı
// bulunmadığı için sırayla main → origin/main → origin'den main'i sığ çekme denenir.
function eskiKod() {
  const dosya = ":supabase/functions/bh-push/index.ts";
  for (const ref of ["main", "origin/main"]) {
    try { return execFileSync("git", ["-C", kok, "show", ref + dosya], { stdio: ["ignore", "pipe", "ignore"] }); } catch {}
  }
  execFileSync("git", ["-C", kok, "fetch", "--depth=1", "origin", "main"], { stdio: "ignore" });
  return execFileSync("git", ["-C", kok, "show", "FETCH_HEAD" + dosya]);
}
const path = require("path"), os = require("os"), fs = require("fs");
const { execFileSync } = require("child_process");
const esbuild = require("esbuild");
const kok = path.join(__dirname, "..");
const sahte = path.join(__dirname, "_bh_sahte.mjs");
const derle = async (giris, cikti) => esbuild.build({
  entryPoints: [giris], bundle: true, format: "esm", platform: "node", outfile: cikti, logLevel: "silent",
  plugins: [{ name: "sahte", setup(b) { b.onResolve({ filter: /_shared\/bh\.ts$/ }, () => ({ path: sahte, external: true })); } }],
});

(async () => {
  const yeniCikti = path.join(os.tmpdir(), "bh-push-s3c-" + process.pid + ".mjs");
  await derle(path.join(kok, "supabase/functions/bh-push/index.ts"), yeniCikti);
  // Canlıdaki kod (main): yalnızca okunur, geçici klasöre yazılıp derlenir
  const eskiKlasor = fs.mkdtempSync(path.join(os.tmpdir(), "bh-push-main-"));
  fs.mkdirSync(path.join(eskiKlasor, "bh-push")); fs.mkdirSync(path.join(eskiKlasor, "_shared"));
  fs.writeFileSync(path.join(eskiKlasor, "bh-push", "index.ts"), eskiKod());
  fs.writeFileSync(path.join(eskiKlasor, "_shared", "bh.ts"), "");
  const eskiCikti = path.join(os.tmpdir(), "bh-push-main-" + process.pid + ".mjs");
  await derle(path.join(eskiKlasor, "bh-push", "index.ts"), eskiCikti);

  const sunucular = [];
  globalThis.Deno = { serve: (f) => { sunucular.push(f); }, env: { get: () => "" } };
  const S = await import(require("url").pathToFileURL(sahte).href);
  const B = await import(require("url").pathToFileURL(yeniCikti).href);
  await import(require("url").pathToFileURL(eskiCikti).href);
  const [sunucu, eskiSunucu] = sunucular;
  const eskiIsle = async (col, id) => (await (await eskiSunucu(new Request("http://x", { method: "POST", body: JSON.stringify({ col, id }) }))).json()).sonuc;

  const sonuc = []; let hata = 0;
  const ok = (ad, kosul, det) => { sonuc.push((kosul ? "OK   " : "HATA ") + ad + (det !== undefined ? " :: " + det : "")); if (!kosul) hata++; };
  const say = (re) => S.durum.deneme.filter((x) => re.test(x.path)).length;
  const istekler = () => S.durum.deneme.map((x) => x.path).join(",") || "istek yok";
  const kur = async (srv = sunucu) => {
    S.sifirla();
    S.koy("ayarlar", "bh", { perakendeKod: "PER", perakendeId: "PERID", kasalar: { "Nakit": "K1" }, depolar: { Sultanbeyli: "D1" } });
    S.durum.cariEsle = { PER: "PERID" };
    S.koy("stok", "P1", { kod: "P-1", ad: "Yağ filtresi", kaynak: "BizimHesap" });
    await srv(new Request("http://x/bh-push", { method: "POST", body: "{}" }));
  };
  const satis = (id, ek = {}) => ({ no: id, tarih: 1, depo: "Sultanbeyli", kalemler: [{ stokId: "P1", tip: "parca", ad: "Yağ filtresi", adet: 1, fiyat: 100, kdv: 20 }],
    indirim: 0, tahsilatlar: [{ t: 10, tutar: 120, yontem: "Nakit" }], iptal: false, bhAktarildi: false, guncelleme: 100, ...ek });
  // Gönderilir; BizimHesap'ta faturalaştırılır ama program bunu henüz öğrenmemiştir (bh-pull gecikmesi)
  const gonderVeFaturalastir = async (col, id, data, cari = "PERID") => {
    S.koy(col, id, data); await B.isle(col, id);
    const r = S.al(col, id); S.faturalastir(cari, r.bhGuid, r.no); S.durum.deneme = []; S.durum.get = []; return r;
  };
  let r;

  // T12: faturalı işareti yokken iptal; hesap hareketlerinde belge görünüyor → cancelinvoice yok, faturalı işaretlenir, uyarı
  await kur(); r = await gonderVeFaturalastir("satislar", "S1", satis("S1"));
  S.programYazar("satislar", "S1", { ...r, iptal: true, bhAktarildi: false });
  await B.isle("satislar", "S1"); await B.isle("satislar", "S1");
  r = S.al("satislar", "S1");
  ok("T12 faturalaşmış (ama işaretsiz) satış iptali: cancelinvoice ve CancelCollection gönderilmedi", say(/cancelinvoice|CancelCollection/) === 0, istekler());
  ok("T12 belge faturalı işaretlendi, guid korundu, elle iade uyarısı", r.bhFaturali === true && !!r.bhGuid && /elle/.test(r.bhUyari || "") && r.bhFaturaKontrol?.sonuc === "faturali");

  // T13: kontrol yapılamıyor (429 / bütçe / hata) → iptal ertelenir, hiçbir istek gitmez
  await kur(); r = await gonderVeFaturalastir("satislar", "S2", satis("S2"));
  S.durum.ekstre = new Map(); // (faturalaşmamış olsa bile) kontrol yapılamıyor
  S.durum.ekstreHata = { mesaj: "BizimHesap /b2b/abstract/PERID HTTP 429", kalan: 0 };
  S.programYazar("satislar", "S2", { ...r, iptal: true, bhAktarildi: false });
  await B.isle("satislar", "S2"); S.durum.ekstreHata = null;
  r = S.al("satislar", "S2");
  ok("T13a ekstre 429: iptal ertelendi, BizimHesap'a istek gitmedi", say(/cancelinvoice|CancelCollection/) === 0 && /ertelendi/.test(r.bhUyari || "") && r.bhAktarildi === false && !!r.bhGuid, istekler());
  ok("T13a 429 sonrası ortak 1 saatlik bekleme yazıldı", Number(S.al("ayarlar", "bhhareket").bekle) > Date.now() + 50 * 60000);
  await B.isle("satislar", "S2");
  ok("T13b bekleme sürerken tekrar denemede de istek yok, ekstre okunmadı", say(/cancel|Cancel/) === 0 && S.durum.get.length === 1);
  S.koy("ayarlar", "bhhareket", { sayac: { gun: new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10), n: 180 } });
  S.koy("satislar", "S2", { ...S.al("satislar", "S2"), bhFaturaKontrol: null });
  await B.isle("satislar", "S2");
  ok("T13c günlük ekstre bütçesi dolu: iptal ertelendi, istek yok", say(/cancel|Cancel/) === 0 && S.durum.get.length === 1 && /ertelendi/.test(S.al("satislar", "S2").bhUyari || ""));
  S.koy("ayarlar", "bhhareket", {});
  await B.isle("satislar", "S2");
  ok("T13d son başarısız kontrolden 10 dk geçmeden yeniden ekstre okunmuyor", S.durum.get.length === 1 && say(/cancel/) === 0);
  S.koy("satislar", "S2", { ...S.al("satislar", "S2"), bhFaturaKontrol: { zaman: Date.now() - 11 * 60000, sonuc: "bilinmiyor" } });
  await B.isle("satislar", "S2");
  r = S.al("satislar", "S2");
  ok("T13e kontrol yapılabilince (belge faturalaşmamış) iptal tek kez gidiyor", say(/cancelinvoice/) === 1 && say(/CancelCollection/) === 1 && !r.bhGuid && r.bhAktarildi === true, istekler());
  // T13f: no customer id (perakende carisi bilinmiyor) → kontrol yapılamaz → ertelenir
  await kur(); r = await gonderVeFaturalastir("satislar", "S3", satis("S3"));
  S.koy("ayarlar", "bh", { perakendeKod: "PER", kasalar: { "Nakit": "K1" } });
  S.programYazar("satislar", "S3", { ...r, iptal: true, bhAktarildi: false });
  await sunucu(new Request("http://x/bh-push", { method: "POST", body: JSON.stringify({ col: "satislar", id: "S3" }) }));
  ok("T13f cari kimliği bilinmiyor → ekstre okunmadan iptal ertelendi", say(/cancel|Cancel/) === 0 && S.durum.get.length === 0 && /ertelendi/.test(S.al("satislar", "S3").bhUyari || ""));

  // T14: faturalı işareti yokken iptal; hesap hareketlerinde belge yok → tek cancelinvoice ve tek CancelCollection
  await kur(); S.koy("satislar", "S4", satis("S4")); await B.isle("satislar", "S4"); S.durum.deneme = [];
  S.programYazar("satislar", "S4", { ...S.al("satislar", "S4"), iptal: true, bhAktarildi: false });
  await B.isle("satislar", "S4"); S.programYazar("satislar", "S4", { ...S.al("satislar", "S4"), bhAktarildi: false }); await B.isle("satislar", "S4");
  ok("T14 taslak satış iptali: önce ekstre kontrolü, sonra tek cancelinvoice + tek CancelCollection", say(/cancelinvoice/) === 1 && say(/CancelCollection/) === 1 && S.durum.get[0] === "/b2b/abstract/PERID", istekler());
  ok("T14 tahsilat satırı ekstreden de kalktı (BizimHesap'ta çift/eksik yok)", S.ekstreSatirlari("PERID").length === 0);

  // Ek-1: alış — faturalaşmış (işaretsiz) alış iptali engellenir; faturalaşmamış alış tek kez iptal edilir
  await kur(); S.koy("tedarikciler", "T1", { ad: "Parçacı", bhId: "T1" });
  const alis = (id, ek = {}) => ({ no: id, tedarikciId: "T1", tarih: 1, depo: "Sultanbeyli", kalemler: [{ stokId: "P1", ad: "Yağ filtresi", adet: 1, fiyat: 50, kdv: 20 }], odemeler: [{ t: 12, tutar: 60, yontem: "Nakit" }], iptal: false, bhAktarildi: false, guncelleme: 1, ...ek });
  r = await gonderVeFaturalastir("alislar", "A1", alis("A1"), "T1");
  S.programYazar("alislar", "A1", { ...r, iptal: true, bhAktarildi: false }); await B.isle("alislar", "A1");
  r = S.al("alislar", "A1");
  ok("Ek-1a faturalaşmış (işaretsiz) alış iptali: cancelinvoice/ödeme iptali yok, faturalı işaretlendi", say(/cancelinvoice|CancelCollection/) === 0 && r.bhFaturali === true && /elle/.test(r.bhUyari || ""), istekler());
  S.koy("alislar", "A2", alis("A2")); await B.isle("alislar", "A2"); S.durum.deneme = [];
  S.programYazar("alislar", "A2", { ...S.al("alislar", "A2"), iptal: true, bhAktarildi: false }); await B.isle("alislar", "A2"); await B.isle("alislar", "A2");
  ok("Ek-1b faturalaşmamış alış iptali: kontrol + tek cancelinvoice + tek ödeme iptali", say(/cancelinvoice/) === 1 && say(/CancelCollection/) === 1, istekler());
  S.koy("alislar", "A3", alis("A3")); await B.isle("alislar", "A3"); S.durum.deneme = [];
  S.durum.ekstreHata = { mesaj: "zaman aşımı", kalan: 0 };
  S.programYazar("alislar", "A3", { ...S.al("alislar", "A3"), iptal: true, bhAktarildi: false }); await B.isle("alislar", "A3"); S.durum.ekstreHata = null;
  ok("Ek-1c alışta kontrol yapılamıyor → iptal ertelendi, istek yok", say(/cancel|Cancel/) === 0 && /ertelendi/.test(S.al("alislar", "A3").bhUyari || ""));

  // Ek-2: açık satışta gönderilmiş tahsilat silinirse (yönetici) — BizimHesap'ta faturalaşmışsa tahsilat iptali yok (K-1 + S-3c)
  await kur(); r = await gonderVeFaturalastir("satislar", "S5", satis("S5"));
  S.koy("satislar", "S5", { ...r, tahsilatlar: [], bhAktarildi: false }); await B.isle("satislar", "S5");
  r = S.al("satislar", "S5");
  ok("Ek-2a faturalaşmış (işaretsiz) satışta silinen tahsilat BizimHesap'ta iptal edilmedi", say(/CancelCollection|AddCollection/) === 0 && r.bhFaturali === true && r.bhGonderilenTahsilat.length === 1, istekler());
  await kur(); S.koy("satislar", "S6", satis("S6")); await B.isle("satislar", "S6"); S.durum.deneme = [];
  S.durum.ekstreHata = { mesaj: "BizimHesap /b2b/abstract HTTP 502", kalan: 0 };
  S.koy("satislar", "S6", { ...S.al("satislar", "S6"), tahsilatlar: [{ t: 10, tutar: 100, yontem: "Nakit" }], bhAktarildi: false }); await B.isle("satislar", "S6");
  ok("Ek-2b tahsilat düzeltmesi + kontrol yapılamıyor → ne iptal ne yeni tahsilat (geçici çift tahsilat yok)", say(/CancelCollection|AddCollection/) === 0 && /ertelendi/.test(S.al("satislar", "S6").bhUyari || ""));
  S.durum.ekstreHata = null; S.koy("satislar", "S6", { ...S.al("satislar", "S6"), bhFaturaKontrol: null }); await B.isle("satislar", "S6");
  ok("Ek-2c kontrol yapılınca düzeltme: eski bir kez iptal, yeni bir kez eklendi", say(/CancelCollection/) === 1 && say(/AddCollection/) === 1 && S.ekstreSatirlari("PERID").length === 1, istekler());
  // Ek-3: gönderilmiş tahsilatı olmayan değişiklikte gereksiz ekstre okuması yapılmaz
  await kur(); S.koy("satislar", "S7", satis("S7")); await B.isle("satislar", "S7");
  S.koy("satislar", "S7", { ...S.al("satislar", "S7"), tahsilatlar: [...S.al("satislar", "S7").tahsilatlar, { t: 11, tutar: 5, yontem: "Nakit" }], bhAktarildi: false }); await B.isle("satislar", "S7");
  ok("Ek-3 yalnızca tahsilat eklenince ekstre okunmuyor (bütçe korunur)", S.durum.get.length === 0 && say(/AddCollection/) === 2);

  // Ek-4: 'Yeniden gönder' — eski taslak iptalinden önce kontrol; faturalaşmışsa iptal ve yeni fatura yok
  await kur(); r = await gonderVeFaturalastir("satislar", "S8", satis("S8"));
  S.koy("satislar", "S8", { ...r, bhUyari: "Belge değişti", bhYenidenGonder: true, bhAktarildi: false }); await B.isle("satislar", "S8");
  r = S.al("satislar", "S8");
  ok("Ek-4a yeniden gönder + BizimHesap'ta faturalı: taslak iptali ve yeni fatura yok, faturalı işaretlendi", say(/cancelinvoice|addinvoice/) === 0 && r.bhFaturali === true && /yeniden gönderilemez/.test(r.bhUyari || ""), istekler());
  await kur(); S.koy("satislar", "S9", satis("S9")); await B.isle("satislar", "S9"); S.durum.deneme = [];
  S.durum.ekstreHata = { mesaj: "zaman aşımı", kalan: 0 };
  S.koy("satislar", "S9", { ...S.al("satislar", "S9"), bhUyari: "Belge değişti", bhYenidenGonder: true, bhAktarildi: false }); await B.isle("satislar", "S9"); S.durum.ekstreHata = null;
  r = S.al("satislar", "S9");
  ok("Ek-4b yeniden gönder + kontrol yapılamıyor: istek yok, istek bekletildi", say(/cancelinvoice|addinvoice/) === 0 && r.bhYenidenGonder === true && /ertelendi/.test(r.bhUyari || ""));
  S.koy("satislar", "S9", { ...r, bhFaturaKontrol: null }); await B.isle("satislar", "S9");
  ok("Ek-4c kontrol yapılınca yeniden gönderim tamamlanıyor (1 iptal + 1 fatura)", say(/cancelinvoice/) === 1 && say(/addinvoice/) === 1, istekler());

  // Ek-5: iş emri yeniden açıldı (taslaktan çıkarıldı) ama BizimHesap'ta faturalaşmış → iptal yok
  await kur();
  r = await gonderVeFaturalastir("isemirleri", "I1", { no: "IS-1", durum: "Tamamlandı", giris: 1, kapanis: 1, depo: "Sultanbeyli", kalemler: [{ stokId: "P1", tip: "parca", ad: "Yağ filtresi", adet: 1, fiyat: 100, kdv: 20 }], indirim: 0, tahsilatlar: [], bhAktarildi: false, guncelleme: 1 });
  S.koy("isemirleri", "I1", { ...r, durum: "İşlemde", bhAktarildi: false }); await B.isle("isemirleri", "I1");
  ok("Ek-5 faturalaşmış (işaretsiz) iş emri yeniden açıldı: cancelinvoice yok, uyarı", say(/cancelinvoice/) === 0 && S.al("isemirleri", "I1").bhFaturali === true && /yeniden açıldı/.test(S.al("isemirleri", "I1").bhUyari || ""));

  // T15: canlıdaki eski kod (main) ile karşılaştırma — kapalı iş emrinin yeniden kaydı
  const isEmri = { no: "IS-15", durum: "Tamamlandı", giris: 1, kapanis: 1, depo: "Sultanbeyli", kalemler: [{ stokId: "P1", tip: "parca", ad: "Yağ filtresi", adet: 1, fiyat: 100, kdv: 20 }], indirim: 0, tahsilatlar: [], bhAktarildi: false, guncelleme: 1 };
  await kur(eskiSunucu); S.koy("isemirleri", "I15", isEmri); await eskiIsle("isemirleri", "I15");
  S.koy("isemirleri", "I15", { ...S.al("isemirleri", "I15"), not: "yeniden kaydedildi", bhAktarildi: false }); await eskiIsle("isemirleri", "I15");
  const eskiFatura = say(/addinvoice/);
  await kur(); S.koy("isemirleri", "I15", isEmri); await B.isle("isemirleri", "I15");
  S.programYazar("isemirleri", "I15", { ...S.al("isemirleri", "I15"), not: "yeniden kaydedildi", bhAktarildi: false }); await B.isle("isemirleri", "I15");
  ok("T15 kapalı iş emrinin yeniden kaydı: canlı kod 2 fatura açıyor, yeni kod 1", eskiFatura === 2 && say(/addinvoice/) === 1, `eski ${eskiFatura}, yeni ${say(/addinvoice/)}`);
  // T15b: canlı kod HTTP 500'de ikinci müşteri kimliğini dener (S-3b'nin kaynağı), yeni kod denemez
  await kur(eskiSunucu); S.koy("satislar", "S15", satis("S15")); S.durum.olusup500 = /AddCollection/; await eskiIsle("satislar", "S15");
  const eskiTah = S.ekstreSatirlari("PERID").length;
  await kur(); S.koy("satislar", "S15", satis("S15")); S.durum.olusup500 = /AddCollection/; await B.isle("satislar", "S15"); await B.isle("satislar", "S15");
  ok("T15b oluşup 500: canlı kod BizimHesap'ta 2 tahsilat açıyor, yeni kod 1", eskiTah === 2 && S.ekstreSatirlari("PERID").length === 1, `eski ${eskiTah}, yeni ${S.ekstreSatirlari("PERID").length}`);

  // T16: STS-261117-04 olay sırası — gönderildi, bh-pull faturalı işaretledi, ardından iptal sunucuya ulaştı
  // (011 programdan bu iptali zaten reddeder: t34 ve t43). Sunucu katmanı da cancelinvoice göndermemeli.
  const olay = async (isle) => {
    S.koy("satislar", "STS-261117-04", satis("STS-261117-04")); await isle("satislar", "STS-261117-04");
    const x = S.al("satislar", "STS-261117-04"); S.faturalastir("PERID", x.bhGuid, x.no);
    S.koy("satislar", "STS-261117-04", { ...x, bhFaturali: true }); // bh-pull 19:25
    S.durum.deneme = [];
    S.koy("satislar", "STS-261117-04", { ...S.al("satislar", "STS-261117-04"), iptal: true, bhAktarildi: false }); // 19:25:35
    await isle("satislar", "STS-261117-04");
    return { iptal: say(/cancelinvoice/), d: S.al("satislar", "STS-261117-04") };
  };
  await kur(eskiSunucu); const e16 = await olay(eskiIsle);
  await kur(); const y16 = await olay(B.isle);
  ok("T16 STS-261117-04: canlı kod faturalı belgeye cancelinvoice gönderiyor (olayın kaynağı)", e16.iptal === 1 && e16.d.bhGuid == null && e16.d.bhFaturali === true);
  ok("T16 yeni kod cancelinvoice/tahsilat iptali göndermiyor, guid ve faturalı işareti korunuyor", y16.iptal === 0 && say(/CancelCollection/) === 0 && !!y16.d.bhGuid && y16.d.bhFaturali === true && /elle/.test(y16.d.bhUyari || ""));
  // T16b: aynı olay ama faturalı işareti henüz yokken (bh-pull'dan önce) — S-3c'nin kapattığı boşluk
  await kur(); S.koy("satislar", "X", satis("STS-X")); await B.isle("satislar", "X");
  r = S.al("satislar", "X"); S.faturalastir("PERID", r.bhGuid, r.no); S.durum.deneme = [];
  S.koy("satislar", "X", { ...r, iptal: true, bhAktarildi: false }); await B.isle("satislar", "X");
  ok("T16b faturalaşma henüz program tarafından bilinmiyorken iptal: cancelinvoice gitmiyor", say(/cancelinvoice|CancelCollection/) === 0 && S.al("satislar", "X").bhFaturali === true);

  fs.rmSync(eskiKlasor, { recursive: true, force: true });
  console.log(sonuc.join("\n"));
  console.log(hata ? `errors ['${hata} kontrol başarısız']` : "errors []");
  process.exit(hata ? 1 : 0);
})().catch((e) => { console.log("FAIL", e.stack); process.exit(1); });
