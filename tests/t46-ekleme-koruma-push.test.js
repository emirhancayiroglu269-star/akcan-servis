// C-8 önce/sonra (BizimHesap etkisi): usta/kasiyerin eklediği sahte kayıt, başka bir müşterinin BizimHesap taslağını
// ve tahsilatını iptal ettirebiliyor muydu? 015 bu kaydın veritabanına girmesini engeller (SQL kanıtı t45).
// Burada bh-push'ın, kayıt veritabanına girebilseydi ne yapacağı sahte BizimHesap'la ölçülür.
// Sahte BizimHesap + sahte veritabanı; canlıya ve gerçek BizimHesap'a bağlanmaz.
const path = require("path"), os = require("os");
const esbuild = require("esbuild");
const kok = path.join(__dirname, "..");
const cikti = path.join(os.tmpdir(), "bh-push-c8-" + process.pid + ".mjs");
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
  const ok = (ad, k, det) => { sonuc.push((k ? "OK   " : "HATA ") + ad + (det !== undefined ? " :: " + det : "")); if (!k) hata++; };
  const kur = async () => {
    S.sifirla();
    S.koy("ayarlar", "bh", { perakendeKod: "PER", perakendeId: "PERID", kasalar: { Nakit: "K1" }, depolar: { Sultanbeyli: "D1" } });
    S.durum.cariEsle = { PER: "PERID", MK1: "MID1" };
    S.koy("stok", "P1", { kod: "P-1", ad: "Filtre", kaynak: "BizimHesap" });
    S.koy("musteriler", "M1", { ad: "Başka Müşteri", bhKod: "MK1", bhId: "MID1", bhAktarildi: true });
    await sunucu(new Request("http://x/bh-push", { method: "POST", body: "{}" }));
    // Başka bir müşterinin gerçek satışı: BizimHesap'ta taslak + tahsilat
    S.koy("satislar", "GERCEK", { no: "STS-GERCEK", musteriId: "M1", tarih: 1, depo: "Sultanbeyli", kalemler: [{ stokId: "P1", tip: "parca", ad: "Filtre", adet: 1, fiyat: 100, kdv: 20 }],
      indirim: 0, tahsilatlar: [{ t: 10, tutar: 120, yontem: "Nakit" }], iptal: false, bhAktarildi: false, guncelleme: 1 });
    await B.isle("satislar", "GERCEK");
    S.durum.deneme = []; S.durum.get = [];
    return S.al("satislar", "GERCEK");
  };
  const hedefIptal = (g) => S.durum.deneme.filter((x) => /cancelinvoice|CancelCollection/.test(x.path) && (x.body.guid === g.bhGuid || x.body.guid === g.bhGonderilenTahsilat[0].guid));

  // ÖNCE: 015 yokken veritabanının kabul ettiği sahte kayıt (t45 "ÖNCE" kontrolü) bh-push'a ulaşırsa
  let g = await kur();
  S.koy("satislar", "SAHTE", { no: "STS-SAHTE", iptal: true, bhAktarildi: false, bhGuid: g.bhGuid, bhFaturali: false, tahsilatlar: [], bhGonderilenTahsilat: g.bhGonderilenTahsilat, guncelleme: 1 });
  await B.isle("satislar", "SAHTE");
  const once = hedefIptal(g);
  ok("ÖNCE: sahte kayıt başka müşterinin BizimHesap taslağına cancelinvoice gönderdiriyor", once.some((x) => /cancelinvoice/.test(x.path)), JSON.stringify(once.map((x) => x.path)));
  ok("ÖNCE: sahte kayıt başka müşterinin tahsilatına CancelCollection gönderdiriyor", once.some((x) => /CancelCollection/.test(x.path)));
  ok("ÖNCE: başka müşterinin tahsilatı BizimHesap'tan silindi (ekstre)", S.ekstreSatirlari("MID1").length === 0);

  // SONRA: 015 ile aynı kayıt veritabanına giremez (t45) → bh-push'ın işleyeceği kayıt yok
  g = await kur();
  const sonuc015 = await B.isle("satislar", "SAHTE");
  ok("SONRA: kayıt yok, BizimHesap'a hiçbir iptal isteği gitmedi", hedefIptal(g).length === 0 && S.durum.deneme.length === 0, sonuc015);
  ok("SONRA: başka müşterinin taslağı ve tahsilatı yerinde", S.ekstreSatirlari("MID1").length === 1 && S.al("satislar", "GERCEK").bhGuid === g.bhGuid);
  // 015'in boş alanlı meşru kaydı temizleyip kabul ettiği hali: bh-push normal satış gibi işler, başka belgeye dokunmaz
  S.koy("satislar", "MESRU", { no: "STS-M", tarih: 1, depo: "Sultanbeyli", kalemler: [{ stokId: "P1", tip: "parca", ad: "Filtre", adet: 1, fiyat: 100, kdv: 20 }], indirim: 0, tahsilatlar: [], iptal: false, bhAktarildi: false, guncelleme: 1 });
  await B.isle("satislar", "MESRU");
  ok("SONRA: meşru yeni satış normal gönderiliyor (1 addinvoice), başka belgeye iptal yok", S.durum.deneme.filter((x) => /addinvoice/.test(x.path)).length === 1 && hedefIptal(g).length === 0);

  console.log(sonuc.join("\n"));
  console.log(hata ? `errors ['${hata} kontrol başarısız']` : "errors []");
  process.exit(hata ? 1 : 0);
})().catch((e) => { console.log("FAIL", e.stack); process.exit(1); });
