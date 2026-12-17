// Alış faturasında tedarikçi eşleştirme: tam ad (harf/nokta farkı önemsiz) → ✓, kısmi ad → öneriler, bilinmeyen → uyarı ve kayıt engeli.
// 17.12.2026: Eskiden tedarikçi yalnızca kayıtta eşleştiği için, doğru ad yazılsa da form her yenilendiğinde "listede yok" uyarısı çıkıyordu.
const { JSDOM } = require("jsdom");
const html = require("fs").readFileSync(require("path").join(__dirname, "..", "index.html"), "utf8");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const sonuc = []; let hata = 0; const ok = (a, k, d) => { sonuc.push((k ? "OK   " : "HATA ") + a + (d !== undefined ? " :: " + d : "")); if (!k) hata++; };
  const dom = new JSDOM(html, { runScripts: "dangerously", url: "https://x.test/#alislar", pretendToBeVisual: true });
  const w = dom.window; w.scrollTo = () => {}; const errs = []; w.addEventListener("error", (e) => errs.push(e.message));
  await sleep(150);
  const T = w.__test, S = T.S, d = w.document, A = T.ACT;
  T.setRol("yonetici");
  S.tedarikciler.T1 = { id: "T1", ad: "OTO İSMAİL OTOMOTİV SAN.VE TIC.LTD.ŞTI.", odemeler: [] };
  S.tedarikciler.T2 = { id: "T2", ad: "İSMAİL GEMALMAZ KAPORTA", odemeler: [] };
  S.tedarikciler.T3 = { id: "T3", ad: "DİNAMİK OTOMOTİV", odemeler: [] };
  S.stok.P1 = { id: "P1", kod: "P-1", ad: "Salıncak", tur: "urun", kdv: 20, alis: 100, satis: 200, miktar: {}, hareketler: [] };
  const durum = () => d.querySelector("#al-ted-durum").textContent.replace(/\s+/g, " ").trim();
  const yaz = async (v, ev) => { const el = d.querySelector("#al-ted"); el.value = v; el.dispatchEvent(new w.Event("input", { bubbles: true })); if (ev) el.dispatchEvent(new w.Event("change", { bubbles: true })); await sleep(20); };
  await A.alisYeni(); await sleep(20);
  await yaz("oto ismail otomotiv san ve tic ltd şti", true);
  ok("harf ve nokta farkıyla tam ad eşleşir", /✓/.test(durum()) && T.getF().tedarikciId === "T1" && d.querySelector("#al-ted").value === "OTO İSMAİL OTOMOTİV SAN.VE TIC.LTD.ŞTI.", durum());
  A.kalemEkle({ id: "P1" }); await sleep(20);
  ok("form yenilenince uyarı çıkmaz (eski hata)", /✓/.test(durum()) && !/listesinde yok/.test(durum()), durum());
  await yaz("İSMAİL", false);
  ok("kısmi adda öneriler", d.querySelectorAll('[data-act="alisTedSec"]').length === 2 && !T.getF().tedarikciId, durum());
  d.querySelector('[data-act="alisTedSec"][data-id="T1"]').dispatchEvent(new w.MouseEvent("click", { bubbles: true })); await sleep(30);
  ok("öneriden seçilir", T.getF().tedarikciId === "T1" && /✓/.test(durum()));
  await yaz("OTO İSMAİL OTOMOT", true);
  ok("tek kısmi eşleşme alandan çıkınca tam ada çevrilir", T.getF().tedarikciId === "T1" && d.querySelector("#al-ted").value === "OTO İSMAİL OTOMOTİV SAN.VE TIC.LTD.ŞTI.", d.querySelector("#al-ted").value);
  await yaz("ÖRNEK YOK TEDARİKÇİ", true);
  ok("listede olmayan ad uyarı verir", /listesinde yok/.test(durum()) && !T.getF().tedarikciId);
  const once = Object.keys(S.alislar).length;
  d.querySelector("#al-fiyat-0") && (d.querySelector("#al-fiyat-0").value = "100");
  await A.alisKaydet({}, null); await sleep(50);
  ok("listede olmayan tedarikçiyle kaydedilmez", Object.keys(S.alislar).length === once);
  await yaz("DİNAMİK OTOMOTİV", true);
  await A.alisKaydet({}, null); await sleep(150);
  const a = Object.values(S.alislar)[0];
  ok("doğru tedarikçiyle kaydedilir", a && a.tedarikciId === "T3" && a.tedarikciAd === "DİNAMİK OTOMOTİV", a && a.tedarikciId);
  ok("sayfa hatası yok", errs.length === 0, errs.join(" | "));
  console.log(sonuc.join("\n"));
  if (hata) { console.log(hata + " hata"); process.exit(1); }
  process.exit(0);
})();
