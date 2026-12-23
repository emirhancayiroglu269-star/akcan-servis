// 033 iş emri iptali (arayüz): "Sil" yok, "İptal et" var; gerekçe penceresi zorunlu (boş/kısa gerekçe kabul edilmez,
// vazgeçince hiçbir şey gönderilmez); iptal sunucu fonksiyonuyla tek işlemde gider; listeden ve formdan "İptal"
// seçildiğinde de gerekçe sorulur; iptal edilen iş emrinde gerekçe görünür; belge silme isteği hiç gönderilmez.
const { JSDOM } = require("jsdom");
const html = require("fs").readFileSync(require("path").join(__dirname, "..", "index.html"), "utf8");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const sonuc = []; let hata = 0; const ok = (a, k, d) => { sonuc.push((k ? "OK   " : "HATA ") + a + (d !== undefined && !k ? " :: " + d : "")); if (!k) hata++; };
  const dom = new JSDOM(html, { runScripts: "dangerously", url: "https://x.test/#isler", pretendToBeVisual: true });
  const w = dom.window; w.scrollTo = () => {}; const errs = []; w.addEventListener("error", (e) => errs.push(e.message));
  await sleep(150);
  const T = w.__test, S = T.S, A = T.ACT, d = w.document;
  T.setRol("yonetici"); T.setMod("bulut");
  const cagri = [], silme = [];
  T.setSb({
    rpc: async (ad, arg) => {
      if (ad !== "akcan_is_emri_kaydet") return { data: null, error: null };
      const p = JSON.parse(JSON.stringify(arg.p_is)); cagri.push(p);
      const iptal = p.durum === "İptal";
      return { data: { tekrar: false, is: Object.assign({}, p, { stokEtkisi: iptal ? {} : p.stokEtkisi, iptalEden: iptal ? "admin@akcan.test" : undefined, iptalTarih: iptal ? 1797000000000 : undefined, _surum: (p._surum || 0) + 1 }), stoklar: [], eksi: [] }, error: null };
    },
    from: () => ({ delete: () => { silme.push(1); const z = { eq: () => z, then: (a) => Promise.resolve({ error: null }).then(a) }; return z; },
      upsert: () => { const r = { data: [], error: null }; return { select: async () => r, then: (a, b) => Promise.resolve(r).then(a, b) }; },
      select: () => { const z = { eq: () => z, maybeSingle: async () => ({ data: null, error: null }) }; return z; } }),
    channel: () => ({ on: () => ({ subscribe: () => {} }) }),
  });
  const yeni = (id, durum) => { S.isemirleri[id] = { id, no: "SRV-" + id, durum, depo: "Sultanbeyli", plaka: "34ABC1", musteriAd: "Ali", kalemler: [{ tip: "parca", stokId: "P1", ad: "Balata", adet: 2, fiyat: 100, kdv: 20 }], tahsilatlar: [], indirim: 0, dis: {}, giris: 1, stokEtkisi: { "P1|Sultanbeyli": 2 }, _surum: 3 }; };
  const ac = async (id) => { A.isAc({ id }); await sleep(60); };
  const gerekce = () => d.getElementById("gerekce-ov");
  const yaz = (v) => { const t = d.getElementById("gerekce-metin"); if (!t) { ok("gerekçe kutusu bulunamadı", false, d.querySelector("#modal").innerHTML.slice(-300)); return; } t.value = v; };
  const tik = (sec) => { const b = d.querySelector(sec); if (b) b.click(); return !!b; };

  // 1) Form: Sil düğmesi yok, İptal et var
  yeni("IE1", "Tamamlandı"); await ac("IE1");
  ok("1. iş emri formunda 'Sil' yok, 'İptal et' var", !d.querySelector('[data-act="isSil"]') && !!d.querySelector('[data-act="isIptal"]'));
  // 2) Vazgeç: hiçbir şey gönderilmez
  tik('[data-act="isIptal"]'); await sleep(30);
  ok("2. 'İptal et' gerekçe penceresi açtı", !!gerekce());
  tik('[data-act="gerekceHayir"]'); await sleep(30);
  ok("   vazgeçince pencere kapandı, sunucuya bir şey gitmedi, iş emri aynı", !gerekce() && cagri.length === 0 && S.isemirleri.IE1.durum === "Tamamlandı");
  // 3) Boş / kısa gerekçe kabul edilmez
tik('[data-act="isIptal"]'); await sleep(30); yaz("  a "); tik('[data-act="gerekceEvet"]'); await sleep(30);
  ok("3. kısa gerekçe kabul edilmedi, pencere açık kaldı, uyarı var", !!gerekce() && /en az 3 karakter/.test(d.getElementById("gerekce-hata").textContent) && cagri.length === 0);
  // 4) Gerekçeyle iptal: tek sunucu çağrısı, belge silinmez
  yaz("Müşteri vazgeçti"); tik('[data-act="gerekceEvet"]'); await sleep(80);
  ok("4. gerekçeyle iptal sunucu fonksiyonuyla gönderildi (durum İptal, gerekçe)", cagri.length === 1 && cagri[0].durum === "İptal" && cagri[0].iptalGerekce === "Müşteri vazgeçti", JSON.stringify(cagri[0] && { d: cagri[0].durum, g: cagri[0].iptalGerekce }));
  ok("   belge silme isteği gönderilmedi; kayıt İptal olarak duruyor", silme.length === 0 && S.isemirleri.IE1 && S.isemirleri.IE1.durum === "İptal");
  await ac("IE1");
  ok("   iptal edilen iş emrinde gerekçe ve iptal eden görünüyor; 'İptal et' düğmesi yok", /Gerekçe: Müşteri vazgeçti/.test(d.body.textContent) && /admin@akcan\.test/.test(d.body.textContent) && !d.querySelector('[data-act="isIptal"]'));
  A.kapat(); await sleep(20);

  // 5) Listeden "İptal" seçilince gerekçe sorulur
  cagri.length = 0; yeni("IE2", "İşlemde");
  const sec = d.createElement("select"); sec.dataset.durumId = "IE2"; sec.innerHTML = "<option>İşlemde</option><option>İptal</option>"; d.body.appendChild(sec);
  sec.value = "İptal"; sec.dispatchEvent(new w.Event("change", { bubbles: true })); await sleep(40);
  ok("5. listeden İptal seçilince gerekçe penceresi açıldı", !!gerekce() && cagri.length === 0);
  tik('[data-act="gerekceHayir"]'); await sleep(40);
  ok("   vazgeçince iptal edilmedi", cagri.length === 0 && S.isemirleri.IE2.durum === "İşlemde");
  sec.value = "İptal"; sec.dispatchEvent(new w.Event("change", { bubbles: true })); await sleep(40); yaz("Yanlış açılan kayıt"); tik('[data-act="gerekceEvet"]'); await sleep(80);
  ok("   gerekçeyle listeden iptal edildi", cagri.length === 1 && cagri[0].durum === "İptal" && cagri[0].iptalGerekce === "Yanlış açılan kayıt" && S.isemirleri.IE2.durum === "İptal");

  // 6) Formdan durum İptal seçilip Kaydet'e basılınca gerekçe sorulur
  cagri.length = 0; yeni("IE3", "Beklemede");
  T.setF(Object.assign(JSON.parse(JSON.stringify(S.isemirleri.IE3)), { durum: "İptal" }), "is"); await sleep(30);
  const p = A.isKaydet(); await sleep(40);
  ok("6. formdan İptal kaydında gerekçe penceresi açıldı", !!gerekce() && cagri.length === 0);
  yaz("Mükerrer iş emri"); tik('[data-act="gerekceEvet"]'); await p; await sleep(80);
  ok("   gerekçeyle kaydedildi", cagri.length === 1 && cagri[0].iptalGerekce === "Mükerrer iş emri" && S.isemirleri.IE3.durum === "İptal");

  ok("hiçbir adımda belge silme isteği yok", silme.length === 0);
  ok("sayfa hatası yok", errs.length === 0, errs.join(" | "));
  console.log(sonuc.join("\n"));
  if (hata) { console.log("FAIL " + hata); process.exit(1); }
  console.log("✓ t73 iş emri iptali arayüzü (033)"); process.exit(0);
})();
