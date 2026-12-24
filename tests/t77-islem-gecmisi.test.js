// 035 işlem geçmişi (program tarafı): başarısız işlemler hataMesaj üzerinden türüyle bildirilir (aynı olay 60 sn'de bir,
// oturumda en çok 40); program hataları; çakışma uyarısından sonra bilinçli yeniden kayıt "müdahale"; yalnız yönetici
// "İşlem geçmişi" sayfasını ve belge geçmişini görür; süzgeçler sunucuya gider.
const { JSDOM } = require("jsdom");
const html = require("fs").readFileSync(require("path").join(__dirname, "..", "index.html"), "utf8");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const sonuc = []; let hata = 0; const ok = (a, k, d) => { sonuc.push((k ? "OK   " : "HATA ") + a + (d !== undefined && !k ? " :: " + d : "")); if (!k) hata++; };
  const dom = new JSDOM(html, { runScripts: "dangerously", url: "https://x.test/#panel", pretendToBeVisual: true });
  const w = dom.window; w.scrollTo = () => {};
  await sleep(150);
  const T = w.__test, S = T.S, A = T.ACT, d = w.document;
  const bildirim = [], liste = []; let isDavranis = [];
  const KAYITLAR = [
    { id: 3, zaman: new Date().toISOString(), kaynak: "program", tur: "stok", seviye: "uyari", eposta: "kasa@akcan.test", rol: "kasiyer", col: "satislar", belge: "S1", belge_no: "STS-1", islem: "kayit", mesaj: "Yetersiz stok", ayrinti: { kod: "23514" } },
    { id: 2, zaman: new Date().toISOString(), kaynak: "veritabani", tur: "iptal", seviye: "uyari", eposta: "admin@akcan.test", rol: "yonetici", col: "isemirleri", belge: "IE1", belge_no: "SRV-1", islem: "degistirme", mesaj: "İptal edildi: Müşteri vazgeçti", ayrinti: { alanlar: ["durum", "iptalGerekce"] } },
    { id: 1, zaman: new Date().toISOString(), kaynak: "veritabani", tur: "entegrasyon", seviye: "hata", eposta: null, rol: "sunucu", col: "satislar", belge: "S2", belge_no: "STS-2", islem: "degistirme", mesaj: "BizimHesap aktarım hatası: Cari bulunamadı", ayrinti: null },
  ];
  T.setRol("yonetici"); T.setMod("bulut");
  T.setSb({
    rpc: async (ad, arg) => {
      if (ad === "akcan_denetim_ekle") { bildirim.push(arg.p); return { data: null, error: null }; }
      if (ad === "akcan_denetim_liste") { liste.push(arg); return { data: KAYITLAR.filter((x) => (!arg.p_tur || x.tur === arg.p_tur) && (!arg.p_belge || x.belge === arg.p_belge)), error: null }; }
      if (ad === "akcan_is_emri_kaydet") { const b = isDavranis.shift() || "ok"; if (b === "cakisma") return { data: null, error: { message: "AKCAN_CAKISMA: değişti" } };
        return { data: { tekrar: false, is: Object.assign({}, arg.p_is, { _surum: (arg.p_is._surum || 0) + 1 }), stoklar: [], eksi: [] }, error: null }; }
      return { data: null, error: null };
    },
    from: () => ({ upsert: () => { const r = { data: [], error: null }; return { select: async () => r, then: (a, b) => Promise.resolve(r).then(a, b) }; },
      select: () => { const z = { eq: () => z, maybeSingle: async () => ({ data: { data: { id: "IE1", no: "SRV-1", durum: "İşlemde", kalemler: [], _surum: 7 } }, error: null }) }; return z; } }),
    channel: () => ({ on: () => ({ subscribe: () => {} }) }),
  });

  // 1) Başarısız işlem bildirimi
  T.hataMesaj({ message: "AKCAN_STOK_YETERSIZ: Yetersiz stok, satış kaydedilmedi.", code: "23514" }); await sleep(10);
  ok("1. yetersiz stok hatası 'stok' türüyle bildirildi (kod dahil)", bildirim.length === 1 && bildirim[0].tur === "stok" && bildirim[0].seviye === "uyari" && bildirim[0].ayrinti.kod === "23514", JSON.stringify(bildirim));
  ok("   kimlik bilgisi programdan gönderilmiyor", !("kim" in bildirim[0]) && !("eposta" in bildirim[0]) && !("rol" in bildirim[0]));
  T.hataMesaj({ message: "AKCAN_STOK_YETERSIZ: Yetersiz stok, satış kaydedilmedi.", code: "23514" }); await sleep(10);
  ok("   aynı olay 60 sn içinde tekrar bildirilmedi", bildirim.length === 1);
  for (const [m, t] of [["AKCAN_CAKISMA: x", "cakisma"], ["AKCAN_ESKI_SURUM: x", "surum"], ["permission denied for table docs", "yetki"], ["Failed to fetch", "hata"]]) T.hataMesaj({ message: m });
  await sleep(10);
  ok("   türler: çakışma, eski sürüm, yetki, genel hata", bildirim.slice(1).map((x) => x.tur).join(",") === "cakisma,surum,yetki,hata", bildirim.map((x) => x.tur).join(","));
  // 2) Program hatası (yakalanmamış)
  w.dispatchEvent(new w.ErrorEvent("error", { message: "TypeError: x is undefined", filename: "https://x.test/index.html", lineno: 42 })); await sleep(10);
  const ph = bildirim[bildirim.length - 1];
  ok("2. program hatası bildirildi", ph.tur === "hata" && ph.seviye === "hata" && ph.islem === "program_hatasi" && /x is undefined/.test(ph.mesaj), JSON.stringify(ph));
  // 3) Çakışma uyarısından sonra bilinçli yeniden kayıt → müdahale
  S.isemirleri.IE1 = { id: "IE1", no: "SRV-1", durum: "İşlemde", kalemler: [], tahsilatlar: [], dis: {}, _surum: 3 };
  isDavranis = ["cakisma"];
  try { await T.isKaydetVeri(Object.assign({}, S.isemirleri.IE1, { not: "a" }), true); } catch (e) {}
  const once = bildirim.length; isDavranis = ["ok"];
  await T.isKaydetVeri(Object.assign({}, S.isemirleri.IE1, { not: "b" }), true); await sleep(10);
  const md = bildirim.slice(once).find((x) => x.tur === "mudahale");
  ok("3. çakışma uyarısından sonra yeniden kayıt 'müdahale' olarak bildirildi", !!md && md.belge === "IE1" && md.islem === "cakisma_sonrasi_kayit", JSON.stringify(bildirim.slice(once)));
  // 4) Oturum sınırı
  for (let i = 0; i < 60; i++) T.denetimBildir("hata", "hata", { mesaj: "farklı " + i });
  await sleep(10);
  ok("4. oturumda en çok 40 bildirim", bildirim.length === 40, bildirim.length);

  // 5) İşlem geçmişi sayfası (yönetici)
  ok("5. menüde 'İşlem geçmişi' var (yönetici)", [...d.querySelectorAll("#nav a, #nav button")].some((x) => /İşlem geçmişi/.test(x.textContent)) || /İşlem geçmişi/.test(d.getElementById("nav").textContent));
  w.location.hash = "#gecmis"; await sleep(150);
  const metin = d.getElementById("main") ? d.getElementById("main").textContent : d.body.textContent;
  ok("   kayıtlar listelendi; kutucuklar: 1 hata, 1 stok sorunu, 1 iptal", /Yetersiz stok/.test(metin) && /Müşteri vazgeçti/.test(metin) && /Cari bulunamadı/.test(metin) && liste.length >= 1, metin.slice(0, 300));
  const tiles = [...d.querySelectorAll(".tile")].map((t) => t.textContent.replace(/\s+/g, " ").trim());
  ok("   kutucuk sayıları", tiles.some((x) => /^Hata ?1$/.test(x)) && tiles.some((x) => /^Stok sorunu ?1$/.test(x)) && tiles.some((x) => /^İptal \/ silme ?1$/.test(x)), tiles.join(" | "));
  const sec = d.querySelector('[data-gecmis="tur"]'); sec.value = "entegrasyon"; sec.dispatchEvent(new w.Event("change", { bubbles: true })); await sleep(150);
  ok("   tür süzgeci sunucuya gitti", liste[liste.length - 1].p_tur === "entegrasyon" && !/Yetersiz stok/.test(d.body.textContent), JSON.stringify(liste[liste.length - 1]));
  // 6) Belge geçmişi
  A.isAc({ id: "IE1" }); await sleep(60);
  const b = d.querySelector('[data-act="belgeGecmis"]');
  ok("6. iş emri penceresinde 'İşlem geçmişi' düğmesi", !!b);
  b.click(); await sleep(120);
  ok("   belge geçmişi yüklendi (yalnız bu belge)", liste[liste.length - 1].p_belge === "IE1" && /Müşteri vazgeçti/.test(d.getElementById("modal").textContent) && !/Yetersiz stok/.test(d.getElementById("modal").textContent));
  A.kapat(); await sleep(30);
  // 7) Yönetici olmayan
  T.setRol("kasiyer"); w.location.hash = "#gecmis"; await sleep(120);
  ok("7. kasiyer menüde görmüyor", !/İşlem geçmişi/.test(d.getElementById("nav").textContent));
  ok("   kasiyere belge geçmişi düğmesi yok", T.belgeGecmisHTML("isemirleri", "IE1") === "");
  console.log(sonuc.join("\n"));
  if (hata) { console.log("FAIL " + hata); process.exit(1); }
  console.log("✓ t77 işlem geçmişi"); process.exit(0);
})();
