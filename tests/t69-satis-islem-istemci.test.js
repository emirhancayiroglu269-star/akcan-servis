// 029 satış: program satışı akcan_satis_kaydet ile tek işlemde kaydeder; ağ hatasında AYNI kimlikle yeniden dener
// (sunucu tekrarı kaydetmez); yetersiz stokta sepet korunur; yanıt önbelleğe yerleşir; fonksiyon yoksa (geri dönüş) 029
// öncesi yol (belge + stok kartı, 028 sürüm kontrolüyle) kullanılır; negatif stok için "yine de sat" seçeneği yok.
const { JSDOM } = require("jsdom");
const html = require("fs").readFileSync(require("path").join(__dirname, "..", "index.html"), "utf8");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const sonuc = []; let hata = 0; const ok = (a, k, d) => { sonuc.push((k ? "OK   " : "HATA ") + a + (d !== undefined && !k ? " :: " + d : "")); if (!k) hata++; };
  const dom = new JSDOM(html, { runScripts: "dangerously", url: "https://x.test/#satis", pretendToBeVisual: true });
  const w = dom.window; w.scrollTo = () => {}; const errs = []; w.addEventListener("error", (e) => errs.push(e.message));
  await sleep(150);
  const T = w.__test, S = T.S, UI = T.getUI(), d = w.document;
  T.setRol("yonetici"); T.setMod("bulut");
  S.stok.P1 = { id: "P1", ad: "Fren balatası", tur: "urun", satis: 100, kdv: 20, miktar: { Sultanbeyli: 3 }, hareketler: [], _surum: 4 };
  const cagri = []; let davranis = [];
  const upsertler = [];
  T.setSb({
    rpc: async (ad, arg) => {
      if (ad !== "akcan_satis_kaydet") return { data: null, error: null };
      cagri.push(JSON.parse(JSON.stringify(arg.p_satis)));
      const b = davranis.shift() || "ok";
      if (b === "ag") throw new TypeError("Failed to fetch");
      if (b === "ag2") return { data: null, error: { message: "FetchError: network timeout" } };
      if (b === "stok") return { data: null, error: { message: "AKCAN_STOK_YETERSIZ: Yetersiz stok, satış kaydedilmedi. Fren balatası: Sultanbeyli deposunda 0, istenen 1" } };
      if (b === "yok") return { data: null, error: { code: "PGRST202", message: "Could not find the function public.akcan_satis_kaydet(p_satis) in the schema cache" } };
      const s = arg.p_satis, tekrar = b === "tekrar";
      return { data: { tekrar, satis: Object.assign({}, s, { no: "STS-SUNUCU-07", stokEtkisi: { "P1|Sultanbeyli": 1 }, _surum: 1 }), stoklar: tekrar ? [] : [{ id: "P1", data: Object.assign({}, S.stok.P1, { miktar: { Sultanbeyli: 2 }, _surum: 5 }) }] }, error: null };
    },
    from: () => ({ upsert: (row) => { upsertler.push(row); const r = { data: [{ data: Object.assign({}, row.data, { _surum: (row.data._surum || 0) + 1 }) }], error: null }; return { select: async () => r, then: (a, b) => Promise.resolve(r).then(a, b) }; },
      select: () => { const z = { eq: () => z, maybeSingle: async () => ({ data: null, error: null }) }; return z; } }),
    channel: () => ({ on: () => ({ subscribe: () => {} }) }),
  });
  const sepet = (adet = 1) => { UI.sepet = [{ tip: "parca", stokId: "P1", ad: "Fren balatası", adet, fiyat: 100, kdv: 20 }]; UI.satisYontem = "Nakit"; UI.satisDepo = "Sultanbeyli"; UI.satisMusteri = ""; UI.satisIndirim = 0; UI.satisOdemeler = []; };
  const sat = async () => { await T.ACT.satisTamamla(); await sleep(30); };
  const toastMetni = () => (d.querySelector("#toast") || d.body).textContent;

  // 1) Başarılı satış: tek çağrı, sunucunun numarası ve stok kartı önbelleğe yerleşti
  sepet(1); await sat();
  ok("1. satış sunucu fonksiyonuyla kaydedildi (tek çağrı, doğrudan belge/stok yazımı yok)", cagri.length === 1 && upsertler.length === 0, JSON.stringify(upsertler));
  const id1 = cagri[0].id;
  ok("   satış ve stok kartı sunucu yanıtından önbelleğe yerleşti", S.satislar[id1] && S.satislar[id1].no === "STS-SUNUCU-07" && S.stok.P1.miktar.Sultanbeyli === 2 && S.stok.P1._surum === 5);
  ok("   sepet temizlendi, sunucunun numarası bildirildi", UI.sepet.length === 0 && /STS-SUNUCU-07 tamamlandı/.test(toastMetni()), toastMetni());

  // 2) Ağ hatası: aynı kimlikle yeniden denenir (sunucu tekrarı kaydetmez)
  cagri.length = 0; davranis = ["ag", "ag2", "ok"]; sepet(1); await sat(); await sleep(2600);
  ok("2. ağ hatasında aynı satış kimliğiyle yeniden denendi", cagri.length === 3 && new Set(cagri.map((c) => c.id)).size === 1, JSON.stringify(cagri.map((c) => c.id)));
  ok("   sonunda kaydedildi ve sepet temizlendi", UI.sepet.length === 0);

  // 3) Üç deneme de başarısız: sepet kalır; kullanıcı tekrar basınca AYNI kimlik gider, sunucu "tekrar" derse ikinci kayıt yok
  cagri.length = 0; davranis = ["ag", "ag", "ag"]; sepet(1); await sat(); await sleep(2600);
  ok("3. bağlantı yokken sepet korunuyor", UI.sepet.length === 1 && cagri.length === 3);
  const id3 = cagri[0].id; davranis = ["tekrar"]; await sat();
  ok("   tekrar basınca aynı kimlik gönderildi; sunucu zaten kayıtlı dedi, kullanıcıya bildirildi", cagri[cagri.length - 1].id === id3 && /zaten kaydedilmişti/.test(toastMetni()) && UI.sepet.length === 0, toastMetni());

  // 4) Sunucu yetersiz stok derse: sepet korunur, açıklayıcı mesaj
  cagri.length = 0; davranis = ["stok"]; sepet(1); await sat();
  ok("4. sunucu yetersiz stok dedi: sepet korundu, mesaj gösterildi, yeniden deneme yok", UI.sepet.length === 1 && cagri.length === 1 && /Yetersiz stok/.test(toastMetni()), toastMetni());

  // 5) Programdaki miktar yetmiyorsa sunucuya hiç gidilmez, "yine de sat" seçeneği yok
  cagri.length = 0; sepet(5); await sat();
  ok("5. negatif stok: satış engellendi, onay penceresi yok, sunucuya gidilmedi", cagri.length === 0 && UI.sepet.length === 1 && /yetersiz stok/i.test(toastMetni()) && !d.querySelector(".onay, #onay[open]"), toastMetni());

  // 6) Geri dönüş: sunucuda fonksiyon yoksa 029 öncesi yol (önce belge, sonra stok kartı; sürümle)
  const onceSurum = S.stok.P1._surum;
  cagri.length = 0; davranis = ["yok"]; sepet(1); await sat();
  const cols = upsertler.map((u) => u.col);
  ok("6. fonksiyon yoksa eski yol: önce satış belgesi, sonra stok kartı yazıldı", cols[0] === "satislar" && cols.includes("stok") && UI.sepet.length === 0, JSON.stringify(cols));
  ok("   eski yolda stok kartı önbellekteki sürümle gönderildi (028)", upsertler.find((u) => u.col === "stok").data._surum === onceSurum && upsertler.find((u) => u.col === "stok").data._istemci === 2, JSON.stringify(upsertler.find((u) => u.col === "stok").data));

  ok("sayfa hatası yok", errs.length === 0, errs.join(" | "));
  console.log(sonuc.join("\n"));
  if (hata) { console.log("FAIL " + hata); process.exit(1); }
  console.log("✓ t69 satış istemcisi (029)");
  process.exit(0);
})();
