// Arka plan eşitlemesi veya bir kutudan çıkış ekranı yeniden çizdiğinde:
// - fare basılıyken çizim ertelenir (tıklanan düğme/kutu yok olmaz),
// - Ayarlar sayfasındaki kaydedilmemiş değişiklikler silinmez.
const { JSDOM } = require("jsdom");
const html = require("fs").readFileSync(require("path").join(__dirname, "..", "index.html"), "utf8");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const sonuc = []; let hata = 0; const ok = (a, k, d) => { sonuc.push((k ? "OK   " : "HATA ") + a + (d !== undefined ? " :: " + d : "")); if (!k) hata++; };
  const dom = new JSDOM(html, { runScripts: "dangerously", url: "https://x.test/#panel", pretendToBeVisual: true });
  const w = dom.window; w.scrollTo = () => {}; const errs = []; w.addEventListener("error", (e) => errs.push(e.message));
  await sleep(150);
  const T = w.__test, d = w.document;
  T.setMod("bulut"); T.setAY({ kullanicilar: { liste: [] } }); T.setRol("yonetici");
  w.location.hash = "#ayarlar"; await sleep(80);
  const $ = (id) => d.getElementById(id);
  const ev = (el, t) => el.dispatchEvent(new w.Event(t, { bubbles: true }));
  const bas = () => d.dispatchEvent(new w.Event("pointerdown", { bubbles: true }));
  const birak = () => d.dispatchEvent(new w.Event("pointerup", { bubbles: true }));
  ok("Ayarlar açıldı", !!$("k-ad") && !!$("k-eposta") && !!$("a-firma"));

  // 1) Ad kutusu doluyken fareyle e-posta kutusuna/düğmeye basılır: change olayı çizimi tetikler
  const ad = $("k-ad"); ad.value = "Enes"; ev(ad, "input");
  const epostaOnce = $("k-eposta"), dugmeOnce = d.querySelector('[data-act="kulEkle"]');
  bas(); ev(ad, "change"); await sleep(60);
  ok("fare basılıyken e-posta kutusu yerinde kalır", $("k-eposta") === epostaOnce);
  ok("fare basılıyken 'Kullanıcıyı ekle' düğmesi yerinde kalır", d.querySelector('[data-act="kulEkle"]') === dugmeOnce);
  epostaOnce.value = "enes@ornek.test"; ev(epostaOnce, "input");
  birak(); await sleep(80);
  ok("bırakınca çizim yapılır ve ad korunur", $("k-ad").value === "Enes", $("k-ad").value);
  ok("bırakınca e-posta korunur", $("k-eposta").value === "enes@ornek.test", $("k-eposta").value);

  // 2) Arka plan eşitlemesi (gerçek zamanlı güncelleme) fare basılıyken gelir
  const firmaOnce = $("a-firma");
  bas(); T.guvenliRender(); await sleep(60);
  ok("eşitleme çizimi fare bırakılana kadar ertelenir", $("a-firma") === firmaOnce);
  birak(); await sleep(80);
  ok("fare bırakılınca ertelenen çizim yapılır", $("a-firma") !== firmaOnce);

  // 3) Ayarlar'da kaydedilmemiş firma adı arka plan çiziminde silinmez
  const f = $("a-firma"); f.value = "DENEME FİRMA"; ev(f, "input");
  const tel = $("a-tel"); if (tel) { tel.value = "0555 000 00 00"; ev(tel, "input"); }
  T.guvenliRender(); await sleep(80);
  ok("yeniden çizimden sonra firma adı korunur", $("a-firma").value === "DENEME FİRMA", $("a-firma").value);
  if (tel) ok("yeniden çizimden sonra telefon korunur", $("a-tel").value === "0555 000 00 00", $("a-tel").value);
  ok("kaydedilmemiş değer durum dosyasına yazılmaz (yalnız taslak)", T.S.ayarlar.firma !== "DENEME FİRMA");

  // 4) Başka sayfaya geçince taslak atılır
  w.location.hash = "#stok"; await sleep(60); w.location.hash = "#ayarlar"; await sleep(80);
  ok("sayfadan çıkınca kaydedilmemiş taslak atılır", $("a-firma").value !== "DENEME FİRMA" && Object.keys(T.TASLAK).length === 0, $("a-firma").value);

  // 5) Klavye (Tab) ile geçişte çizim beklemeden yapılır ve odak korunur
  const ad2 = $("k-ad"); ad2.value = "Hamza"; ev(ad2, "input"); $("k-eposta").focus(); ev(ad2, "change"); await sleep(80);
  ok("klavyeyle geçişte ad korunur", $("k-ad").value === "Hamza");
  ok("klavyeyle geçişte odak e-posta kutusunda kalır", d.activeElement && d.activeElement.id === "k-eposta", d.activeElement && d.activeElement.id);

  ok("sayfa hatası yok", errs.length === 0, errs.join(" | "));
  console.log(sonuc.join("\n"));
  if (hata) { console.log("FAIL " + hata); process.exit(1); }
  console.log("✓ t50 formlar arka plan çizimlerinde korunuyor");
  process.exit(0);
})();
