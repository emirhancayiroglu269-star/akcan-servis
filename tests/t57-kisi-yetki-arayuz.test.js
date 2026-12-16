// Kişi bazlı izin (024) arayüzü: menü ve iptal/sil düğmeleri izinlere uyar; sunucu izin vermezse eski rol davranışı;
// yönetici izin penceresinden ek/çıkar hesaplanıp sunucuya gönderilir.
const { JSDOM } = require("jsdom");
const html = require("fs").readFileSync(require("path").join(__dirname, "..", "index.html"), "utf8");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const sonuc = []; let hata = 0; const ok = (a, k, d) => { sonuc.push((k ? "OK   " : "HATA ") + a + (d !== undefined ? " :: " + d : "")); if (!k) hata++; };
  const dom = new JSDOM(html, { runScripts: "dangerously", url: "https://x.test/#panel", pretendToBeVisual: true });
  const w = dom.window; w.scrollTo = () => {}; const errs = []; w.addEventListener("error", (e) => errs.push(e.message));
  await sleep(150);
  const T = w.__test, d = w.document, nav = () => [...d.querySelectorAll("#nav a")].map((a) => a.getAttribute("href")).join(",");
  const git = async (h) => { w.location.hash = "#panel"; await sleep(20); w.location.hash = h; await sleep(60); };
  // Sunucu izin listesi yok (eski sunucu): usta eski menü
  T.setIzin(null); T.setRol("usta"); await git("#panel");
  ok("izin yokken usta eski menüyü görür", nav() === "#panel,#isemirleri,#randevu,#araclar,#musteriler,#stok", nav());
  // Kişiye özel: stok çıkarıldı, kasa + iptal eklendi
  T.setIzin(["araclar", "isemirleri", "kasa", "iptal", "musteriler", "randevular"]); T.setRol("usta"); await git("#panel");
  ok("ek/çıkar izinleri menüye yansır (Kasa var, Stok yok)", nav().includes("#kasa") && !nav().includes("#stok"), nav());
  ok("iptal izni gövde sınıfına yansır, sil izni yok", d.body.classList.contains("izin-iptal") && !d.body.classList.contains("izin-sil"));
  ok("iptal izniyle iş emri durumunda İptal seçeneği çıkar", T.izinVar("iptal"));
  await git("#stok");
  ok("izni çıkarılan sayfaya doğrudan gidilemez", !/<h1>Stok/.test(d.querySelector("#main").innerHTML));
  T.setIzin(["araclar", "isemirleri", "musteriler", "randevular", "stok"]); T.setRol("usta"); await git("#panel");
  ok("varsayılan izinlerle usta menüsü eskisiyle aynı", nav() === "#panel,#isemirleri,#randevu,#araclar,#musteriler,#stok", nav());
  ok("varsayılanda iptal/sil yok", !d.body.classList.contains("izin-iptal") && !d.body.classList.contains("izin-sil"));
  // Yönetici izin penceresi
  T.setIzin(null); T.setRol("yonetici");
  let gonderilen = null;
  T.setSb({ rpc: async (ad, arg) => {
    if (ad === "akcan_izin_liste") return { data: [{ user_id: "u-hamza", eposta: "hamza@ornek.test", rol: "usta", izin_ekle: [], izin_cikar: [], varsayilan: ["araclar", "isemirleri", "musteriler", "randevular", "stok"] }], error: null };
    if (ad === "akcan_izin_ayarla") { gonderilen = arg; return { data: [], error: null }; }
    return { data: null, error: null }; } });
  await T.ACT.izinAc({ v: "hamza@ornek.test" }); await sleep(20);
  ok("izin penceresi açılır ve varsayılanlar işaretli", (d.querySelector("#modal").textContent || "").includes("İzinler") && d.querySelectorAll('#modal input[data-izin]:checked').length === 5);
  const tik = (k) => { const c = d.querySelector(`#modal input[data-izin="${k}"]`); c.checked = !c.checked; c.dispatchEvent(new w.Event("change", { bubbles: true })); };
  tik("stok"); await sleep(10); tik("kasa"); await sleep(10); tik("iptal"); await sleep(10);
  await T.ACT.izinKaydet(); await sleep(10);
  ok("sunucuya doğru ek/çıkar gönderilir", gonderilen && gonderilen.p_user_id === "u-hamza" && gonderilen.p_ekle.sort().join() === "iptal,kasa" && gonderilen.p_cikar.join() === "stok", JSON.stringify(gonderilen));
  ok("sayfa hatası yok", errs.length === 0, errs.join(" | "));
  console.log(sonuc.join("\n"));
  if (hata) { console.log("FAIL " + hata); process.exit(1); }
  console.log("✓ t57 kişi bazlı izin arayüzü");
  process.exit(0);
})();
