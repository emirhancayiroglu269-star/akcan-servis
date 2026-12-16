// Tedarikçiler sayfası: yalnız yönetici; borç toplamı, borçlu/telefonsuz süzgeci, arama ve kart açma.
const { JSDOM } = require("jsdom");
const html = require("fs").readFileSync(require("path").join(__dirname, "..", "index.html"), "utf8");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const sonuc = []; let hata = 0; const ok = (a, k, d) => { sonuc.push((k ? "OK   " : "HATA ") + a + (d !== undefined ? " :: " + d : "")); if (!k) hata++; };
  const dom = new JSDOM(html, { runScripts: "dangerously", url: "https://x.test/#panel", pretendToBeVisual: true });
  const w = dom.window; w.scrollTo = () => {}; const errs = []; w.addEventListener("error", (e) => errs.push(e.message));
  await sleep(150);
  const T = w.__test, d = w.document, main = () => d.querySelector("#main");
  T.S.tedarikciler.t1 = { id: "t1", ad: "DİNAMİK OTOMOTİV", bakiye: -76435.41, tel: "0216 000 00 00" };
  T.S.tedarikciler.t2 = { id: "t2", ad: "KALE GÜVENLİK", bakiye: -2598.96, tel: "" };
  T.S.tedarikciler.t3 = { id: "t3", ad: "ÖDEAL TEKNOLOJİ", bakiye: 500, tel: "" };
  T.S.tedarikciler.t4 = { id: "t4", ad: "SIFIR BAKİYE", bakiye: 0, tel: "0555" };
  for (const r of ["usta", "kasiyer"]) { T.setRol(r); w.location.hash = "#panel"; await sleep(20); w.location.hash = "#tedarikciler"; await sleep(60);
    ok(r + " Tedarikçiler sayfasını göremez", !d.querySelector('a[href="#tedarikciler"]') && !/Tedarikçiler<\/h1>/.test(main().innerHTML)); }
  T.setRol("yonetici"); w.location.hash = "#panel"; await sleep(20); w.location.hash = "#tedarikciler"; await sleep(80);
  ok("yönetici sayfayı görür", /Tedarikçiler<\/h1>/.test(main().innerHTML) && !!d.querySelector('a[href="#tedarikciler"]'));
  ok("borç toplamı ve borçlu sayısı doğru", /Borcumuz \(2 tedarikçi\)/.test(main().textContent) && main().textContent.includes("79.034,37"), main().querySelector(".tile.hl").textContent);
  const sira = [...main().querySelectorAll(".row .lead")].map((x) => x.textContent);
  ok("en çok borçlu en üstte", sira[0] === "DİNAMİK OTOMOTİV" && sira[1] === "KALE GÜVENLİK", sira.join(","));
  T.ACT.tedF({ v: "borc" }); await sleep(30);
  ok("borçlu süzgeci yalnız borçluları gösterir", main().querySelectorAll(".row").length === 2);
  T.ACT.tedF({ v: "tel" }); await sleep(30);
  ok("telefonu olmayanlar süzgeci", [...main().querySelectorAll(".row .lead")].map((x) => x.textContent).join(",") === "KALE GÜVENLİK,ÖDEAL TEKNOLOJİ");
  T.ACT.tedF({ v: "" }); T.ACT.tedAc({ id: "t1" }); await sleep(30);
  ok("satıra basınca tedarikçi kartı açılır", (d.querySelector("#modal") || {}).textContent.includes("DİNAMİK OTOMOTİV"));
  ok("sayfa hatası yok", errs.length === 0, errs.join(" | "));
  console.log(sonuc.join("\n"));
  if (hata) { console.log("FAIL " + hata); process.exit(1); }
  console.log("✓ t56 tedarikçiler sayfası");
  process.exit(0);
})();
