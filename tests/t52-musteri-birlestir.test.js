// bh-pull müşteri birleştirme: BizimHesap'ta boş olan telefon/e-posta/adres/vergi, programda girilen değeri silmez;
// ad ve bakiye her zaman BizimHesap'tan gelir. Program BizimHesap carisinin adını düzenletmez.
const path = require("path"), os = require("os"), fs = require("fs");
const esbuild = require("esbuild");
const kok = path.join(__dirname, "..");
const cikti = path.join(os.tmpdir(), "musteri-birlestir-" + process.pid + ".mjs");
(async () => {
  await esbuild.build({ entryPoints: [path.join(kok, "supabase/functions/bh-pull/musteri.ts")], bundle: true, format: "esm", platform: "node", outfile: cikti, logLevel: "silent" });
  const { musteriBirlestir } = await import(require("url").pathToFileURL(cikti).href);
  const trNum = (v) => Number(String(v ?? "0").replace(/\./g, "").replace(",", ".")) || 0;
  const sonuc = []; let hata = 0; const ok = (a, k, d) => { sonuc.push((k ? "OK   " : "HATA ") + a + (d !== undefined ? " :: " + d : "")); if (!k) hata++; };

  const eski = { id: "m1", ad: "BARAN", tel: "0555 111 22 33", eposta: "b@ornek.test", adres: "Pendik", vergi: "123", odemeler: [{ t: 1 }], not: "iyi müşteri", bhId: "B1" };
  let y = musteriBirlestir(eski, { id: "B1", title: "BARAN", phone: "", email: "", address: "", taxoffice: "", taxno: "", balance: "1.250,50", code: "C1" }, trNum);
  ok("BizimHesap'ta boş telefon programdakini silmez", y.tel === "0555 111 22 33", y.tel);
  ok("boş e-posta/adres/vergi programdakini silmez", y.eposta === "b@ornek.test" && y.adres === "Pendik" && y.vergi === "123");
  ok("bakiye BizimHesap'tan gelir", y.devir === 1250.5, y.devir);
  ok("program alanları (ödemeler, not) korunur", y.odemeler.length === 1 && y.not === "iyi müşteri");

  y = musteriBirlestir(eski, { id: "B1", title: "BARAN YILMAZ", phone: "0532 000 00 00", email: "yeni@ornek.test", address: "Kartal", taxoffice: "Pendik", taxno: "999", balance: 0, code: "C1" }, trNum);
  ok("BizimHesap'ta dolu telefon BizimHesap'tan gelir", y.tel === "0532 000 00 00", y.tel);
  ok("ad her zaman BizimHesap'tan gelir", y.ad === "BARAN YILMAZ", y.ad);
  ok("dolu e-posta/adres/vergi BizimHesap'tan gelir", y.eposta === "yeni@ornek.test" && y.adres === "Kartal" && y.vergi === "Pendik 999", y.vergi);

  y = musteriBirlestir({}, { id: "B2", title: "  YENİ CARİ ", phone: null, balance: "" , code: ""}, trNum);
  ok("yeni cari: boş alanlar boş metin, ad kırpılır", y.tel === "" && y.eposta === "" && y.adres === "" && y.vergi === "" && y.ad === "YENİ CARİ" && y.kaynak === "BizimHesap");

  const html = fs.readFileSync(path.join(kok, "index.html"), "utf8");
  ok("programda BizimHesap carisinin adı salt okunur", /m\.bhId\?`<label class="f">Ad soyad \/ firma<input id="m-ad" value="\$\{esc\(m\.ad\|\|""\)\}" readonly/.test(html));
  const pull = fs.readFileSync(path.join(kok, "supabase/functions/bh-pull/index.ts"), "utf8");
  ok("bh-pull birleştirmeyi bu fonksiyonla yapıyor", /const yeni: Rec = musteriBirlestir\(eski, c, trNum\);/.test(pull) && !/tel: c\.phone \|\| ""/.test(pull));
  fs.unlinkSync(cikti);
  console.log(sonuc.join("\n"));
  if (hata) { console.log("FAIL " + hata); process.exit(1); }
  console.log("✓ t52 müşteri bilgisi eşitlemede silinmiyor");
  process.exit(0);
})();
