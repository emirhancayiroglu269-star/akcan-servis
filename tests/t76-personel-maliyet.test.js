// Personel bazında maliyet: BizimHesap "Maaş/prim hakedişi <ad>" giderleri kişiye bağlanır (kart adı, "giderlerde geçen ad"
// ya da tam kelime öneki); adı olmayan SGK/4A prim kişiye dağıtılmamış satırına gider; kişi toplamı + dağıtılmamış = net kârdaki
// personel satırı (çift sayım yok). Programdaki avans/ödeme/kesinti kişi satırında görünür ama hakedişe eklenmez.
// Kartı olmayan kişiler ve BizimHesap personel listesi "Kart aç" önerisi olarak çıkar; kart açınca bağlanır.
const { JSDOM } = require("jsdom");
const html = require("fs").readFileSync(require("path").join(__dirname, "..", "index.html"), "utf8");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const sonuc = []; let hata = 0; const ok = (a, k, d) => { sonuc.push((k ? "OK   " : "HATA ") + a + (d !== undefined && !k ? " :: " + d : "")); if (!k) hata++; };
  const dom = new JSDOM(html, { runScripts: "dangerously", url: "https://x.test/#panel", pretendToBeVisual: true });
  const w = dom.window; w.scrollTo = () => {}; const errs = []; w.addEventListener("error", (e) => errs.push(e.message));
  await sleep(150);
  const T = w.__test, S = T.S, d = w.document, A = T.ACT;
  T.setRol("yonetici");
  const t0 = new w.Date(); t0.setDate(5); t0.setHours(12, 0, 0, 0); const t = t0.getTime();
  const gid = (id, kategori, tutar, aciklama) => { S.giderler[id] = { id, tarih: t, kategori, tutar, aciklama }; };
  gid("g1", "Maaş", 58500, "Maaş/prim hakedişi Emirhan Çayıroğlu");
  gid("g2", "Maaş", 15000, "Maaş/prim hakedişi ENES");
  gid("g3", "Maaş", 6000, "Maaş/prim hakedişi HAMZA GÖKTAŞ");
  gid("g4", "Vergi/SSK", 9000, "4A PRİM BORCU");
  gid("g5", "Maaş", 4000, "YUSUF MAAŞ 15 GÜNLÜK");
  gid("g6", "Kira", 20000, "Dükkan");
  ok("1. ad ayrıştırma", T.giderPersonelAdi(S.giderler.g1) === "Emirhan Çayıroğlu" && T.giderPersonelAdi(S.giderler.g5) === "YUSUF" && T.giderPersonelAdi(S.giderler.g4) === "" && T.giderPersonelAdi(S.giderler.g6) === "");
  const b = new w.Date(t0.getFullYear(), t0.getMonth(), 1).getTime(), e = new w.Date(t0.getFullYear(), t0.getMonth() + 1, 1).getTime();
  let PM = T.personelMaliyet(b, e);
  ok("2. kart yokken: 4 kişi kartsız satır, 4A prim dağıtılmamış", PM.rows.length === 4 && PM.rows.every((x) => !x.personelId) && PM.dagitilmamis === 9000, JSON.stringify(PM.rows.map((x) => [x.ad, x.hakedis])));
  const NK = T.netKarHesap(0, Object.values(S.giderler));
  ok("   kişi toplamı + dağıtılmamış = net kârdaki personel satırı (92.500)", PM.toplam === NK.personel && PM.toplam === 92500, PM.toplam + " / " + NK.personel);

  // Kartlar: Emirhan (aynı ad, büyük/küçük harf farkı), Enes (kartta tam ad; giderde yalnız "ENES" → önek), Hamza (giderlerde geçen ad)
  S.personel.p1 = { id: "p1", ad: "EMİRHAN ÇAYIROĞLU", aktif: true, maas: 58500, hareketler: [{ id: "h1", t, tur: "Avans", tutar: 10000 }, { id: "h2", t, tur: "Maaş ödemesi", tutar: 48500 }, { id: "h3", t, tur: "Kesinti", tutar: 500 }] };
  S.personel.p2 = { id: "p2", ad: "Enes Yılmaz", aktif: true, hareketler: [] };
  S.personel.p3 = { id: "p3", ad: "Hamza G.", giderAdlari: "Hamza Göktaş", aktif: true, hareketler: [] };
  PM = T.personelMaliyet(b, e);
  const r = (id) => PM.rows.find((x) => x.personelId === id) || {};
  ok("3. Emirhan kartına bağlandı; programdaki avans+maaş ödemesi 'ödenen', kesinti ayrı; hakediş değişmedi", r("p1").hakedis === 58500 && r("p1").odenen === 58500 && r("p1").kesinti === 500, JSON.stringify(r("p1")));
  ok("   'ENES' tam kelime önekiyle Enes Yılmaz kartına bağlandı", r("p2").hakedis === 15000);
  ok("   'giderlerde geçen ad' ile Hamza kartına bağlandı", r("p3").hakedis === 6000);
  ok("   YUSUF kartsız kaldı; toplam yine 92.500 (programdaki ödemeler eklenmedi)", PM.rows.some((x) => !x.personelId && x.ad === "YUSUF" && x.hakedis === 4000) && PM.toplam === 92500, PM.toplam);

  // Raporlar ekranında kişi bazında kart ve personel satırı eşitliği
  w.location.hash = "#raporlar"; await sleep(200);
  const kart = d.getElementById("personel-maliyet"), net = d.getElementById("net-kar-dokum");
  const tl = (n) => n.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  ok("4. raporlarda kişi bazında personel maliyeti kartı", !!kart && /EMİRHAN ÇAYIROĞLU/.test(kart.textContent) && /YUSUF/.test(kart.textContent) && /personel kartı yok/.test(kart.textContent), kart && kart.textContent.slice(0, 300));
  ok("   toplam personel gideri = net kâr dökümündeki personel satırı", kart.textContent.includes(tl(92500)) && net.textContent.includes(tl(92500)));

  // Personel sayfası: öneriler ve kart açma
  delete S.personel.p3;
  w.location.hash = "#personel"; await sleep(200);
  const oneri = d.getElementById("personel-oneri");
  ok("5. personel sayfasında kartı olmayanlar önerildi (HAMZA GÖKTAŞ, YUSUF)", !!oneri && /HAMZA GÖKTAŞ/.test(oneri.textContent) && /YUSUF/.test(oneri.textContent) && !/Enes/i.test(oneri.textContent), oneri && oneri.textContent);
  const btn = [...oneri.querySelectorAll('[data-act="perYeni"]')].find((x) => x.dataset.ad === "HAMZA GÖKTAŞ"); btn.click(); await sleep(60);
  ok("   'Kart aç' adı ve giderlerde geçen adı doldurdu", d.getElementById("p-ad").value === "HAMZA GÖKTAŞ" && d.getElementById("p-gad").value === "HAMZA GÖKTAŞ");
  // BizimHesap listesinden öneri (Aktaran'ın okuduğu metin)
  T.setSb({ from: (tb) => ({ select: () => ({ eq: async () => ({ data: tb === "bh_veri" ? [{ id: "BH1", data: { kayit: { s0: "HAMZA GÖKTAŞ ÇIRAK -6.000,00 TL" } } }, { id: "BH2", data: { kayit: { s0: "ENES SERVİS USTA -15.333,33 TL" } } }] : [], error: null }) }) }), channel: () => ({ on: () => ({ subscribe: () => {} }) }) });
  A.kapat(); T.setMod("bulut"); await A.perOneriGetir(); await sleep(60);
  const O = T.personelOneriler();
  ok("6. BizimHesap listesinden: HAMZA GÖKTAŞ adı ve görevi ayrıldı; ENES zaten kartlı (Enes Yılmaz) önerilmedi", O.bh.length === 1 && O.bh[0].ad === "HAMZA GÖKTAŞ" && O.bh[0].gorev === "ÇIRAK" && O.bh[0].bh === "BH1", JSON.stringify(O));
  ok("sayfa hatası yok", errs.length === 0, errs.join(" | "));
  console.log(sonuc.join("\n"));
  if (hata) { console.log("FAIL " + hata); process.exit(1); }
  console.log("✓ t76 personel maliyeti"); process.exit(0);
})();
