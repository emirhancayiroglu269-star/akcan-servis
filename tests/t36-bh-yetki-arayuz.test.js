// Y-1 / Y-2 arayüz: faturalaşmış belgede "Yeniden gönder" yok; faturalaşmış belge programdan iptal edilemez,
// BizimHesap'a gönderilmiş iş emri silinemez. Engelleme stok değişmeden önce olur. Sunucu kuralı ayrıca t34'te.
const { JSDOM } = require("jsdom");
const html = require("fs").readFileSync(require("path").join(__dirname, "..", "index.html"), "utf8");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const sonuc = []; let hata = 0; const ok = (a, k, d) => { sonuc.push((k ? "OK   " : "HATA ") + a + (d !== undefined ? " :: " + d : "")); if (!k) hata++; };
  const dom = new JSDOM(html, { runScripts: "dangerously", url: "https://x.test/#panel", pretendToBeVisual: true });
  const w = dom.window; w.scrollTo = () => {}; const errs = []; w.addEventListener("error", (e) => errs.push(e.message));
  await sleep(150);
  const T = w.__test, S = T.S, d = w.document, A = T.ACT;
  const toastMetni = () => (d.querySelector("#toast") || {}).textContent || "";
  const onayVar = () => !!d.querySelector('[data-act="onayEvet"]');
  const kalem = [{ stokId: "P1", tip: "parca", ad: "Filtre", adet: 1, fiyat: 100, kdv: 20 }];
  S.stok.P1 = { id: "P1", kod: "P-1", ad: "Filtre", miktar: { Sultanbeyli: 5, Velibaba: 0 } };
  const stokAn = () => JSON.stringify(S.stok.P1.miktar);
  T.setRol("yonetici");

  // 1) Faturalaşmış satışta "Yeniden gönder" düğmesi yok
  S.satislar.F1 = { id: "F1", no: "STS-F1", tarih: Date.now(), depo: "Sultanbeyli", kalemler: kalem, indirim: 0, tahsilatlar: [], iptal: false,
    bhAktarildi: true, bhGuid: "G1", bhFaturali: true, stokEtkisi: { "P1|Sultanbeyli": 1 },
    bhUyari: "Belge BizimHesap'ta faturalaştırıldıktan sonra programda değişti; ikinci fatura açılmadı. Faturayı BizimHesap'ta elle düzeltin." };
  A.satisAc({ id: "F1" }); await sleep(30);
  const modal = () => d.querySelector("#modal").textContent;
  ok("1. faturalaşmış satışta yeniden gönder düğmesi görünmüyor (yönetici dahil)", !d.querySelector('[data-act="bhYenidenGonder"]') && /yeniden gönderilemez/.test(modal()));

  // 2) Düğme yokken işlem doğrudan çağrılsa bile istek yazılmaz
  A.bhYenidenGonder({ id: "F1" }); await sleep(60);
  ok("   doğrudan çağrıda yeniden gönderim işaretlenmiyor, onay bile sorulmuyor", S.satislar.F1.bhYenidenGonder !== true && S.satislar.F1.bhAktarildi === true && !onayVar(), toastMetni());

  // 3) Taslak (faturalaşmamış) belgede güvenli yeniden gönderim korunuyor
  S.satislar.T1 = { ...S.satislar.F1, id: "T1", no: "STS-T1", bhGuid: "G2", bhFaturali: false, bhUyari: "Belge BizimHesap'a gönderildikten sonra programda değişti." };
  A.satisAc({ id: "T1" }); await sleep(30);
  ok("   taslak belgede yöneticiye düğme görünüyor", !!d.querySelector('[data-act="bhYenidenGonder"]'));
  d.querySelector('[data-act="bhYenidenGonder"]').click(); await sleep(30);
  ok("   onay metni eski taslağın programca iptal edileceğini söylüyor", /İPTAL EDİP/.test(d.body.textContent) && /elle silmeyin/.test(d.body.textContent));
  d.querySelector('[data-act="onayEvet"]').click(); await sleep(80);
  ok("   onaydan sonra taslak yeniden gönderime işaretleniyor", S.satislar.T1.bhYenidenGonder === true && S.satislar.T1.bhAktarildi === false);

  // 7) Faturalaşmış satış programdan iptal edilemiyor (stok değişmeden)
  let st = stokAn();
  T.setF(JSON.parse(JSON.stringify(S.satislar.F1)), "satis"); A.satisIptal(); await sleep(80);
  ok("7. faturalaşmış satış programdan iptal edilemiyor, stok değişmiyor", S.satislar.F1.iptal === false && !onayVar() && stokAn() === st && /iptal edilemez/.test(toastMetni()), toastMetni());

  // Faturalaşmış iş emri: liste üzerinden 'İptal' seçilse bile iptal olmuyor
  S.isemirleri.I1 = { id: "I1", no: "SRV-I1", durum: "Teslim Edildi", depo: "Sultanbeyli", plaka: "34ABC1", kalemler: kalem, tahsilatlar: [], indirim: 0, giris: 1,
    bhAktarildi: true, bhGuid: "G3", bhFaturali: true, stokEtkisi: { "P1|Sultanbeyli": 1 } };
  const sec = d.createElement("select"); sec.dataset.durumId = "I1"; sec.innerHTML = '<option>Teslim Edildi</option><option>İptal</option>'; d.body.appendChild(sec);
  sec.value = "İptal"; sec.dispatchEvent(new w.Event("change", { bubbles: true })); await sleep(80);
  ok("   faturalaşmış iş emri listeden 'İptal' yapılamıyor", S.isemirleri.I1.durum === "Teslim Edildi" && !onayVar() && stokAn() === st, toastMetni());
  // İş emri formundan 'İptal' kaydı
  T.setF(Object.assign(JSON.parse(JSON.stringify(S.isemirleri.I1)), { durum: "İptal", dis: {} }), "is"); A.isKaydet(); await sleep(80);
  ok("   faturalaşmış iş emri formdan 'İptal' kaydedilemiyor", S.isemirleri.I1.durum === "Teslim Edildi" && stokAn() === st, toastMetni());
  // İş emri silinmiyor (033: sil yerine gerekçeli iptal); faturalaşmış iş emri "İptal et" ile de iptal edilemiyor
  T.setF(JSON.parse(JSON.stringify(S.isemirleri.I1)), "is"); A.isIptal(); await sleep(80);
  ok("   faturalaşmış iş emri 'İptal et' ile iptal edilemiyor, gerekçe penceresi açılmıyor, kayıt duruyor", !!S.isemirleri.I1 && S.isemirleri.I1.durum === "Teslim Edildi" && !onayVar() && !d.getElementById("gerekce-ov") && stokAn() === st && typeof A.isSil === "undefined", toastMetni());

  // Faturalaşmış alış iptal edilemiyor
  S.alislar.A1 = { id: "A1", no: "ALS-1", tarih: 1, depo: "Sultanbeyli", kalemler: kalem, odemeler: [], iptal: false, bhAktarildi: true, bhGuid: "G4", bhFaturali: true };
  T.setF(JSON.parse(JSON.stringify(S.alislar.A1)), "alis"); A.alisIptal(); await sleep(80);
  ok("   faturalaşmış alış iptal edilemiyor", S.alislar.A1.iptal === false && !onayVar() && stokAn() === st, toastMetni());

  // 11) Yönetici faturalaşmamış satışı iptal edebiliyor (stok geri gelir)
  S.satislar.N1 = { ...S.satislar.F1, id: "N1", no: "STS-N1", bhGuid: null, bhFaturali: false, bhUyari: null };
  T.setF(JSON.parse(JSON.stringify(S.satislar.N1)), "satis"); A.satisIptal(); await sleep(40);
  d.querySelector('[data-act="onayEvet"]').click(); await sleep(120);
  ok("11. yönetici faturalaşmamış satışı iptal edebiliyor, stok geri geliyor", S.satislar.N1.iptal === true && S.stok.P1.miktar.Sultanbeyli === 6, stokAn());

  // Usta/kasiyer: düğme yok, iptal yetkisi yok
  T.setRol("usta"); A.satisAc({ id: "T1" }); S.satislar.T1.bhYenidenGonder = false; A.satisAc({ id: "T1" }); await sleep(30);
  ok("   ustada yeniden gönder düğmesi yok", !d.querySelector('[data-act="bhYenidenGonder"]'));
  S.satislar.N2 = { ...S.satislar.N1, id: "N2", no: "STS-N2", iptal: false };
  T.setF(JSON.parse(JSON.stringify(S.satislar.N2)), "satis"); A.satisIptal(); await sleep(60);
  ok("   usta ekrandan satış iptal edemiyor", S.satislar.N2.iptal === false && /yönetici/.test(toastMetni()), toastMetni());
  T.setRol("kasiyer");
  T.setF(JSON.parse(JSON.stringify(S.satislar.N2)), "satis"); A.satisIptal(); await sleep(60);
  ok("   kasiyer ekrandan satış iptal edemiyor", S.satislar.N2.iptal === false && /yönetici/.test(toastMetni()), toastMetni());

  const hm = T.hataMesaj({ message: "AKCAN_FATURALI_IPTAL: Faturalaşmış belge programdan iptal edilemez." });
  ok("   sunucunun reddi kullanıcıya anlaşılır mesajla gösteriliyor", hm === "Faturalaşmış belge programdan iptal edilemez.", hm);
  ok("hata yok", errs.length === 0, errs.join(" | "));
  console.log(sonuc.join("\n")); console.log(hata ? `errors ['${hata}']` : "errors []");
  process.exit(hata ? 1 : 0);
})().catch((e) => { console.log("FAIL", e.stack); process.exit(1); });
