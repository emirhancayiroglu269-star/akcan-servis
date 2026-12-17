// BizimHesap mükerrer fatura testleri — sahte BizimHesap ve sahte veritabanıyla (gerçek sisteme dokunmaz).
// bh-push gerçek koduyla derlenir; yalnızca ../_shared/bh.ts sahte modülle değiştirilir.
const path = require("path"), os = require("os"), fs = require("fs");
const esbuild = require("esbuild");
const kok = path.join(__dirname, "..");
const cikti = path.join(os.tmpdir(), "bh-push-test-" + process.pid + ".mjs");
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
  const fatura = () => S.durum.bh.filter((x) => x.path === "/b2b/addinvoice").length;
  const tahsilat = () => S.durum.bh.filter((x) => x.path === "/b2b/AddCollection").length;
  const iptal = () => S.durum.bh.filter((x) => x.path === "/b2b/cancelinvoice").length;
  const tumIstekler = () => S.durum.bh.map((x) => x.path).join(",");
  const tarama = async () => { const r = await sunucu(new Request("http://x/bh-push", { method: "POST", body: "{}" })); return r.json(); };
  const kur = async () => {
    S.sifirla();
    S.koy("ayarlar", "bh", { perakendeKod: "PER", perakendeId: "PERID", kasalar: { "Nakit": "K1", "Kredi Kartı": "K2" }, depolar: { Sultanbeyli: "D1" } });
    S.koy("stok", "P1", { kod: "P-1", ad: "Yağ filtresi", kaynak: "BizimHesap" });
    await tarama(); // ayarları yükler (gerçekte her çağrıda yüklenir)
  };
  const isEmri = (ek = {}) => ({ no: "SRV-261201-01", durum: "Tamamlandı", depo: "Sultanbeyli", musteriId: null, plaka: "34TST001", giris: 1, kapanis: 2, indirim: 0,
    kalemler: [{ tip: "parca", stokId: "P1", ad: "Yağ filtresi", adet: 1, fiyat: 1234.56, kdv: 20 }, { tip: "iscilik", ad: "İşçilik", adet: 1, fiyat: 750, kdv: 20 }],
    tahsilatlar: [], bhAktarildi: false, guncelleme: 100, ...ek });

  // 1) İlk gönderim: tek fatura
  await kur(); S.koy("isemirleri", "I1", isEmri());
  ok("1. ilk gönderim tek fatura açar", (await B.isle("isemirleri", "I1")) === "tamam" && fatura() === 1, tumIstekler());
  let r = S.al("isemirleri", "I1");
  ok("   belge numarası ve özeti kaydedildi, kilit bırakıldı", !!r.bhGuid && !!r.bhBelgeOzet && !r.bhKilit && r.bhAktarildi === true && (r.bhYarim || []).length === 0);

  // 2) Durum değişikliği (Tamamlandı → Teslim Edildi): fatura yeniden gönderilmez
  S.programYazar("isemirleri", "I1", { ...r, durum: "Teslim Edildi", teslim: 3, bhAktarildi: false, bhDegisti: true });
  await B.isle("isemirleri", "I1");
  ok("2. durum değişince ikinci fatura açılmaz", fatura() === 1, tumIstekler());

  // 3) Sonradan tahsilat: fatura açmadan yalnızca tahsilat gider
  r = S.al("isemirleri", "I1");
  S.programYazar("isemirleri", "I1", { ...r, tahsilatlar: [{ t: 5, tutar: 1984.56, yontem: "Nakit", kasaId: "K1" }], bhAktarildi: false });
  await B.isle("isemirleri", "I1");
  ok("3. tahsilat eklenince fatura açılmaz, 1 tahsilat gider", fatura() === 1 && tahsilat() === 1, tumIstekler());
  await B.isle("isemirleri", "I1");
  S.programYazar("isemirleri", "I1", { ...S.al("isemirleri", "I1"), bhAktarildi: false });
  await B.isle("isemirleri", "I1");
  ok("   aynı tahsilat tekrar gönderilmez", tahsilat() === 1);

  // 4) Program eski bir kopyayı kaydetse (bhGuid olmadan): koruma sayesinde fatura tekrarlanmaz
  const eskiKopya = isEmri({ durum: "Teslim Edildi" }); // bhGuid yok, tahsilat yok gibi eski hal
  S.programYazar("isemirleri", "I1", eskiKopya);
  await B.isle("isemirleri", "I1");
  r = S.al("isemirleri", "I1");
  ok("4. eski kopya / yedekten geri yükleme ikinci fatura açmaz", fatura() === 1 && !!r.bhGuid, tumIstekler());

  // 5) İçerik değişti (taslak): ikinci fatura yok, uyarı var
  S.programYazar("isemirleri", "I1", { ...r, kalemler: [...r.kalemler, { tip: "parca", ad: "Ek parça", adet: 1, fiyat: 100, kdv: 20 }], bhAktarildi: false });
  await B.isle("isemirleri", "I1");
  r = S.al("isemirleri", "I1");
  ok("5. içerik değişince (taslak) ikinci fatura açılmaz, uyarı yazılır", fatura() === 1 && /eski taslağı iptal edip/.test(r.bhUyari || ""), r.bhUyari);

  // 6) Faturalaşmış belge değişti: kesinlikle ikinci fatura yok, iptal de yok
  await kur(); S.koy("isemirleri", "I2", isEmri({ no: "SRV-261201-02" })); await B.isle("isemirleri", "I2");
  r = S.al("isemirleri", "I2"); r.bhFaturali = true; S.koy("isemirleri", "I2", r);
  S.programYazar("isemirleri", "I2", { ...S.al("isemirleri", "I2"), indirim: 50, bhAktarildi: false });
  await B.isle("isemirleri", "I2");
  r = S.al("isemirleri", "I2");
  ok("6. faturalaşmış belge değişince ikinci fatura ve iptal yok", fatura() === 1 && iptal() === 0 && /elle düzeltin/.test(r.bhUyari || ""), r.bhUyari);
  // 6b) faturalaşmış iş emri yeniden açılırsa gerçek fatura iptal edilmez
  S.programYazar("isemirleri", "I2", { ...S.al("isemirleri", "I2"), durum: "İşlemde", bhAktarildi: false });
  await B.isle("isemirleri", "I2");
  ok("   faturalaşmış iş emri yeniden açılınca fatura iptal edilmez", iptal() === 0, tumIstekler());

  // 7) Eş zamanlı gönderim: tetikleyici + tarama aynı anda → tek fatura
  await kur(); S.durum.gecikme = 30;
  S.koy("satislar", "S1", { no: "STS-261201-01", tarih: 1, depo: "Sultanbeyli", kalemler: [{ tip: "parca", stokId: "P1", ad: "Yağ filtresi", adet: 2, fiyat: 399.99, kdv: 20 }], indirim: 0,
    tahsilatlar: [{ t: 9, tutar: 799.98, yontem: "Kredi Kartı", kasaId: "K2" }], iptal: false, bhAktarildi: false, guncelleme: 100 });
  const es = await Promise.all([B.isle("satislar", "S1"), B.isle("satislar", "S1"), tarama(), B.isle("satislar", "S1")]);
  ok("7. dört eş zamanlı gönderimde tek fatura, tek tahsilat", fatura() === 1 && tahsilat() === 1, JSON.stringify(es.map((x) => typeof x === "string" ? x : "tarama")) + " · " + tumIstekler());
  S.durum.gecikme = 0;

  // 8) Gönderim yarıda kaldı (BizimHesap faturayı açtı ama yanıt gelmedi): otomatik tekrar yok
  await kur(); S.koy("satislar", "S2", { no: "STS-261201-02", tarih: 1, depo: "Sultanbeyli", kalemler: [{ stokId: "P1", tip: "parca", ad: "Yağ filtresi", adet: 1, fiyat: 100, kdv: 20 }], indirim: 0, tahsilatlar: [], iptal: false, bhAktarildi: false, guncelleme: 100 });
  S.durum.kesinti = /addinvoice/;
  const k1 = await B.isle("satislar", "S2");
  for (let i = 0; i < 3; i++) { S.programYazar("satislar", "S2", { ...S.al("satislar", "S2"), bhAktarildi: false }); await B.isle("satislar", "S2"); }
  r = S.al("satislar", "S2");
  ok("8. yanıt kaybolan gönderim tekrar denenmez (tek fatura), uyarı verilir", fatura() === 1 && /yarıda kaldı/.test(r.bhUyari || ""), k1 + " · " + r.bhUyari);
  // 8b) Kullanıcı BizimHesap'ta kontrol edip "Yeniden gönder" der → bir kez gönderilir
  S.programYazar("satislar", "S2", { ...S.al("satislar", "S2"), bhYenidenGonder: true, bhAktarildi: false });
  await B.isle("satislar", "S2"); await B.isle("satislar", "S2");
  r = S.al("satislar", "S2");
  ok("   'Yeniden gönder' sonrası tam bir kez gönderilir", fatura() === 2 && !!r.bhGuid && !r.bhUyari && !r.bhYenidenGonder);

  // 8c) İstek BizimHesap'a hiç ulaşmadan zaman aşımı: yine otomatik tekrar YOK (BizimHesap'ta olup olmadığı bilinemez)
  await kur(); S.koy("satislar", "S6", { no: "STS-261201-06", tarih: 1, depo: "Sultanbeyli", kalemler: [{ stokId: "P1", tip: "parca", ad: "Yağ filtresi", adet: 1, fiyat: 100, kdv: 20 }], indirim: 0, tahsilatlar: [], iptal: false, bhAktarildi: false, guncelleme: 100 });
  S.durum.ulasmadi = /addinvoice/;
  await B.isle("satislar", "S6");
  for (let i = 0; i < 3; i++) { S.programYazar("satislar", "S6", { ...S.al("satislar", "S6"), bhAktarildi: false }); await B.isle("satislar", "S6"); await tarama(); }
  ok("8c. istek ulaşmadan zaman aşımı: manuel doğrulama olmadan hiç fatura açılmaz", fatura() === 0 && /yarıda kaldı/.test(S.al("satislar", "S6").bhUyari || ""), tumIstekler() || "istek yok");
  // 8d) Niyet kaydı veritabanına yazılamazsa BizimHesap'a hiç istek gitmez
  await kur(); S.koy("satislar", "S7", { no: "STS-261201-07", tarih: 1, depo: "Sultanbeyli", kalemler: [{ stokId: "P1", tip: "parca", ad: "Yağ filtresi", adet: 1, fiyat: 100, kdv: 20 }], indirim: 0, tahsilatlar: [], iptal: false, bhAktarildi: false, guncelleme: 100 });
  S.durum.yamaHata = (p) => p.p_yama && Array.isArray(p.p_yama.bhYarim) && p.p_yama.bhYarim.includes("belge");
  S.durum.kilitSureMs = 20; // veritabanı hatasında kilit bırakılamaz; süresi dolunca yeniden denenir
  await B.isle("satislar", "S7");
  ok("8d. 'gönderiliyor' kaydı yazılamazsa BizimHesap'a istek gitmez", fatura() === 0, tumIstekler() || "istek yok");
  S.durum.yamaHata = null; await new Promise((x) => setTimeout(x, 40)); S.durum.kilitSureMs = null;
  await B.isle("satislar", "S7");
  ok("    veritabanı düzelince normal şekilde tek fatura", fatura() === 1);
  // 8e) BizimHesap faturayı açtı, ama sonucu veritabanına yazılamadı (fonksiyon çöktü gibi): tekrar yok
  await kur(); S.koy("satislar", "S8", { no: "STS-261201-08", tarih: 1, depo: "Sultanbeyli", kalemler: [{ stokId: "P1", tip: "parca", ad: "Yağ filtresi", adet: 1, fiyat: 100, kdv: 20 }], indirim: 0, tahsilatlar: [], iptal: false, bhAktarildi: false, guncelleme: 100 });
  S.durum.yamaHata = (p) => p.p_yama && "bhGuid" in p.p_yama;
  S.durum.kilitSureMs = 20;
  await B.isle("satislar", "S8");
  S.durum.yamaHata = null; await new Promise((x) => setTimeout(x, 40)); S.durum.kilitSureMs = null;
  for (let i = 0; i < 3; i++) { S.programYazar("satislar", "S8", { ...S.al("satislar", "S8"), bhAktarildi: false }); await B.isle("satislar", "S8"); }
  ok("8e. fatura açıldı ama sonuç kaydedilemedi: tekrar gönderilmez, uyarı verilir", fatura() === 1 && /yarıda kaldı/.test(S.al("satislar", "S8").bhUyari || ""), tumIstekler());
  // 8f) BizimHesap çok yavaş: kilit süresi doldu, ikinci gönderim kilidi aldı → yine ikinci fatura yok
  await kur(); S.koy("satislar", "S9", { no: "STS-261201-09", tarih: 1, depo: "Sultanbeyli", kalemler: [{ stokId: "P1", tip: "parca", ad: "Yağ filtresi", adet: 1, fiyat: 100, kdv: 20 }], indirim: 0, tahsilatlar: [], iptal: false, bhAktarildi: false, guncelleme: 100 });
  S.durum.kilitSureMs = 30; S.durum.bhGecikme = { yol: /addinvoice/, ms: 120 };
  const yavas = B.isle("satislar", "S9");
  await new Promise((x) => setTimeout(x, 60));
  const ikinci = await B.isle("satislar", "S9");
  await yavas; S.durum.kilitSureMs = null;
  ok("8f. kilit süresi dolsa bile ikinci gönderim fatura açmaz", fatura() === 1, ikinci);

  // 9) Tahsilat yanıtı kayboldu: tahsilat tekrarlanmaz
  await kur(); S.koy("satislar", "S3", { no: "STS-261201-03", tarih: 1, depo: "Sultanbeyli", kalemler: [{ stokId: "P1", tip: "parca", ad: "Yağ filtresi", adet: 1, fiyat: 100, kdv: 20 }], indirim: 0,
    tahsilatlar: [{ t: 9, tutar: 100, yontem: "Nakit", kasaId: "K1" }], iptal: false, bhAktarildi: false, guncelleme: 100 });
  S.durum.kesinti = /AddCollection/;
  await B.isle("satislar", "S3");
  S.programYazar("satislar", "S3", { ...S.al("satislar", "S3"), bhAktarildi: false }); await B.isle("satislar", "S3");
  r = S.al("satislar", "S3");
  ok("9. yanıtı kaybolan tahsilat tekrar gönderilmez", fatura() === 1 && tahsilat() === 1 && /yarıda kaldı/.test(r.bhUyari || ""), tumIstekler());

  // 10) Gönderim sırasında program kaydı değiştirirse değişiklik kaybolmaz ve sonra eşitlenir
  await kur(); S.durum.gecikme = 20;
  S.koy("satislar", "S4", { no: "STS-261201-04", tarih: 1, depo: "Sultanbeyli", kalemler: [{ stokId: "P1", tip: "parca", ad: "Yağ filtresi", adet: 1, fiyat: 100, kdv: 20 }], indirim: 0, tahsilatlar: [], iptal: false, bhAktarildi: false, guncelleme: 100 });
  const g = B.isle("satislar", "S4");
  await new Promise((x) => setTimeout(x, 5));
  S.programYazar("satislar", "S4", { ...S.al("satislar", "S4"), tahsilatlar: [{ t: 11, tutar: 100, yontem: "Nakit", kasaId: "K1" }], bhAktarildi: false });
  await g; r = S.al("satislar", "S4");
  ok("10. gönderim sırasında eklenen tahsilat silinmez, kayıt yeniden sıraya girer", r.tahsilatlar.length === 1 && r.bhAktarildi === false && !!r.bhGuid);
  await B.isle("satislar", "S4"); S.durum.gecikme = 0;
  ok("    sonraki turda tahsilat gider, fatura tekrarlanmaz", fatura() === 1 && tahsilat() === 1 && S.al("satislar", "S4").bhAktarildi === true);

  // 11) Kuruş farkı: BizimHesap toplamı program toplamına eşit
  const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
  let fark = 0, enBuyuk = 0;
  const fiy = [399.99, 1234.56, 750, 200, 89.9, 15.5, 2499, 1.99, 333.33, 607.87, 1463.22];
  for (let i = 0; i < 5000; i++) {
    const kal = []; for (let j = 0, m = 1 + (i % 6); j < m; j++) kal.push({ tip: j % 2 ? "iscilik" : "parca", ad: "x", adet: 1 + ((i + j) % 4), fiyat: i % 3 ? fiy[(i * 7 + j) % fiy.length] : r2(((i * 37 + j * 101) % 300000) / 100), kdv: [20, 20, 10, 1][(i + j) % 4] });
    const ind = i % 5 === 0 ? r2((i % 300) + 0.37) : 0;
    const prog = r2(kal.reduce((s, k) => s + k.adet * k.fiyat, 0) - Math.min(ind, kal.reduce((s, k) => s + k.adet * k.fiyat, 0)));
    const gv = B.faturaGovdesi("satislar", { no: "T", tarih: 1, depo: "Sultanbeyli", kalemler: kal, indirim: ind }, null, {});
    const sat = r2(gv.details.reduce((s, d) => s + d.total, 0));
    const d = Math.abs(r2(gv.amounts.total - prog)) + Math.abs(r2(sat - gv.amounts.total)) + Math.abs(r2(gv.amounts.net + gv.amounts.tax - gv.amounts.total));
    if (d > 0.001) { fark++; enBuyuk = Math.max(enBuyuk, d); }
  }
  ok("11. 5.000 rastgele faturada BizimHesap toplamı = program toplamı (kuruş farkı yok)", fark === 0, `farklı: ${fark}, en büyük: ${enBuyuk}`);

  // 12) Satış iptali: taslak belge bir kez iptal edilir, tekrar denenirse ikinci iptal yok
  await kur(); S.koy("satislar", "S5", { no: "STS-261201-05", tarih: 1, depo: "Sultanbeyli", kalemler: [{ stokId: "P1", tip: "parca", ad: "Yağ filtresi", adet: 1, fiyat: 100, kdv: 20 }], indirim: 0, tahsilatlar: [], iptal: false, bhAktarildi: false, guncelleme: 100 });
  await B.isle("satislar", "S5");
  S.programYazar("satislar", "S5", { ...S.al("satislar", "S5"), iptal: true, bhAktarildi: false });
  await B.isle("satislar", "S5"); S.programYazar("satislar", "S5", { ...S.al("satislar", "S5"), bhAktarildi: false }); await B.isle("satislar", "S5");
  ok("12. iptal edilen satış BizimHesap'ta bir kez iptal edilir", iptal() === 1 && fatura() === 1 && !S.al("satislar", "S5").bhGuid);

  // 13) Alış faturası: aynı korumalar
  await kur(); S.koy("alislar", "A1", { no: "ALS-261201-01", tarih: 1, depo: "Sultanbeyli", tedarikciAd: "Martaş", kalemler: [{ stokId: "P1", ad: "Yağ filtresi", adet: 5, fiyat: 100, kdv: 20 }], odemeler: [], iptal: false, bhAktarildi: false, guncelleme: 100 });
  await B.isle("alislar", "A1");
  S.programYazar("alislar", "A1", { ...S.al("alislar", "A1"), odemeler: [{ t: 3, tutar: 600, yontem: "Nakit" }], bhAktarildi: false });
  await B.isle("alislar", "A1");
  ok("13. alış faturası BizimHesap'a gönderilmez (17.12.2026), ödeme bir kez gider", fatura() === 0 && S.durum.bh.filter((x) => x.path === "/b2b/AddSupplierPayment").length === 1, tumIstekler());

  // 14) Müşteri ödemesi: eş zamanlı iki gönderimde tek tahsilat
  await kur(); S.durum.gecikme = 20;
  S.koy("musteriler", "M1", { ad: "Ali", bhId: "B1", bhKod: "K1", bhAktarildi: true, bhBekleyen: true, odemeler: [{ t: 1, tutar: 500, yontem: "Nakit" }], guncelleme: 100 });
  await Promise.all([B.isle("musteriler", "M1"), B.isle("musteriler", "M1")]);
  S.durum.gecikme = 0;
  S.programYazar("musteriler", "M1", { ...S.al("musteriler", "M1"), odemeler: [{ t: 1, tutar: 500, yontem: "Nakit" }], bhBekleyen: true });
  await B.isle("musteriler", "M1");
  ok("14. müşteri ödemesi eş zamanlı ve tekrar gönderimde bir kez gider", tahsilat() === 1, tumIstekler());

  console.log(sonuc.join("\n"));
  console.log(hata ? `errors ['${hata} kontrol başarısız']` : "errors []");
  fs.rmSync(cikti, { force: true });
  process.exit(hata ? 1 : 0);
})().catch((e) => { console.log("FAIL", e.stack); process.exit(1); });
