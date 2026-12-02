// Arayüz: BizimHesap uyarısı, "Yeniden gönder" (yalnızca yönetici, onaylı) ve çevrimdışı Hızlı Satış açılışı
const { JSDOM } = require("jsdom");
const html = require("fs").readFileSync(require("path").join(__dirname, "..", "index.html"), "utf8");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const sonuc = []; let hata = 0; const ok = (a, k, d) => { sonuc.push((k ? "OK   " : "HATA ") + a + (d !== undefined ? " :: " + d : "")); if (!k) hata++; };
  // 1) Program doğrudan Hızlı Satış sayfasıyla açılınca hata vermemeli
  const d0 = new JSDOM(html, { runScripts: "dangerously", url: "https://x.test/#satis", pretendToBeVisual: true });
  const e0 = []; d0.window.addEventListener("error", (e) => e0.push(e.message)); d0.window.scrollTo = () => {};
  await sleep(150);
  ok("Hızlı Satış sayfasıyla açılış hatasız", e0.length === 0 && /Hızlı Satış/.test(d0.window.document.body.textContent), e0.join(" | "));

  const dom = new JSDOM(html, { runScripts: "dangerously", url: "https://x.test/#panel", pretendToBeVisual: true });
  const w = dom.window; w.scrollTo = () => {}; const errs = []; w.addEventListener("error", (e) => errs.push(e.message));
  await sleep(150);
  const T = w.__test, S = T.S, d = w.document;
  T.setRol("yonetici");
  S.satislar.S1 = { id: "S1", no: "STS-1", tarih: Date.now(), depo: "Sultanbeyli", kalemler: [{ ad: "A", adet: 1, fiyat: 10, kdv: 20 }], indirim: 0, tahsilatlar: [], iptal: false,
    bhAktarildi: true, bhGuid: "G1", bhUyari: "Belge BizimHesap'a gönderildikten sonra programda değişti; ikinci fatura açılmadı." };
  T.ACT.satisAc({ id: "S1" }); await sleep(30);
  ok("uyarı satış penceresinde görünüyor", /BizimHesap uyarısı/.test(d.querySelector("#modal").textContent));
  const btn = d.querySelector('[data-act="bhYenidenGonder"]');
  ok("yöneticiye 'yeniden gönder' düğmesi çıkıyor", !!btn);
  btn.click(); await sleep(30);
  ok("onay soruluyor (eski taslak iptal edilecek)", /İPTAL EDİP/.test(d.body.textContent));
  const evet = d.querySelector('[data-act="onayEvet"]'); evet.click(); await sleep(80);
  ok("onaydan sonra yeniden gönderim işaretleniyor", S.satislar.S1.bhYenidenGonder === true && S.satislar.S1.bhAktarildi === false);
  // Usta/kasiyer yeniden gönderemez
  S.satislar.S1.bhYenidenGonder = false; T.setRol("kasiyer"); T.ACT.satisAc({ id: "S1" }); await sleep(30);
  ok("kasiyerde 'yeniden gönder' düğmesi yok", !d.querySelector('[data-act="bhYenidenGonder"]'));
  ok("hata yok", errs.length === 0, errs.join(" | "));
  console.log(sonuc.join("\n")); console.log(hata ? `errors ['${hata}']` : "errors []");
  process.exit(hata ? 1 : 0);
})().catch((e) => { console.log("FAIL", e.stack); process.exit(1); });
