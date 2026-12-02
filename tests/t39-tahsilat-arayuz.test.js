// K-1 arayüz: tahsilat silme (BizimHesap'a gitmemiş) ile iptal (gitmiş) ayrı gösterilir; faturalaşmış belgenin gitmiş
// tahsilatı ekrandan iptal edilemez; usta/kasiyer silemez. Asıl zorunlu kontrol sunucuda (t37, t38).
const { JSDOM } = require("jsdom");
const html = require("fs").readFileSync(require("path").join(__dirname, "..", "index.html"), "utf8");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const sonuc = []; let hata = 0; const ok = (a, k, d) => { sonuc.push((k ? "OK   " : "HATA ") + a + (d !== undefined ? " :: " + d : "")); if (!k) hata++; };
  const dom = new JSDOM(html, { runScripts: "dangerously", url: "https://x.test/#isler", pretendToBeVisual: true });
  const w = dom.window; w.scrollTo = () => {}; const errs = []; w.addEventListener("error", (e) => errs.push(e.message));
  await sleep(150);
  const T = w.__test, S = T.S, d = w.document, A = T.ACT;
  const toastMetni = () => (d.querySelector("#toast") || {}).textContent || "";
  const onayVar = () => !!d.querySelector('[data-act="onayEvet"]');
  const tahsilatlar = () => [{ t: 1001, tutar: 500, yontem: "Nakit", bhAktarildi: true }, { t: 1002, tutar: 200, yontem: "Kredi Kartı" }];
  const ie = (id, ek) => ({ id, no: "SRV-" + id, durum: "Teslim Edildi", depo: "Sultanbeyli", plaka: "34ABC1", giris: 1, kalemler: [{ tip: "iscilik", ad: "İşçilik", adet: 1, fiyat: 700, kdv: 20 }],
    indirim: 0, tahsilatlar: tahsilatlar(), bhGuid: "G-" + id, bhAktarildi: true, bhGonderilenTahsilat: [{ anahtar: "1001|500|Nakit", guid: "C-" + id }], ...ek });
  S.isemirleri.I1 = ie("I1", {});
  S.isemirleri.IF = ie("IF", { bhFaturali: true });
  T.setRol("yonetici");

  A.isAc({ id: "I1" }); await sleep(40);
  const tah = () => d.querySelector("#f-tah");
  const btn = (i) => tah().querySelectorAll('[data-act="tahSil"]')[i];
  ok("gitmiş tahsilatta 'İptal', gitmemişte 'sil' düğmesi ayrı gösteriliyor", !!tah() && btn(0).textContent === "İptal" && /iptal et/.test(btn(0).getAttribute("aria-label")) && btn(1).textContent === "×");

  btn(1).click(); await sleep(40);
  ok("yönetici gitmemiş tahsilatı onaysız silebiliyor (kayıt edilene kadar yalnızca formda)", T.getF().tahsilatlar.length === 1 && !onayVar() && S.isemirleri.I1.tahsilatlar.length === 2);
  btn(0).click(); await sleep(40);
  ok("gitmiş tahsilatı iptal ederken BizimHesap'ta da iptal edileceği soruluyor", onayVar() && /BizimHesap'taki tahsilat da iptal edilecek/.test(d.body.textContent));
  d.querySelector('[data-act="onayHayir"]').click(); await sleep(40);
  ok("onay verilmezse tahsilat kalıyor", T.getF().tahsilatlar.length === 1);

  A.isAc({ id: "IF" }); await sleep(40);
  btn(0).click(); await sleep(40);
  ok("faturalaşmış iş emrinin gitmiş tahsilatı ekrandan iptal edilemiyor (yönetici dahil)", T.getF().tahsilatlar.length === 2 && !onayVar() && /BizimHesap'ta yapın/.test(toastMetni()), toastMetni());

  S.alislar.AF = { id: "AF", no: "ALS-F", tarih: 1, depo: "Sultanbeyli", kalemler: [], odemeler: [{ t: 3001, tutar: 100, yontem: "Nakit", bhAktarildi: true }], iptal: false, bhGuid: "G5", bhFaturali: true, bhGonderilenOdeme: [{ anahtar: "3001|100|Nakit", guid: "C5" }] };
  A.alisAc({ id: "AF" }); await sleep(40);
  A.alisOdemeSil({ i: 0 }); await sleep(40);
  ok("faturalaşmış alışın gitmiş ödemesi ekrandan iptal edilemiyor", T.getF().odemeler.length === 1 && /BizimHesap'ta yapın/.test(toastMetni()), toastMetni());

  for (const rol of ["usta", "kasiyer"]) {
    T.setRol(rol); A.isAc({ id: "I1" }); await sleep(40);
    const n = T.getF().tahsilatlar.length;
    A.tahSil({ i: 1 }); await sleep(40);
    ok(`${rol} ekrandan tahsilat silemiyor`, T.getF().tahsilatlar.length === n && /yönetici/.test(toastMetni()), toastMetni());
    A.alisOdemeSil({ i: 0 }); await sleep(20);
    ok(`${rol} alış ödemesi silemiyor`, /yönetici/.test(toastMetni()), toastMetni());
  }

  const hm = T.hataMesaj({ message: "AKCAN_TAHSILAT_YETKI: Tahsilat/ödeme silme, iptal ve düzeltme için yönetici yetkisi gerekir." });
  ok("sunucunun reddi anlaşılır mesajla gösteriliyor", /yönetici yetkisi gerekir/.test(hm), hm);
  ok("hata yok", errs.length === 0, errs.join(" | "));
  console.log(sonuc.join("\n")); console.log(hata ? `errors ['${hata}']` : "errors []");
  process.exit(hata ? 1 : 0);
})().catch((e) => { console.log("FAIL", e.stack); process.exit(1); });
