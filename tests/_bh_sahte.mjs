// Sahte BizimHesap + sahte veritabanı (yalnızca testler için). Gerçek BizimHesap'a ya da
// Supabase'e hiçbir istek gitmez. bh-push bu modülle derlenir (bkz. t30-bh-mukerrer.test.js).
export const durum = { docs: new Map(), bh: [], hata: null, gecikme: 0, kesinti: null, guidSay: 0, ulasmadi: null, yamaHata: null, kilitSureMs: null, bhGecikme: null,
  // S-3b/S-3c: hesap hareketleri (ekstre) ve ek kancalar
  ekstre: new Map(), cariEsle: {}, get: [], ekstreHata: null, olusup500: null, deneme: [] };
const anahtar = (c, i) => c + "/" + i;
const kopya = (o) => (o == null ? o : JSON.parse(JSON.stringify(o)));
const bekle = (ms) => new Promise((r) => setTimeout(r, ms));
export function sifirla() { durum.docs.clear(); durum.bh = []; durum.hata = null; durum.gecikme = 0; durum.kesinti = null; durum.guidSay = 0; durum.ulasmadi = null; durum.yamaHata = null; durum.kilitSureMs = null; durum.bhGecikme = null;
  durum.ekstre = new Map(); durum.cariEsle = {}; durum.get = []; durum.ekstreHata = null; durum.olusup500 = null; durum.deneme = []; }
// Ekstre: BizimHesap'ta oluşan tahsilat/ödeme ve faturalaşmış belgeler cari bazında burada görünür.
const cariAnahtar = (k) => durum.cariEsle[k] || k;
function ekstreEkle(cari, satir) { const l = durum.ekstre.get(cari) || []; l.push(satir); durum.ekstre.set(cari, l); }
function ekstreSil(guid) { for (const [k, l] of durum.ekstre) durum.ekstre.set(k, l.filter((x) => x.id !== guid)); }
// Testte belgenin BizimHesap'ta elle faturalaştırılması (taslaklar ekstrede görünmez)
export function faturalastir(cari, guid, no) { ekstreEkle(cari, { id: guid, type: "Satış Faturası", note: no + " · Akcan Oto Servis" }); }
export function ekstreSatirlari(cari) { return kopya(durum.ekstre.get(cari) || []); }
export function koy(col, id, data) { durum.docs.set(anahtar(col, id), kopya({ ...data, id })); }
export function al(col, id) { return kopya(durum.docs.get(anahtar(col, id)) || null); }
// Programın (giriş yapmış kullanıcı) yazımı: akcan_bh_alan_koru tetikleyicisinin aynısı uygulanır
const KORUNAN = ["bhGuid", "bhUrl", "bhFaturali", "bhGonderim", "bhBelgeOzet", "bhKilit", "bhYarim", "bhUyari", "bhGonderilenTahsilat", "bhGonderilenOdeme", "bhGonderilenOdemeler",
  // 014: sunucu alanları (bhBelirsizKarar yalnızca yönetici yazabilir; bu sahte katmanda SQL testleri kapsar)
  "bhBelirsiz", "bhFaturaKontrol", "bhBelirsizGecmis"];
export function programYazar(col, id, data) {
  const eski = durum.docs.get(anahtar(col, id)); const yeni = kopya({ ...data, id });
  if (eski && ["satislar", "isemirleri", "alislar", "musteriler", "tedarikciler"].includes(col)) {
    for (const k of KORUNAN) { if (k in eski) yeni[k] = kopya(eski[k]); else delete yeni[k]; }
  }
  yeni.guncelleme = Date.now() + Math.random();
  durum.docs.set(anahtar(col, id), yeni);
}

export const BH = "sahte://bizimhesap";
export const TOKEN = "sahte-token";
export const KAPALI = ["Tamamlandı", "Teslim Edildi"];
export async function yetkili() { return true; }
// B planı (021): bh-* fonksiyonları imza doğrulamasını ../_imza/imza.ts içinden alır; testlerde hep yetkili.
export async function sistemYetkili() { return true; }
export const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json" } });
export function trNum(v) { if (typeof v === "number") return isFinite(v) ? v : 0; let s = String(v ?? "").replace(/TL|\s/gi, ""); if (!s) return 0; if (s.includes(",")) s = s.replace(/\./g, "").replace(",", "."); const n = Number(s); return isFinite(n) ? n : 0; }
export const num = (v) => (typeof v === "number" ? (isFinite(v) ? v : 0) : trNum(v));
export const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
export function bhTarih(ms) { return new Date((ms || Date.now()) + 3 * 3600000).toISOString().slice(0, 19); }

async function bhIstek(path, body) {
  durum.deneme.push({ path, body: kopya(body) }); // ulaşsın ulaşmasın her deneme (çift deneme kanıtı için)
  if (durum.gecikme) await bekle(durum.gecikme);
  // "Ulaşmadı": istek BizimHesap'a hiç ulaşmadan zaman aşımına uğradı (BizimHesap'ta kayıt yok)
  if (durum.ulasmadi && durum.ulasmadi.test(path)) { durum.ulasmadi = null; throw new Error("zaman aşımı (istek ulaşmadı)"); }
  if (durum.bhGecikme && durum.bhGecikme.yol.test(path)) { const g = durum.bhGecikme; durum.bhGecikme = null; await bekle(g.ms); }
  if (durum.hata && durum.hata.yol.test(path)) { const h = durum.hata; if (!h.kalan || --h.kalan === 0) durum.hata = null; throw new Error(h.mesaj); }
  const guid = "G" + (++durum.guidSay);
  durum.bh.push({ path, body: kopya(body), guid });
  // BizimHesap'ta oluşan kayıtların ekstreye yansıması
  if (/AddCollection/.test(path)) ekstreEkle(cariAnahtar(body.customer?.customerId), { id: guid, type: "Tahsilat", note: body.note, amount: body.amount });
  if (/AddSupplierPayment/.test(path)) ekstreEkle(cariAnahtar(body.Supplier?.SupplierId), { id: guid, type: "Ödeme", note: body.Note, amount: body.Amount });
  if (/cancelinvoice|CancelCollection/.test(path)) ekstreSil(body.guid);
  // "Oluşup 500": BizimHesap kaydı oluşturdu ama HTTP 500 döndü
  if (durum.olusup500 && durum.olusup500.test(path)) { durum.olusup500 = null; throw new Error(`BizimHesap ${path} HTTP 500: An error has occurred.`); }
  // "Kesinti": BizimHesap işlemi yaptı ama yanıt kayboldu (zaman aşımı)
  if (durum.kesinti && durum.kesinti.test(path)) { durum.kesinti = null; throw new Error("zaman aşımı (yanıt alınamadı)"); }
  return { guid, url: "sahte://belge/" + guid, code: "M" + guid };
}
export const bhPostFirm = (p, b) => bhIstek(p, b);
export const bhPostToken = (p, b) => bhIstek(p, b);
export async function bhGet(path) {
  await bekle(1);
  durum.get.push(path);
  if (durum.ekstreHata) { const h = durum.ekstreHata; if (h.kalan && --h.kalan === 0) durum.ekstreHata = null; throw new Error(h.mesaj || `BizimHesap ${path} HTTP 503`); }
  const m = /^\/b2b\/abstract\/(.+)$/.exec(path);
  if (!m) throw new Error("testte bu bhGet kullanılmaz: " + path);
  return { abstract: kopya(durum.ekstre.get(m[1]) || []) };
}
export async function getDoc(col, id) { await bekle(1); return al(col, id); }
export async function putDoc(col, id, data) { await bekle(1); durum.docs.set(anahtar(col, id), kopya({ ...data, id })); }
export async function allDocs(col) { return [...durum.docs.entries()].filter(([k]) => k.startsWith(col + "/")).map(([k, v]) => ({ id: v.id, data: kopya(v) })); }

// supabase-js'in testte kullanılan kısmı: rpc (kilit ve yama) + docs sorgusu
function rpc(ad, p) {
  return (async () => {
    await bekle(1);
    const k = anahtar(p.p_col, p.p_id), d = durum.docs.get(k), simdi = Date.now();
    if (ad === "akcan_bh_kilit_al") {
      if (!d) return { data: null, error: null };
      const kl = d.bhKilit;
      if (kl && typeof kl === "object" && Number(kl.bitis) >= simdi && kl.sahip !== p.p_sahip) return { data: null, error: null };
      d.bhKilit = { sahip: p.p_sahip, bitis: simdi + (durum.kilitSureMs ?? p.p_sure_sn * 1000) }; d.bhSon = simdi;
      return { data: kopya(d), error: null };
    }
    if (ad === "akcan_bh_yama") {
      if (!d) return { data: null, error: null };
      if (durum.yamaHata && durum.yamaHata(p)) return { data: null, error: { message: "veritabanı yazımı başarısız (sahte)" } };
      let y = kopya(p.p_yama);
      if (String(d.guncelleme ?? null) !== String(p.p_guncelleme ?? null) && !(d.guncelleme == null && p.p_guncelleme == null)) {
        for (const x of ["bhAktarildi", "bhDegisti", "tahsilatlar", "odemeler", "bhBekleyen"]) delete y[x];
      }
      Object.assign(d, y, { bhSon: simdi });
      if (p.p_birak && d.bhKilit && d.bhKilit.sahip === p.p_sahip) d.bhKilit = null;
      return { data: kopya(d), error: null };
    }
    return { data: null, error: { message: "bilinmeyen rpc " + ad } };
  })();
}
function from() {
  const q = { col: null, kosul: null };
  const zincir = {
    select() { return zincir; },
    eq(a, v) { if (a === "col") q.col = v; return zincir; },
    or() { return zincir; },
    then(res, rej) {
      const data = [...durum.docs.values()].filter((v, i) => [...durum.docs.keys()][i].startsWith(q.col + "/"))
        .filter((v) => q.col === "stok" ? v.kaynak !== "BizimHesap" : q.col === "musteriler" ? (v.bhAktarildi === false || v.bhBekleyen === true) : q.col === "tedarikciler" ? v.bhBekleyen === true : v.bhAktarildi === false)
        .map((v) => ({ id: v.id, data: kopya(v) }));
      return Promise.resolve({ data, error: null }).then(res, rej);
    },
  };
  return zincir;
}
export const sb = { rpc, from };
