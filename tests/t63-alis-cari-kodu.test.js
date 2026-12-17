// Alış faturası BizimHesap aktarımı: yalnızca cari kodu olan tedarikçiye; customerId = tedarikçi kodu,
// belge no = tedarikçi fatura no, açıklama = program no. Kodsuz tedarikçide fatura gönderilmez, uyarı yazılır, ödeme yine gider.
const path = require("path"), os = require("os");
const esbuild = require("esbuild");
const kok = path.join(__dirname, "..");
const cikti = path.join(os.tmpdir(), "bh-push-t63-" + process.pid + ".mjs");
const sahte = path.join(__dirname, "_bh_sahte.mjs");
(async () => {
  await esbuild.build({ entryPoints: [path.join(kok, "supabase/functions/bh-push/index.ts")], bundle: true, format: "esm", platform: "node", outfile: cikti, logLevel: "silent",
    plugins: [{ name: "sahte", setup(b) { b.onResolve({ filter: /(_shared\/bh|_imza\/imza)\.ts$/ }, () => ({ path: sahte, external: true })); } }] });
  let sunucu = null;
  globalThis.Deno = { serve: (f) => { sunucu = f; }, env: { get: () => "" } };
  const S = await import(require("url").pathToFileURL(sahte).href);
  const B = await import(require("url").pathToFileURL(cikti).href);
  const sonuc = []; let hata = 0;
  const ok = (ad, kosul, det) => { sonuc.push((kosul ? "OK   " : "HATA ") + ad + (det !== undefined ? " :: " + det : "")); if (!kosul) hata++; };
  const istek = (p) => S.durum.bh.filter((x) => x.path === p);
  const kur = async () => { S.sifirla(); S.koy("ayarlar", "bh", { perakendeKod: "PER", perakendeId: "PERID", kasalar: { "Nakit": "K1" }, depolar: { Sultanbeyli: "D1" } });
    S.koy("stok", "P1", { kod: "P-1", ad: "Yağ filtresi", kaynak: "BizimHesap" }); await sunucu(new Request("http://x/bh-push", { method: "POST", body: "{}" })); };
  const alis = (ek = {}) => ({ no: "ALS-261217-01", faturaNo: "MSI2026001545789", tedarikciId: "T1", tedarikciAd: "Örnek Tedarikçi", tarih: 1, depo: "Sultanbeyli",
    kalemler: [{ stokId: "P1", ad: "Yağ filtresi", adet: 1, fiyat: 100, kdv: 20 }], odemeler: [], iptal: false, bhAktarildi: false, guncelleme: 1, ...ek });

  // 1) Kodlu tedarikçi
  await kur(); S.koy("tedarikciler", "T1", { ad: "Örnek Tedarikçi", bhId: "GUID-T1", kod: "TED050" }); S.koy("alislar", "A1", alis());
  await B.isle("alislar", "A1");
  const f = istek("/b2b/addinvoice"); const g = f[0] ? (f[0].govde || f[0].body || f[0].veri || {}) : {};
  ok("kodlu tedarikçide tek alış faturası gider", f.length === 1, S.durum.bh.map((x) => x.path).join(","));
  ok("cari olarak tedarikçi kodu gönderilir (GUID değil)", g.customer && g.customer.customerId === "TED050", JSON.stringify(g.customer));
  ok("belge no = tedarikçi fatura no, açıklama = program no", g.invoiceNo === "MSI2026001545789" && g.note === "ALS-261217-01" && g.invoiceType === 5, g.invoiceNo + " | " + g.note);
  ok("alış kaydına belge kimliği yazıldı, uyarı yok", !!S.al("alislar", "A1").bhGuid && !S.al("alislar", "A1").bhUyari);

  // 2) Kodsuz tedarikçi: fatura yok, uyarı var, ödeme gider
  await kur(); S.koy("tedarikciler", "T1", { ad: "Örnek Tedarikçi", bhId: "GUID-T1", kod: "" });
  S.koy("alislar", "A2", alis({ no: "ALS-261217-02", odemeler: [{ t: 5, tutar: 120, yontem: "Nakit" }] }));
  await B.isle("alislar", "A2");
  const r2 = S.al("alislar", "A2");
  ok("kodsuz tedarikçide alış faturası gönderilmez", istek("/b2b/addinvoice").length === 0);
  ok("kodsuz tedarikçide uyarı yazılır", /cari kodu yok/.test(r2.bhUyari || ""), r2.bhUyari);
  ok("tedarikçi ödemesi yine gider", istek("/b2b/AddSupplierPayment").length === 1);
  console.log(sonuc.join("\n"));
  if (hata) { console.log(hata + " hata"); process.exit(1); }
  process.exit(0);
})();
