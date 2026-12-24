// Raporlar veri kaynağı (036): AKCAN programı / BizimHesap / ikisi birden ayrı seçilir ve her kart kaynağını söyler.
// Birleşikte BizimHesap'a gönderilmiş program belgesi bir kez sayılır; "Yalnız AKCAN programı"nda giderler tüm şirketin
// olduğu için net kâr hesaplanmaz; kalemleri okunmamış BizimHesap belgeleri ciroda görünür, kâra girmez; yerel modda eskisi gibi.
const { JSDOM } = require("jsdom");
const html = require("fs").readFileSync(require("path").join(__dirname, "..", "index.html"), "utf8");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const sonuc = []; let hata = 0; const ok = (a, k, d) => { sonuc.push((k ? "OK   " : "HATA ") + a + (d !== undefined && !k ? " :: " + d : "")); if (!k) hata++; };
  const dom = new JSDOM(html, { runScripts: "dangerously", url: "https://x.test/#panel", pretendToBeVisual: true });
  const w = dom.window; w.scrollTo = () => {}; const errs = []; w.addEventListener("error", (e) => errs.push(e.message));
  await sleep(150);
  const T = w.__test, S = T.S, d = w.document, A = T.ACT;
  const t0 = new w.Date(); t0.setDate(5); t0.setHours(12, 0, 0, 0); const t = t0.getTime();
  const tl = (n) => n.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  // Program: biri BizimHesap'a gönderilmiş (G-GIDEN), biri yalnız programda; 1 gider
  S.satislar.s1 = { id: "s1", no: "STS-1", tarih: t, depo: "Sultanbeyli", bhGuid: "g-giden", kalemler: [{ tip: "parca", ad: "Balata", adet: 1, fiyat: 1000 }] };
  S.satislar.s2 = { id: "s2", no: "STS-2", tarih: t, depo: "Sultanbeyli", kalemler: [{ tip: "parca", ad: "Filtre", adet: 1, fiyat: 500 }] };
  S.giderler.g1 = { id: "g1", tarih: t, kategori: "Kira", tutar: 20000, aciklama: "Dükkan" };
  const cagri = [];
  T.setSb({ rpc: async (ad, arg) => { cagri.push([ad, arg]); if (ad === "akcan_rapor_bh") return { data: {
    belge: 40, toplam: 120000, net: 90000, kdv: 18000, kalemli_toplam: 108000, kar: 30000, bilinen_net: 80000, maliyetsiz_net: 10000,
    detaysiz_belge: 3, detaysiz_toplam: 12000, iptal_belge: 2, programdan: ["G-GIDEN"], gunluk: [], son_okuma: "2026-12-24T08:27:00Z" }, error: null };
    return { data: [], error: null }; } });
  const metin = () => d.querySelector("#main").textContent;
  const git = async () => { w.location.hash = "#panel"; await sleep(40); w.location.hash = "#raporlar"; await sleep(150); };
  const kutu = (k) => [...d.querySelectorAll(".tile")].find((x) => x.querySelector(".k") && x.querySelector(".k").textContent.startsWith(k));
  const deger = (k) => { const x = kutu(k); return x ? x.querySelector(".v").textContent : null; };

  // 1. Yerel mod: tek kaynak program; seçici yok, net kâr var, BizimHesap isteği yok
  T.setRol("yonetici"); T.setMod("yerel"); await git();
  ok("1. yerel mod: kaynak seçici yok, BizimHesap isteği yok", !/Veri kaynağı:/.test(metin()) && !cagri.length);
  ok("   yerel mod: net kâr hesaplanır (tek kaynak)", !!d.getElementById("net-kar-dokum") && deger("Vergi öncesi net kâr") !== "–");

  // 2. Bulut + yönetici: varsayılan birleşik
  T.setMod("bulut"); await git(); await sleep(100);
  ok("2. bulut: seçici görünür, varsayılan AKCAN + BizimHesap", /Veri kaynağı:/.test(metin()) && d.querySelector('[data-act="raporKaynak"][data-v="birlesik"]').classList.contains("on"));
  ok("   akcan_rapor_bh dönem tarihleriyle çağrıldı", cagri.some((c) => c[0] === "akcan_rapor_bh" && /^\d{4}-\d\d-01$/.test(c[1].p_bas) && /^\d{4}-\d\d-01$/.test(c[1].p_bit)), JSON.stringify(cagri));
  // BizimHesap'a gönderilen s1 çift sayılmaz: 120.000 + s2 (500 KDV hariç → KDV dahil)
  const ciro = deger("Toplam ciro (KDV dahil)");
  ok("   ciro = BizimHesap 120.000 + yalnız programdaki belge (gönderilen belge bir kez)", ciro && !ciro.includes(tl(120000 + 1000 + 500)) && !ciro.includes(tl(120000 + 1200 + 600)) && (ciro.includes(tl(120500)) || ciro.includes(tl(120600))), ciro);
  ok("   perakende kutusu yalnız programdaki 1 satış", /Perakende \(1 satış\)/.test(metin()));
  ok("   BizimHesap satış kutusu (40 belge)", deger("BizimHesap satışları (40 belge)") && deger("BizimHesap satışları (40 belge)").includes(tl(120000)));
  ok("   kaynak notu: kalemsiz belgeler ve maliyetsiz satış açıklanıyor, programdan gönderilen bir kez", /3 belge/.test(d.getElementById("rapor-kaynak-not").textContent) && /bir kez sayıldı/.test(metin()) && /kârı hesaplanmadı/.test(metin()));
  ok("   net kâr dökümünde iki brüt kâr satırı ayrı, BizimHesap kârı dahil", /Brüt kâr · AKCAN programı/.test(d.getElementById("net-kar-dokum").textContent) && d.getElementById("net-kar-dokum").textContent.includes(tl(30000)));
  ok("   kartlarda kaynak etiketi (günlük ciro, parçalar programdan; gider dağılımı giderlerden)", [...d.querySelectorAll("h2")].some((h) => /^Günlük ciro/.test(h.textContent) && /AKCAN programı/.test(h.textContent)) && [...d.querySelectorAll("h2")].some((h) => /^Gider dağılımı/.test(h.textContent) && /Giderler/.test(h.textContent)));

  // 3. Yalnız AKCAN programı: net kâr hesaplanmaz, uyarı
  await A.raporKaynak({ v: "program" }); await sleep(60);
  ok("3. yalnız program: uyarı ve net kâr yok", /bu yüzden net kâr bu kaynakta hesaplanmaz/.test(metin()) && !d.getElementById("net-kar-dokum") && deger("Vergi öncesi net kâr") === "–");
  ok("   program belgelerinin ikisi de sayılır; BizimHesap kutusu yok", /Perakende \(2 satış\)/.test(metin()) && !kutu("BizimHesap satışları"));

  // 4. Yalnız BizimHesap
  await A.raporKaynak({ v: "bh" }); await sleep(60);
  ok("4. yalnız BizimHesap: ciro 120.000, program kutuları yok", deger("Toplam ciro (KDV dahil)").includes(tl(120000)) && !kutu("Perakende") && !kutu("Servis"));
  ok("   net kâr = BizimHesap kârı − giderler", d.getElementById("net-kar-dokum") && deger("Vergi öncesi net kâr").includes(tl(10000)), deger("Vergi öncesi net kâr"));

  // 5. Hata: uyarı ve döngü yok
  T.setSb({ rpc: async () => ({ data: null, error: { message: "Yetkisiz." } }) }); T.BHV && Object.keys(T.BHV).forEach((k) => delete T.BHV[k]);
  await A.raporKaynak({ v: "birlesik" }); await sleep(150);
  ok("5. BizimHesap okunamazsa açık uyarı", /BizimHesap satışları alınamadı/.test(metin()));

  // 6. Kasiyer bulutta: seçici yok, istek yok (yalnız program)
  T.setRol("kasiyer"); cagri.length = 0; await git();
  ok("6. yönetici olmayan: kaynak seçici yok", !/Veri kaynağı:/.test(metin()));
  ok("hata yok", !errs.length, errs.join(" | "));
  console.log(sonuc.join("\n")); if (hata) { console.log(hata + " hata"); process.exit(1); } console.log("t78 TAMAM"); process.exit(0);
})();
