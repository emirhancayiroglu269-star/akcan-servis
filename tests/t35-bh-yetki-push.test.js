// Y-1 / Y-2 sunucu (bh-push) katmanı: veritabanı kuralı (011) bir şekilde aşılsa ya da geri alınsa bile
// bh-push faturalaşmış belgeyi yeniden göndermez ve otomatik iptal etmez. Sahte BizimHesap + sahte veritabanı.
const path = require("path"), os = require("os"), fs = require("fs");
const esbuild = require("esbuild");
const kok = path.join(__dirname, "..");
const cikti = path.join(os.tmpdir(), "bh-push-yetki-" + process.pid + ".mjs");
const sahte = path.join(__dirname, "_bh_sahte.mjs");

(async () => {
  await esbuild.build({
    entryPoints: [path.join(kok, "supabase/functions/bh-push/index.ts")], bundle: true, format: "esm", platform: "node",
    outfile: cikti, logLevel: "silent",
    plugins: [{ name: "sahte", setup(b) { b.onResolve({ filter: /(_shared\/bh|_imza\/imza)\.ts$/ }, () => ({ path: sahte, external: true })); } }],
  });
  let sunucu = null;
  globalThis.Deno = { serve: (f) => { sunucu = f; }, env: { get: () => "" } };
  const S = await import(require("url").pathToFileURL(sahte).href);
  const B = await import(require("url").pathToFileURL(cikti).href);
  const sonuc = []; let hata = 0;
  const ok = (ad, kosul, det) => { sonuc.push((kosul ? "OK   " : "HATA ") + ad + (det !== undefined ? " :: " + det : "")); if (!kosul) hata++; };
  const say = (y) => S.durum.bh.filter((x) => x.path === y).length;
  const fatura = () => say("/b2b/addinvoice"), iptal = () => say("/b2b/cancelinvoice");
  const tahIptal = () => say("/document/CancelCollection"), odeme = () => say("/b2b/AddSupplierPayment");
  const istekler = () => S.durum.bh.map((x) => x.path).join(",") || "istek yok";
  const kur = async () => {
    S.sifirla();
    S.koy("ayarlar", "bh", { perakendeKod: "PER", perakendeId: "PERID", kasalar: { "Nakit": "K1" }, depolar: { Sultanbeyli: "D1" } });
    S.koy("stok", "P1", { kod: "P-1", ad: "Yağ filtresi", kaynak: "BizimHesap" });
    await sunucu(new Request("http://x/bh-push", { method: "POST", body: "{}" }));
  };
  const satis = (ek = {}) => ({ no: "STS-261202-01", tarih: 1, depo: "Sultanbeyli", kalemler: [{ stokId: "P1", tip: "parca", ad: "Yağ filtresi", adet: 1, fiyat: 100, kdv: 20 }],
    indirim: 0, tahsilatlar: [{ t: 10, tutar: 120, yontem: "Nakit" }], iptal: false, bhAktarildi: false, guncelleme: 100, ...ek });
  // Gönderilmiş ve faturalaşmış satış hazırlar (gerçek akışla: önce gönderilir, sonra bh-pull "faturalı" işaretler)
  const faturaliSatis = async (id) => {
    S.koy("satislar", id, satis({ no: id })); await B.isle("satislar", id);
    const r = S.al("satislar", id); r.bhFaturali = true; S.koy("satislar", id, r);
    S.durum.bh = []; return r;
  };
  let r;

  // 1) Faturalaşmış satışa (011 aşılmış gibi) yeniden gönderim isteği yazılırsa
  await kur(); await faturaliSatis("F1");
  r = S.al("satislar", "F1"); S.koy("satislar", "F1", { ...r, kalemler: [...r.kalemler, { ad: "Ek", adet: 1, fiyat: 50, kdv: 20 }], bhAktarildi: false });
  await B.isle("satislar", "F1");
  r = S.al("satislar", "F1");
  ok("içerik değişen faturalı satışta uyarı var", /elle düzeltin/.test(r.bhUyari || ""), r.bhUyari);
  const guidOnce = r.bhGuid;
  S.koy("satislar", "F1", { ...r, bhYenidenGonder: true, bhAktarildi: false });
  const s1 = await B.isle("satislar", "F1"); await B.isle("satislar", "F1");
  r = S.al("satislar", "F1");
  ok("2. faturalaşmış satışta yeniden gönderim isteği sunucuda reddediliyor", /yeniden gönderilemez/.test(r.bhUyari || "") && r.bhYenidenGonder === false, s1);
  ok("8. eski bhGuid korunuyor", r.bhGuid === guidOnce && r.bhFaturali === true, r.bhGuid);
  ok("9. ikinci fatura oluşmuyor, eski fatura iptal edilmiyor", fatura() === 0 && iptal() === 0, istekler());

  // 2) Faturalaşmış satış programda (011 aşılmış gibi) iptal edilirse BizimHesap'a dokunulmaz
  await kur(); await faturaliSatis("F2");
  r = S.al("satislar", "F2"); S.koy("satislar", "F2", { ...r, iptal: true, bhAktarildi: false });
  await B.isle("satislar", "F2"); await B.isle("satislar", "F2");
  r = S.al("satislar", "F2");
  ok("7. faturalaşmış satışın BizimHesap faturası otomatik iptal edilmiyor", iptal() === 0 && tahIptal() === 0 && r.bhGuid && /otomatik iptal edilmedi/.test(r.bhUyari || ""), istekler() + " · " + r.bhUyari);
  ok("   gönderilmiş tahsilat kaydı korunuyor", (r.bhGonderilenTahsilat || []).length === 1);

  // 3) Faturalaşmış iş emri 'İptal' yapılırsa
  await kur();
  S.koy("isemirleri", "I1", { no: "SRV-1", durum: "Teslim Edildi", depo: "Sultanbeyli", kapanis: 2, indirim: 0, kalemler: [{ tip: "iscilik", ad: "İşçilik", adet: 1, fiyat: 500, kdv: 20 }], tahsilatlar: [{ t: 11, tutar: 600, yontem: "Nakit" }], bhAktarildi: false, guncelleme: 1 });
  await B.isle("isemirleri", "I1"); r = S.al("isemirleri", "I1"); r.bhFaturali = true; S.koy("isemirleri", "I1", r); S.durum.bh = [];
  S.koy("isemirleri", "I1", { ...r, durum: "İptal", bhAktarildi: false });
  await B.isle("isemirleri", "I1");
  r = S.al("isemirleri", "I1");
  ok("   faturalaşmış iş emri iptalinde fatura ve tahsilat iptal edilmiyor", iptal() === 0 && tahIptal() === 0 && !!r.bhGuid, istekler());
  S.koy("isemirleri", "I1", { ...r, durum: "İşlemde", bhAktarildi: false });
  await B.isle("isemirleri", "I1");
  ok("   faturalaşmış iş emri yeniden açılınca tahsilat da iptal edilmiyor", iptal() === 0 && tahIptal() === 0 && /yeniden açıldı/.test(S.al("isemirleri", "I1").bhUyari || ""), istekler());

  // 4) Faturalaşmış alış iptal edilirse
  await kur();
  S.koy("alislar", "A1", { no: "ALS-1", tarih: 1, depo: "Sultanbeyli", kalemler: [{ stokId: "P1", ad: "Yağ filtresi", adet: 2, fiyat: 50, kdv: 20 }], odemeler: [{ t: 12, tutar: 120, yontem: "Nakit" }], iptal: false, bhAktarildi: false, guncelleme: 1, bhGuid: "ESKI-ALS-1" }); // daha önce gönderilmiş alış taslağı (17.12.2026 sonrası alış faturası gönderilmez)
  await B.isle("alislar", "A1"); r = S.al("alislar", "A1"); r.bhFaturali = true; S.koy("alislar", "A1", r); S.durum.bh = [];
  S.koy("alislar", "A1", { ...r, iptal: true, bhAktarildi: false });
  await B.isle("alislar", "A1");
  r = S.al("alislar", "A1");
  ok("   faturalaşmış alışın faturası ve ödemesi otomatik iptal edilmiyor", iptal() === 0 && tahIptal() === 0 && !!r.bhGuid && (r.bhGonderilenOdeme || []).length === 1, istekler());
  S.koy("alislar", "A1", { ...r, bhYenidenGonder: true, bhAktarildi: false });
  await B.isle("alislar", "A1");
  ok("   faturalaşmış alışta yeniden gönderim reddediliyor", fatura() === 0 && iptal() === 0 && S.al("alislar", "A1").bhGuid === r.bhGuid, istekler());

  // 5) Taslak belgede güvenli yeniden gönderim korunuyor: eski taslak ÖNCE iptal edilir, sonra tek yeni belge
  await kur();
  S.koy("satislar", "T1", satis({ no: "T1" })); await B.isle("satislar", "T1");
  r = S.al("satislar", "T1"); const eskiGuid = r.bhGuid; S.durum.bh = [];
  S.programYazar("satislar", "T1", { ...r, indirim: 10, bhAktarildi: false }); await B.isle("satislar", "T1");
  r = S.al("satislar", "T1");
  ok("taslakta içerik değişince uyarı yazılıyor, ikinci belge yok", fatura() === 0 && /eski taslağı iptal edip/.test(r.bhUyari || ""), r.bhUyari);
  S.koy("satislar", "T1", { ...r, bhYenidenGonder: true, bhAktarildi: false });
  await B.isle("satislar", "T1"); await B.isle("satislar", "T1");
  r = S.al("satislar", "T1");
  const sira = S.durum.bh.map((x) => x.path);
  ok("taslak yeniden gönderiminde eski taslak önce iptal ediliyor, sonra tek yeni belge açılıyor",
    iptal() === 1 && fatura() === 1 && sira.indexOf("/b2b/cancelinvoice") < sira.indexOf("/b2b/addinvoice") && S.durum.bh.find((x) => x.path === "/b2b/cancelinvoice").body.guid === eskiGuid && r.bhGuid !== eskiGuid && !r.bhUyari, istekler());
  ok("   tahsilat yeniden gönderilmiyor", say("/b2b/AddCollection") === 0, istekler());

  // 6) Eski taslak iptal edilemezse yeni belge açılmaz
  await kur();
  S.koy("satislar", "T2", satis({ no: "T2" })); await B.isle("satislar", "T2");
  r = S.al("satislar", "T2"); const g2 = r.bhGuid; S.durum.bh = [];
  S.koy("satislar", "T2", { ...r, indirim: 5, bhUyari: "içerik değişti", bhYenidenGonder: true, bhAktarildi: false });
  S.durum.hata = { yol: /cancelinvoice/, mesaj: "BizimHesap /b2b/cancelinvoice: belge bulunamadı" };
  await B.isle("satislar", "T2");
  r = S.al("satislar", "T2");
  ok("eski taslak iptal edilemezse yeni belge açılmıyor, belge numarası korunuyor", fatura() === 0 && r.bhGuid === g2 && /cancelinvoice/.test(r.bhHata || ""), istekler() + " · " + r.bhHata);
  S.koy("satislar", "T2", { ...S.al("satislar", "T2"), bhSon: 0 }); await B.isle("satislar", "T2"); await B.isle("satislar", "T2");
  r = S.al("satislar", "T2");
  ok("   sonraki turlarda da yeni belge açılmıyor, uyarı kalıyor", fatura() === 0 && r.bhGuid === g2 && !!r.bhUyari, istekler() + " · " + r.bhUyari);

  // 7) Uyarı yokken gelen (eski kopyadan kalma) yeniden gönderim isteği hiçbir şey göndermez
  await kur();
  S.koy("satislar", "T3", satis({ no: "T3" })); await B.isle("satislar", "T3");
  r = S.al("satislar", "T3"); S.durum.bh = [];
  S.koy("satislar", "T3", { ...r, bhYenidenGonder: true, bhAktarildi: false });
  await B.isle("satislar", "T3");
  ok("uyarı yokken yeniden gönderim isteği yok sayılıyor (iptal ve yeni belge yok)", fatura() === 0 && iptal() === 0 && S.al("satislar", "T3").bhGuid === r.bhGuid && S.al("satislar", "T3").bhYenidenGonder === false, istekler());

  // 8) Faturalaşmamış satış iptali önceki gibi çalışıyor (taslak bir kez iptal edilir)
  await kur();
  S.koy("satislar", "T4", satis({ no: "T4" })); await B.isle("satislar", "T4");
  r = S.al("satislar", "T4"); S.durum.bh = [];
  S.koy("satislar", "T4", { ...r, iptal: true, bhAktarildi: false });
  await B.isle("satislar", "T4"); await B.isle("satislar", "T4");
  ok("faturalaşmamış satış iptali taslağı ve tahsilatı bir kez iptal ediyor", iptal() === 1 && tahIptal() === 1 && !S.al("satislar", "T4").bhGuid, istekler());

  console.log(sonuc.join("\n"));
  console.log(hata ? `errors ['${hata} kontrol başarısız']` : "errors []");
  fs.rmSync(cikti, { force: true });
  process.exit(hata ? 1 : 0);
})().catch((e) => { console.log("FAIL", e.stack); process.exit(1); });
