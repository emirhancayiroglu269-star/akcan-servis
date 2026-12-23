// Şase (VIN) gelişmiş doğrulama: aynı kurallar üç yerde (edge function randevu/vin.ts, randevu.html, index.html).
// 1) İstenen senaryolar üç kopyada da aynı sonucu verir.  2) Edge function hatalı VIN'i API'den doğrudan gelse de reddeder,
// geçerliyi normalize ederek kaydeder.  3) Online randevu formu anlık bilgi verir ve hatalı VIN'le göndermez.
// 4) Yönetim panelinde çözümlenemeyen / kontrol hanesi tutmayan şase uyarı olarak görünür, randevu reddedilmez.
const path = require("path"), os = require("os"), fs = require("fs");
const esbuild = require("esbuild");
const { JSDOM } = require("jsdom");
const kok = path.join(__dirname, "..");
const sonuc = []; let hata = 0;
const ok = (ad, kosul, det) => { sonuc.push((kosul ? "OK   " : "HATA ") + ad + (det !== undefined ? " :: " + det : "")); if (!kosul) hata++; };
const bekle = (ms) => new Promise((r) => setTimeout(r, ms));

const GECERLI = "WVWZZZ1KZAW123456";
const SENARYO = [
  ["16 karakter", "WVWZZZ1KZAW12345", false, "eksik"],
  ["17 geçerli karakter", GECERLI, true, "tamam"],
  ["18 karakter", "WVWZZZ1KZAW1234567", false, "fazla"],
  ["I içeren", "WVWZZZ1KZAW12345I", false, "ioq"],
  ["O içeren", "WVWZZZ1KZAW12345O", false, "ioq"],
  ["Q içeren", "WVWZZZ1KZAW12345Q", false, "ioq"],
  ["boşluklu", "  WVW ZZZ 1KZ\tAW1 23456 ", true, "tamam"],
  ["küçük harfli", "wvwzzz1kzaw123456", true, "tamam"],
  ["özel karakter (-)", "WVWZZZ-1KZAW12345", false, "ozel"],
  ["özel karakter (.)", "WVWZZZ1KZAW1234.6", false, "ozel"],
  ["sembol (*)", "WVWZZZ1KZAW1234*6", false, "ozel"],
  ["Türkçe karakter (Ş)", "WVWZZZ1KZAW1234Ş6", false, "turkce"],
  ["Türkçe karakter (ı)", "WVWZZZ1KZAW1234ı6", false, "turkce"],
  ["Türkçe karakter (ü küçük)", "wvwzzz1kzaw1234ü6", false, "turkce"],
  ["emoji", "WVWZZZ1KZAW1234😀6", false, "ozel"],
  ["boş", "   ", false, "bos"],
  ["metin değil nesne", { a: 1 }, false, "tur"],
  ["metin değil sayı", 12345678901234567, false, "tur"],
];

(async () => {
  // ---- 1) Üç kopya ----
  const vinCikti = path.join(os.tmpdir(), "vin-" + process.pid + ".mjs");
  await esbuild.build({ entryPoints: [path.join(kok, "supabase/functions/randevu/vin.ts")], bundle: true, format: "esm", platform: "node", outfile: vinCikti, logLevel: "silent" });
  const V = await import(require("url").pathToFileURL(vinCikti).href);

  const rHtml = fs.readFileSync(path.join(kok, "randevu.html"), "utf8");
  const posted = []; let postYanit = null;
  const gunler = [{ gun: "2026-12-26", kapali: false, slotlar: [{ saat: "09:00", bos: true }] }];
  const rDom = new JSDOM(rHtml, { runScripts: "dangerously", url: "https://x.test/randevu.html", pretendToBeVisual: true, beforeParse(w) {
    w.fetch = async (u, o) => {
      if (o && o.method === "POST") { posted.push(JSON.parse(o.body)); const y = postYanit || { ok: true }; return { ok: !y.hata, json: async () => y }; }
      return { ok: true, json: async () => ({ firma: { ad: "AKCAN" }, depolar: ["Sultanbeyli"], depo: "Sultanbeyli", hizmetler: ["Fren"], slotDk: 60, gunler }) };
    };
  } });
  const iDom = new JSDOM(fs.readFileSync(path.join(kok, "index.html"), "utf8"), { runScripts: "dangerously", url: "https://x.test/#randevu", pretendToBeVisual: true });
  const hatalar = []; rDom.window.addEventListener("error", (e) => hatalar.push(e.message)); iDom.window.addEventListener("error", (e) => hatalar.push(e.message));
  iDom.window.scrollTo = () => {};
  await bekle(300);
  const kopyalar = { "edge (vin.ts)": V.vinDogrula, "randevu.html": rDom.window.__vinDogrula, "index.html": iDom.window.__test.vinDogrula };
  for (const [ad, f] of Object.entries(kopyalar)) ok("kopya yüklendi: " + ad, typeof f === "function");
  for (const [ad, girdi, gecerli, kod] of SENARYO) {
    const r = V.vinDogrula(girdi);
    ok(`${ad}: ${gecerli ? "kabul" : "ret"} (${kod})`, r.gecerli === gecerli && r.kod === kod, JSON.stringify({ gecerli: r.gecerli, kod: r.kod, mesaj: r.mesaj }));
    // Tarayıcı kopyaları Node nesnesiyle değil kendi ortamının değeriyle denenir (nesne senaryosu dahil)
    for (const [kad, f] of Object.entries(kopyalar)) {
      if (kad.startsWith("edge")) continue;
      const k = f(girdi);
      ok(`  ${ad}: ${kad} edge ile aynı`, JSON.stringify(k) === JSON.stringify(r), JSON.stringify(k));
    }
  }
  ok("boşluklar atılıp büyük harfe çevriliyor", V.vinDogrula("  wvw zzz 1kz aw1 23456 ").deger === GECERLI);
  ok("16: eksik karakter sayısı bildiriliyor", /1 karakter eksik \(16\/17\)/.test(V.vinDogrula("WVWZZZ1KZAW12345").mesaj));
  ok("18: fazla karakter bildiriliyor", /1 karakter fazla \(18\/17\)/.test(V.vinDogrula("WVWZZZ1KZAW1234567").mesaj));
  ok("hangi karakterin kabul edilmediği yazıyor (O)", /O harfi/.test(V.vinDogrula("WVWZZZ1KZAW12345O").mesaj) && /O yerine 0/.test(V.vinDogrula("WVWZZZ1KZAW12345O").mesaj));
  ok("hangi karakterin kabul edilmediği yazıyor (-)", /“-”/.test(V.vinDogrula("WVWZZZ-1KZAW12345").mesaj));
  ok("hangi karakterin kabul edilmediği yazıyor (Ş)", /Türkçe karakter kullanılamaz: Ş/.test(V.vinDogrula("WVWZZZ1KZAW1234Ş6").mesaj));
  ok("birden fazla sorun birlikte bildiriliyor", /O harfi.*karakter eksik/.test(V.vinDogrula("wvwzzz1kzaw1234o").mesaj), V.vinDogrula("wvwzzz1kzaw1234o").mesaj);

  // ---- 2) Edge function (API'den doğrudan istek) ----
  const kayit = []; const sahteYol = path.join(os.tmpdir(), "rv-sahte-" + process.pid + ".mjs");
  globalThis.__rvKayit = kayit;
  // Sahte veritabanı: eq("col", ...) ile koleksiyonu yakalar; yazılanları kayit dizisine ekler
  fs.writeFileSync(sahteYol, `
    const kayit = globalThis.__rvKayit;
    function zincir() { const z = { _col: "", _head: false,
      select(_s, o) { z._head = !!(o && o.head); return z; }, eq(k, v) { if (k === "col") z._col = v; return z; }, gte() { return z; }, lt() { return z; },
      maybeSingle: async () => ({ data: z._col === "ayarlar" ? { data: { onlineRandevu: "acik", randevuKapaliGunler: "", randevuIleriGun: 10 } } : null }),
      then(res, rej) { return Promise.resolve(z._head ? { count: 0, error: null } : { data: [], error: null }).then(res, rej); } }; return z; }
    export const sb = { from: () => ({ select: (s, o) => zincir().select(s, o), insert: async (r) => { kayit.push(r); return { error: null }; } }) };
  `);
  const fnCikti = path.join(os.tmpdir(), "randevu-fn-" + process.pid + ".mjs");
  await esbuild.build({ entryPoints: [path.join(kok, "supabase/functions/randevu/index.ts")], bundle: true, format: "esm", platform: "node", outfile: fnCikti, logLevel: "silent",
    plugins: [{ name: "sahte", setup(b) { b.onResolve({ filter: /_shared\/bh\.ts$/ }, () => ({ path: sahteYol, external: true })); } }] });
  let sunucu = null; globalThis.Deno = { serve: (f) => { sunucu = f; }, env: { get: () => "" } };
  await import(require("url").pathToFileURL(fnCikti).href);
  const yarin = new Date(Date.now() + 3 * 3600000 + 2 * 86400000).toISOString().slice(0, 10);
  const govde = (sasi) => ({ depo: "Sultanbeyli", gun: yarin, saat: "10:00", is: "Fren", ad: "Ali Veli", tel: "05321112233", detay: "Frenlerde ses var, kontrol", sasi });
  const gonder = async (b) => { const r = await sunucu(new Request("http://x/randevu", { method: "POST", headers: { "Content-Type": "application/json" }, body: typeof b === "string" ? b : JSON.stringify(b) })); return { status: r.status, j: await r.json() }; };
  const retler = [["16 karakter", "WVWZZZ1KZAW12345"], ["18 karakter", "WVWZZZ1KZAW1234567"], ["I", "WVWZZZ1KZAW12345I"], ["O", "WVWZZZ1KZAW12345O"], ["Q", "WVWZZZ1KZAW12345Q"],
    ["özel karakter", "WVWZZZ-1KZAW12345"], ["Türkçe", "WVWZZZ1KZAW1234Ş6"], ["boş", ""], ["eksik alan", undefined], ["sayı", 12345678901234567], ["nesne", { v: GECERLI }], ["dizi", [GECERLI]]];
  for (const [ad, sasi] of retler) {
    const n = kayit.length; const { status, j } = await gonder(govde(sasi));
    ok(`API: ${ad} reddediliyor`, status === 400 && /Şase numarası geçersiz/.test(j.hata || "") && j.alan === "sasi" && kayit.length === n, status + " " + JSON.stringify(j));
  }
  { const { status, j } = await gonder("null"); ok("API: gövde null ise 400 (500 değil)", status === 400, status + " " + JSON.stringify(j)); }
  { const { status, j } = await gonder(govde("  wvw zzz 1kz aw1 23456 "));
    const son = kayit[kayit.length - 1];
    ok("API: boşluklu küçük harfli geçerli VIN kabul ediliyor", status === 200 && j.ok === true, status + " " + JSON.stringify(j));
    ok("API: veritabanına normalize edilmiş değer yazılıyor", son && son.col === "randevular" && son.data.sasi === GECERLI && son.data.durum === "Talep", son && son.data.sasi); }
  { const { status } = await gonder(govde("XYZ12345678901234")); ok("API: format doğru ama üretici tanınmayan VIN reddedilmiyor", status === 200, status); }
  { const { status } = await gonder(govde("1HGCM82633A004353")); ok("API: kontrol hanesi tutmayan VIN reddedilmiyor (uyarı panelde)", status === 200, status); }

  // ---- 3) Online randevu formu ----
  const d = rDom.window.document, w = rDom.window;
  d.querySelector('[data-saat="09:00"]').click(); await bekle(20);
  const sa = () => d.getElementById("f-sasi"), durum = () => d.getElementById("f-sasi-durum");
  const yaz = (v) => { sa().value = v; sa().dispatchEvent(new w.Event("input", { bubbles: true })); };
  ok("form: alanın altında bilgi satırı var", !!durum() && /17 karakter/.test(durum().textContent));
  yaz("wvwzzz1kzaw12345"); ok("form: küçük harf yazınca büyük harfe dönüyor", sa().value === "WVWZZZ1KZAW12345", sa().value);
  ok("form: 16 karakterde eksik sayısı kırmızı gösteriliyor", !!durum().querySelector(".vin-hata") && /1 karakter eksik/.test(durum().textContent), durum().textContent);
  yaz("WVWZZZ1KZAW1234567"); ok("form: 18 karakterde fazla uyarısı", /1 karakter fazla/.test(durum().textContent), durum().textContent);
  yaz("WVWZZZ1KZAW12345O"); ok("form: geçersiz karakter adıyla bildiriliyor", /O harfi/.test(durum().textContent) && sa().getAttribute("aria-invalid") === "true", durum().textContent);
  yaz("WVW ZZZ 1KZ AW1 23456"); ok("form: geçerli VIN yeşil", !!durum().querySelector(".vin-ok") && /geçerli/.test(durum().textContent), durum().textContent);
  d.getElementById("f-ad").value = "Ali Veli"; d.getElementById("f-tel").value = "05321112233"; d.getElementById("f-detay").value = "Frenlerde ses var, kontrol";
  yaz("WVWZZZ1KZAW12345Q"); d.getElementById("gonder").click(); await bekle(30);
  ok("form: hatalı VIN ile gönderilmiyor", posted.length === 0 && /Şase numarası/.test((d.querySelector(".hata") || {}).textContent || ""), (d.querySelector(".hata") || {}).textContent);
  ok("form: hata sonrası yazılan değer korunuyor", sa().value === "WVWZZZ1KZAW12345Q", sa().value);
  postYanit = { hata: "Şase numarası geçersiz: deneme", alan: "sasi" };
  yaz("wvw zzz 1kz aw1 23456"); d.getElementById("gonder").click(); await bekle(30);
  ok("form: geçerli VIN normalize edilerek gönderiliyor", posted.length === 1 && posted[0].sasi === GECERLI, JSON.stringify(posted[0] && posted[0].sasi));
  ok("form: sunucu reddi ekranda gösteriliyor ve şase alanına odaklanıyor", /deneme/.test((d.querySelector(".hata") || {}).textContent || "") && d.activeElement === sa());
  postYanit = null; d.getElementById("gonder").click(); await bekle(30);
  ok("form: sunucu kabul edince talep alındı", d.body.textContent.includes("Talebiniz alındı"));

  // ---- 4) Yönetim paneli ----
  const T = iDom.window.__test, S = T.S, id = iDom.window.document;
  ok("kontrol hanesi: K. Amerika geçerli", T.vinKontrolHanesi("1HGCM82633A004352") === "gecerli");
  ok("kontrol hanesi: K. Amerika hatalı", T.vinKontrolHanesi("1HGCM82633A004353") === "hatali");
  ok("kontrol hanesi: Avrupa şasesine uygulanmıyor", T.vinKontrolHanesi(GECERLI) === "uygulanmaz" && T.vinKontrolHanesi("WF0XXTTGMNL881212") === "uygulanmaz");
  ok("uyarı: tanınan Avrupa şasesinde uyarı yok", T.vinRandevuUyari(GECERLI) === "");
  ok("uyarı: üretici tanınmayan şase", /çözümlenemedi/.test(T.vinRandevuUyari("XYZ12345678901234")));
  ok("uyarı: kontrol hanesi tutmayan şase", /Kontrol hanesi/.test(T.vinRandevuUyari("1HGCM82633A004353")));
  ok("uyarı: eski kayıttaki hatalı format", /formatı hatalı/.test(T.vinRandevuUyari("ABC")));
  const D = 86400000, g = new Date(); g.setHours(0, 0, 0, 0); const b = g.getTime();
  S.randevular = {
    v1: { id: "v1", tarih: b + D + 10 * 3600000, sure: 60, musteriAd: "Ali", tel: "05321112233", depo: "Sultanbeyli", is: "Bakım", durum: "Talep", kaynak: "online", sasi: "XYZ12345678901234" },
    v2: { id: "v2", tarih: b + D + 11 * 3600000, sure: 60, musteriAd: "Veli", tel: "05331112233", depo: "Sultanbeyli", is: "Fren", durum: "Talep", kaynak: "online", sasi: GECERLI },
    v3: { id: "v3", tarih: b + D + 12 * 3600000, sure: 60, musteriAd: "Eski", depo: "Sultanbeyli", is: "Fren", durum: "Talep", kaynak: "online", sasi: "WF0-ESKI KAYIT" },
  };
  const once = JSON.stringify(S.randevular);
  T.setRol("yonetici"); await bekle(150);
  const satir = (i) => id.querySelector(`.row[data-id="${i}"]`);
  ok("panel: çözümlenemeyen şasede uyarı, Onayla düğmesi duruyor", satir("v1") && /çözümlenemedi/.test(satir("v1").textContent) && !!satir("v1").querySelector('[data-act="randevuOnayla"]'), satir("v1") && satir("v1").textContent.slice(0, 200));
  ok("panel: tanınan şasede uyarı yok", satir("v2") && !satir("v2").querySelector(".vin-uyari"));
  ok("panel: eski hatalı kayıtta uyarı", satir("v3") && /formatı hatalı/.test(satir("v3").textContent));
  ok("panel: liste mevcut randevu kayıtlarını değiştirmedi", JSON.stringify(S.randevular) === once);

  // Panel randevu formu: hatalı yeni şase kaydedilmez, eski kaydın değişmemiş değeri kaydı engellemez
  satir("v3").click(); await bekle(80);
  const rs = id.getElementById("r-sasi");
  ok("panel formu: şase alanı ve sıkı bilgi satırı var", !!rs && /formatı|✗/.test(id.getElementById("r-sasi-bilgi").textContent), rs && id.getElementById("r-sasi-bilgi").textContent);
  rs.value = "wvwzzz1kzaw12345"; rs.dispatchEvent(new iDom.window.Event("input", { bubbles: true })); await bekle(10);
  ok("panel formu: yazarken büyük harf ve eksik sayısı", rs.value === "WVWZZZ1KZAW12345" && /1 karakter eksik/.test(id.getElementById("r-sasi-bilgi").textContent), rs.value + " " + id.getElementById("r-sasi-bilgi").textContent);
  const tEl = () => id.querySelector(".toast, #toast");
  id.querySelector('[data-act="randevuKaydet"]').click(); await bekle(80);
  ok("panel formu: hatalı şaseyle kaydetmiyor", S.randevular.v3.sasi === "WF0-ESKI KAYIT" && !!id.getElementById("r-sasi"), JSON.stringify(S.randevular.v3.sasi) + " · " + ((tEl() || {}).textContent || ""));
  ok("panel formu: hata mesajı gösteriliyor", /Şase numarası/.test(id.body.textContent), (tEl() || {}).textContent);

  rs.value = "wvw zzz1kzaw123456"; rs.dispatchEvent(new iDom.window.Event("input", { bubbles: true }));
  id.querySelector('[data-act="randevuKaydet"]').click(); await bekle(150);
  ok("panel formu: geçerli şase normalize edilerek kaydediliyor", S.randevular.v3.sasi === GECERLI, JSON.stringify(S.randevular.v3.sasi));
  // Eski hatalı değeri olan başka bir kayıt: şaseye dokunmadan kaydetmek engellenmez, değer olduğu gibi kalır
  S.randevular.v4 = { id: "v4", tarih: b + D + 13 * 3600000, sure: 60, musteriAd: "Eski2", depo: "Sultanbeyli", is: "Bakım", durum: "Talep", kaynak: "online", sasi: "ESKI-123" };
  T.setRol("yonetici"); await bekle(150);
  satir("v4").click(); await bekle(80);
  id.getElementById("r-detay").value = "not eklendi"; id.getElementById("r-detay").dispatchEvent(new iDom.window.Event("input", { bubbles: true }));
  id.querySelector('[data-act="randevuKaydet"]').click(); await bekle(150);
  ok("panel formu: eski kayıttaki değişmemiş şase kaydı engellemiyor ve değiştirilmiyor", S.randevular.v4.sasi === "ESKI-123" && S.randevular.v4.detay === "not eklendi", JSON.stringify(S.randevular.v4));
  ok("JS hatası yok", hatalar.length === 0, hatalar.join(" | "));
  console.log(sonuc.join("\n"));
  console.log(hata ? `FAIL ${hata} kontrol başarısız` : `TAMAM ${sonuc.length} kontrol`);
  process.exit(hata ? 1 : 0);
})().catch((e) => { console.log(sonuc.join("\n")); console.log("FAIL", e && e.stack || e); process.exit(1); });
