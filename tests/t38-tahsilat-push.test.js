// K-1 sunucu (bh-push) katmanı: tahsilat/ödeme iptali tek seferlik, kayıtlı ve faturalaşmış belgede yapılmaz.
// Sahte BizimHesap + sahte veritabanı; canlı Supabase'e ve BizimHesap'a bağlanmaz.
const path = require("path"), os = require("os"), fs = require("fs");
const esbuild = require("esbuild");
const kok = path.join(__dirname, "..");
const cikti = path.join(os.tmpdir(), "bh-push-tahsilat-" + process.pid + ".mjs");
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


  const tahIptalGuidler = () => S.durum.bh.filter((x) => x.path === "/document/CancelCollection").map((x) => x.body.guid);
  const tahEkle = () => say("/b2b/AddCollection");
  const T2 = { t: 20, tutar: 30, yontem: "Kredi Kartı" };

  // 1) Faturalaşmamış satış: yönetici gitmiş tahsilatı iptal etti → BizimHesap'ta tek iptal, kayıtlı
  await kur();
  S.koy("satislar", "N1", satis({ no: "N1", tahsilatlar: [{ t: 10, tutar: 120, yontem: "Nakit" }, T2] })); await B.isle("satislar", "N1");
  r = S.al("satislar", "N1"); const c1 = r.bhGonderilenTahsilat.find((g) => g.anahtar.startsWith("10|")).guid; S.durum.bh = [];
  S.koy("satislar", "N1", { ...r, tahsilatlar: r.tahsilatlar.filter((t) => t.t !== 10), bhAktarildi: false });
  await B.isle("satislar", "N1"); await B.isle("satislar", "N1");
  r = S.al("satislar", "N1");
  ok("gitmiş tahsilat programda iptal edilince BizimHesap'ta bir kez iptal ediliyor", JSON.stringify(tahIptalGuidler()) === JSON.stringify([c1]) && fatura() === 0, istekler());
  ok("iptal edilen tahsilatın BizimHesap belge bilgisi saklanıyor (bhIptalEdilenTahsilat)", (r.bhIptalEdilenTahsilat || []).some((x) => x.guid === c1 && x.anahtar.startsWith("10|") && x.zaman > 0) && !r.bhGonderilenTahsilat.some((g) => g.guid === c1));
  ok("diğer tahsilatın bağlantısı korunuyor", r.bhGonderilenTahsilat.length === 1 && r.bhGonderilenTahsilat[0].anahtar.startsWith("20|"));

  // 2) Aynı tahsilat iki kez iptal edilmez: eski bağlantı listesi geri gelse bile (eski kopya / geri yükleme)
  S.durum.bh = [];
  S.koy("satislar", "N1", { ...r, bhGonderilenTahsilat: [...r.bhGonderilenTahsilat, { anahtar: "10|120|Nakit", guid: c1 }], bhAktarildi: false });
  await B.isle("satislar", "N1");
  r = S.al("satislar", "N1");
  ok("aynı tahsilat için ikinci iptal isteği gönderilmiyor", tahIptalGuidler().length === 0 && !r.bhGonderilenTahsilat.some((g) => g.guid === c1), istekler());

  // 3) Eş zamanlı 4 çağrı: tek iptal
  await kur();
  S.koy("satislar", "N2", satis({ no: "N2" })); await B.isle("satislar", "N2");
  r = S.al("satislar", "N2"); S.durum.bh = [];
  S.koy("satislar", "N2", { ...r, tahsilatlar: [], bhAktarildi: false });
  await Promise.all([B.isle("satislar", "N2"), B.isle("satislar", "N2"), B.isle("satislar", "N2"), B.isle("satislar", "N2")]);
  await B.isle("satislar", "N2");
  ok("eş zamanlı 4 çağrıda tahsilat yalnızca bir kez iptal ediliyor", tahIptalGuidler().length === 1, istekler());

  // 4) İptal isteği yanıtı kaybolursa tekrar gönderilmez (yarım kalan iptal)
  await kur();
  S.koy("satislar", "N3", satis({ no: "N3" })); await B.isle("satislar", "N3");
  r = S.al("satislar", "N3"); S.durum.bh = [];
  S.koy("satislar", "N3", { ...r, tahsilatlar: [], bhAktarildi: false });
  S.durum.kesinti = /CancelCollection/;
  await B.isle("satislar", "N3"); S.durum.kesinti = null;
  S.koy("satislar", "N3", { ...S.al("satislar", "N3"), bhSon: 0, bhAktarildi: false }); await B.isle("satislar", "N3"); await B.isle("satislar", "N3");
  ok("iptal yanıtı kaybolunca ikinci iptal isteği gönderilmiyor, uyarı yazılıyor", tahIptalGuidler().length === 1 && /yarıda/.test(S.al("satislar", "N3").bhUyari || ""), istekler());

  // 5) Faturalaşmış satış: gitmiş tahsilat (012 aşılmış gibi) silinmiş/düzeltilmiş görünürse
  await kur(); await faturaliSatis("F1");
  r = S.al("satislar", "F1"); const fGuid = r.bhGonderilenTahsilat[0].guid;
  S.koy("satislar", "F1", { ...r, tahsilatlar: [], bhAktarildi: false });
  await B.isle("satislar", "F1");
  r = S.al("satislar", "F1");
  ok("faturalaşmış satışın gitmiş tahsilatı BizimHesap'ta iptal edilmiyor, bağlantı korunuyor", tahIptalGuidler().length === 0 && r.bhGonderilenTahsilat[0].guid === fGuid && /hiçbir tahsilat iptal edilmedi/.test(r.bhUyari || ""), istekler());
  S.koy("satislar", "F1", { ...r, tahsilatlar: [{ t: 10, tutar: 100, yontem: "Nakit" }], bhAktarildi: false });
  await B.isle("satislar", "F1");
  ok("faturalaşmış satışta tahsilat düzeltmesi çift tahsilat üretmiyor (eski iptal yok, yeni gönderim yok)", tahIptalGuidler().length === 0 && tahEkle() === 0, istekler());
  S.koy("satislar", "F1", { ...S.al("satislar", "F1"), tahsilatlar: [{ t: 10, tutar: 120, yontem: "Nakit" }, { t: 30, tutar: 15, yontem: "Nakit" }], bhAktarildi: false });
  await B.isle("satislar", "F1");
  r = S.al("satislar", "F1");
  ok("faturalaşmış satışa eklenen yeni tahsilat normal şekilde bir kez gidiyor", tahEkle() === 1 && r.bhGonderilenTahsilat.length === 2 && !r.bhUyari, istekler());

  // 6) Alış ödemesi
  await kur();
  S.koy("alislar", "A1", { no: "ALS-1", tedarikciId: "T1", tarih: 1, depo: "Sultanbeyli", kalemler: [{ stokId: "P1", ad: "Yağ filtresi", adet: 2, fiyat: 50, kdv: 20 }], odemeler: [{ t: 12, tutar: 120, yontem: "Nakit" }], iptal: false, bhAktarildi: false, guncelleme: 1 });
  await B.isle("alislar", "A1"); r = S.al("alislar", "A1"); const aGuid = r.bhGonderilenOdeme[0].guid; S.durum.bh = [];
  S.koy("alislar", "A1", { ...r, odemeler: [], bhAktarildi: false });
  await B.isle("alislar", "A1"); await B.isle("alislar", "A1");
  r = S.al("alislar", "A1");
  ok("faturalaşmamış alışta silinen ödeme bir kez iptal ediliyor ve kaydı saklanıyor", JSON.stringify(tahIptalGuidler()) === JSON.stringify([aGuid]) && (r.bhIptalEdilenOdeme || [])[0]?.guid === aGuid, istekler());
  await kur();
  S.koy("alislar", "A2", { no: "ALS-2", tarih: 1, depo: "Sultanbeyli", kalemler: [{ stokId: "P1", ad: "Yağ filtresi", adet: 1, fiyat: 50, kdv: 20 }], odemeler: [{ t: 13, tutar: 60, yontem: "Nakit" }], iptal: false, bhAktarildi: false, guncelleme: 1 });
  await B.isle("alislar", "A2"); r = S.al("alislar", "A2"); r.bhFaturali = true; S.koy("alislar", "A2", r); S.durum.bh = [];
  S.koy("alislar", "A2", { ...r, odemeler: [{ t: 13, tutar: 40, yontem: "Nakit" }], bhAktarildi: false });
  await B.isle("alislar", "A2");
  ok("faturalaşmış alışta ödeme düzeltmesi iptal ve yeni ödeme üretmiyor", tahIptalGuidler().length === 0 && odeme() === 0 && S.al("alislar", "A2").bhGonderilenOdeme.length === 1, istekler());

  // 7) Mevcut akış: yeni tahsilat bir kez gider, tekrar çalıştırmada tekrar gitmez
  await kur();
  S.koy("satislar", "N4", satis({ no: "N4" })); await B.isle("satislar", "N4");
  r = S.al("satislar", "N4"); S.durum.bh = [];
  S.koy("satislar", "N4", { ...r, tahsilatlar: [...r.tahsilatlar, T2], bhAktarildi: false });
  await B.isle("satislar", "N4"); await B.isle("satislar", "N4");
  ok("normal tahsilat ekleme akışı bozulmadı (bir kez, fatura yok)", tahEkle() === 1 && fatura() === 0 && tahIptalGuidler().length === 0, istekler());

  console.log(sonuc.join("\n"));
  console.log(hata ? `errors ['${hata} kontrol başarısız']` : "errors []");
  fs.rmSync(cikti, { force: true });
  process.exit(hata ? 1 : 0);
})().catch((e) => { console.log("FAIL", e.stack); process.exit(1); });
