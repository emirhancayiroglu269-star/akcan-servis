// Akcan Aktaran arka plan: tarama adımları (durum depoda), hesap bağlantılarının sıraya eklenmesi, tüm geçmişte
// tedarikçi ekstreleri, belge ayrıntısı seçimi (yalnız değişen belgeler), parola saklanmaması, veritabanına yazım.
const vm = require("vm"), fs = require("fs"), path = require("path");
const K = path.join(__dirname, "..", "eklenti", "akcan-aktaran");
const sonuc = []; let hata = 0;
const ok = (a, k, d) => { sonuc.push((k ? "OK   " : "HATA ") + a + (d !== undefined ? " :: " + d : "")); if (!k) hata++; };
const BH = "https://uygulama.bizimhesap.com";

const depo = {}; const dinle = {}; const cagrilar = []; const sekmeMesaj = []; const sekmeGit = []; const kapanan = [];
const ekle = (ad) => ({ addListener: (f) => { dinle[ad] = f; } });
const chrome = {
  storage: { local: {
    get: async (k) => { const o = {}; (Array.isArray(k) ? k : [k]).forEach((x) => { if (depo[x] !== undefined) o[x] = JSON.parse(JSON.stringify(depo[x])); }); return o; },
    set: async (o) => { Object.assign(depo, JSON.parse(JSON.stringify(o))); },
  } },
  runtime: { onMessage: ekle("mesaj") },
  tabs: { onUpdated: ekle("guncel"), onRemoved: ekle("kapandi"),
    create: async (o) => { sekmeGit.push(o.url); return { id: 7 }; },
    update: async (id, o) => { sekmeGit.push(o.url); return {}; },
    remove: async (id) => { kapanan.push(id); },
    sendMessage: async (id, m) => { sekmeMesaj.push(m); } },
  alarms: { create() {}, onAlarm: ekle("alarm") },
};
const fetch = async (url, o) => {
  cagrilar.push({ url, o });
  if (url.includes("grant_type=password")) return { ok: true, json: async () => ({ access_token: "AT", refresh_token: "RT", expires_in: 3600 }) };
  if (url.includes("rpc/akcan_rol")) return { ok: true, json: async () => "yonetici" };
  if (url.includes("/rest/v1/docs?col=eq.tedarikciler")) return { ok: true, json: async () => [{ id: "8A85AD46A53A45B5BB43B5EF9ECC774C" }, { id: "kotu" }] };
  return { ok: true, text: async () => "", json: async () => ({}) };
};
const ctx = { chrome, fetch, console, setTimeout, clearTimeout, Date, JSON, Math, Map, Set, Object, Array, String, Number, URL, Promise };
ctx.globalThis = ctx;
ctx.importScripts = (f) => vm.runInContext(fs.readFileSync(path.join(K, f), "utf8"), ctx);
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(K, "arka.js"), "utf8"), ctx);
const A = ctx.AKTARAN;
const gonder = (m, tab) => new Promise((r) => dinle.mesaj(m, { tab }, r));
const bekle = (ms) => new Promise((r) => setTimeout(r, ms));
const bitti = async (sonuc, id = 7) => { await gonder({ tip: "adimBitti", sonuc }, { id }); await bekle(15); };
const yuklendi = async () => { await dinle.guncel(7, { status: "complete" }); await bekle(15); };

(async () => {
  ok("giriş", (await gonder({ tip: "giris", eposta: "y@a.co", sifre: "GizliParola123" })).ok === true);
  ok("parola depoda yok", !JSON.stringify(depo).includes("GizliParola123"));

  // Kısa tarama
  ok("tarama başlar", (await gonder({ tip: "tara" })).ok === true);
  ok("ilk ekran satışlar", sekmeGit[0] === BH + "/web/ngn/doc/ngnretailsales");
  ok("ikinci tarama reddedilir", !!(await gonder({ tip: "tara" })).hata);
  await yuklendi(); await bekle(20);
  ok("ekran yüklenince adım gönderilir (belgeler, 3 sayfa, ekranın dönemi)", sekmeMesaj.length === 1 && sekmeMesaj[0].eylem === "belgeler" && sekmeMesaj[0].maxSayfa === 3 && sekmeMesaj[0].tumu === false);
  await yuklendi(); await bekle(20);
  ok("aynı adım iki kez gönderilmez", sekmeMesaj.length === 1);

  // Belge ayrıntısı seçimi
  const r1 = await gonder({ tip: "belgeListesi", liste: [{ guid: "G1", iz: "a" }, { guid: "G2", iz: "b" }], sinir: 10 });
  ok("ilk kez görülen belgelerin ayrıntısı istenir", JSON.stringify(r1.guidler) === '["G1","G2"]');
  await gonder({ tip: "json", url: BH + "/api/AngularControllers/retails/getdocumentdetails/aaaabbbbccccddddeeeeffff00001111", yanit: { items: [] } });
  const r2 = await gonder({ tip: "belgeListesi", liste: [{ guid: "AAAABBBBCCCCDDDDEEEEFFFF00001111", iz: "x" }], sinir: 10 });
  ok("elle açılmış belge bir kez daha okunur (iz farklı)", r2.guidler.length === 1);
  await gonder({ tip: "json", url: BH + "/api/AngularControllers/retails/getdocumentdetails/aaaabbbbccccddddeeeeffff00001111", yanit: { items: [] } });
  const r3 = await gonder({ tip: "belgeListesi", liste: [{ guid: "AAAABBBBCCCCDDDDEEEEFFFF00001111", iz: "x" }], sinir: 10 });
  ok("değişmeyen belge yeniden okunmaz", r3.guidler.length === 0);

  // Adım bitti → sıradaki ekran
  await bitti({ belge: 300, detay: 2 }, 7);
  ok("sıradaki ekrana geçer", sekmeGit[1] === BH + "/web/ngn/doc/ngnretailpurchases");
  await bitti({}, 99);
  ok("başka sekmeden gelen bitti yok sayılır", sekmeGit.length === 2);
  // hesaplar adımına kadar ilerle
  while (depo.tarama && depo.tarama.adimlar[depo.tarama.sira].eylem !== "hesaplar") { await yuklendi(); await bitti({}, 7); }
  const once = depo.tarama.adimlar.length;
  await bitti({ baglantilar: [BH + "/web/ngn/acc/ngnaccount?rc=1&guid=2B19E90CA2BB4AE09DFE2077A4CF845F", BH + "/web/ngn/acc/ngnaccount?rc=1&guid=2B19E90CA2BB4AE09DFE2077A4CF845F", "https://example.com/x", BH + "/web/ngn/sec/screenlock"] }, 7);
  ok("hesap hareket ekranı bir kez sıraya eklenir, yabancı/engelli adres eklenmez", depo.tarama.adimlar.length === once + 1 && sekmeGit[sekmeGit.length - 1] === BH + "/web/ngn/acc/ngnaccount?rc=1&guid=2B19E90CA2BB4AE09DFE2077A4CF845F", depo.tarama.adimlar.length - once);
  while (depo.tarama) { await yuklendi(); await bitti({}, 7); }
  ok("tarama biter, sekme kapanır, özet saklanır", kapanan.includes(7) && depo.tara.not === "tamamlandı" && depo.tara.ozet.belge === 300 && !depo.tara.sonDerin);
  ok("kısa taramada tedarikçi ekstresi yok", !sekmeGit.some((u) => /ngnaccountabstractdetails/.test(u)));

  // Tüm geçmiş
  sekmeMesaj.length = 0;
  await gonder({ tip: "tara", kip: "derin" });
  ok("tüm geçmişte tedarikçi ekstreleri eklenir (geçersiz kimlik atlanır)", depo.tarama.adimlar.filter((a) => /ngnaccountabstractdetails\?rc=1&identity=8A85AD46A53A45B5BB43B5EF9ECC774C$/.test(a.yol)).length === 1 && depo.tarama.adimlar.filter((a) => /identity=/.test(a.yol)).length === 1);
  await yuklendi(); await bekle(20);
  ok("tüm geçmişte belgeler 200 sayfa, 1500 ayrıntı, en geniş dönem", sekmeMesaj[0].maxSayfa === 200 && sekmeMesaj[0].detaySiniri === 1500 && sekmeMesaj[0].tumu === true);
  while (depo.tarama) { await yuklendi(); await bitti({}, 7); }
  ok("tüm geçmiş tarihi kaydedilir", !!depo.tara.sonDerin);

  // BizimHesap oturumu kapalı
  await gonder({ tip: "tara" });
  await gonder({ tip: "oturumKapali", url: BH + "/bhlogin" }, { id: 7 }); await bekle(20);
  ok("BizimHesap oturumu kapalıysa tarama durur", !depo.tarama && /oturumu kapalı/.test(depo.tara.not));

  // Veritabanına yazım
  await gonder({ tip: "json", url: BH + "/api/AngularControllers/retails/GetAllDocuments", yontem: "POST", istek: "{}", yanit: { data: [["6505F6BA8D7A4D17A8C95355775DFA73", "x"]] } });
  await bekle(3500);
  const yaz = cagrilar.filter((c) => c.url.includes("/rest/v1/bh_veri?on_conflict=kaynak,id"));
  ok("bh_veri'ye upsert ile yazılır, kullanıcı belirteciyle", yaz.length >= 1 && yaz[0].o.headers.Authorization === "Bearer AT" && /merge-duplicates/.test(yaz[0].o.headers.Prefer));
  ok("yazılanlar arasında belge satırı var", yaz.some((c) => JSON.parse(c.o.body).some((r) => r.kaynak === "retails/getalldocuments" && r.id === "6505F6BA8D7A4D17A8C95355775DFA73")));

  for (const s of sonuc) console.log(s);
  if (hata) { console.log("FAIL " + hata); process.exit(1); }
  process.exit(0);
})().catch((e) => { console.log("FAIL " + e.stack); process.exit(1); });
