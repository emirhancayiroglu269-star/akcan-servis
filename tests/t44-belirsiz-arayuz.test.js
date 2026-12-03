// S-3b arayüz: belirsiz tahsilat/ödeme bandı; karar düğmeleri yalnızca yöneticiye ve yalnızca uygun durumda.
// Sunucu kuralı ayrıca t43'te (014). Canlıya bağlanmaz.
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
  const btn = (karar) => d.querySelector(`[data-act="bhBelirsizKarar"][data-karar="${karar}"]`);
  const kalem = [{ stokId: "P1", tip: "parca", ad: "Filtre", adet: 1, fiyat: 100, kdv: 20 }];
  S.stok.P1 = { id: "P1", kod: "P-1", ad: "Filtre", miktar: { Sultanbeyli: 5, Velibaba: 0 } };
  const B1 = { kimlik: "AK0000000000A1", tur: "tahsilat", anahtar: "10|120|Nakit", tutar: 120, zaman: 5000, kontrol: 4, durum: "bulunamadi" };
  const B2 = { ...B1, kimlik: "AK0000000000A2", zaman: 6000, kontrol: 1, durum: "kontrol" };
  S.satislar.S1 = { id: "S1", no: "STS-S1", tarih: Date.now(), depo: "Sultanbeyli", kalemler: kalem, indirim: 0, tahsilatlar: [{ t: 10, tutar: 120, yontem: "Nakit" }], iptal: false,
    bhAktarildi: true, bhGuid: "G1", bhFaturali: false, bhBelirsiz: [B1], bhYarim: ["tahsilat:10|120|Nakit"], stokEtkisi: { "P1|Sultanbeyli": 1 },
    bhUyari: "Belirsiz tahsilat/ödeme BizimHesap hesap hareketlerinde bulunamadı. Yöneticinin BizimHesap'ta kontrol edip karar vermesi gerekiyor." };

  // 1) Yönetici: bulunamadı durumunda iki düğme, 'Yeniden gönder' (tüm belge) düğmesi yok
  T.setRol("yonetici");
  A.satisAc({ id: "S1" }); await sleep(30);
  const metin = d.querySelector("#modal").textContent;
  ok("1. belirsiz işlem bandı işlem kimliği ve tutarla görünüyor", /belirsiz/.test(metin) && metin.includes(B1.kimlik) && /BizimHesap'ta bulunamadı/.test(metin));
  ok("   yöneticiye 'yok, gönder' ve 'var' düğmeleri görünüyor", !!btn("gonder") && !!btn("var"));
  ok("   belirsiz varken tüm belgeyi 'yeniden gönder' düğmesi gösterilmiyor", !d.querySelector('[data-act="bhYenidenGonder"]'));

  // 2) 'Gönder' kararı: onay sorulur, karar işlemin zamanıyla yazılır, kayıt sıraya girer
  btn("gonder").click(); await sleep(30);
  ok("2. onay metni BizimHesap'ta kontrol edilmesini ve son kontrolü söylüyor", /OLMADIĞINI/.test(d.body.textContent) && /bir kez daha kontrol/.test(d.body.textContent));
  d.querySelector('[data-act="onayEvet"]').click(); await sleep(80);
  const k = S.satislar.S1.bhBelirsizKarar?.[B1.kimlik];
  ok("   karar kaydedildi (karar + işlem zamanı), kayıt sıraya alındı", k?.karar === "gonder" && k.zaman === 5000 && S.satislar.S1.bhAktarildi === false, JSON.stringify(k));
  A.satisAc({ id: "S1" }); await sleep(30);
  ok("   karar işlenirken düğmeler kayboluyor, 'işleniyor' görünüyor", !btn("gonder") && /işleniyor/.test(d.querySelector("#modal").textContent));

  // 3) Kontrol sürerken: yalnızca 'var' düğmesi; 'gönder' doğrudan çağrılsa bile yazılmıyor
  S.satislar.S2 = { ...S.satislar.S1, id: "S2", no: "STS-S2", bhBelirsiz: [B2], bhBelirsizKarar: undefined, bhAktarildi: false };
  A.satisAc({ id: "S2" }); await sleep(30);
  ok("3. otomatik kontrol sürerken 'gönder' düğmesi yok, 'var' var", !btn("gonder") && !!btn("var") && /otomatik aranıyor/.test(d.querySelector("#modal").textContent));
  await A.bhBelirsizKarar({ col: "satislar", id: "S2", kimlik: B2.kimlik, karar: "gonder" }); await sleep(30);
  ok("   doğrudan çağrıda 'gönder' kararı yazılmıyor", !S.satislar.S2.bhBelirsizKarar && /kontrol bitmeden/.test(toastMetni()), toastMetni());

  // 4) Usta / kasiyer: düğme yok, doğrudan çağrı reddediliyor
  for (const rol of ["usta", "kasiyer"]) {
    T.setRol(rol);
    S.satislar.S3 = { ...S.satislar.S1, id: "S3", no: "STS-S3", bhBelirsizKarar: undefined };
    A.satisAc({ id: "S3" }); await sleep(30);
    ok(`4. ${rol}: bant görünüyor ama karar düğmesi yok`, /belirsiz/.test(d.querySelector("#modal").textContent) && !btn("gonder") && !btn("var"));
    A.bhBelirsizKarar({ col: "satislar", id: "S3", kimlik: B1.kimlik, karar: "gonder" }); await sleep(40);
    ok(`   ${rol}: doğrudan çağrı reddediliyor (yönetici yetkisi)`, !S.satislar.S3.bhBelirsizKarar && /yönetici/.test(toastMetni()), toastMetni());
  }

  // 5) Müşteri kartı: belirsiz müşteri tahsilatı ve 'var' kararı (bhBekleyen ile sıraya girer)
  T.setRol("yonetici");
  S.musteriler.M1 = { id: "M1", ad: "Ali", odemeler: [{ t: 10, tutar: 120, yontem: "Nakit" }], bhBelirsiz: [B1], bhBekleyen: false };
  A.musAc({ id: "M1" }); await sleep(30);
  ok("5. müşteri kartında belirsiz tahsilat bandı ve düğmeler", d.querySelector("#modal").textContent.includes(B1.kimlik) && !!btn("var"));
  btn("var").click(); await sleep(30); d.querySelector('[data-act="onayEvet"]').click(); await sleep(80);
  ok("   'var' kararı yazıldı, müşteri kaydı sıraya alındı", S.musteriler.M1.bhBelirsizKarar?.[B1.kimlik]?.karar === "var" && S.musteriler.M1.bhBekleyen === true);

  // 6) Programın kaydetme yolu sunucu alanlarını (bhBelirsiz) eski değerden korur
  ok("6. bhBelirsiz programın koruduğu BizimHesap alanları listesinde", /bhBelirsiz/.test(html.match(/const BH_ALAN=\[[^\]]*\]/)[0]));
  ok("hata yok", errs.length === 0, errs.join(" | "));
  console.log(sonuc.join("\n")); console.log(hata ? `errors ['${hata}']` : "errors []");
  process.exit(hata ? 1 : 0);
})().catch((e) => { console.log("FAIL", e.stack); process.exit(1); });
