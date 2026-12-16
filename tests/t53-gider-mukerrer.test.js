// Gider Excel'i ikinci kez yüklenince: hesap adının büyük/küçük harfi veya boşlukları değişse bile aynı gider
// yeniden eklenmez; gerçekten yeni olanlar ve dosyada aynı gün tekrar eden ayrı harcamalar eklenir.
const { JSDOM } = require("jsdom");
const html = require("fs").readFileSync(require("path").join(__dirname, "..", "index.html"), "utf8");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const sonuc = []; let hata = 0; const ok = (a, k, d) => { sonuc.push((k ? "OK   " : "HATA ") + a + (d !== undefined ? " :: " + d : "")); if (!k) hata++; };
  const dom = new JSDOM(html, { runScripts: "dangerously", url: "https://x.test/#panel", pretendToBeVisual: true });
  const w = dom.window; w.scrollTo = () => {}; const errs = []; w.addEventListener("error", (e) => errs.push(e.message));
  await sleep(150);
  const T = w.__test;
  const BAS = ["BelgeTarihi", "Ödeme Tarihi", "Durum", "İşlemi Yapan", "Ana Masraf", "Alt Masraf", "Hesap", "No", "Açıklama", "Toplam"];
  const satir = (gun, hesap, acik, tutar, alt = "Maaş") => [new w.Date(Date.UTC(2026, 4, gun, 9)), null, "Ödenmiş", "FURKAN AKCAN", "Personel Giderleri", alt, hesap, "", acik, tutar];
  const ilk = T.masrafSatirlari([["Masraf raporu"], BAS,
    satir(10, "Emirhan Çayıroğlu", "Maaş/prim hakedişi Emirhan Çayıroğlu", 58500),
    satir(11, "Kasa", "Yemek", 2500, "Yemek"), satir(11, "Kasa", "Yemek", 2500, "Yemek")]);
  for (const g of ilk) T.S.giderler[g.id] = Object.assign({}, g);
  ok("ilk yükleme: 3 kayıt (aynı gün iki ayrı yemek dahil)", Object.keys(T.S.giderler).length === 3);

  const ikinci = T.masrafSatirlari([["Masraf raporu"], BAS,
    satir(10, "EMİRHAN  ÇAYIROĞLU", "MAAŞ/PRİM HAKEDİŞİ EMİRHAN ÇAYIROĞLU", 58500),
    satir(11, "KASA", "yemek", 2500, "Yemek"), satir(11, "Kasa", "Yemek", 2500, "Yemek"),
    satir(12, "Kasa", "Yemek", 2500, "Yemek"),
    satir(11, "Kasa", "Yemek", 2500, "Yemek")]);
  ok("eski yöntemle (yalnız kimlik) büyük harfli maaş yeni sanılırdı", !T.S.giderler[ikinci[0].id]);
  const yeni = T.masrafYeniler(ikinci);
  ok("büyük/küçük harf ve boşluk farkı olan maaş yeniden eklenmiyor", !yeni.some((g) => g.kategori === "Maaş"), yeni.map((g) => g.hesap).join(","));
  ok("zaten var olan iki ayrı yemek yeniden eklenmiyor; dosyadaki 3. aynı yemek ve 12. gün yemeği ekleniyor", yeni.length === 2, yeni.length);
  ok("yeni kayıtların kimliği mevcut kayıtlarla ve birbiriyle çakışmıyor (üzerine yazılmaz)", yeni.every((g) => !T.S.giderler[g.id]) && new Set(yeni.map((g) => g.id)).size === yeni.length);
  ok("hiçbir kayıt silinmiyor ya da değiştirilmiyor", Object.keys(T.S.giderler).length === 3);
  ok("tutar farklıysa ayrı gider sayılıyor", T.masrafYeniler(T.masrafSatirlari([["x"], BAS, satir(10, "Emirhan Çayıroğlu", "Maaş/prim hakedişi Emirhan Çayıroğlu", 65000)])).length === 1);
  // Belge numaralı gider: BizimHesap'ta açıklama sonradan değişse bile aynı fatura yeniden eklenmez
  const fat = (no, acik, tutar, gun = 1) => [new w.Date(Date.UTC(2026, 4, gun, 9)), null, "Ödenmiş", "FURKAN AKCAN", "İşletme Giderleri", "Güvenlik ve Koruma Giderleri", "KALE GÜVENLİK SİSTEMLERİ A.Ş.", no, acik, tutar];
  for (const g of T.masrafSatirlari([["x"], BAS, fat("GV52026000022943", "Alınan Hizmet No:GV52026000022943 İşletme Giderleri", 5170.89)])) T.S.giderler[g.id] = Object.assign({}, g);
  const fy = T.masrafYeniler(T.masrafSatirlari([["x"], BAS,
    fat("GV52026000022943", "Alınan Hizmet No:GV52026000022943 SULTANBEYLİ ŞUBE ALARM İşletme Giderleri", 5170.89),
    fat("GV52026000099999", "Alınan Hizmet No:GV52026000099999 SULTANBEYLİ ŞUBE ALARM İşletme Giderleri", 5170.89)]));
  ok("açıklaması değişen aynı fatura yeniden eklenmiyor, farklı fatura no ekleniyor", fy.length === 1 && fy[0].belgeNo === "GV52026000099999", fy.map((g) => g.belgeNo).join(","));
  ok("sayfa hatası yok", errs.length === 0, errs.join(" | "));
  console.log(sonuc.join("\n"));
  if (hata) { console.log("FAIL " + hata); process.exit(1); }
  console.log("✓ t53 gider Excel'i ikinci yüklemede çift kayıt oluşturmuyor");
  process.exit(0);
})();
