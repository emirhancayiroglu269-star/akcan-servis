// 032 iş emri: program iş emrini akcan_is_emri_kaydet ile tek işlemde kaydeder (iş emri + stok kartları); ağ hatasında
// AYNI _islem ile yeniden dener; çakışmada önbellek ve form korunur, kurtarma kopyası alınır; eksiye düşen stok bildirilir;
// fonksiyon yoksa (geri dönüş) 032 öncesi yol (önce iş emri, sonra stok kartı) kullanılır.
const { JSDOM } = require("jsdom");
const html = require("fs").readFileSync(require("path").join(__dirname, "..", "index.html"), "utf8");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const sonuc = []; let hata = 0; const ok = (a, k, d) => { sonuc.push((k ? "OK   " : "HATA ") + a + (d !== undefined && !k ? " :: " + d : "")); if (!k) hata++; };
  const dom = new JSDOM(html, { runScripts: "dangerously", url: "https://x.test/#isler", pretendToBeVisual: true });
  const w = dom.window; w.scrollTo = () => {}; const errs = []; w.addEventListener("error", (e) => errs.push(e.message));
  await sleep(150);
  const T = w.__test, S = T.S, d = w.document;
  T.setRol("yonetici"); T.setMod("bulut");
  S.stok.P1 = { id: "P1", ad: "Fren balatası", tur: "urun", miktar: { Sultanbeyli: 3 }, hareketler: [], _surum: 4 };
  const cagri = [], upsertler = []; let davranis = [];
  T.setSb({
    rpc: async (ad, arg) => {
      if (ad !== "akcan_is_emri_kaydet") return { data: null, error: null };
      cagri.push(JSON.parse(JSON.stringify(arg.p_is)));
      const b = davranis.shift() || "ok", p = arg.p_is;
      if (b === "ag") throw new TypeError("Failed to fetch");
      if (b === "cakisma") return { data: null, error: { message: "AKCAN_CAKISMA: Bu kayıt başka bir cihazda değiştirildi" } };
      if (b === "yok") return { data: null, error: { code: "PGRST202", message: "Could not find the function public.akcan_is_emri_kaydet(p_is) in the schema cache" } };
      const kapali = ["Tamamlandı", "Teslim Edildi"].includes(p.durum);
      const eksi = b === "eksi" ? [{ id: "P1", ad: "Fren balatası", depo: "Sultanbeyli", miktar: -2 }] : [];
      return { data: { tekrar: false, is: Object.assign({}, p, { stokEtkisi: kapali ? { "P1|Sultanbeyli": 2 } : {}, _surum: (p._surum || 0) + 1 }),
        stoklar: kapali ? [{ id: "P1", data: Object.assign({}, S.stok.P1, { miktar: { Sultanbeyli: 1 }, _surum: 5 }) }] : [], eksi }, error: null };
    },
    from: () => ({ upsert: (row) => { upsertler.push(row); const r = { data: [{ data: Object.assign({}, row.data, { _surum: (row.data._surum || 0) + 1 }) }], error: null }; return { select: async () => r, then: (a, b) => Promise.resolve(r).then(a, b) }; },
      select: () => { const z = { eq: () => z, maybeSingle: async () => ({ data: { data: { id: "IE1", no: "SRV-1", durum: "İşlemde", kalemler: [], _surum: 9 } }, error: null }) }; return z; } }),
    channel: () => ({ on: () => ({ subscribe: () => {} }) }),
  });
  const ie = (durum, ek = {}) => Object.assign({ id: "IE1", no: "SRV-1", plaka: "34ABC123", durum, depo: "Sultanbeyli", indirim: 0, tahsilatlar: [], dis: {},
    kalemler: [{ tip: "parca", stokId: "P1", ad: "Fren balatası", adet: 2, fiyat: 100, kdv: 20 }] }, ek);
  const toastMetni = () => (d.querySelector("#toast") || d.body).textContent;

  // 1) Tamamlandı: tek çağrı, doğrudan belge/stok yazımı yok, yanıt önbelleğe
  await T.isKaydetVeri(ie("Tamamlandı"), true);
  ok("1. iş emri sunucu fonksiyonuyla kaydedildi (tek çağrı, doğrudan iş emri/stok yazımı yok)", cagri.length === 1 && upsertler.length === 0, JSON.stringify(upsertler.map((u) => u.col)));
  ok("   _istemci 2 ve _islem kimliği gönderildi", cagri[0]._istemci === 2 && typeof cagri[0]._islem === "string" && cagri[0]._islem.length > 5);
  ok("   iş emri ve stok kartı sunucu yanıtından önbelleğe yerleşti", S.isemirleri.IE1._surum === 1 && S.isemirleri.IE1.stokEtkisi["P1|Sultanbeyli"] === 2 && S.stok.P1.miktar.Sultanbeyli === 1 && S.stok.P1._surum === 5);

  // 2) Önbellekteki sürüm gönderilir; ağ hatasında aynı _islem ile yeniden denenir
  cagri.length = 0; davranis = ["ag", "ag", "ok"];
  await T.isKaydetVeri(ie("Teslim Edildi"), true);
  ok("2. formda sürüm yoksa önbellekteki sürüm gönderildi (028)", cagri[0]._surum === 1, cagri[0]._surum);
  ok("   ağ hatasında aynı _islem ile 3 deneme", cagri.length === 3 && new Set(cagri.map((c) => c._islem)).size === 1, JSON.stringify(cagri.map((c) => c._islem)));
  ok("   sonuçta kaydedildi", S.isemirleri.IE1.durum === "Teslim Edildi" && S.isemirleri.IE1._surum === 2);

  // 3) Çakışma: önbellek sunucudaki hâle döner, kurtarma kopyası alınır, hata kullanıcıya gider; stok kartı yazılmaz
  cagri.length = 0; davranis = ["cakisma"]; let hataMsg = "";
  try { await T.isKaydetVeri(ie("İşlemde", { not: "çakışan değişiklik" }), true); } catch (e) { hataMsg = e.message; }
  let kur = []; try { kur = JSON.parse(w.localStorage.getItem("akcan_kurtarma") || "[]"); } catch (e) {}
  ok("3. çakışmada hata döndü, yeniden deneme yok", /AKCAN_CAKISMA/.test(hataMsg) && cagri.length === 1, hataMsg);
  ok("   önbellek sunucudaki güncel hâle geldi, değişiklik kurtarma listesinde", S.isemirleri.IE1._surum === 9 && kur.some((x) => x.col === "isemirleri" && x.id === "IE1" && x.obj.not === "çakışan değişiklik"), JSON.stringify(S.isemirleri.IE1));
  ok("   doğrudan stok yazımı yapılmadı", upsertler.length === 0);
  cagri.length = 0; davranis = ["ok"];
  await T.isKaydetVeri(ie("İşlemde"), true);
  ok("   kullanıcı uyarıyı gördükten sonra yeniden kaydedince güncel sürümle (9) gönderildi ve kurtarma kopyası silindi",
    cagri[0]._surum === 9 && !JSON.parse(w.localStorage.getItem("akcan_kurtarma") || "[]").some((x) => x.id === "IE1"), cagri[0]._surum);

  // 4) Eksiye düşen stok bildirilir
  davranis = ["eksi"]; await T.isKaydetVeri(ie("Tamamlandı"), true); await sleep(1400);
  ok("4. eksiye düşen stok kullanıcıya bildirildi", /Stok eksiye düştü: Fren balatası \(Sultanbeyli: -2\)/.test(toastMetni()), toastMetni());

  // 5) Geri dönüş: fonksiyon yoksa eski yol (önce iş emri, sonra stok kartı)
  cagri.length = 0; davranis = ["yok"]; S.stok.P1 = Object.assign({}, S.stok.P1, { miktar: { Sultanbeyli: 3 } });
  const r = JSON.parse(JSON.stringify(S.isemirleri.IE1)); r.durum = "İşlemde";
  await T.isKaydetVeri(r, true);
  const cols = upsertler.map((u) => u.col);
  ok("5. fonksiyon yoksa eski yol: önce iş emri, sonra stok kartı", cols[0] === "isemirleri" && cols.includes("stok"), JSON.stringify(cols));
  ok("   eski yolda stok geri eklendi (3 → 5)", S.stok.P1.miktar.Sultanbeyli === 5, JSON.stringify(S.stok.P1.miktar));

  ok("sayfa hatası yok", errs.length === 0, errs.join(" | "));
  console.log(sonuc.join("\n"));
  if (hata) { console.log("FAIL " + hata); process.exit(1); }
  console.log("✓ t72 iş emri istemcisi (032)"); process.exit(0);
})();
