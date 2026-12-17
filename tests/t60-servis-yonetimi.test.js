// Servis yönetimi: yeni durumlar, onay bekliyor → teklif linki, kalite kontrol sorusu, garanti kaydı ve uyarısı,
// "Benim işlerim", servis paneli göstergeleri, araç kabul formu.
const { JSDOM } = require("jsdom");
const html = require("fs").readFileSync(require("path").join(__dirname, "..", "index.html"), "utf8");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const sonuc = []; let hata = 0; const ok = (a, k, d) => { sonuc.push((k ? "OK   " : "HATA ") + a + (d !== undefined ? " :: " + d : "")); if (!k) hata++; };
  const dom = new JSDOM(html, { runScripts: "dangerously", url: "https://x.test/#panel", pretendToBeVisual: true });
  const w = dom.window; w.scrollTo = () => {}; const errs = []; w.addEventListener("error", (e) => errs.push(e.message));
  let yazilan = ""; w.open = () => ({ document: { open() {}, write(h) { yazilan += h; }, close() {} } });
  await sleep(150);
  const T = w.__test, S = T.S, d = w.document, A = T.ACT;
  const sec = async (id, durum) => { const el = d.querySelector(`select[data-durum-id="${id}"]`); if (!el) throw new Error("select yok " + id); el.value = durum; el.dispatchEvent(new w.Event("change", { bubbles: true })); await sleep(60); };
  const evet = async () => { await sleep(20); const b = d.querySelector('[data-act="onayEvet"]'); if (b) b.dispatchEvent(new w.MouseEvent("click", { bubbles: true })); await sleep(120); };
  const hayir = async () => { await sleep(20); const b = d.querySelector('[data-act="onayHayir"]'); if (b) b.dispatchEvent(new w.MouseEvent("click", { bubbles: true })); await sleep(80); };
  T.setRol("yonetici");
  S.ayarlar.teknisyenler = "ENES,BERAT"; S.ayarlar.garantiParcaAy = "12"; S.ayarlar.garantiIscilikAy = "6";
  const n = Date.now(), kal = [{ tip: "iscilik", ad: "Fren bakımı", adet: 1, fiyat: 1000, kdv: 20 }, { tip: "parca", ad: "Balata", adet: 1, fiyat: 2000, kdv: 20, alis: 1200 }];
  S.isemirleri.A = { id: "A", no: "SRV-A", plaka: "34ABC1", durum: "Beklemede", giris: n - 7200000, teknisyen: "ENES", musteriAd: "Örnek", musteriTel: "", kalemler: kal, tahsilatlar: [] };
  S.isemirleri.B = { id: "B", no: "SRV-B", plaka: "34XYZ2", durum: "İşlemde", giris: n - 3600000, teknisyen: "BERAT", kalemler: [], tahsilatlar: [] };
  w.location.hash = "#isemirleri"; await sleep(80);
  ok("yeni durumlar seçilebilir", [...d.querySelector('select[data-durum-id="A"]').options].map((o) => o.value).join(",").startsWith("Beklemede,Arıza Tespit,Onay Bekliyor,İşlemde"));
  await sec("A", "Arıza Tespit");
  ok("arıza tespit durumuna geçer", S.isemirleri.A.durum === "Arıza Tespit");
  await sec("A", "Onay Bekliyor");
  ok("onay bekliyor: müşteri linki oluşur", S.isemirleri.A.durum === "Onay Bekliyor" && !!S.isemirleri.A.teklifToken);
  // panel
  w.location.hash = "#panel"; await sleep(60);
  ok("panelde onay bekleyen uyarısı", /müşteri onayı bekliyor/.test(d.querySelector(".uyari-bar").textContent));
  await A.panelSek({ v: "operasyon" }); await sleep(30);
  const op = d.querySelector("#main").textContent;
  ok("servis paneli: onay, arıza, işlemde, maliyet ve kâr", /Müşteri onayı bekleyen/.test(op) && /Arıza tespiti bekleyen/.test(op) && /Bu ay parça ve dış servis maliyeti/.test(op) && /Bu ay servis kârı/.test(op));
  ok("usta bazlı iş yükü", /Usta bazlı iş yükü/.test(op) && /ENES/.test(op) && /BERAT/.test(op));
  await A.panelSek({ v: "genel" });
  // kalite kontrol
  w.location.hash = "#isemirleri"; await sleep(60);
  d.querySelector('select[data-durum-id="A"]').value = "Tamamlandı"; d.querySelector('select[data-durum-id="A"]').dispatchEvent(new w.Event("change", { bubbles: true }));
  await sleep(40);
  ok("kalite kontrol eksikken sorulur", /Kalite kontrol|kalite kontrol/.test((d.querySelector("#onay-ov") || {}).textContent || ""));
  await hayir();
  ok("vazgeçilirse durum değişmez", S.isemirleri.A.durum === "Onay Bekliyor");
  // formdan kalite kontrol işaretle
  T.ACT.isAc({ id: "A" }); await sleep(40);
  ok("formda kalite kontrol bölümü", !!d.querySelector("#f-kk"));
  for (const c of d.querySelectorAll("#f-kk input[data-kk]")) { c.checked = true; c.dispatchEvent(new w.Event("change", { bubbles: true })); await sleep(5); }
  ok("kontrol eden kaydedilir", /5\/5/.test(d.querySelector("#f-kk").textContent));
  const dsel = d.querySelector("#f-durum"); dsel.value = "Tamamlandı"; dsel.dispatchEvent(new w.Event("input", { bubbles: true })); dsel.dispatchEvent(new w.Event("change", { bubbles: true })); await sleep(20);
  await A.isKaydet(); await sleep(150);
  const a = S.isemirleri.A;
  ok("kalite kontrol tamamsa soru sorulmadan tamamlanır", a.durum === "Tamamlandı" && a.kk && a.kk.m.length === 5, a.durum);
  ok("garanti tarihleri kaydedilir", a.garanti && a.garanti.parca > n + 360 * 864e5 && a.garanti.iscilik > n + 170 * 864e5 && a.garanti.iscilik < n + 190 * 864e5);
  // garanti uyarısı: aynı araca yeni iş emri
  A.kapat && A.kapat(); await sleep(20);
  S.isemirleri.C = { id: "C", no: "SRV-C", plaka: "34ABC1", durum: "Beklemede", giris: n, kalemler: [], tahsilatlar: [] };
  T.ACT.isAc({ id: "C" }); await sleep(40);
  ok("garantisi süren iş uyarısı", /garantisi süren 1 iş/.test(d.querySelector("#modal").textContent) && /SRV-A/.test(d.querySelector("#modal").textContent));
  // kabul formu
  T.ACT.isAc({ id: "B" }); await sleep(30);
  await A.kabulFormu({}); await sleep(80);
  ok("araç kabul formu yazdırılır ve durum linki oluşur", /ARAÇ KABUL FORMU/.test(yazilan) && /34 XYZ 2|34XYZ2/.test(yazilan) && !!S.isemirleri.B.teklifToken);
  A.kapat && A.kapat(); await sleep(20);
  // benim işlerim (usta)
  S.ayarlar.ustaEslesme = { "enes@ornek.test": "ENES" };
  T.setKullanici({ eposta: "Enes@ornek.test", ad: "", rol: "usta" }); T.setIzin(["araclar", "isemirleri", "musteriler", "randevular", "stok"]); T.setRol("usta");
  w.location.hash = "#panel"; await sleep(30); w.location.hash = "#isemirleri"; await sleep(60);
  const liste = d.querySelector("#main .card .list").textContent;
  ok("usta varsayılan olarak kendi işlerini görür", /SRV-A/.test(liste) && !/SRV-B/.test(liste), liste.slice(0, 160));
  ok("benim işlerim düğmesi", !!d.querySelector('[data-act="benimF"]'));
  await A.benimF(); await sleep(30);
  ok("düğmeyle tüm işler görünür", /SRV-B/.test(d.querySelector("#main .card .list").textContent));
  w.location.hash = "#panel"; await sleep(60);
  ok("usta panelinde benim işlerim kartı", /Benim işlerim/.test(d.querySelector("#main").textContent));
  ok("usta parça maliyeti ve kârı görmez", (await (async () => { await A.panelSek({ v: "operasyon" }); await sleep(30); return !/parça maliyeti|servis kârı/.test(d.querySelector("#main").textContent); })()));
  ok("sayfa hatası yok", errs.length === 0, errs.join(" | "));
  console.log(sonuc.join("\n"));
  if (hata) { console.log(hata + " hata"); process.exit(1); }
  process.exit(0);
})();
