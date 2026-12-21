// Akcan Aktaran eklentisi: adres filtresi, gizli alan temizliği, kayıtlara bölme, tekilleştirme, manifest.
const A = require("../eklenti/akcan-aktaran/ortak.js");
const fs = require("fs"), path = require("path");
const sonuc = []; let hata = 0;
const ok = (a, k, d) => { sonuc.push((k ? "OK   " : "HATA ") + a + (d !== undefined ? " :: " + d : "")); if (!k) hata++; };
const BH = "https://uygulama.bizimhesap.com";

// 1) Adres filtresi
ok("belge listesi okunur", A.jsonOkunur(BH + "/api/AngularControllers/retails/GetAllDocuments"));
ok("firma bilgisi okunmaz", !A.jsonOkunur(BH + "/api/AngularControllers/firms/getcurrentfirm"));
ok("e-ticaret ayarı okunmaz", !A.jsonOkunur(BH + "/api/AngularControllers/ecommercesettings/ismarketplacesetting/35"));
ok("giriş okunmaz", !A.jsonOkunur(BH + "/api/login") && !A.sayfaOkunur(BH + "/bhlogin"));
ok("başka site okunmaz", !A.jsonOkunur("https://example.com/api/retails/x"));
ok("ekran dışı yol okunmaz", !A.jsonOkunur(BH + "/web/ngn/doc/ngnretailsales"));
ok("liste ekranı tablosu okunur", A.sayfaOkunur(BH + "/web/ngn/acc/ngnaccounts"));
ok("güvenlik/ayar ekranı okunmaz", !A.sayfaOkunur(BH + "/web/ngn/sec/screenlock") && !A.sayfaOkunur(BH + "/web/ngn/app/ngnecommercesettings"));
ok("taranan ekranların hepsi okunabilir", A.TUR.every((y) => A.sayfaOkunur(BH + y)));

// 2) Gizli alanlar
const t = A.temizle({ Token: "abc", ad: "X", alt: [{ password: "p", IBAN: "TR00", tutar: 5 }], firmId: "F1", cardNumber: "4111", not: null });
ok("gizli alanlar silinir", t.Token === "[gizli]" && t.alt[0].password === "[gizli]" && t.alt[0].IBAN === "[gizli]" && t.firmId === "[gizli]" && t.cardNumber === "[gizli]", JSON.stringify(t));
ok("diğer alanlar korunur", t.ad === "X" && t.alt[0].tutar === 5 && t.not === null);

// 3) JSON yanıtını kayıtlara bölme
const yanit = { resultCode: 1, data: { total: 2, documents: [
  { guid: "G1", title: "OTO İSMAİL", no: "MSI1", total: 854.54, apiToken: "gizli" },
  { guid: "G2", title: "DİNAMİK", no: "TZY1", total: 10 },
] } };
const s = A.jsonKayitlari({ url: BH + "/api/AngularControllers/retails/GetAllDocuments", yontem: "POST", istek: '{"type":5,"password":"x"}', yanit, sayfa: "/web/ngn/doc/ngnretailpurchases", zaman: 1 });
const belgeler = s.filter((x) => x.kaynak === "retails/getalldocuments");
ok("her belge ayrı kayıt", belgeler.length === 2 && belgeler[0].id === "G1" && belgeler[1].id === "G2", JSON.stringify(belgeler.map((x) => x.id)));
ok("istek gövdesi saklanır, gizlisi temizlenir", belgeler[0].data.istek.type === 5 && belgeler[0].data.istek.password === "[gizli]");
ok("kayıt içindeki gizli alan temizlenir", belgeler[0].data.kayit.apiToken === "[gizli]");
ok("özet satırı (toplamlar) ayrı", s.some((x) => x.kaynak === "retails/getalldocuments#ozet" && x.data.ozet.data.total === 2 && x.data.ozet.data.documents === "[2 kayıt]"));
const s2 = A.jsonKayitlari({ url: BH + "/api/AngularControllers/retails/GetAllDocuments", yontem: "POST", istek: '{"type":5}', yanit, zaman: 999 });
ok("aynı içerik aynı iz (zaman fark etmez)", s2.find((x) => x.id === "G1").iz === belgeler[0].iz);
const y3 = JSON.parse(JSON.stringify(yanit)); y3.data.documents[0].total = 900;
const s3 = A.jsonKayitlari({ url: BH + "/api/AngularControllers/retails/GetAllDocuments", yontem: "POST", istek: '{"type":5}', yanit: y3, zaman: 1 });
ok("içerik değişince iz değişir", s3.find((x) => x.id === "G1").iz !== belgeler[0].iz);
ok("engelli adresten kayıt çıkmaz", A.jsonKayitlari({ url: BH + "/api/AngularControllers/firms/getcurrentfirm", yanit: { data: [{ id: 1 }] } }).length === 0);
const tek = A.jsonKayitlari({ url: BH + "/api/AngularControllers/retails/GetDocument", istek: '{"guid":"G1"}', yanit: { data: { guid: "G1", lines: "x" } } });
ok("tek belge yanıtı kendi kimliğiyle", tek.length >= 1 && tek.some((x) => x.id === "G1"), JSON.stringify(tek.map((x) => [x.kaynak, x.id])));
const buyuk = A.jsonKayitlari({ url: BH + "/api/x/y", yanit: { data: { guid: "B", metin: "a".repeat(A.KAYIT_SINIRI + 10) } } });
ok("çok büyük kayıt kesilir", buyuk[0].data.kesildi === true);

// 4) Ekran tabloları
const tab = A.tabloKayitlari({ url: BH + "/web/ngn/acc/ngnaccounts?x=1", sayfa: "/web/ngn/acc/ngnaccounts", tablolar: [
  { baslik: ["Hesap", "Bakiye"], satirlar: [
    { hucreler: ["Kasa", "1.000,00"], baglantilar: [BH + "/web/ngn/acc/ngnaccount?guid=ab12cd34-ef56-7890-abcd-ef1234567890"] },
    { hucreler: ["Banka", "5,00"], baglantilar: [] },
    { hucreler: ["", ""], baglantilar: [] },
  ] },
] });
ok("tablo satırları kayıt olur (boş satır atlanır)", tab.length === 2 && tab[0].data.kayit.Hesap === "Kasa" && tab[0].data.kayit.Bakiye === "1.000,00");
ok("bağlantıdaki guid kimlik olur", tab[0].id === "AB12CD34EF567890ABCDEF1234567890", tab[0].id);
ok("bağlantısız satır içerik izinden kimlik alır", /^iz:/.test(tab[1].id));
ok("engelli ekranın tablosu okunmaz", A.tabloKayitlari({ url: BH + "/web/ngn/sec/screenlock", tablolar: [{ baslik: ["a"], satirlar: [{ hucreler: ["1"] }] }] }).length === 0);

// 5) Tekilleştirme
const tk = A.tekille([{ kaynak: "a", id: "1", iz: "x" }, { kaynak: "a", id: "1", iz: "y" }, { kaynak: "b", id: "1", iz: "z" }]);
ok("aynı anahtar partide bir kez (sonuncusu)", tk.length === 2 && tk.find((x) => x.kaynak === "a").iz === "y");

// 6) Manifest: yalnız gereken izinler; eklenti dosyaları var
const kok = path.join(__dirname, "..", "eklenti", "akcan-aktaran");
const m = JSON.parse(fs.readFileSync(path.join(kok, "manifest.json"), "utf8"));
ok("manifest v3", m.manifest_version === 3);
ok("izinler dar", JSON.stringify(m.permissions.sort()) === JSON.stringify(["alarms", "storage"]) && m.host_permissions.length === 2, JSON.stringify(m.permissions));
const dosyalar = [m.background.service_worker, m.action.default_popup, ...m.content_scripts[0].js, ...m.web_accessible_resources[0].resources, "acilir.js", "simge.png"];
ok("bütün eklenti dosyaları mevcut", dosyalar.every((f) => fs.existsSync(path.join(kok, f))), dosyalar.filter((f) => !fs.existsSync(path.join(kok, f))).join(","));
const kod = ["arka.js", "icerik.js", "sayfa.js", "acilir.js", "ortak.js"].map((f) => fs.readFileSync(path.join(kok, f), "utf8")).join("\n");
ok("eklentide gizli anahtar yok", !/service_role|eyJhbGciOi|sb_secret_/.test(kod));
ok("BizimHesap'a yazan çağrı yok (sayfa.js yeni istek atmaz)", !/fetch\(\s*["'`]https:\/\/uygulama/.test(kod));
ok("parola depoya yazılmaz", !/koy\(\{[^}]*sifre/.test(kod));

for (const s of sonuc) console.log(s);
if (hata) { console.log("FAIL " + hata); process.exit(1); }
