// Cihaz bildirimi (037): program sürümünü, sayfa özetini ve "yeni sürüm hazır" durumunu sunucuya bildirir; gereksiz tekrar
// yapmaz; en düşük sürüm bu cihazdan yüksekse yenileme uyarısı çıkar; hata kaydı etkilemez. Ayarlar › Cihaz sürümleri
// kartı bildirimi olmayan hesapları, yenilenmesi gereken ve farklı sürümdeki cihazları gösterir.
const { JSDOM } = require("jsdom");
const html = require("fs").readFileSync(require("path").join(__dirname, "..", "index.html"), "utf8");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const sonuc = []; let hata = 0; const ok = (a, k, d) => { sonuc.push((k ? "OK   " : "HATA ") + a + (d !== undefined && !k ? " :: " + d : "")); if (!k) hata++; };
  const dom = new JSDOM(html, { runScripts: "dangerously", url: "https://x.test/#panel", pretendToBeVisual: true });
  const w = dom.window; w.scrollTo = () => {}; w.fetch = async () => ({ ok: false }); const errs = []; w.addEventListener("error", (e) => errs.push(e.message));
  await sleep(150);
  const T = w.__test, d = w.document;
  const cagri = []; let yanit = { data: { min: 2 }, error: null };
  T.setSb({ rpc: async (ad, arg) => { cagri.push([ad, arg]); if (ad === "akcan_cihaz_bildir") { if (yanit === "at") throw new Error("ağ yok"); return yanit; } return { data: null, error: null }; } });
  const bil = () => cagri.filter((c) => c[0] === "akcan_cihaz_bildir");

  // Yerel modda / oturumsuz bildirim yok
  T.setMod("yerel"); await T.cihazBildir(true);
  ok("1. yerel modda bildirim yapılmaz", bil().length === 0);
  T.setMod("bulut"); T.setKullanici({ eposta: "", rol: "kasiyer" }); await T.cihazBildir(true);
  ok("   oturum (e-posta) yokken bildirim yapılmaz", bil().length === 0);

  T.setKullanici({ eposta: "kasa@x.test", rol: "kasiyer" }); T.setOzet(-12345);
  await T.cihazBildir(true);
  const a = bil()[0] && bil()[0][1].p;
  ok("2. bildirim: cihaz kimliği, istemci 2, sayfa özeti, güncel, ekran, cihaz etiketi", a && /^[A-Za-z0-9_-]{8,64}$/.test(a.cihaz) && a.istemci === 2 && a.ozet === "-12345" && a.guncel === true && a.ekran === "panel" && / · /.test(a.etiket), JSON.stringify(a));
  ok("   cihaz kimliği bu tarayıcıda saklanır (aynı kalır)", T.cihazKimlik() === a.cihaz && w.localStorage.getItem("akcan_cihaz") === a.cihaz);
  ok("   e-posta, kullanıcı kimliği gönderilmez (sunucu JWT'den alır)", !("kim" in a) && !JSON.stringify(a).includes("kasa@x.test"));
  await T.cihazBildir(false);
  ok("3. 5 dakika içinde aynı durum tekrar gönderilmez", bil().length === 1);
  ok("   en düşük sürüm 2 = bu cihaz: uyarı yok", !T.surumBant());

  // Yeni sürüm uyarısı çıkınca hemen bildirilir (guncel:false)
  yanit = { data: { min: 3 }, error: null }; await T.cihazBildir(true); await sleep(20);
  ok("4. en düşük sürüm bu cihazdan yüksek: yenileme uyarısı çıkar", !!T.surumBant() && /yeni sürümü hazır/.test(d.body.textContent));
  await sleep(20);
  const son = bil()[bil().length - 1][1].p;
  ok("   uyarı çıkınca 'güncel değil' olarak yeniden bildirilir", son.guncel === false, JSON.stringify(son));

  // Hata: sessiz
  yanit = "at"; let atti = false; try { await T.cihazBildir(true); } catch (e) { atti = true; }
  ok("5. ağ hatası sessizce yutulur", !atti && !errs.length, errs.join("|"));
  yanit = { data: null, error: { message: "x" } }; await T.cihazBildir(true);
  ok("   sunucu hatası sessizce yutulur", !errs.length);

  // Etiket
  ok("6. cihaz etiketi", T.cihazEtiket("Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36") === "Android · Chrome"
    && T.cihazEtiket("Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Version/18.1 Mobile/15E148 Safari/604.1") === "iPhone · Safari"
    && T.cihazEtiket("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36 Edg/131.0") === "Windows · Edge");

  // Kart
  T.setAY({ kullanicilar: { liste: [{ eposta: "usta@x.test", ad: "Usta Hamza" }, { eposta: "kasa@x.test", ad: "Kasa" }, { eposta: "yon@x.test", ad: "Yönetici" }, { eposta: "usta2@x.test", ad: "Usta Enes" }] } });
  T.setOzet(-1);
  T.istemciVeri({ min: 2, kullanicilar: [], hesaplar: [
      { kim: "u1", eposta: "usta@x.test", rol: "usta", son_giris: "2026-12-19T07:34:00Z" },
      { kim: "u2", eposta: "kasa@x.test", rol: "kasiyer", son_giris: "2026-12-24T09:53:00Z" },
      { kim: "u3", eposta: "yon@x.test", rol: "yonetici", son_giris: "2026-12-24T09:00:00Z" },
      { kim: "u4", eposta: "usta2@x.test", rol: "usta", son_giris: "2026-12-16T08:36:00Z" }],
    cihazlar: [
      { kim: "u2", eposta: "kasa@x.test", cihaz: "abc123", istemci: 2, ozet: "-1", guncel: true, ekran: "kasa", etiket: "Windows · Chrome", son: "2026-12-24T10:00:00Z" },
      { kim: "u3", eposta: "yon@x.test", cihaz: "def456", istemci: 2, ozet: "-1", guncel: true, ekran: "ayarlar", etiket: "Android · Chrome", son: "2026-12-24T10:00:00Z" },
      { kim: "u3", eposta: "yon@x.test", cihaz: "ghi789", istemci: 2, ozet: "-7", guncel: false, ekran: "panel", etiket: "Windows · Edge", son: "2026-12-24T08:00:00Z" },
      { kim: "u1", eposta: "usta@x.test", cihaz: "jkl012", istemci: 2, ozet: "-5", guncel: true, ekran: "usta", etiket: "Android · Samsung", son: "2026-12-24T07:00:00Z" }] });
  const k = d.createElement("div"); k.innerHTML = T.istemciKartHTML();
  const tab = k.querySelector("#cihaz-tablo"), txt = tab ? tab.textContent : "";
  ok("7. kartta cihaz tablosu: hesap adları ve cihaz etiketleri", !!tab && /Usta Hamza/.test(txt) && /Kasa/.test(txt) && /Android · Samsung/.test(txt) && /Windows · Edge/.test(txt), txt.slice(0, 300));
  ok("   bildirimi olmayan hesap 'bildirim yok' ve son giriş ile", k.querySelectorAll("tr.cihaz-yok").length === 1 && /Usta Enes/.test(k.querySelector("tr.cihaz-yok").textContent) && /bildirim yok/.test(k.querySelector("tr.cihaz-yok").textContent));
  ok("   yeni sürümü görüp yenilenmemiş cihaz 'yenilenmeli'", /yenilenmeli/.test(txt));
  ok("   farklı sayfa özeti 'farklı'", /farklı/.test(txt));
  ok("   özet: 3 cihaz/hesap doğrulanamadı", /3 cihaz\/hesap doğrulanamadı/.test(k.querySelector(".cihaz-sonuc").textContent), k.querySelector(".cihaz-sonuc").textContent);
  T.istemciVeri({ min: 2, kullanicilar: [], hesaplar: [{ kim: "u2", eposta: "kasa@x.test", rol: "kasiyer" }], cihazlar: [{ kim: "u2", cihaz: "abc123", istemci: 2, ozet: "-1", guncel: true, etiket: "Windows · Chrome", son: "2026-12-24T10:00:00Z" }] });
  k.innerHTML = T.istemciKartHTML();
  ok("   hepsi güncelse onay metni", /Bütün hesapların cihazları güncel/.test(k.textContent));
  T.istemciVeri({ min: 2, kullanicilar: [] }); k.innerHTML = T.istemciKartHTML();
  ok("   eski sunucu yanıtında (cihaz listesi yok) tablo çıkmaz, kart bozulmaz", !k.querySelector("#cihaz-tablo") && /Cihaz sürümleri/.test(k.textContent));
  ok("hata yok", !errs.length, errs.join(" | "));
  console.log(sonuc.join("\n")); if (hata) { console.log(hata + " hata"); process.exit(1); } console.log("t79 TAMAM"); process.exit(0);
})();
