// bh-hareket çalışma mantığı (bağımlılıklar dışarıdan verilir; testte sahte BizimHesap ve veritabanı kullanılır).
// BizimHesap cari ekstrelerinden satış/tahsilat hareketlerini getirir. Seçim, bütçe ve imleç kuralları önceki
// sürümle aynıdır. Bu sürümdeki farklar:
//  - Durum kaydı (ayarlar/bhhareket) sonda yeniden okunup birleştirilir: bh-pull'un faturaKontrolSon alanı ve
//    bh-pull/bh-push'un çalışma sırasında artırdığı günlük sayaç ile bekleme süresi artık ezilmez.
//  - Genel hata (ör. müşteri listesi alınamadı) durum kaydına yazılır (durum: "hata"); önceden yalnız logda kalıyordu.
//  - 502/503/504 yanıtlarında kontrollü tekrar; 429'da önceki gibi bir saat bekleme.
//  - Okunamayan cariler "tekrar" listesine alınır ve sonraki çalışmada önce denenir.
//  - Silme güvenliği: ekstre boş döndüyse ya da carinin hareketlerinin yarısından fazlası (en az 4) silinecekse
//    silinmez, uyarı olarak yazılır. Silme hatası artık sayılmaz, hata olarak raporlanır.
//  - Her çalışmanın özeti (calisma) ve son başarılı zaman (sonBasarili) durum kaydında tutulur.

export type Rec = Record<string, any>;
export interface Yanit { status: number; ok: boolean; json(): Promise<any> }
export interface Bagimlilik {
  bhGet(yol: string): Promise<Yanit>;
  getDoc(col: string, id: string): Promise<Rec | null>;
  putDoc(col: string, id: string, data: Rec): Promise<void>;
  allDocs(col: string): Promise<{ id: string; data: Rec }[]>;
  upsertDocs(satirlar: { col: string; id: string; data: Rec }[]): Promise<void>;
  deleteDocs(col: string, idler: string[]): Promise<void>;
  simdi(): number;
  bekle(ms: number): Promise<void>;
  log?(...a: unknown[]): void;
}

const GECICI = new Set([502, 503, 504]);
export const GUNLUK = 140;          // ekstre sorgusu günlük bütçesi (bh-pull'a ayrı pay kalır)
export const SURE = 80000;          // çalışma başına en çok süre

// _shared/bh.ts trNum ile birebir aynı (orası veritabanı istemcisini yüklediği için buraya alındı; t80 karşılaştırır)
export function trNum(v: unknown): number {
  if (typeof v === "number") return isFinite(v) ? v : 0;
  let s = String(v ?? "").replace(/TL|\s/gi, "");
  if (!s) return 0;
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  const n = Number(s);
  return isFinite(n) ? n : 0;
}
const sayi = (v: unknown) => (typeof v === "number" && isFinite(v) ? v : Number(v) || 0);
export const kanon = (v: unknown): string => v && typeof v === "object" && !Array.isArray(v)
  ? "{" + Object.keys(v as Rec).sort().map((k) => JSON.stringify(k) + ":" + kanon((v as Rec)[k])).join(",") + "}"
  : Array.isArray(v) ? "[" + v.map(kanon).join(",") + "]" : JSON.stringify(v ?? null);
// "17.11.2026" → İstanbul öğlen (gün kayması olmasın)
export const tarihMs = (s: string) => { const [g, a, y] = String(s || "").split(".").map(Number); return y ? Date.UTC(y, a - 1, g, 9) : null; };
const PROG_NO = /\b[A-ZÇĞİÖŞÜ]{2,6}-\d{6}-\d{2,}\b/;
const trGun = (ms: number) => new Date(ms + 3 * 3600000).toISOString().slice(0, 10);

/** BizimHesap GET; geçici sunucu hatalarında (502/503/504) en çok `tekrar` kez bekleyerek yeniden dener. */
export async function bhJson(d: Bagimlilik, yol: string, tekrar: number): Promise<any> {
  for (let deneme = 0; ; deneme++) {
    const r = await d.bhGet(yol);
    if (r.status === 429) throw new Error("HTTP 429 (istek sınırı)");
    if (GECICI.has(r.status) && deneme < tekrar) { await d.bekle(deneme ? 5000 : 2000); continue; }
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const j = await r.json();
    if (j.resultCode !== 1) throw new Error(j.errorText || "hata");
    return j.data;
  }
}

/** Cari ekstresi: 429'da 3 sn bekleyip bir kez, 502/503/504'te bir kez yeniden dener (her deneme bütçeden sayılır). */
async function ekstre(d: Bagimlilik, id: string, sayac: { n: number }): Promise<Rec> {
  let sinir = 0;
  for (let deneme = 0; deneme < 3; deneme++) {
    sayac.n++;
    const r = await d.bhGet(`/b2b/abstract/${id}`);
    if (r.status === 429) { if (sinir++ >= 1) break; await d.bekle(3000); continue; }
    if (GECICI.has(r.status) && deneme === 0) { await d.bekle(2000); continue; }
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const j = await r.json();
    if (j.resultCode !== 1) throw new Error(j.errorText || "hata");
    return j.data;
  }
  throw new Error("HTTP 429 (istek sınırı)");
}

export async function calistir(d: Bagimlilik, sinir = 0): Promise<Rec> {
  const log = d.log || (() => {});
  const basla = d.simdi();
  const durum: Rec = (await d.getDoc("ayarlar", "bhhareket")) || {};
  const gun = trGun(basla);
  const sayac = durum.sayac && durum.sayac.gun === gun ? { gun, n: sayi(durum.sayac.n) } : { gun, n: 0 };
  const baslangicN = sayac.n;
  if (!sinir && sayi(durum.bekle) > basla) return { ok: true, bekleme: new Date(sayi(durum.bekle)).toISOString() };

  const bakiyeEski: Rec = durum.bakiye || {};
  const bakiyeYeni: Rec = { ...bakiyeEski };
  const tekrarEski: string[] = Array.isArray(durum.tekrar) ? durum.tekrar.map(String) : [];
  const tekrarYeni = new Set<string>();
  let okunan = 0, eklenen = 0, guncellenen = 0, silinen = 0, atlanan = 0, satir = 0;
  const hatalar: string[] = [], uyarilar: string[] = [];
  let sinirda = false, imlec = sayi(durum.imlec), perakendeSon = durum.perakendeSon || null, secilen = 0, kalan = 0;

  // Durum kaydını, sonda güncel hâliyle birleştirerek yazar (başka fonksiyonların alanları ve sayaç artışları korunur).
  const durumYaz = async (genelHata: string | null) => {
    const bitis = d.simdi();
    const cur: Rec = (await d.getDoc("ayarlar", "bhhareket")) || {};
    const bizim = sayac.n - baslangicN;
    const curGun = cur.sayac && cur.sayac.gun === gun ? sayi(cur.sayac.n) : null;
    const sayacSon = curGun == null ? { gun, n: sayac.n } : { gun, n: Math.max(curGun, baslangicN) + bizim };
    const bekleBizim = sinirda ? bitis + 60 * 60000 : 0;
    const bekleSon = Math.max(sayi(cur.bekle), bekleBizim);
    const temiz = !genelHata && !hatalar.length && !sinirda;
    const kayit: Rec = {
      ...cur,
      son: bitis,
      imlec: genelHata || sinirda ? sayi(cur.imlec ?? durum.imlec) : imlec,
      sinirda, bekle: bekleSon > bitis ? bekleSon : null,
      sayac: sayacSon,
      perakendeSon,
      bakiye: bakiyeYeni,
      okunan, yazilan: eklenen + guncellenen, silinen, kalan,
      hatalar: hatalar.slice(0, 5), uyarilar: uyarilar.slice(0, 5),
      tekrar: [...tekrarYeni].slice(0, 20),
      durum: genelHata ? "hata" : "tamam",
      hata: genelHata ? genelHata.slice(0, 300) : null,
      calisma: { basla, bitis, sure: bitis - basla, cari: secilen, okunan, satir, eklenen, guncellenen, silinen, atlanan, kalan,
                 hata: hatalar.length + (genelHata ? 1 : 0), aciklama: (genelHata || hatalar[0] || "").slice(0, 300) || null },
      sonBasarili: temiz ? bitis : (cur.sonBasarili ?? durum.sonBasarili ?? null),
    };
    if (genelHata) { kayit.bakiye = cur.bakiye || bakiyeEski; } // genel hatada bakiye eşlemesi ilerletilmez
    await d.putDoc("ayarlar", "bhhareket", kayit);
    return kayit;
  };

  try {
    const musBH: Rec[] = [];
    for (let p = 1; p < 50; p++) {
      const j = await bhJson(d, `/b2b/customers?page=${p}&size=1000`, 2).catch((e) => { throw new Error(`müşteri listesi ${(e as Error).message}`); });
      musBH.push(...(j.customers || [])); if ((j.customers || []).length < 1000) break;
    }
    const appMus = new Map((await d.allDocs("musteriler")).filter((m) => m.data.bhId).map((m) => [m.data.bhId, m.id]));
    const mevcut = await d.allDocs("bhhareket");
    const mevcutMap = new Map(mevcut.map((x) => [x.id, x.data]));
    // Öncelik: önceki çalışmada okunamayanlar, perakende cari (mesaide 10 dakikada bir, gece saatte bir),
    // bakiyesi değişenler, sonra sırayla diğerleri (çalışma başına 1).
    const dakika = Math.floor(((basla + 3 * 3600000) % 86400000) / 60000);
    const pay = Math.ceil(GUNLUK * Math.min(1, (dakika + 60) / 1440));
    const MAX = sinir || Math.max(0, Math.min(5, GUNLUK - sayac.n, pay - sayac.n));
    const mesai = dakika >= 8 * 60 && dakika < 21 * 60;
    const sirali = [...musBH].sort((a, b) => String(a.id).localeCompare(String(b.id)));
    const byId = new Map(sirali.map((c) => [String(c.id), c]));
    const sec = new Map<string, Rec>();
    for (const id of tekrarEski) { const c = byId.get(id); if (c && sec.size < MAX) sec.set(String(c.id), c); }
    if (MAX > 0 && (!perakendeSon || basla - perakendeSon > (mesai ? 10 : 60) * 60000)) for (const c of sirali) if (/perakende/i.test(c.title || "") && sec.size < MAX) sec.set(String(c.id), c);
    for (const c of sirali) if (sec.size < MAX && bakiyeEski[c.id] !== undefined && Number(bakiyeEski[c.id]) !== trNum(c.balance)) sec.set(String(c.id), c);
    imlec = imlec % Math.max(1, sirali.length);
    for (let n = 0, eklendi = 0; sec.size < MAX && eklendi < 1 && n < sirali.length; n++) { const c = sirali[imlec]; imlec = (imlec + 1) % sirali.length; if (!sec.has(String(c.id))) { sec.set(String(c.id), c); eklendi++; } }
    const kuyruk = [...sec.values()];
    secilen = kuyruk.length;
    log("bh-hareket basla", { musteri: musBH.length, okunacak: kuyruk.length, imlec });

    while (kuyruk.length && !sinirda && d.simdi() - basla < SURE) {
      const c = kuyruk.shift()!;
      const cid = String(c.id);
      try {
        const ek = await ekstre(d, cid, sayac); okunan++;
        const satirlar: Rec[] = (ek.abstract || []).filter((a: Rec) => a.id && /^(Satış|Tahsilat|İade|Satış İadesi)/i.test(String(a.type || "")));
        const yaz: { col: string; id: string; data: Rec }[] = []; const gorulen = new Set<string>();
        let ekl = 0, gnc = 0;
        for (const a of satirlar) {
          const id = String(a.id); gorulen.add(id); satir++;
          const borc = trNum(a.debit), alacak = trNum(a.credit);
          const not = String(a.note || "").replace(/\s+/g, " ").trim();
          const data: Rec = {
            id, bhMusteriId: c.id, musteriId: appMus.get(c.id) || null, musteriAd: c.title || "",
            tip: String(a.type), tarih: tarihMs(a.trxdate), vade: tarihMs(a.duedate),
            tutar: borc || alacak, yon: borc ? "borc" : "alacak", odeme: a.payment || "", not,
            programNo: (not.match(PROG_NO) || [""])[0],
          };
          const eski = mevcutMap.get(id);
          if (kanon(eski) === kanon(data)) { atlanan++; continue; }  // değişmeyen hareket yeniden yazılmaz
          yaz.push({ col: "bhhareket", id, data }); if (eski === undefined) ekl++; else gnc++;
        }
        if (yaz.length) { await d.upsertDocs(yaz); eklenen += ekl; guncellenen += gnc; for (const y of yaz) mevcutMap.set(y.id, y.data); }
        // BizimHesap'ta silinen/iptal edilen hareketler (güvenlik kontrolüyle)
        const yerel = mevcut.filter((x) => x.data.bhMusteriId === c.id);
        const sil = yerel.filter((x) => !gorulen.has(x.id)).map((x) => x.id);
        if (sil.length) {
          if (!satirlar.length) uyarilar.push(`${c.title}: ekstre boş döndü, ${sil.length} hareket silinmedi`);
          else if (sil.length >= 4 && sil.length * 2 > yerel.length) uyarilar.push(`${c.title}: ${sil.length}/${yerel.length} hareket silinecekti, güvenlik için silinmedi`);
          else { await d.deleteDocs("bhhareket", sil); silinen += sil.length; }
        }
        bakiyeYeni[c.id] = trNum(c.balance);
        if (/perakende/i.test(c.title || "")) perakendeSon = d.simdi();
        await d.bekle(700);
      } catch (e) {
        const m = (e as Error).message;
        if (/429/.test(m)) { sinirda = true; kuyruk.unshift(c); }
        else { hatalar.push(`${c.title}: ${m}`.slice(0, 200)); tekrarYeni.add(cid); }
        log("hata", c.title, m);
      }
    }
    kalan = kuyruk.length;
    // Süre dolduğu ya da sınıra takıldığı için okunamayan seçilmiş cariler sonraki çalışmada önce denenir
    for (const c of kuyruk) if (!/perakende/i.test(c.title || "")) tekrarYeni.add(String(c.id));
    log("bh-hareket bitti", { okunan, eklenen, guncellenen, silinen, atlanan, kalan, hata: hatalar.length });
    await durumYaz(null);
    return { ok: true, sinirda, degisen: secilen, okunan, yazilan: eklenen + guncellenen, eklenen, guncellenen, silinen, atlanan, kalan, hata: hatalar.length, uyari: uyarilar.length };
  } catch (e) {
    const m = String((e as Error).message || e).slice(0, 300);
    log("genel hata", m);
    try { await durumYaz(m); } catch (e2) { log("durum yazılamadı", (e2 as Error).message); }
    return { ok: false, error: m };
  }
}
