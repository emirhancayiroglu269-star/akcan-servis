// S-3b: HTTP 500 / zaman aşımı / yanıt kaybı sonrası çift tahsilat olmaz. Rapor senaryoları T1–T10 + ekler.
// Sahte BizimHesap + sahte veritabanı; canlı Supabase'e ve BizimHesap'a bağlanmaz.
const path = require("path"), os = require("os");
const esbuild = require("esbuild");
const kok = path.join(__dirname, "..");
const cikti = path.join(os.tmpdir(), "bh-push-s3b-" + process.pid + ".mjs");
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
  const deneme = (re = /AddCollection/) => S.durum.deneme.filter((x) => re.test(x.path));
  const olusan = (cari, kimlik) => S.ekstreSatirlari(cari).filter((x) => String(x.note || "").includes(kimlik));
  const kur = async () => {
    S.sifirla();
    S.koy("ayarlar", "bh", { perakendeKod: "PER", perakendeId: "PERID", kasalar: { "Nakit": "K1" }, depolar: { Sultanbeyli: "D1" } });
    S.durum.cariEsle = { PER: "PERID", MK1: "MID1" };
    S.koy("stok", "P1", { kod: "P-1", ad: "Yağ filtresi", kaynak: "BizimHesap" });
    await sunucu(new Request("http://x/bh-push", { method: "POST", body: "{}" }));
  };
  const satis = (id, ek = {}) => ({ no: id, tarih: 1, depo: "Sultanbeyli", kalemler: [{ stokId: "P1", tip: "parca", ad: "Yağ filtresi", adet: 1, fiyat: 100, kdv: 20 }],
    indirim: 0, tahsilatlar: [{ t: 10, tutar: 120, yontem: "Nakit" }], iptal: false, bhAktarildi: false, guncelleme: 100, ...ek });
  // Zamanı ileri sar: belirsiz işlemin zamanı geriye çekilir (kontrol vakti gelir)
  const ilerle = (col, id, dk = 61) => { const r = S.al(col, id); r.bhBelirsiz = (r.bhBelirsiz || []).map((e) => ({ ...e, zaman: e.zaman - dk * 60000 })); S.koy(col, id, r); };
  const kontrolleriBitir = async (col, id) => { for (let i = 0; i < 4; i++) { ilerle(col, id); await B.isle(col, id); } };
  const karar = (col, id, k, ek = {}) => { const r = S.al(col, id); const e = r.bhBelirsiz[0]; S.koy(col, id, { ...r, bhBelirsizKarar: { [e.kimlik]: { karar: k, zaman: e.zaman, eposta: "yonetici@x" } }, ...ek }); return e; };
  let r;

  // T1: istek BizimHesap'a ulaşmadan ağ hatası → tahsilat yok, durum belirsiz (hata değil), otomatik tekrar yok
  await kur(); S.koy("satislar", "S1", satis("S1"));
  S.durum.ulasmadi = /AddCollection/;
  await B.isle("satislar", "S1"); await B.isle("satislar", "S1"); await B.isle("satislar", "S1");
  r = S.al("satislar", "S1");
  ok("T1 ağ hatası: tek deneme, BizimHesap'ta tahsilat yok", deneme().length === 1 && S.ekstreSatirlari("PERID").length === 0, deneme().length);
  ok("T1 durum 'belirsiz' (hata değil), otomatik tekrar yok, kayıt sırada", (r.bhBelirsiz || []).length === 1 && r.bhBelirsiz[0].durum === "kontrol" && !r.bhHata && r.bhAktarildi === false && r.bhYarim.includes(`tahsilat:${r.bhBelirsiz[0].anahtar}`));

  // T2: BizimHesap kaydı oluşturdu, ardından HTTP 500 → tek AddCollection, ikinci kimlik denenmez, belirsiz
  await kur(); S.koy("satislar", "S2", satis("S2"));
  S.durum.olusup500 = /AddCollection/;
  await B.isle("satislar", "S2"); await B.isle("satislar", "S2");
  r = S.al("satislar", "S2"); const k2 = r.bhBelirsiz?.[0]?.kimlik;
  ok("T2 oluşup 500: tek AddCollection, ikinci müşteri kimliği denenmedi", deneme().length === 1 && deneme()[0].body.customer.customerId === "PER", JSON.stringify(deneme().map((x) => x.body.customer.customerId)));
  ok("T2 durum belirsiz, BizimHesap'ta tam 1 kayıt", r.bhBelirsiz?.[0]?.durum === "kontrol" && olusan("PERID", k2).length === 1 && /yarıda kaldı/.test(r.bhUyari || ""));
  // T7: mutabakat — hesap hareketlerinde işlem kimliği ve tutar eşleşiyor → gönderildi işaretlenir, yeniden gönderim yok
  ilerle("satislar", "S2"); await B.isle("satislar", "S2"); await B.isle("satislar", "S2");
  r = S.al("satislar", "S2");
  const g2 = (r.bhGonderilenTahsilat || [])[0];
  ok("T7 mutabakat: kayıt bulundu, gönderildi olarak işaretlendi (guid ekstreden)", !!g2 && g2.kimlik === k2 && g2.guid === olusan("PERID", k2)[0].id && !!g2.mutabakat && !(r.bhBelirsiz || []).length);
  ok("T7 mutabakat sonrası yeniden gönderim yok, niyet temizlendi, kayıt tamam", deneme().length === 1 && olusan("PERID", k2).length === 1 && !(r.bhYarim || []).length && r.bhAktarildi === true && r.tahsilatlar[0].bhAktarildi === true);
  ok("T7 BizimHesap'a giden açıklamada kalıcı işlem kimliği ve tutar", deneme()[0].body.note === `S2 tahsilat · ${k2}` && deneme()[0].body.amount === 120 && /^AK[0-9A-F]{12}$/.test(k2));

  // T3: kayıt oluşmadan HTTP 500 → tek istek, ikinci kimlik yok, belirsiz → mutabakatta "bulunamadı"
  // T8: kontrollerin hepsinde bulunamadı → "yönetici kararı" durumu, otomatik gönderim yok
  await kur(); S.koy("satislar", "S3", satis("S3"));
  S.durum.hata = { yol: /AddCollection/, mesaj: "BizimHesap /b2b/AddCollection HTTP 500: An error has occurred." };
  await B.isle("satislar", "S3"); await B.isle("satislar", "S3");
  ok("T3 500 (kayıt yok): tek deneme, ikinci kimlik yok", deneme().length === 1 && S.ekstreSatirlari("PERID").length === 0);
  await kontrolleriBitir("satislar", "S3");
  r = S.al("satislar", "S3");
  ok("T8 4 kontrolde de bulunamadı → yönetici kararı bekleniyor", r.bhBelirsiz?.[0]?.durum === "bulunamadi" && r.bhBelirsiz[0].kontrol === 4 && /karar/.test(r.bhUyari || ""), JSON.stringify(r.bhBelirsiz));
  ok("T8 otomatik gönderim yok; ekstre 4 kez okundu; kayıt sıradan çıktı", deneme().length === 1 && S.durum.get.length === 4 && r.bhAktarildi === true, S.durum.get.length);
  await B.isle("satislar", "S3"); S.koy("satislar", "S3", { ...S.al("satislar", "S3"), bhAktarildi: false }); await B.isle("satislar", "S3");
  ok("T8 bulunamadı durumunda yeniden işlenince de gönderim yok, ekstre okunmuyor", deneme().length === 1 && S.durum.get.length === 4);
  // T9: yönetici "yeniden gönder" der → son kontrol + tam bir kez gönderim (aynı kimlikle)
  const e3 = karar("satislar", "S3", "gonder", { bhAktarildi: false });
  await B.isle("satislar", "S3"); await B.isle("satislar", "S3"); await B.isle("satislar", "S3");
  r = S.al("satislar", "S3");
  ok("T9 yönetici kararı: göndermeden önce bir kez daha kontrol, ardından tam bir kez gönderim", deneme().length === 2 && S.durum.get.length === 5 && olusan("PERID", e3.kimlik).length === 1, `${deneme().length}/${S.durum.get.length}`);
  ok("T9 aynı işlem kimliği kullanıldı, belirsiz liste boş, kayıt tamam", deneme()[1].body.note.includes(e3.kimlik) && !(r.bhBelirsiz || []).length && r.bhGonderilenTahsilat[0].kimlik === e3.kimlik && r.bhAktarildi === true);

  // T9b: yönetici "gönder" dedi ama BizimHesap'ta kayıt geç göründü → gönderilmez, eşleştirilir
  await kur(); S.koy("satislar", "S9", satis("S9"));
  S.durum.kesinti = /AddCollection/; S.durum.ekstreHata = { mesaj: "BizimHesap /b2b/abstract HTTP 503", kalan: 0 };
  // Ekstre okunamadığı sürece kontrol sayılmaz (yok sayılmaz)
  await B.isle("satislar", "S9"); ilerle("satislar", "S9"); await B.isle("satislar", "S9");
  r = S.al("satislar", "S9");
  ok("T9b ekstre okunamazken kontrol 'yok' sayılmıyor (sayaç artmadı, durum kontrol)", r.bhBelirsiz[0].kontrol === 0 && r.bhBelirsiz[0].durum === "kontrol");
  S.durum.ekstreHata = null;
  r.bhBelirsiz[0].durum = "bulunamadi"; r.bhBelirsiz[0].kontrol = 4; S.koy("satislar", "S9", r); // (BizimHesap'ta geç görünen kayıt)
  karar("satislar", "S9", "gonder", { bhAktarildi: false });
  await B.isle("satislar", "S9");
  r = S.al("satislar", "S9");
  ok("T9b son kontrolde kayıt bulundu → ikinci tahsilat gönderilmedi, eşleştirildi", deneme().length === 1 && S.ekstreSatirlari("PERID").length === 1 && r.bhGonderilenTahsilat.length === 1 && !(r.bhBelirsiz || []).length);

  // T9c: karar eski işleme aitse (zaman farklı) uygulanmaz
  await kur(); S.koy("satislar", "S10", satis("S10")); S.durum.ulasmadi = /AddCollection/;
  await B.isle("satislar", "S10"); await kontrolleriBitir("satislar", "S10");
  r = S.al("satislar", "S10");
  S.koy("satislar", "S10", { ...r, bhAktarildi: false, bhBelirsizKarar: { [r.bhBelirsiz[0].kimlik]: { karar: "gonder", zaman: r.bhBelirsiz[0].zaman - 1 } } });
  await B.isle("satislar", "S10");
  ok("T9c başka zamana ait karar uygulanmıyor", deneme().length === 1 && S.al("satislar", "S10").bhBelirsiz.length === 1);
  // T9d: yönetici kararı verildi ama son kontrol yapılamıyor → gönderim yok
  karar("satislar", "S10", "gonder", { bhAktarildi: false }); S.durum.ekstreHata = { mesaj: "BizimHesap /b2b/abstract HTTP 429", kalan: 0 };
  await B.isle("satislar", "S10"); S.durum.ekstreHata = null;
  r = S.al("satislar", "S10");
  ok("T9d son kontrol yapılamadı → gönderim yok, uyarı, 429 beklemesi kaydedildi", deneme().length === 1 && /okunamadı/.test(r.bhUyari || "") && Number(S.al("ayarlar", "bhhareket").bekle) > Date.now());
  const bk = S.al("ayarlar", "bhhareket"); S.koy("ayarlar", "bhhareket", { ...bk, bekle: null });
  await B.isle("satislar", "S10");
  ok("T9d kontrol yapılabilince karar uygulanıyor: tek gönderim", deneme().length === 2 && !(S.al("satislar", "S10").bhBelirsiz || []).length);

  // T4: zaman aşımı (yanıt kaybı) → tek istek, belirsiz, otomatik tekrar yok, mutabakatla eşleşir
  await kur(); S.koy("satislar", "S4", satis("S4"));
  S.durum.kesinti = /AddCollection/;
  for (let i = 0; i < 3; i++) await B.isle("satislar", "S4");
  r = S.al("satislar", "S4");
  ok("T4 yanıt kaybı: tek istek, belirsiz, otomatik tekrar yok", deneme().length === 1 && r.bhBelirsiz?.[0]?.durum === "kontrol");
  ilerle("satislar", "S4"); await B.isle("satislar", "S4");
  r = S.al("satislar", "S4");
  ok("T4 mutabakatta eşleşti, BizimHesap'ta tek kayıt", r.bhGonderilenTahsilat.length === 1 && S.ekstreSatirlari("PERID").length === 1 && deneme().length === 1);

  // T5: aynı belge 3 kez işlenir → tahsilat bir kez
  await kur(); S.koy("satislar", "S5", satis("S5"));
  for (let i = 0; i < 3; i++) { S.koy("satislar", "S5", { ...S.al("satislar", "S5"), bhAktarildi: false }); await B.isle("satislar", "S5"); }
  ok("T5 aynı belge 3 kez işlendi: tahsilat bir kez", deneme().length === 1);

  // T6: iki cihaz aynı anda (4 eş zamanlı çağrı) → tek tahsilat
  await kur(); S.koy("satislar", "S6", satis("S6"));
  await Promise.all([1, 2, 3, 4].map(() => B.isle("satislar", "S6"))); await B.isle("satislar", "S6");
  ok("T6 4 eş zamanlı çağrı: tek tahsilat (kilit)", deneme().length === 1);
  // T6b: iki cihaz + belirsiz sonuç → yine tek deneme
  await kur(); S.koy("satislar", "S6b", satis("S6b")); S.durum.olusup500 = /AddCollection/;
  await Promise.all([1, 2, 3, 4].map(() => B.isle("satislar", "S6b"))); await B.isle("satislar", "S6b");
  ok("T6b eş zamanlı çağrı + 500: tek deneme, tek kayıt", deneme().length === 1 && S.ekstreSatirlari("PERID").length === 1);

  // T10: tek müşteri kimliği — 500'den sonra da, sonraki tahsilatta da hep aynı kimlik (sırayla deneme yok)
  await kur();
  S.koy("musteriler", "M1", { ad: "Ali", bhKod: "MK1", bhId: "MID1", bhAktarildi: true });
  S.koy("satislar", "S11", satis("S11", { musteriId: "M1" }));
  S.durum.olusup500 = /AddCollection/;
  await B.isle("satislar", "S11"); ilerle("satislar", "S11"); await B.isle("satislar", "S11");
  S.koy("satislar", "S11", { ...S.al("satislar", "S11"), tahsilatlar: [...S.al("satislar", "S11").tahsilatlar, { t: 20, tutar: 50, yontem: "Nakit" }], bhAktarildi: false });
  await B.isle("satislar", "S11");
  const kimlikler = deneme().map((x) => x.body.customer.customerId);
  ok("T10 bütün tahsilatlarda tek müşteri kimliği (faturadakiyle aynı), ikinci kimlik hiç denenmedi", kimlikler.length === 2 && kimlikler.every((x) => x === "MK1") && S.durum.bh.find((x) => x.path === "/b2b/addinvoice").body.customer.customerId === "MK1", JSON.stringify(kimlikler));
  ok("T10 mutabakat müşterinin BizimHesap ID'siyle (ekstre) yapıldı", S.durum.get.every((p) => p === "/b2b/abstract/MID1") && S.ekstreSatirlari("MID1").length === 2);

  // Ek: belirsiz işlem çözülene kadar aynı belgeye yeni tahsilat gönderilmez
  await kur(); S.koy("satislar", "S12", satis("S12")); S.durum.kesinti = /AddCollection/;
  await B.isle("satislar", "S12");
  S.koy("satislar", "S12", { ...S.al("satislar", "S12"), tahsilatlar: [{ t: 10, tutar: 120, yontem: "Nakit" }, { t: 30, tutar: 80, yontem: "Nakit" }], bhAktarildi: false });
  await B.isle("satislar", "S12");
  ok("Ek-1 belirsiz varken yeni tahsilat gönderilmiyor", deneme().length === 1);
  ilerle("satislar", "S12"); await B.isle("satislar", "S12");
  ok("Ek-1 belirsiz çözülünce bekleyen tahsilat bir kez gidiyor", deneme().length === 2 && S.al("satislar", "S12").bhGonderilenTahsilat.length === 2);

  // Ek: HTTP 400 (açık ret) belirsiz sayılmaz: kayıt yok, niyet silinir, sonraki turda yeniden denenebilir
  await kur(); S.koy("satislar", "S13", satis("S13"));
  S.durum.hata = { yol: /AddCollection/, mesaj: "BizimHesap /b2b/AddCollection HTTP 400: Kasa bulunamadı" };
  const c13 = await B.isle("satislar", "S13"); r = S.al("satislar", "S13");
  ok("Ek-2 HTTP 400 → belirsiz değil, hata yazıldı, niyet temizlendi", /^hata/.test(c13) && !(r.bhBelirsiz || []).length && !r.bhYarim.some((x) => x.startsWith("tahsilat:")) && r.bhAktarildi === false, c13);
  await B.isle("satislar", "S13");
  ok("Ek-2 sonraki turda tek kayıt oluştu", deneme().length === 2 && S.ekstreSatirlari("PERID").length === 1);
  ok("Ek-2 hata sınıfları: 500/503/408/429/zaman aşımı/okunamayan yanıt = belirsiz; 400/404/422/açık hata = red",
    ["BizimHesap /x HTTP 500: a", "BizimHesap /x HTTP 503: a", "BizimHesap /x HTTP 408: a", "BizimHesap /x HTTP 429: a", "zaman aşımı", "TypeError: fetch failed", "BizimHesap /x HTTP 200: <html>"].every((m) => B.hataSinifi(new Error(m)) === "belirsiz") &&
    ["BizimHesap /x HTTP 400: a", "BizimHesap /x HTTP 404: a", "BizimHesap /x HTTP 422: a", "BizimHesap /x: Müşteri yok", "BizimHesap /x: işlem başarısız"].every((m) => B.hataSinifi(new Error(m)) === "red"));

  // Ek: aynı kimlikle birden fazla kayıt → otomatik işlem yok
  await kur(); S.koy("satislar", "S14", satis("S14")); S.durum.kesinti = /AddCollection/;
  await B.isle("satislar", "S14"); r = S.al("satislar", "S14");
  S.durum.ekstre.get("PERID").push({ id: "X2", type: "Tahsilat", note: "elle · " + r.bhBelirsiz[0].kimlik });
  ilerle("satislar", "S14"); await B.isle("satislar", "S14"); await kontrolleriBitir("satislar", "S14");
  r = S.al("satislar", "S14");
  ok("Ek-3 aynı kimlikle 2 kayıt → 'coklu', gönderim/iptal yok, uyarı", r.bhBelirsiz[0].durum === "coklu" && deneme().length === 1 && !S.durum.deneme.some((x) => /Cancel/.test(x.path)) && /birden fazla/.test(r.bhUyari || ""));

  // Ek: yönetici "BizimHesap'ta var" → istek yok, gönderilmiş sayılır; bu tahsilat sonradan programda silinirse
  // BizimHesap belge numarası bilinmediği için iptal isteği gitmez
  await kur(); S.koy("satislar", "S15", satis("S15")); S.durum.ulasmadi = /AddCollection/;
  await B.isle("satislar", "S15"); karar("satislar", "S15", "var", { bhAktarildi: false }); await B.isle("satislar", "S15");
  r = S.al("satislar", "S15");
  ok("Ek-4 'var' kararı: istek yok, gönderilmiş sayıldı, yönetici kaydı", deneme().length === 1 && r.bhGonderilenTahsilat[0].guid === null && r.bhGonderilenTahsilat[0].yonetici === "yonetici@x" && r.bhAktarildi === true);
  S.koy("satislar", "S15", { ...r, tahsilatlar: [], bhAktarildi: false }); await B.isle("satislar", "S15");
  ok("Ek-4 guid'siz eşleşmede iptal isteği gitmiyor, uyarı veriliyor", !S.durum.deneme.some((x) => /CancelCollection/.test(x.path)) && /elle/.test(S.al("satislar", "S15").bhUyari || ""));

  // Ek: 'Yeniden gönder' belirsiz tahsilat niyetini silmez (otomatik tekrar yok)
  await kur(); S.koy("satislar", "S16", satis("S16")); S.durum.olusup500 = /AddCollection/;
  await B.isle("satislar", "S16");
  S.koy("satislar", "S16", { ...S.al("satislar", "S16"), bhYenidenGonder: true, bhAktarildi: false });
  await B.isle("satislar", "S16");
  r = S.al("satislar", "S16");
  ok("Ek-5 'Yeniden gönder' belirsiz tahsilatı tekrar göndermiyor", deneme().length === 1 && r.bhBelirsiz.length === 1 && r.bhYarim.some((x) => x.startsWith("tahsilat:")));

  // Ek: eski sürümden kalan (kaydı olmayan) yarım tahsilat niyeti mutabakata alınır, otomatik gönderilmez
  await kur(); S.koy("satislar", "S17", satis("S17")); await B.isle("satislar", "S17");
  r = S.al("satislar", "S17"); S.durum.deneme = [];
  S.koy("satislar", "S17", { ...r, tahsilatlar: [...r.tahsilatlar, { t: 40, tutar: 10, yontem: "Nakit" }], bhYarim: ["tahsilat:40|10|Nakit"], bhAktarildi: false });
  await B.isle("satislar", "S17");
  r = S.al("satislar", "S17");
  ok("Ek-6 eski yarım niyet belirsiz işleme dönüştü, gönderilmedi", deneme().length === 0 && r.bhBelirsiz.length === 1 && r.bhBelirsiz[0].anahtar === "40|10|Nakit");

  // Ek: günlük ekstre bütçesi dolmuşsa okunmaz, kontrol sayılmaz
  await kur(); S.koy("satislar", "S18", satis("S18")); S.durum.kesinti = /AddCollection/;
  await B.isle("satislar", "S18");
  S.koy("ayarlar", "bhhareket", { sayac: { gun: new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10), n: 180 } });
  ilerle("satislar", "S18"); await B.isle("satislar", "S18");
  ok("Ek-7 ekstre bütçesi dolu → okuma yok, kontrol sayılmadı, gönderim yok", S.durum.get.length === 0 && S.al("satislar", "S18").bhBelirsiz[0].kontrol === 0 && deneme().length === 1);

  // Ek: müşteri tahsilatı (müşteri kartından) — 500 sonrası tek deneme, belirsiz, mutabakat
  await kur(); S.koy("musteriler", "M2", { ad: "Veli", bhKod: "MK1", bhId: "MID1", bhAktarildi: true, bhBekleyen: true, odemeler: [{ t: 50, tutar: 300, yontem: "Nakit" }] });
  S.durum.olusup500 = /AddCollection/;
  await B.isle("musteriler", "M2"); await B.isle("musteriler", "M2");
  r = S.al("musteriler", "M2");
  ok("Ek-8 müşteri tahsilatı: 500 sonrası tek deneme, tek kimlik, belirsiz, sırada", deneme().length === 1 && deneme()[0].body.customer.customerId === "MK1" && r.bhBelirsiz[0].durum === "kontrol" && r.bhBekleyen === true);
  ilerle("musteriler", "M2"); await B.isle("musteriler", "M2"); r = S.al("musteriler", "M2");
  ok("Ek-8 müşteri tahsilatı mutabakatla eşleşti, tekrar yok", deneme().length === 1 && r.bhGonderilenOdemeler.length === 1 && r.odemeler[0].bhAktarildi === true && r.bhBekleyen === false);

  // Ek: alış ödemesi (tedarikçiye) — yanıt kaybı → belirsiz → tedarikçi ekstresiyle mutabakat
  await kur(); S.koy("tedarikciler", "T1", { ad: "Parçacı", bhId: "T1" });
  S.koy("alislar", "A1", { no: "ALS-1", tedarikciId: "T1", tarih: 1, depo: "Sultanbeyli", kalemler: [{ stokId: "P1", ad: "Yağ filtresi", adet: 1, fiyat: 50, kdv: 20 }], odemeler: [{ t: 60, tutar: 60, yontem: "Nakit" }], iptal: false, bhAktarildi: false, guncelleme: 1 });
  S.durum.kesinti = /AddSupplierPayment/;
  await B.isle("alislar", "A1"); await B.isle("alislar", "A1");
  r = S.al("alislar", "A1");
  ok("Ek-9 alış ödemesi yanıt kaybı: tek deneme, belirsiz", deneme(/AddSupplierPayment/).length === 1 && r.bhBelirsiz[0].tur === "odeme");
  ilerle("alislar", "A1"); await B.isle("alislar", "A1"); r = S.al("alislar", "A1");
  ok("Ek-9 alış ödemesi mutabakatla eşleşti, tekrar yok", deneme(/AddSupplierPayment/).length === 1 && r.bhGonderilenOdeme.length === 1 && r.bhAktarildi === true && S.durum.get[0] === "/b2b/abstract/T1");

  // Ek: tedarikçi ödemesi (tedarikçi kartından) — oluşup 500 → tek deneme
  await kur(); S.koy("tedarikciler", "T2", { ad: "Yağcı", bhId: "T2", bhBekleyen: true, odemeler: [{ t: 70, tutar: 90, yontem: "Nakit" }] });
  S.durum.olusup500 = /AddSupplierPayment/;
  await B.isle("tedarikciler", "T2"); await B.isle("tedarikciler", "T2");
  ok("Ek-10 tedarikçi ödemesi 500 sonrası tek deneme, belirsiz", deneme(/AddSupplierPayment/).length === 1 && S.al("tedarikciler", "T2").bhBelirsiz.length === 1);

  console.log(sonuc.join("\n"));
  console.log(hata ? `errors ['${hata} kontrol başarısız']` : "errors []");
  process.exit(hata ? 1 : 0);
})().catch((e) => { console.log("FAIL", e.stack); process.exit(1); });
