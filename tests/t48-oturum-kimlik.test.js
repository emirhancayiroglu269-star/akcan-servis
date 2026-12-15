// "Açık oturumu teknik olarak doğrula": istemcide sabit kimlik listesi yok; rol sunucudaki UID kaydından (akcan_rol)
// okunur, kullanıcı listesindeki UID kaydıyla karşılaştırılır. Hiçbir yazma yapılmaz.
const { JSDOM } = require("jsdom");
const html = require("fs").readFileSync(require("path").join(__dirname, "..", "index.html"), "utf8");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const sonuc = []; let hata = 0; const ok = (a, k, d) => { sonuc.push((k ? "OK   " : "HATA ") + a + (d !== undefined ? " :: " + d : "")); if (!k) hata++; };
  const dom = new JSDOM(html, { runScripts: "dangerously", url: "https://x.test/#panel", pretendToBeVisual: true });
  const w = dom.window; w.scrollTo = () => {}; const errs = []; w.addEventListener("error", (e) => errs.push(e.message));
  await sleep(150);
  const T = w.__test, A = T.ACT, d = w.document;
  const UID = "11111111-2222-4333-8444-555555555555";
  let rol = "yonetici", yazma = 0;
  T.setSb({
    auth: { getUser: async () => ({ data: { user: { id: UID, email: "test@ornek.test" } }, error: null }) },
    rpc: async (ad) => (ad === "akcan_rol" ? { data: rol, error: null } : { data: null, error: null }),
    from: () => { yazma++; return { upsert: async () => ({}), delete: () => ({ eq: () => ({}) }) }; },
  });
  const kutu = d.createElement("div"); kutu.id = "oturum-kimlik-sonuc"; d.body.appendChild(kutu);
  const sonucMetni = () => d.getElementById("oturum-kimlik-sonuc").textContent;

  T.setAY({ kullanicilar: { liste: [{ uid: UID, rol: "yonetici", eposta: "test@ornek.test" }] } });
  await A.oturumKimlikDogrula({}, null);
  ok("UID kaydı + sunucu rolü uyumlu → başarılı", /TEKNİK DOĞRULAMA BAŞARILI/.test(sonucMetni()) && /11111111…/.test(sonucMetni()), sonucMetni());
  ok("   tam UID ekranda gösterilmiyor", !sonucMetni().includes(UID));

  rol = "yok";
  await A.oturumKimlikDogrula({}, null);
  ok("sunucuda rol kaydı yok → eşleşme yok", /EŞLEŞME YOK/.test(sonucMetni()), sonucMetni());

  rol = "kasiyer";
  await A.oturumKimlikDogrula({}, null);
  ok("sunucu rolü ile kullanıcı listesi uyuşmuyor → eşleşme yok", /EŞLEŞME YOK/.test(sonucMetni()) && /uyuşmuyor/.test(sonucMetni()), sonucMetni());

  ok("doğrulama hiçbir yazma yapmıyor", yazma === 0, yazma);
  ok("sayfa hatası yok", errs.length === 0, errs.join(" | "));
  console.log(sonuc.join("\n"));
  if (hata) { console.log("FAIL " + hata); process.exit(1); }
  console.log("✓ t48 oturum kimliği sunucu UID/rol kaydıyla doğrulanıyor");
  process.exit(0);
})();
