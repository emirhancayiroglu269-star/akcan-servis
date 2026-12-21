// BizimHesap sayfası: Alış faturaları / Kasa-Banka / Satılan parçalar sekmeleri (026 raporları).
// Yalnız yönetici görür; veri sunucu raporlarından dönem süzülerek gelir; hatalı yanıt döngü yapmaz; arama yeni istek atmaz.
const { JSDOM } = require("jsdom");
const html = require("fs").readFileSync(require("path").join(__dirname, "..", "index.html"), "utf8");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const sonuc = []; let hata = 0; const ok = (a, k, d) => { sonuc.push((k ? "OK   " : "HATA ") + a + (d !== undefined ? " :: " + d : "")); if (!k) hata++; };
  const dom = new JSDOM(html, { runScripts: "dangerously", url: "https://x.test/#bhhareket", pretendToBeVisual: true });
  const w = dom.window; w.scrollTo = () => {}; const errs = []; w.addEventListener("error", (e) => errs.push(e.message));
  await sleep(150);
  const T = w.__test, A = T.ACT, d = w.document;
  const cagrilar = []; let hesapHata = false;
  T.setSb({ rpc: async (ad, arg) => {
    cagrilar.push([ad, arg]);
    if (ad === "akcan_bh_belgeler") return { data: [
      { guid: "G1", tarih: "2026-12-14", cari: "OTO İSMAİL", belge_no: "MSI1", tutar: 1272.84, durum: "Faturalaşmış", detayli: true, kalemler: [{ urun: "TERMOSTAT", miktar: 2, birim: 530.35, kdv: 20, tutar: 1272.84 }] },
      { guid: "G2", tarih: "2026-12-10", cari: "DİNAMİK", belge_no: "TZY9", tutar: 500, durum: "Faturalaşmış", detayli: false, kalemler: [] },
      { guid: "G3", tarih: "2026-12-09", cari: "DİNAMİK", belge_no: "TZY8", tutar: 999, durum: "İptal", detayli: true, kalemler: [] },
    ], error: null };
    if (ad === "akcan_bh_hesaplar") return hesapHata ? { data: null, error: { message: "Yetkisiz." } } : { data: [
      { guid: "H1", ad: "ANA KASA", tur: "Kasa", bakiye: 1500, gizli: false, hareket: 2, ilk: "2026-12-01", son: "2026-12-17" },
      { guid: "H2", ad: "GİZLİ BOŞ", tur: "Kasa", bakiye: 0, gizli: true, hareket: 0 },
    ], error: null };
    if (ad === "akcan_bh_hesap_hareketleri") return { data: [
      { tarih: "2026-12-17", islem: "Ödeme", karsi: "KİRA", aciklama: "EKİM", borc: null, alacak: 10000, bakiye: 14352.63 },
      { tarih: "2026-12-16", islem: "Tahsilat", karsi: "34 ABC 1", aciklama: "NAKİT", borc: 3000, alacak: null, bakiye: 24352.63 },
    ], error: null };
    if (ad === "akcan_bh_urun_kar") return { data: [
      { urun: "TERMOSTAT", miktar: 1, satis_net: 1000, ort_satis: 1000, ort_alis: 530.35, tahmini_kar: 469.65 },
      { urun: "İŞÇİLİK", miktar: 1, satis_net: 500, ort_satis: 500, ort_alis: null, tahmini_kar: null },
    ], error: null };
    return { data: null, error: null };
  } });
  const metin = () => d.querySelector("#main").textContent;
  const git = async (h) => { w.location.hash = "#panel"; await sleep(40); w.location.hash = h; await sleep(80); };
  const bh = () => cagrilar.filter((c) => /^akcan_bh_/.test(c[0]));

  // Kasiyer: sekme yok, rapor isteği yok
  T.setRol("kasiyer"); T.setIzin(["bhhareket"]); await git("#bhhareket");
  ok("kasiyer: BizimHesap sayfası açık", /BizimHesap hareketleri/.test(metin()), metin().slice(0, 200));
  A.bhSekme({ v: "alis" }); await sleep(200);
  ok("kasiyer: sekmeler görünmüyor", !d.querySelector('[data-act="bhSekme"]'));
  ok("kasiyer: zorla seçilse de rapor isteği yok", bh().length === 0, JSON.stringify(bh()));
  A.bhSekme({ v: "hareket" });

  // Yönetici: alış faturaları
  T.setRol("yonetici"); await git("#bhhareket");
  ok("yönetici: 4 sekme görünüyor", d.querySelectorAll('[data-act="bhSekme"]').length === 4);
  A.bhAralik({ v: "ay" }); A.bhSekme({ v: "alis" }); await sleep(200);
  const c1 = bh().filter((c) => c[0] === "akcan_bh_belgeler");
  ok("alışlar dönemle istenir (alis, bu ay)", c1.length === 1 && c1[0][1].p_tur === "alis" && /^\d{4}-\d{2}-01$/.test(c1[0][1].p_bas) && /^\d{4}-\d{2}-01$/.test(c1[0][1].p_bit), JSON.stringify(c1));
  ok("toplam iptal hariç", /Alış \(2 fatura\)/.test(metin()) && /1\.772,84/.test(metin()), metin().slice(0, 300));
  ok("iptal ve kalemsiz bilgisi", /1 iptal fatura/.test(metin()) && /1 faturanın kalemleri henüz okunmadı/.test(metin()));
  A.bhAc({ id: "G1" }); await sleep(30);
  ok("fatura açılınca kalemler görünür", /TERMOSTAT/.test(metin()) && /530,35/.test(metin()));
  T.ACT.bhAc({ id: "G1" }); await sleep(30);
  ok("tekrar tıklayınca kapanır", !/Birim \(KDV hariç\)/.test(metin()));
  if (!d.querySelector("#q-bhalis")) { console.log(sonuc.join("\n")); console.log("ERR", errs, metin().slice(0, 600)); process.exit(1); }
  const ara = d.querySelector("#q-bhalis"); ara.value = "termostat"; ara.dispatchEvent(new w.Event("input", { bubbles: true })); await sleep(60);
  ok("parça adıyla arama faturayı bulur, yeni istek atmaz", /OTO İSMAİL/.test(metin()) && !/TZY9/.test(metin()) && bh().filter((c) => c[0] === "akcan_bh_belgeler").length === 1);

  // Kasa / banka
  A.bhSekme({ v: "hesap" }); await sleep(250);
  ok("hesaplar ve ilk hesabın hareketleri gelir", /ANA KASA/.test(metin()) && /KİRA/.test(metin()) && bh().some((c) => c[0] === "akcan_bh_hesap_hareketleri" && c[1].p_hesap === "H1"));
  ok("hareketsiz gizli hesap gösterilmez", !/GİZLİ BOŞ/.test(metin()));
  ok("giriş/çıkış özetleri", /Giriş \(1\)/.test(metin()) && /Çıkış \(1\)/.test(metin()) && /-7\.000/.test(metin()), metin().slice(0, 400));

  // Satılan parçalar
  A.bhSekme({ v: "kalem" }); await sleep(200);
  ok("satılan parçalar: kâr yalnız alışı bilinenlerden", /TERMOSTAT/.test(metin()) && /469,65/.test(metin()) && /alışı yok/.test(metin()) && /%47,0/.test(metin()), metin().slice(0, 300));

  // Hatalı yanıt: tek istek, döngü yok, hata gösterilir
  A.bhvYenile(); hesapHata = true; const once = bh().filter((c) => c[0] === "akcan_bh_hesaplar").length;
  A.bhSekme({ v: "hesap" }); await sleep(400); A.bhHesapSec({ id: "H1" }); await sleep(200);
  ok("hatalı yanıtta tek istek ve hata mesajı", bh().filter((c) => c[0] === "akcan_bh_hesaplar").length === once + 1 && /BizimHesap verisi alınamadı: Yetkisiz/.test(metin()));

  // Eski hareketler sekmesi bozulmadı
  A.bhSekme({ v: "hareket" }); await sleep(50);
  ok("hareketler sekmesi çalışıyor", /BizimHesap hareketleri/.test(metin()));
  ok("sayfa hatası yok", errs.length === 0, errs.join(" | "));
  console.log(sonuc.join("\n"));
  if (hata) { console.log("FAIL " + hata); process.exit(1); }
  console.log("✓ t66 BizimHesap alış/kasa-banka/satılan parça ekranları");
  process.exit(0);
})();
