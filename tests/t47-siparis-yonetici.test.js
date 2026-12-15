// Sipariş önerisi (stok tüketim raporu) yalnız yöneticiye açıktır (017: akcan_stok_tuketim yalnız yönetici).
// Yetkisiz ya da hatalı yanıt yeniden çizimde tekrar istek doğurmamalı (15.12.2026 kasiyer 403 döngüsü).
const { JSDOM } = require("jsdom");
const html = require("fs").readFileSync(require("path").join(__dirname, "..", "index.html"), "utf8");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const sonuc = []; let hata = 0; const ok = (a, k, d) => { sonuc.push((k ? "OK   " : "HATA ") + a + (d !== undefined ? " :: " + d : "")); if (!k) hata++; };
  const dom = new JSDOM(html, { runScripts: "dangerously", url: "https://x.test/#stok", pretendToBeVisual: true });
  const w = dom.window; w.scrollTo = () => {}; const errs = []; w.addEventListener("error", (e) => errs.push(e.message));
  await sleep(150);
  const T = w.__test, A = T.ACT, d = w.document;
  let cagri = 0, hataVer = true;
  T.setSb({ rpc: async (ad) => {
    if (ad === "akcan_stok_tuketim") { cagri++; return hataVer ? { data: null, error: { message: "Yetkisiz." } } : { data: [], error: null }; }
    if (ad === "akcan_stok_izleme_baslangic") return { data: null, error: null };
    return { data: null, error: null };
  } });
  const sifirla = () => { T.TUK.veri = null; T.TUK.hata = ""; T.TUK.zaman = 0; T.TUK.yukleniyor = false; };
  // Görünen metin (betik kaynağı hariç)
  const gorunen = () => [...d.body.querySelectorAll("*:not(script):not(style)")].filter((e) => !e.closest("script")).map((e) => [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join("")).join(" ");
  const siparisDugmesi = () => !!d.querySelector('[data-act="stokF"][data-v="Sipariş"]');

  // Kasiyer ve usta: düğme yok, zorla açılsa bile istek gitmez
  for (const rol of ["kasiyer", "usta"]) {
    sifirla(); cagri = 0; T.setRol(rol); w.location.hash = "#stok"; await sleep(60);
    ok(`${rol}: Sipariş önerisi düğmesi görünmüyor`, !siparisDugmesi());
    A.stokF({ v: "Sipariş" }); await sleep(800);
    ok(`${rol}: ekran zorla seçilse bile tüketim isteği gönderilmiyor`, cagri === 0, cagri);
    ok(`${rol}: sipariş önerisi içeriği gösterilmiyor`, !/Tüketim verisi|Sipariş önerisi|gün çıkış/.test(gorunen()));
    A.stokF({ v: "Tümü" }); await sleep(30);
  }

  // Yönetici, yanıt hatalı/yetkisiz: tek istek, döngü yok, hata gösteriliyor
  sifirla(); cagri = 0; hataVer = true; T.setRol("yonetici"); await sleep(30);
  ok("yönetici: Sipariş önerisi düğmesi görünüyor", siparisDugmesi());
  A.stokF({ v: "Sipariş" }); await sleep(1500);
  ok("yönetici + hatalı yanıt: yalnız 1 istek (yeniden çizimde tekrar yok)", cagri === 1, cagri);
  ok("   hata mesajı gösteriliyor", /Tüketim verisi alınamadı/.test(gorunen()));
  A.stokF({ v: "Sipariş" }); await sleep(300);
  ok("   10 dakika içinde ekran yeniden açılınca yeni istek yok", cagri === 1, cagri);

  // Yönetici, başarılı yanıt: tek istek
  sifirla(); cagri = 0; hataVer = false; A.stokF({ v: "Sipariş" }); await sleep(800);
  ok("yönetici + başarılı yanıt: 1 istek, hata yok", cagri === 1 && !T.TUK.hata, cagri);

  // Kullanıcı ekranındaki rol açıklaması gerçek yetkilerle tutarlı olmalı (019: kasa kapanışı yalnız yönetici)
  const kasiyerGorunum = (html.match(/kasiyer:\[([^\]]*)\]/) || [])[1] || "";
  const aciklama = (html.match(/<b>Kasiyer:<\/b>([^<]*)/) || [])[1] || "";
  ok("rol görünümünde kasiyere kasa ekranı yok", !/"kasa"/.test(kasiyerGorunum), kasiyerGorunum);
  ok("kullanıcı ekranı açıklaması kasiyere gün sonu kasa yetkisi yazmıyor", aciklama && !/tahsilat ve gün sonu kasa/.test(aciklama) && /yalnız yönetici/.test(aciklama), aciklama.slice(0, 120));
  ok("sayfa hatası yok", errs.length === 0, errs.join(" | "));
  console.log(sonuc.join("\n"));
  if (hata) { console.log("FAIL " + hata); process.exit(1); }
  console.log("✓ t47 sipariş önerisi yalnız yönetici, istek döngüsü yok");
  process.exit(0);
})();
