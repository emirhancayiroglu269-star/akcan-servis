// bh-hareket (BizimHesap ekstre senkronu): sahte BizimHesap ve sahte veritabanıyla çalışma mantığı.
// Değişmeyen hareket yeniden yazılmaz, yeni/değişen/silinen ayrı sayılır, silme güvenliği, 502/503/504 tekrar,
// 429'da bekleme, okunamayan carinin sonraki çalışmada önce denenmesi, genel hatanın durum kaydına yazılması,
// başka fonksiyonların alanlarının (faturaKontrolSon, sayaç, bekleme) ezilmemesi, süre dolunca kaldığı yerden devam.
const path = require("path"), os = require("os"), fs = require("fs");
const esbuild = require("esbuild");
const kok = path.join(__dirname, "..");
const sonuc = []; let hata = 0;
const ok = (ad, kosul, det) => { sonuc.push((kosul ? "OK   " : "HATA ") + ad + (!kosul && det !== undefined ? " :: " + det : "")); if (!kosul) hata++; };

(async () => {
  const cikti = path.join(os.tmpdir(), "bh-hareket-calisma-" + process.pid + ".mjs");
  await esbuild.build({ entryPoints: [path.join(kok, "supabase/functions/bh-hareket/calisma.ts")], bundle: true, format: "esm", platform: "node", outfile: cikti, logLevel: "silent" });
  const C = await import(require("url").pathToFileURL(cikti).href);

  // ---- Sahte ortam ----
  function ortam({ saat = Date.UTC(2026, 11, 26, 9, 0) } = {}) {
    const db = new Map(); const k = (c, i) => c + "\u0000" + i;
    const o = {
      saat, cagri: [], upsert: 0, sil: [], putSayisi: 0,
      musteriler: [{ id: "C1", title: "PERAKENDE SATIŞ", balance: "0,00" }, { id: "C2", title: "Ali Usta", balance: "1.500,00" }, { id: "C3", title: "Veli Oto", balance: "200,00" }],
      ekstreler: {}, yanit: {}, araKanca: null,
      db,
      dok: (c, i) => db.get(k(c, i)) || null,
      koy: (c, i, d) => db.set(k(c, i), JSON.parse(JSON.stringify({ ...d, id: i }))),
    };
    const yanit = (status, body) => ({ status, ok: status >= 200 && status < 300, json: async () => body });
    o.d = {
      bhGet: async (yol) => {
        o.cagri.push(yol);
        const kuyruk = o.yanit[yol] || o.yanit[yol.replace(/\?.*$/, "")];
        if (kuyruk && kuyruk.length) { const s = kuyruk.shift(); if (s !== 200) return yanit(s, {}); }
        if (yol.startsWith("/b2b/customers")) return yanit(200, { resultCode: 1, data: { customers: o.musteriler } });
        const m = yol.match(/^\/b2b\/abstract\/(.+)$/);
        if (m) { if (o.araKanca) await o.araKanca(m[1]); return yanit(200, { resultCode: 1, data: { abstract: o.ekstreler[m[1]] || [] } }); }
        return yanit(404, {});
      },
      getDoc: async (c, i) => { const x = o.dok(c, i); return x ? JSON.parse(JSON.stringify(x)) : null; },
      putDoc: async (c, i, d) => { o.putSayisi++; o.koy(c, i, d); },
      allDocs: async (c) => [...db.entries()].filter(([kk]) => kk.startsWith(c + "\u0000")).map(([kk, v]) => ({ id: kk.split("\u0000")[1], data: JSON.parse(JSON.stringify(v)) })),
      upsertDocs: async (satirlar) => { o.upsert++; for (const s of satirlar) o.koy(s.col, s.id, s.data); },
      deleteDocs: async (c, idler) => { o.sil.push(...idler); for (const i of idler) db.delete(k(c, i)); },
      simdi: () => o.saat,
      bekle: async (ms) => { o.saat += ms; },
    };
    return o;
  }
  const hr = (id, tip, borc, alacak, tarih = "20.12.2026", not = "") => ({ id, type: tip, debit: borc, credit: alacak, trxdate: tarih, duedate: tarih, note: not, payment: alacak ? "Nakit" : "" });
  const hareketler = (o) => [...o.db.keys()].filter((x) => x.startsWith("bhhareket\u0000")).length;
  const H = (o) => o.dok("ayarlar", "bhhareket");
  // Seçimi testte belirlemek için: verilen carilerin bakiyesi "değişmiş" görünür, perakende cari yeniden okunur
  const zorla = (o, ...idler) => { const x = H(o) || {}; const b = { ...(x.bakiye || {}) }; for (const i of idler) b[i] = -12345; o.koy("ayarlar", "bhhareket", { ...x, bakiye: b, perakendeSon: idler.includes("C1") ? null : (x.perakendeSon || o.saat) }); };

  // 1. İlk çalışma
  let o = ortam();
  o.koy("musteriler", "M2", { ad: "Ali Usta", bhId: "C2" });
  o.ekstreler.C1 = [hr("H1", "Satış Faturası", "1.200,00", "0"), hr("H2", "Tahsilat", "0", "1.200,00")];
  o.ekstreler.C2 = [hr("H3", "Satış Faturası", "500,00", "0", "21.12.2026", "STS-261221-01 servis"), hr("H4", "Tahsilat", "0", "100,00"), hr("X1", "Açılış Bakiyesi", "1000", "0")];
  let r = await C.calistir(o.d, 5);
  let h = H(o);
  ok("1. ilk çalışma: satış/tahsilat hareketleri eklendi (açılış bakiyesi alınmadı)", r.ok && r.eklenen === 4 && hareketler(o) === 4 && !o.dok("bhhareket", "X1"), JSON.stringify(r));
  ok("   hareket içeriği (tutar, yön, program no, müşteri eşleşmesi)", (() => { const x = o.dok("bhhareket", "H3"); return x.tutar === 500 && x.yon === "borc" && x.programNo === "STS-261221-01" && x.musteriId === "M2"; })());
  ok("   çalışma özeti: başlangıç, bitiş, sayılar, son başarılı, durum tamam", h.durum === "tamam" && h.hata === null && h.calisma.basla > 0 && h.calisma.bitis >= h.calisma.basla && h.calisma.eklenen === 4 && h.calisma.guncellenen === 0 && h.calisma.silinen === 0 && h.calisma.atlanan === 0 && h.calisma.hata === 0 && h.sonBasarili === h.calisma.bitis && h.yazilan === 4, JSON.stringify(h.calisma));
  ok("   okunan carilerin bakiyesi tutuldu (ilk çalışmada perakende + sıradaki cari)", h.bakiye.C1 === 0 && h.bakiye.C2 === 1500 && h.bakiye.C3 === undefined, JSON.stringify(h.bakiye));

  // 2. Aynı veriyle tekrar: değişmeyen yeniden yazılmaz, mükerrer yok
  const u0 = o.upsert;
  zorla(o, "C1", "C2"); r = await C.calistir(o.d, 5); h = H(o);
  ok("2. aynı senkron iki kez: hiçbir hareket yeniden yazılmadı, mükerrer kayıt yok", r.ok && o.upsert === u0 && r.yazilan === 0 && r.atlanan === 4 && hareketler(o) === 4, JSON.stringify(r));
  ok("   özet: atlanan 4, eklenen/güncellenen 0", h.calisma.atlanan === 4 && h.calisma.eklenen === 0 && h.calisma.guncellenen === 0);

  // 3. Tutar değişti → güncellenen
  o.ekstreler.C2[0] = hr("H3", "Satış Faturası", "550,00", "0", "21.12.2026", "STS-261221-01 servis");
  zorla(o, "C2"); r = await C.calistir(o.d, 5);
  ok("3. değişen hareket güncellendi (eklenen değil)", r.guncellenen === 1 && r.eklenen === 0 && o.dok("bhhareket", "H3").tutar === 550, JSON.stringify(r));

  // 4. BizimHesap'ta iptal/silinen hareket
  o.ekstreler.C2 = o.ekstreler.C2.filter((x) => x.id !== "H4");
  zorla(o, "C2"); r = await C.calistir(o.d, 5);
  ok("4. BizimHesap'ta silinen hareket programdan da silindi", r.silinen === 1 && o.sil.includes("H4") && !o.dok("bhhareket", "H4"), JSON.stringify(r));

  // 5. Silme güvenliği: ekstre boş döndü
  o.ekstreler.C1 = [];
  zorla(o, "C1"); r = await C.calistir(o.d, 5); h = H(o);
  ok("5. ekstre boş döndü: hareketler silinmedi, uyarı yazıldı", !o.sil.includes("H1") && !!o.dok("bhhareket", "H1") && h.uyarilar.some((x) => /ekstre boş/.test(x)), JSON.stringify(h.uyarilar));
  o.ekstreler.C1 = [hr("H1", "Satış Faturası", "1.200,00", "0"), hr("H2", "Tahsilat", "0", "1.200,00")];

  // 6. Silme güvenliği: carinin hareketlerinin çoğu bir anda kayboldu
  o.ekstreler.C3 = ["A", "B", "C", "D", "E"].map((x) => hr("K" + x, "Satış Faturası", "10", "0"));
  zorla(o, "C3"); await C.calistir(o.d, 5);
  o.ekstreler.C3 = [hr("KA", "Satış Faturası", "10", "0")];
  zorla(o, "C3"); r = await C.calistir(o.d, 5); h = H(o);
  ok("6. 5 hareketten 4'ü bir anda kayboldu: güvenlik için silinmedi, uyarı", ["KB", "KC", "KD", "KE"].every((x) => !!o.dok("bhhareket", x)) && h.uyarilar.some((x) => /4\/5 hareket silinecekti/.test(x)), JSON.stringify(h.uyarilar));
  ok("   uyarı varken durum tamam, son başarılı ilerler (hata değil)", h.durum === "tamam" && h.sonBasarili === h.calisma.bitis);

  // 7. Müşteri listesi 502, 502, sonra başarılı
  o.yanit["/b2b/customers"] = [502, 502];
  const c0 = o.cagri.length;
  r = await C.calistir(o.d, 5); h = H(o);
  ok("7. müşteri listesi iki kez 502: kontrollü tekrarla tamamlandı", r.ok && h.durum === "tamam" && o.cagri.slice(c0).filter((x) => x.startsWith("/b2b/customers")).length === 3, JSON.stringify(r));

  // 8. Müşteri listesi sürekli 502: hata durum kaydına yazılır, sonra düzelir
  const onceki = H(o);
  o.yanit["/b2b/customers"] = [502, 502, 502];
  r = await C.calistir(o.d, 5); h = H(o);
  ok("8. BizimHesap 502 (tekrarlar tükendi): hata kaydedildi", r.ok === false && h.durum === "hata" && /müşteri listesi HTTP 502/.test(h.hata) && h.calisma.hata === 1 && /502/.test(h.calisma.aciklama), JSON.stringify({ r, durum: h.durum, hata: h.hata }));
  ok("   hata çalışmasında imleç, bakiye ve son başarılı zaman korunur", h.imlec === onceki.imlec && JSON.stringify(h.bakiye) === JSON.stringify(onceki.bakiye) && h.sonBasarili === onceki.sonBasarili);
  r = await C.calistir(o.d, 5); h = H(o);
  ok("   sonraki başarılı çalışmada durum tamam, hata temizlendi", r.ok && h.durum === "tamam" && h.hata === null && h.sonBasarili === h.calisma.bitis);

  // 9. Ekstre 502 bir kez → tekrar
  o.yanit["/b2b/abstract/C2"] = [502];
  o.ekstreler.C2.push(hr("H5", "Tahsilat", "0", "50,00"));
  zorla(o, "C2"); r = await C.calistir(o.d, 5);
  ok("9. ekstre bir kez 502: yeniden denendi, hareket alındı", r.ok && r.hata === 0 && !!o.dok("bhhareket", "H5"), JSON.stringify(r));

  // 10. Ekstre kalıcı hata → tekrar listesi, sonraki çalışmada önce denenir
  o.yanit["/b2b/abstract/C3"] = [500];
  o.ekstreler.C3.push(hr("KF", "Satış Faturası", "10", "0"));
  o.musteriler.find((x) => x.id === "C3").balance = "999,00";
  o.koy("ayarlar", "bhhareket", { ...H(o), bakiye: { ...H(o).bakiye, C3: 1 }, perakendeSon: o.saat });
  r = await C.calistir(o.d, 5); h = H(o);
  ok("10. ekstre 500: cari hatası yazıldı, tekrar listesine alındı, bakiye ilerletilmedi", r.hata === 1 && h.hatalar.some((x) => /Veli Oto: HTTP 500/.test(x)) && h.tekrar.includes("C3") && h.bakiye.C3 !== 999 && h.sonBasarili !== h.calisma.bitis, JSON.stringify(h.hatalar));
  o.koy("ayarlar", "bhhareket", { ...H(o), perakendeSon: o.saat }); zorla(o, "C2");
  r = await C.calistir(o.d, 1); h = H(o);
  ok("    sonraki çalışma (tek cari bütçesi) önce okunamayan cariyi denedi", o.dok("bhhareket", "KF") && h.tekrar.length === 0 && h.bakiye.C3 === 999, JSON.stringify(h.tekrar));

  // 11. 429 → istek sınırı, bir saat bekleme, imleç korunur, bekleme sırasında BizimHesap'a gidilmez
  const im0 = H(o).imlec;
  o.yanit["/b2b/abstract/C1"] = [429, 429]; o.ekstreler.C1.push(hr("H6", "Tahsilat", "0", "5"));
  o.koy("ayarlar", "bhhareket", { ...H(o), perakendeSon: null });
  r = await C.calistir(o.d, 0 || 5); h = H(o);
  ok("11. 429: istek sınırı işaretlendi, bir saat bekleme, imleç geri alındı", h.sinirda === true && h.bekle - h.son >= 59 * 60000 && h.imlec === im0, JSON.stringify({ sinirda: h.sinirda, bekle: h.bekle, son: h.son }));
  const c1 = o.cagri.length;
  r = await C.calistir(o.d, 0);
  ok("    bekleme süresince BizimHesap'a istek atılmadı", !!r.bekleme && o.cagri.length === c1, JSON.stringify(r));
  o.saat += 61 * 60000;
  r = await C.calistir(o.d, 5); h = H(o);
  ok("    bekleme bitince kaldığı yerden devam: hareket alındı, sınır kalktı", r.ok && !!o.dok("bhhareket", "H6") && h.sinirda === false && h.bekle === null);

  // 12. Başka fonksiyonların alanları ezilmez (bh-pull faturaKontrolSon, sayaç artışı, bh-push bekleme)
  o = ortam(); o.ekstreler.C2 = [hr("H1", "Satış Faturası", "1", "0")];
  o.koy("ayarlar", "bhhareket", { sayac: { gun: "2026-12-26", n: 10 }, faturaKontrolSon: 111, bakiye: {} });
  o.araKanca = async (cid) => { if (cid === "C2") { const x = o.dok("ayarlar", "bhhareket"); o.koy("ayarlar", "bhhareket", { ...x, faturaKontrolSon: 222, sayac: { gun: "2026-12-26", n: x.sayac.n + 3 }, bekle: o.saat + 30 * 60000 }); } };
  const a0 = o.cagri.length; r = await C.calistir(o.d, 5); h = H(o); const bizim = o.cagri.slice(a0).filter((x) => x.includes("/abstract/")).length;
  ok("12. bh-pull'un faturaKontrolSon alanı korundu", h.faturaKontrolSon === 222, String(h.faturaKontrolSon));
  ok("    günlük sayaç: başlangıç 10 + başka fonksiyonun 3 artışı + bu çalışmanın istekleri", bizim >= 1 && h.sayac.n === 10 + 3 + bizim && h.sayac.gun === "2026-12-26", JSON.stringify(h.sayac));
  ok("    başka fonksiyonun koyduğu bekleme korunur", h.bekle > h.son);

  // 13. Süre dolunca: veri kaybı yok, kalan cariler sonraki çalışmada
  o = ortam(); o.ekstreler.C1 = [hr("P1", "Satış Faturası", "1", "0")]; o.ekstreler.C2 = [hr("P2", "Satış Faturası", "2", "0")]; o.ekstreler.C3 = [hr("P3", "Satış Faturası", "3", "0")];
  o.koy("ayarlar", "bhhareket", { bakiye: { C2: 0, C3: 0 } });
  o.araKanca = async (cid) => { if (cid === "C1") o.saat += C.SURE + 1000; };
  r = await C.calistir(o.d, 5); h = H(o);
  ok("13. süre doldu: okunan cari yazıldı, kalanlar sayıldı ve tekrar listesinde", !!o.dok("bhhareket", "P1") && r.kalan === 2 && h.tekrar.includes("C2") && h.tekrar.includes("C3") && h.durum === "tamam", JSON.stringify({ r, tekrar: h.tekrar }));
  o.araKanca = null; o.saat += 5 * 60000;
  r = await C.calistir(o.d, 5);
  ok("    sonraki çalışmada kalanlar okundu, kayıp yok", !!o.dok("bhhareket", "P2") && !!o.dok("bhhareket", "P3") && H(o).tekrar.length === 0);

  // 14. Günlük bütçe korunur
  o = ortam(); o.koy("ayarlar", "bhhareket", { sayac: { gun: "2026-12-26", n: C.GUNLUK }, bakiye: { C2: 0 } });
  r = await C.calistir(o.d, 0);
  ok("14. günlük bütçe dolu: ekstre isteği yapılmadı", r.ok && !o.cagri.some((x) => x.includes("/abstract/")), JSON.stringify(o.cagri));

  // 15. trNum _shared ile aynı
  const paylasim = fs.readFileSync(path.join(kok, "supabase/functions/_shared/bh.ts"), "utf8"), yerel = fs.readFileSync(path.join(kok, "supabase/functions/bh-hareket/calisma.ts"), "utf8");
  const govde = (t) => (t.match(/export function trNum[\s\S]*?\n}/) || [""])[0];
  ok("15. sayı çözümleme _shared/bh.ts ile birebir aynı", govde(paylasim) && govde(paylasim) === govde(yerel));
  ok("    örnekler", C.trNum("1.500,00") === 1500 && C.trNum("1.200,50 TL") === 1200.5 && C.trNum("") === 0 && C.trNum(-3) === -3);

  // 16. Program: BizimHesap hareketleri ekranı son başarılı okumayı ve hatayı gösterir
  const { JSDOM } = require("jsdom");
  const html = fs.readFileSync(path.join(kok, "index.html"), "utf8");
  const dom = new JSDOM(html, { runScripts: "dangerously", url: "https://x.test/#panel", pretendToBeVisual: true });
  const w = dom.window; w.scrollTo = () => {}; const hatalarJs = []; w.addEventListener("error", (e) => hatalarJs.push(e.message));
  await new Promise((r) => setTimeout(r, 150));
  const T = w.__test, t0 = Date.UTC(2026, 11, 26, 9, 0);
  const git = async () => { w.location.hash = "#panel"; await new Promise((r) => setTimeout(r, 30)); w.location.hash = "#bhhareket"; await new Promise((r) => setTimeout(r, 80)); };
  T.setAY({ bhhareket: { son: t0, sonBasarili: t0 - 3600000, durum: "hata", hata: "müşteri listesi HTTP 502" } }); await git();
  const m = () => w.document.querySelector("#main").textContent;
  ok("16. ekran: hata uyarısı ve son başarılı okuma zamanı", !!w.document.getElementById("bhh-durum") && /müşteri listesi HTTP 502/.test(m()) && /son başarılı okuma/.test(m()), m().slice(0, 300));
  T.setAY({ bhhareket: { son: t0, sonBasarili: t0, durum: "tamam", sinirda: false } }); await git();
  ok("    normal durumda uyarı yok, son başarılı ayrıca yazılmaz", !w.document.getElementById("bhh-durum") && !/son başarılı okuma/.test(m()));
  T.setAY({ bhhareket: { son: t0, durum: "tamam", sinirda: true, bekle: t0 + 3600000 } }); await git();
  ok("    istek sınırında erteleme bilgisi", /istek sınırına ulaşıldı/.test(w.document.getElementById("bhh-durum")?.textContent || ""));
  T.setAY({}); await git();
  ok("    eski durum kaydında (alanlar yok) ekran bozulmaz", !w.document.getElementById("bhh-durum") && !hatalarJs.length, hatalarJs.join("|"));

  fs.rmSync(cikti, { force: true });
  console.log(sonuc.join("\n")); if (hata) { console.log(hata + " hata"); process.exit(1); } console.log("t80 TAMAM"); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
