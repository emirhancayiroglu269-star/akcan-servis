// Ayarlar › Cihaz sürümleri kartı: eski sürüm görüldüyse uyarı, görülmediyse onay; en düşük sürüm durumuna göre düğme.
const { JSDOM } = require("jsdom");
const html = require("fs").readFileSync(require("path").join(__dirname, "..", "index.html"), "utf8");
const dom = new JSDOM(html, { runScripts: "dangerously", url: "https://x.test/#ayarlar", pretendToBeVisual: true });
const w = dom.window; w.scrollTo = () => {}; const errs = []; w.addEventListener("error", (e) => errs.push(e.message));
const sonuc = []; let hata = 0;
const ok = (ad, k, det) => { sonuc.push((k ? "OK   " : "HATA ") + ad + (det !== undefined && !k ? " :: " + det : "")); if (!k) hata++; };
setTimeout(() => {
  const T = w.__test, div = w.document.createElement("div");
  const ciz = (v) => { T.istemciVeri(v); div.innerHTML = T.istemciKartHTML(); return div.textContent; };
  let t = ciz(null);
  ok("yüklenmeden: durum açık ve göster düğmesi", /kayıt yapması:\s*açık/.test(t) && !!div.querySelector('[data-act="istemciDurum"]') && !div.querySelector('[data-act="istemciMinAyarla"]'), t);
  const simdi = new Date().toISOString(), eskiTarih = new Date(Date.now() - 20 * 86400000).toISOString();
  t = ciz({ min: null, kullanicilar: [{ kim: "u1", eposta: "a@x.test", surum: "yeni", son: simdi, sayi: 4 }, { kim: "u2", eposta: "b@x.test", surum: "eski", son: simdi, sayi: 1 }] });
  ok("yakın zamanda eski sürüm: uyarı ve yenileme önerisi", /Eski sürümle son kayıt/.test(t) && /yenilenmeli/.test(t), t);
  ok("  tablo iki satır, kapat düğmesi", div.querySelectorAll("tbody tr").length === 2 && div.querySelector('[data-act="istemciMinAyarla"][data-v="2"]'));
  t = ciz({ min: null, kullanicilar: [{ kim: "u2", eposta: "b@x.test", surum: "eski", son: eskiTarih, sayi: 1 }] });
  ok("20 gün önceki eski kayıt: uyarı var ama yenileme önerisi yok", /Eski sürümle son kayıt/.test(t) && !/yenilenmeli/.test(t), t);
  t = ciz({ min: null, kullanicilar: [{ kim: "u1", eposta: "a@x.test", surum: "yeni", son: simdi, sayi: 4 }] });
  ok("eski kayıt yok: onay mesajı", /eski sürümle kayıt görülmedi/.test(t), t);
  t = ciz({ min: 2, kullanicilar: [] });
  ok("min=2: durum kapalı, izin ver düğmesi", /kayıt yapması:\s*kapalı/.test(t) && div.querySelector('[data-act="istemciMinAyarla"][data-v="1"]'), t);
  ok("JS hatası yok", errs.length === 0, errs.join("|"));
  console.log(sonuc.join("\n")); console.log(hata ? "FAIL" : "TAMAM"); process.exit(hata ? 1 : 0);
}, 300);
