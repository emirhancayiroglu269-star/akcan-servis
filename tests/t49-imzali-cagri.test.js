// B planı: imzalı sistem çağrısı. _imza/imza.ts doğrulaması, PostgreSQL (pgcrypto) ile üretilmiş sabit
// test vektörüyle karşılaştırılır; ham anahtar, yanlış fonksiyon, süre aşımı ve gövde değişikliği reddedilmelidir.
// Ayrıca beş sistem fonksiyonunun artık ham x-akcan-secret başlığını kabul etmediği kaynak koddan doğrulanır.
const path = require("path"), os = require("os"), fs = require("fs");
const esbuild = require("esbuild");
const kok = path.join(__dirname, "..");
const SEC = "test-anahtari-0123456789abcdef0123456789abcdef0123456789abcdef0123";
// psql: encode(hmac(convert_to('v1|bh-push|1797360000|'||encode(digest(convert_to(GOVDE,'UTF8'),'sha256'),'hex'),'UTF8'),
//        convert_to(SEC,'UTF8'),'sha256'),'hex')  — GOVDE = jsonb::text biçimi (pg_net gönderdiği gibi)
const GOVDE = '{"col": "_akcan_test", "id": "_yok"}';
const VEKTOR = "v1.1797360000.96c78b6fdac15de8e470c0eada1eefe2bfef3d786a18a79eeaabac0b31c77a6a";
const T = 1797360000000;

(async () => {
  const cikti = path.join(os.tmpdir(), "imza-" + process.pid + ".mjs");
  await esbuild.build({ entryPoints: [path.join(kok, "supabase/functions/_imza/imza.ts")], bundle: true, format: "esm", platform: "node", outfile: cikti, logLevel: "silent" });
  const I = await import(cikti);
  const hatalar = [];
  const ok = (ad, kosul) => { console.log((kosul ? "OK   " : "HATA ") + ad); if (!kosul) hatalar.push(ad); };

  ok("PostgreSQL imzası JS'te doğrulanıyor", await I.imzaDogrula(SEC, VEKTOR, "bh-push", GOVDE, T));
  ok("başka fonksiyon için reddediliyor", !(await I.imzaDogrula(SEC, VEKTOR, "bh-pull", GOVDE, T)));
  ok("gövde değişince reddediliyor", !(await I.imzaDogrula(SEC, VEKTOR, "bh-push", '{"col": "satislar", "id": "x"}', T)));
  ok("300 sn sonra reddediliyor", !(await I.imzaDogrula(SEC, VEKTOR, "bh-push", GOVDE, T + 301000)));
  ok("300 sn içinde kabul", await I.imzaDogrula(SEC, VEKTOR, "bh-push", GOVDE, T + 299000));
  ok("gelecekten 300 sn sonrası reddediliyor", !(await I.imzaDogrula(SEC, VEKTOR, "bh-push", GOVDE, T - 301000)));
  ok("yanlış anahtarla reddediliyor", !(await I.imzaDogrula(SEC + "x", VEKTOR, "bh-push", GOVDE, T)));
  ok("ham anahtar başlık olarak reddediliyor", !(await I.imzaDogrula(SEC, SEC, "bh-push", GOVDE, T)));
  ok("boş anahtar/başlık reddediliyor", !(await I.imzaDogrula("", VEKTOR, "bh-push", GOVDE, T)) && !(await I.imzaDogrula(SEC, null, "bh-push", GOVDE, T)));
  ok("biçim bozuk reddediliyor", !(await I.imzaDogrula(SEC, VEKTOR.toUpperCase(), "bh-push", GOVDE, T)));
  ok("fonksiyon adı: kısa yol", I.fonksiyonAdi("http://localhost/bh-pull") === "bh-pull");
  ok("fonksiyon adı: tam yol", I.fonksiyonAdi("https://x.supabase.co/functions/v1/yedek?a=1") === "yedek");

  // sistemYetkili: gövde okunmadan kopyadan okunuyor, anahtar tablodan bir kez alınıyor
  let okuma = 0;
  const sb = { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => { okuma++; return { data: { deger: SEC } }; } }) }) }) };
  const ts = Math.floor(Date.now() / 1000);
  const imza = "v1." + ts + "." + (await I.hmacHex(SEC, `v1|bh-push|${ts}|${await I.sha256Hex(GOVDE)}`));
  const istek = new Request("http://localhost/bh-push", { method: "POST", body: GOVDE, headers: { "x-akcan-imza": imza } });
  ok("sistemYetkili geçerli imzayı kabul ediyor", await I.sistemYetkili(istek, sb));
  ok("sistemYetkili sonrası gövde hâlâ okunabiliyor", (await istek.text()) === GOVDE);
  const ham = new Request("http://localhost/bh-push", { method: "POST", body: "{}", headers: { "x-akcan-secret": SEC } });
  ok("sistemYetkili ham x-akcan-secret başlığını reddediyor", !(await I.sistemYetkili(ham, sb)));
  ok("anahtar tablodan yalnız bir kez okunuyor", okuma === 1);

  for (const f of ["bh-pull", "bh-push", "bh-hareket", "bh-rapor", "yedek"]) {
    const kod = fs.readFileSync(path.join(kok, "supabase/functions", f, "index.ts"), "utf8");
    ok(`${f}: sistemYetkili kullanıyor, x-akcan-secret yok`, /sistemYetkili\(req, sb\)/.test(kod) && !/x-akcan-secret/.test(kod));
  }
  const mig = fs.readFileSync(path.join(kok, "supabase/migrations/021_imzali_cagri.sql"), "utf8");
  ok("021: bh_cagir x-akcan-imza gönderiyor, ham anahtar göndermiyor",
    /'x-akcan-imza', imza/.test(mig) && !/'x-akcan-secret'/.test(mig.replace(/--.*$/gm, "")));
  fs.unlinkSync(cikti);
  if (hatalar.length) { console.error("errors", hatalar); process.exit(1); }
})().catch((e) => { console.error(e); process.exit(1); });
