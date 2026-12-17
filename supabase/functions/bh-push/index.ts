// Programdaki satış, iş emri, tahsilat, yeni müşteri ve yeni ürünleri BizimHesap'a gönderir.
// Tetikleme: docs tablosundaki trigger ({col,id}) ya da 5 dakikalık cron ({} = bekleyen her şeyi tara).
import { allDocs, bhGet, bhPostFirm, bhPostToken, bhTarih, getDoc, json, KAPALI, num, putDoc, r2, sb, TOKEN } from "../_shared/bh.ts";
import { sistemYetkili } from "../_imza/imza.ts";

type Rec = Record<string, any>;
let AYAR: Rec = {};

// --- Mükerrer fatura koruması -------------------------------------------------------------
// 1) Kilit: kayıt başına aynı anda tek gönderim (akcan_bh_kilit_al, veritabanında atomik).
// 2) Niyet kaydı (bhYarim): BizimHesap'a belge/tahsilat göndermeden ÖNCE kaydedilir, yanıt gelince
//    silinir. Gönderim yarıda kalırsa (zaman aşımı, kesinti) aynı belge otomatik tekrar gönderilmez;
//    kullanıcı BizimHesap'ta kontrol edip "Yeniden gönder" der.
// 3) Belge özeti (bhBelgeOzet): gönderilmiş belgenin içeriği. İçerik aynıysa (yalnızca durum ya da
//    tahsilat değiştiyse) fatura yeniden gönderilmez, sadece tahsilatlar eşitlenir. İçerik değiştiyse
//    ikinci fatura açılmaz, uyarı (bhUyari) yazılır.
// Her gönderim çağrısının kendi kilit sahibi ve başlangıçtaki kayıt sürümü vardır (aynı sunucu örneğinde
// eş zamanlı çağrılar birbirinin kilidini kullanamaz).
type Baglam = { sahip: string; guncelleme: string | null };
const BAGLAM = new WeakMap<Rec, Baglam>();
const kanon = (v: unknown): string => v && typeof v === "object" && !Array.isArray(v)
  ? "{" + Object.keys(v as Rec).sort().map((k) => JSON.stringify(k) + ":" + kanon((v as Rec)[k])).join(",") + "}"
  : Array.isArray(v) ? "[" + v.map(kanon).join(",") + "]" : JSON.stringify(v ?? null);
async function ozetAl(o: unknown) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(kanon(o)));
  return Array.from(new Uint8Array(b).slice(0, 12), (x) => x.toString(16).padStart(2, "0")).join("");
}
export function belgeIcerik(col: string, r: Rec) {
  const kalemler = (r.kalemler || []).filter((k: Rec) => num(k.adet) > 0)
    .map((k: Rec) => [k.stokId || "", String(k.ad || "").trim(), r2(num(k.adet) * 1000) / 1000, r2(num(k.fiyat)), num(k.kdv), k.tip || ""]);
  return col === "alislar"
    ? { col, no: r.no, ted: r.tedarikciId || r.tedarikciAd || "", depo: r.depo || "", kalemler, faturaNo: r.faturaNo || "" }
    : { col, no: r.no, mus: r.musteriId || "", depo: r.depo || "", kalemler, indirim: r2(num(r.indirim)) };
}
const TEDARIKCI_KODSUZ = "Alış faturası BizimHesap'a gönderilmedi: tedarikçinin BizimHesap'ta cari kodu yok. Tedarikçi kartında (Diğer → Kodu) kod tanımlayıp programda 'Yeniden gönder' deyin ya da faturayı BizimHesap'ta girin.";
const YARIM_UYARI = "BizimHesap'a gönderim yarıda kaldı. BizimHesap'ta bu belge numarasını kontrol edin; belge yoksa programda 'Yeniden gönder' deyin.";
const DEGISTI_UYARI_TASLAK = "Belge BizimHesap'a gönderildikten sonra programda değişti; ikinci fatura açılmadı. Programda 'Yeniden gönder' derseniz program BizimHesap'taki eski taslağı iptal edip güncel halini gönderir (taslağı BizimHesap'ta elle silmeyin) ya da taslağı BizimHesap'ta aynı şekilde düzeltin.";
const DEGISTI_UYARI_FATURA = "Belge BizimHesap'ta faturalaştırıldıktan sonra programda değişti; ikinci fatura açılmadı. Faturayı BizimHesap'ta elle düzeltin.";
const FATURALI_YENIDEN = "Faturalaşmış belge programdan yeniden gönderilemez; BizimHesap'taki fatura olduğu gibi duruyor. Gerekirse BizimHesap'ta elle düzeltin.";
const FATURALI_IPTAL = "Faturalaşmış belge programda iptal edildi ama BizimHesap'taki fatura ve tahsilatlar otomatik iptal edilmedi. İade/iptal işlemini BizimHesap'ta elle yapın.";
const FATURALI_TAHSILAT = "Faturalaşmış belgenin BizimHesap'a gitmiş bir tahsilatı/ödemesi programda silinmiş veya değiştirilmiş görünüyor. BizimHesap'ta hiçbir tahsilat iptal edilmedi ve yeni tahsilat gönderilmedi; düzeltmeyi BizimHesap'ta elle yapın.";
const FATURALI_ACILDI = "Faturalaşmış iş emri programda yeniden açıldı; BizimHesap'taki fatura olduğu gibi duruyor. Gerekirse BizimHesap'ta elle düzeltin.";

// "Yeniden gönder" isteği (Y-1): yalnızca faturalaşmamış belgede ve çözülecek bir uyarı ya da yarım gönderim
// varken uygulanır. Faturalaşmış belgede istek reddedilir: belge numarası (bhGuid) silinmez, yeni fatura açılmaz.
// Uygulanırsa yarım kalan niyetler temizlenir ve eski taslak varsa ÖNCE iptal edilir (bkz. eskiTaslagiIptal).
function yenidenGonderIstegi(r: Rec, uyarilar: string[]): boolean {
  if (!r.bhYenidenGonder) return false;
  r.bhYenidenGonder = false;
  if (r.bhFaturali) { uyarilar.push(FATURALI_YENIDEN); return false; }
  if (!r.bhUyari && !(r.bhYarim || []).length) return false;
  // S-3b: yarım kalan tahsilat/ödeme ekleme niyetleri silinmez; bunlar belirsiz işlem olarak mutabakata girer
  // (bkz. belirsizIsle). Yeniden gönder yalnızca belge ve iptal niyetlerini temizler.
  r.bhYarim = (r.bhYarim || []).filter((x: string) => PARA_NIYET.test(x)); r.bhUyari = null;
  return true;
}
// Yeniden gönderimde eski taslak BizimHesap'ta iptal edilmeden yeni belge açılmaz. İptal başarısız olursa
// hata yükselir; belge numarası korunur ve yeni belge gönderilmez.
async function eskiTaslagiIptal(col: string, r: Rec) {
  if (!r.bhGuid || r.bhFaturali) return;
  const guid = r.bhGuid;
  await niyetli(col, r, "iptal:" + guid, () => bhPostFirm("/b2b/cancelinvoice", { guid }));
  r.bhGuid = null; r.bhUrl = null; r.bhFaturali = false; r.bhBelgeOzet = null;
  await yama(col, r, { bhGuid: null, bhUrl: null, bhFaturali: false, bhBelgeOzet: null, bhYarim: r.bhYarim });
}

// Sunucu yazımı: yalnızca BizimHesap alanlarını birleştirir (akcan_bh_yama).
async function yama(col: string, r: Rec, p: Rec, birak = false) {
  const b = BAGLAM.get(r);
  if (!b) throw new Error("iç hata: gönderim bağlamı yok");
  const { error } = await sb.rpc("akcan_bh_yama", { p_col: col, p_id: r.id, p_sahip: b.sahip, p_guncelleme: b.guncelleme, p_yama: p, p_birak: birak });
  if (error) throw new Error("Kayıt güncellenemedi: " + error.message);
}
// BizimHesap'a gitmeden önce niyeti kaydet; yanıt gelince sil
async function niyetli<T>(col: string, r: Rec, anahtar: string, is: () => Promise<T>): Promise<T> {
  const onceki = r.bhYarim || [];
  r.bhYarim = [...onceki.filter((x: string) => x !== anahtar), anahtar];
  // Niyet yazılamazsa BizimHesap'a hiç gidilmez (ve bellekteki niyet geri alınır)
  try { await yama(col, r, { bhYarim: r.bhYarim }); } catch (e) { r.bhYarim = onceki; throw e; }
  const sonuc = await is();
  r.bhYarim = (r.bhYarim || []).filter((x: string) => x !== anahtar);
  return sonuc;
}

const ODEME: Record<string, string> = { "Nakit": "1", "Kredi Kartı": "2", "Havale/EFT": "3" };
const telRakam = (t: string) => { let d = String(t || "").replace(/\D/g, ""); if (d.startsWith("90") && d.length === 12) d = d.slice(2); if (d.startsWith("0")) d = d.slice(1); return d; };

function musteriBH(m: Rec | null) {
  if (!m) {
    return { customerId: AYAR.perakendeKod || AYAR.perakendeId || "", title: AYAR.perakendeAd || "Perakende Müşteri", address: "-" };
  }
  return {
    customerId: m.bhKod || m.bhId || m.id,
    title: m.ad,
    address: m.adres || "-",
    phone: telRakam(m.tel),
    email: m.eposta || "",
    taxNo: String(m.vergi || "").replace(/\D/g, "").length >= 10 ? String(m.vergi).replace(/\D/g, "").slice(-11) : "",
  };
}

// S-3b: tahsilat tek bir müşteri kimliğiyle gönderilir (faturadakiyle aynı: kod, yoksa BizimHesap ID'si).
// Kimlikler sırayla denenmez: HTTP 500 kaydın oluşmadığını kanıtlamaz, ikinci deneme çift tahsilat açabilir.
async function tahsilatEkle(customerId: string, govde: Rec, eposta?: string) {
  if (!customerId) throw new Error("BizimHesap'ta Perakende Müşteri carisi bulunamadı (Ayarlar)");
  return await bhPostFirm("/b2b/AddCollection", { ...govde, customer: { customerId, email: eposta || "musteri@akcangroup.com" } });
}

// --- S-3b / S-3c: para işlemlerinde belirsiz durum, mutabakat ve iptal öncesi faturalaşma kontrolü -------------
// İşlem kimliği: belge + tahsilat satırından türetilen kalıcı kimlik (aynı tahsilat her denemede, her cihazda ve
// her sunucu örneğinde aynı kimliği alır). BizimHesap'a giden açıklamaya eklenir; mutabakat bu kimlikle yapılır.
export async function islemKimligi(col: string, id: string, anahtar: string) {
  return "AK" + (await ozetAl({ col, id, anahtar })).slice(0, 12).toUpperCase();
}
// BizimHesap hatasının sınıfı. "red": BizimHesap isteği açıkça reddetti (HTTP 4xx ya da yanıttaki hata alanı),
// kayıt oluşmadı. "belirsiz": HTTP 5xx, zaman aşımı, bağlantı kopması, okunamayan yanıt ve bilinmeyen her şey;
// kayıt oluşmuş olabilir, otomatik tekrar gönderilmez.
export function hataSinifi(e: unknown): "red" | "belirsiz" {
  const m = String((e as Error)?.message ?? e ?? "");
  const h = m.match(/HTTP (\d{3})/);
  if (h) { const k = Number(h[1]); return k >= 400 && k < 500 && ![408, 425, 429].includes(k) ? "red" : "belirsiz"; }
  if (/^BizimHesap \S+: /.test(m)) return "red";
  return "belirsiz";
}
const PARA_NIYET = /^(tahsilat|odeme):/;
const KONTROL_DK = [2, 10, 30, 60]; // belirsiz işlem bu dakikalarda BizimHesap hesap hareketlerinde aranır
const EKSTRE_GUNLUK = 180;          // bh-pull ve bh-hareket ile ortak günlük ekstre bütçesi
const FATURA_KONTROL_ARA = 10 * 60_000;
const BELIRSIZ_YENI = "Bir tahsilat/ödeme BizimHesap'a gönderilirken kesin yanıt alınamadı (gönderim yarıda kaldı). Kayıt oluşmuş olabilir; otomatik tekrar gönderilmedi. Program BizimHesap hesap hareketlerinde işlem kimliğiyle arıyor.";
const BELIRSIZ_KONTROL = "Bir tahsilat/ödemenin BizimHesap'a gönderimi yarıda kaldı (kesin yanıt alınamadı); BizimHesap hesap hareketlerinden otomatik kontrol sürüyor. Bu sürede bu kayıt için yeni tahsilat/ödeme gönderilmez.";
const BELIRSIZ_KARAR = "Belirsiz tahsilat/ödeme BizimHesap hesap hareketlerinde bulunamadı. Yöneticinin BizimHesap'ta kontrol edip karar vermesi gerekiyor.";
const BELIRSIZ_COKLU = "BizimHesap'ta aynı işlem kimliğiyle birden fazla tahsilat/ödeme bulundu. Fazla kaydı BizimHesap'ta elle iptal edin; program otomatik işlem yapmadı.";
const BELIRSIZ_KONTROL_YOK = "Yönetici kararı alındı ama BizimHesap hesap hareketleri şu an okunamadı; gönderim öncesi kontrol yapılamadığı için işlem bekletiliyor.";
const IPTAL_ERTELENDI = "İptal ertelendi: BizimHesap'ta faturalaşma kontrolü yapılamadı (hesap hareketleri okunamadı). Kontrol yapılmadan BizimHesap'a iptal isteği gönderilmez; program birkaç dakika sonra yeniden dener.";
const GUIDSIZ_IPTAL = "Mutabakatla eşleştirilmiş bir tahsilat/ödemenin BizimHesap belge numarası bilinmiyor; programdan iptal edilemez. İptali BizimHesap'ta elle yapın.";

// Ekstre (hesap hareketleri) okuması. Günlük bütçe ve 429 beklemesi bh-pull/bh-hareket ile ortaktır
// (ayarlar/bhhareket). Okunamazsa null döner (çağıran işlemi erteler; asla "yok" saymaz).
async function ekstreOku(cari: string): Promise<Rec[] | null> {
  if (!cari) return null;
  const simdi = Date.now(), gun = new Date(simdi + 3 * 3600_000).toISOString().slice(0, 10);
  const HK = (await getDoc("ayarlar", "bhhareket")) || {};
  const n = HK.sayac && HK.sayac.gun === gun ? num(HK.sayac.n) : 0;
  if (num(HK.bekle) > simdi || n >= EKSTRE_GUNLUK) return null;
  let satirlar: Rec[] | null = null, bekle = 0;
  try { const ek = await bhGet(`/b2b/abstract/${cari}`); satirlar = Array.isArray(ek?.abstract) ? ek.abstract : null; }
  catch (e) { if (/429/.test(String((e as Error).message))) bekle = Date.now() + 60 * 60_000; }
  try {
    const g = (await getDoc("ayarlar", "bhhareket")) || {};
    const gn = g.sayac && g.sayac.gun === gun ? num(g.sayac.n) : 0;
    await putDoc("ayarlar", "bhhareket", { ...g, sayac: { gun, n: gn + 1 }, bekle: Math.max(num(g.bekle), bekle) || null });
  } catch { /* sayaç yazılamadı: okuma sonucu yine kullanılır */ }
  return satirlar;
}
// S-3c: belge BizimHesap'ta faturalaşmış mı? "faturali" | "degil" | "bilinmiyor". Faturalıysa işaret hemen yazılır.
// bh-pull ile aynı kural: ekstrede belge numarası (guid) ya da tahsilat/ödeme olmayan satırda program numarası.
async function faturaDurumu(col: string, r: Rec, cari: string): Promise<"faturali" | "degil" | "bilinmiyor"> {
  if (r.bhFaturali) return "faturali";
  if (!r.bhGuid) return "degil";
  const son = r.bhFaturaKontrol;
  if (son && son.sonuc === "bilinmiyor" && Date.now() - num(son.zaman) < FATURA_KONTROL_ARA) return "bilinmiyor";
  const satirlar = await ekstreOku(cari);
  let sonuc: "faturali" | "degil" | "bilinmiyor" = "bilinmiyor";
  if (satirlar) {
    const g = String(r.bhGuid).toUpperCase(), no = String(r.no || "");
    sonuc = satirlar.some((a) => (a.id && String(a.id).toUpperCase() === g) ||
      (!!no && !/tahsilat|ödeme|odeme|devir/i.test(String(a.type || "") + " " + String(a.note || "")) && String(a.note || "").includes(no))) ? "faturali" : "degil";
  }
  r.bhFaturaKontrol = { zaman: Date.now(), sonuc };
  const p: Rec = { bhFaturaKontrol: r.bhFaturaKontrol };
  if (sonuc === "faturali") { r.bhFaturali = true; p.bhFaturali = true; }
  await yama(col, r, p);
  return sonuc;
}
// Kontrol yapılamadı: bu turda BizimHesap'a hiçbir iptal/para isteği gitmez, kayıt sırada kalır.
function ertele(r: Rec, uyarilar: string[], mesaj: string) {
  uyarilar.push(mesaj);
  r.bhUyari = uyarilar.join(" "); r.bhAktarildi = false; r.bhHata = null;
}

type Para = { col: string; r: Rec; alan: string; niyet: "tahsilat" | "odeme"; cari: string };
const anahtarParca = (a: string) => { const [t, tutar] = a.split("|"); return { t: num(t), tutar: num(tutar) }; };
// Tahsilat/ödeme ekleme. Niyet BizimHesap'a gitmeden önce kaydedilir. Kesin ret: niyet silinir, hata yükselir
// (kayıt oluşmadı). Belirsiz sonuç: niyet kalır, işlem bhBelirsiz listesine yazılır ve null döner (tekrar yok).
async function paraGonder(P: Para, a: string, is: (kimlik: string) => Promise<Rec>): Promise<Rec | null> {
  const { col, r } = P, niyet = P.niyet + ":" + a, kimlik = await islemKimligi(col, r.id, a);
  const onceki = r.bhYarim || [];
  r.bhYarim = [...onceki.filter((x: string) => x !== niyet), niyet];
  try { await yama(col, r, { bhYarim: r.bhYarim }); } catch (e) { r.bhYarim = onceki; throw e; }
  let res: Rec;
  try { res = await is(kimlik); }
  catch (e) {
    const msg = String((e as Error)?.message ?? e).slice(0, 200);
    if (hataSinifi(e) === "red") {
      r.bhYarim = (r.bhYarim || []).filter((x: string) => x !== niyet);
      await yama(col, r, { bhYarim: r.bhYarim });
      throw e;
    }
    const giris = { kimlik, tur: P.niyet, anahtar: a, cari: P.cari, tutar: anahtarParca(a).tutar, zaman: Date.now(), kontrol: 0, durum: "kontrol", hata: msg };
    r.bhBelirsiz = [...(r.bhBelirsiz || []).filter((x: Rec) => x.kimlik !== kimlik), giris];
    await yama(col, r, { bhBelirsiz: r.bhBelirsiz, bhYarim: r.bhYarim });
    return null;
  }
  r.bhYarim = (r.bhYarim || []).filter((x: string) => x !== niyet);
  return { ...res, kimlik };
}
// Belirsiz işlemlerin mutabakatı ve yönetici kararları. Dönüş: bekleyen (çözülmemiş işlem var: yeni para
// gönderilmez) ve otomatik (kendiliğinden yeniden bakılacak iş var: kayıt sırada kalır).
async function belirsizIsle(P: Para, uyarilar: string[]): Promise<{ bekleyen: boolean; otomatik: boolean }> {
  const { col, r } = P, simdi = Date.now();
  let liste: Rec[] = [...(r.bhBelirsiz || [])], degisti = false;
  // Kaydı olmayan yarım para niyetleri (eski sürümden kalan ya da kaydı yazılamamış) mutabakata alınır
  for (const n of (r.bhYarim || []) as string[]) {
    if (!n.startsWith(P.niyet + ":")) continue;
    const a = n.slice(P.niyet.length + 1);
    if (liste.some((e) => e.anahtar === a)) continue;
    liste.push({ kimlik: await islemKimligi(col, r.id, a), tur: P.niyet, anahtar: a, cari: P.cari, tutar: anahtarParca(a).tutar, zaman: simdi, kontrol: 0, durum: "kontrol", hata: "yarım kalan gönderim" });
    degisti = true;
  }
  if (!liste.length) return { bekleyen: false, otomatik: false };
  const kararlar: Rec = r.bhBelirsizKarar || {};
  const bagla = (e: Rec, guid: string | null, ek: Rec) => {
    r[P.alan] = [...(r[P.alan] || []).filter((g: Rec) => g.anahtar !== e.anahtar), { anahtar: e.anahtar, guid, kimlik: e.kimlik, mutabakat: simdi, ...ek }];
    r.bhYarim = (r.bhYarim || []).filter((x: string) => x !== P.niyet + ":" + e.anahtar);
  };
  const kalan: Rec[] = [];
  let otomatik = false;
  for (const e of liste) {
    const k = kararlar[e.kimlik];
    const karar = k && typeof k === "object" && num(k.zaman) === num(e.zaman) ? String(k.karar) : "";
    if (karar === "var") { bagla(e, null, { yonetici: k.eposta || true }); degisti = true; continue; }
    const gonder = karar === "gonder" && e.durum === "bulunamadi";
    const vakit = e.durum === "kontrol" && simdi >= num(e.zaman) + (KONTROL_DK[num(e.kontrol)] ?? 0) * 60_000;
    if (!gonder && !vakit) { kalan.push(e); if (e.durum === "kontrol") otomatik = true; continue; }
    const satirlar = await ekstreOku(e.cari || P.cari);
    if (!satirlar) { kalan.push(e); otomatik = true; if (gonder) uyarilar.push(BELIRSIZ_KONTROL_YOK); continue; }
    const es = satirlar.filter((s) => String(s.note || "").includes(e.kimlik));
    degisti = true;
    if (es.length === 1) { bagla(e, es[0].id ? String(es[0].id) : null, {}); continue; }
    if (es.length > 1) { kalan.push({ ...e, durum: "coklu", sonKontrol: simdi, bulunan: es.length }); continue; }
    if (gonder) {
      // Yönetici kararı + gönderim öncesi son kontrolde de yok: niyet kaldırılır, aynı kimlikle normal akışta gönderilir
      r.bhYarim = (r.bhYarim || []).filter((x: string) => x !== P.niyet + ":" + e.anahtar);
      continue;
    }
    const kontrol = num(e.kontrol) + 1;
    const yeni = { ...e, kontrol, sonKontrol: simdi, durum: kontrol >= KONTROL_DK.length ? "bulunamadi" : "kontrol" };
    if (yeni.durum === "kontrol") otomatik = true;
    kalan.push(yeni);
  }
  r.bhBelirsiz = kalan;
  if (degisti) await yama(col, r, { bhBelirsiz: kalan, bhYarim: r.bhYarim, [P.alan]: r[P.alan] || [] });
  for (const e of kalan) uyarilar.push(e.durum === "kontrol" ? BELIRSIZ_KONTROL : e.durum === "coklu" ? BELIRSIZ_COKLU : BELIRSIZ_KARAR);
  return { bekleyen: kalan.length > 0, otomatik };
}

async function satisGonder(col: string, r: Rec) {
  const aktif = col === "satislar" ? !r.iptal : KAPALI.includes(r.durum);
  const m = r.musteriId ? await getDoc("musteriler", r.musteriId) : null;
  // Tahsilat için tek müşteri kimliği (faturadakiyle aynı); ekstre (hesap hareketleri) için BizimHesap ID'si
  const musteriKod = String(musteriBH(m).customerId || "");
  const cari = String(m ? (m.bhId || "") : (AYAR.perakendeId || ""));

  const uyarilar: string[] = [];
  // 0) Yeniden gönderim isteği (yalnızca faturalaşmamış belge; eski taslak önce iptal edilir).
  //    S-3c: eski taslak iptalinden önce faturalaşma kontrolü; yapılamazsa istek bekletilir.
  if (r.bhYenidenGonder && aktif && r.bhGuid && !r.bhFaturali && (r.bhUyari || (r.bhYarim || []).length)) {
    if ((await faturaDurumu(col, r, cari)) === "bilinmiyor") return ertele(r, uyarilar, IPTAL_ERTELENDI);
  }
  if (yenidenGonderIstegi(r, uyarilar) && aktif) await eskiTaslagiIptal(col, r);
  const yarim: string[] = r.bhYarim || [];
  // Faturalaşmış belge iptal edildi ya da yeniden açıldı: BizimHesap'taki fatura ve tahsilatlara dokunulmaz
  let faturaliKapali = !aktif && !!r.bhGuid && !!r.bhFaturali;

  // 1) Belge
  if (!aktif) {
    const acikIs = col === "isemirleri" && r.durum !== "İptal";
    if (faturaliKapali) {
      uyarilar.push(acikIs ? FATURALI_ACILDI : FATURALI_IPTAL);
    } else if (r.bhGuid && yarim.includes("iptal:" + r.bhGuid)) {
      uyarilar.push(YARIM_UYARI);
    } else if (r.bhGuid) {
      // S-3c: iptal isteğinden önce zorunlu faturalaşma kontrolü
      const fd = await faturaDurumu(col, r, cari);
      if (fd === "bilinmiyor") return ertele(r, uyarilar, IPTAL_ERTELENDI);
      if (fd === "faturali") {
        faturaliKapali = true;
        uyarilar.push(acikIs ? FATURALI_ACILDI : FATURALI_IPTAL);
      } else {
        const guid = r.bhGuid;
        await niyetli(col, r, "iptal:" + guid, () => bhPostFirm("/b2b/cancelinvoice", { guid }));
        r.bhGuid = null; r.bhUrl = null; r.bhBelgeOzet = null; r.bhFaturali = false;
        await yama(col, r, { bhGuid: null, bhUrl: null, bhBelgeOzet: null, bhFaturali: false, bhYarim: r.bhYarim });
      }
    }
  } else {
    const ozet = await ozetAl(belgeIcerik(col, r));
    if (!r.bhGuid) {
      if (yarim.includes("belge")) uyarilar.push(YARIM_UYARI);
      else {
        const govde = faturaGovdesi(col, r, m, await stoklar(r));
        const res = await niyetli(col, r, "belge", () => bhPostFirm("/b2b/addinvoice", govde));
        r.bhGuid = res.guid; r.bhUrl = res.url; r.bhFaturali = false; r.bhGonderim = Date.now(); r.bhBelgeOzet = ozet;
        // Belge oluştu: sonraki adımda hata olsa bile guid kaybolmasın
        await yama(col, r, { bhGuid: r.bhGuid, bhUrl: r.bhUrl, bhFaturali: false, bhGonderim: r.bhGonderim, bhBelgeOzet: ozet, bhYarim: r.bhYarim });
      }
    } else if (!r.bhBelgeOzet) {
      // Bu sürümden önce gönderilmiş belge: BizimHesap'taki hali kabul edilir, fatura yeniden gönderilmez
      r.bhBelgeOzet = ozet;
    } else if (r.bhBelgeOzet !== ozet) {
      uyarilar.push(r.bhFaturali ? DEGISTI_UYARI_FATURA : DEGISTI_UYARI_TASLAK);
    }
  }

  // 2) Tahsilatlar
  const P: Para = { col, r, alan: "bhGonderilenTahsilat", niyet: "tahsilat", cari };
  // S-3b: belirsiz tahsilatların mutabakatı ve yönetici kararları
  const bel = await belirsizIsle(P, uyarilar);
  const yarimT: string[] = r.bhYarim || [];
  const gonderilen: Rec[] = r.bhGonderilenTahsilat || [];
  const anahtar = (t: Rec) => `${t.t}|${num(t.tutar)}|${t.yontem}`;
  const istenen = aktif ? (r.tahsilatlar || []).filter((t: Rec) => t.yontem !== "Veresiye" && num(t.tutar) > 0) : [];
  const istenenSet = new Set(istenen.map(anahtar));
  const iptalEdilen: Rec[] = r.bhIptalEdilenTahsilat || [];
  // S-3c: gönderilmiş bir tahsilat iptal edilecekse belge önce faturalaşma açısından kontrol edilir
  const iptalAday = !faturaliKapali && gonderilen.some((g) => !istenenSet.has(g.anahtar) && !iptalEdilen.some((x) => x.guid === g.guid) && !yarimT.includes("tahsilat-iptal:" + g.guid));
  if (iptalAday && r.bhGuid && !r.bhFaturali && (await faturaDurumu(col, r, cari)) === "bilinmiyor") return ertele(r, uyarilar, IPTAL_ERTELENDI);
  // K-1: faturalaşmış (açık) belgede gönderilmiş tahsilat programda silinmiş/değişmiş görünüyorsa hiçbir tahsilat
  // iptal edilmez ve bu turda yeni tahsilat da gönderilmez (düzeltme = eski iptal + yeni ekleme çift tahsilat olmasın)
  const faturaliTahsilatSorunu = !faturaliKapali && !!r.bhFaturali && gonderilen.some((g) => !istenenSet.has(g.anahtar));
  if (faturaliTahsilatSorunu) uyarilar.push(FATURALI_TAHSILAT);
  const kalan: Rec[] = [];
  for (const g of gonderilen) {
    // Faturalaşmış belgenin gönderilmiş tahsilatları otomatik iptal edilmez
    if (istenenSet.has(g.anahtar) || faturaliKapali || faturaliTahsilatSorunu) { kalan.push(g); continue; }
    if (g.guid && iptalEdilen.some((x) => x.guid === g.guid)) {
      // Bu tahsilat daha önce iptal edilmiş: ikinci kez iptal isteği gönderilmez
      r.bhGonderilenTahsilat = (r.bhGonderilenTahsilat || []).filter((x: Rec) => x.guid !== g.guid);
      await yama(col, r, { bhGonderilenTahsilat: r.bhGonderilenTahsilat });
      continue;
    }
    if (!g.guid) { kalan.push(g); uyarilar.push(GUIDSIZ_IPTAL); continue; }
    if (yarimT.includes("tahsilat-iptal:" + g.guid)) { kalan.push(g); uyarilar.push(YARIM_UYARI); continue; }
    await niyetli(col, r, "tahsilat-iptal:" + g.guid, () => bhPostFirm("/document/CancelCollection", { guid: g.guid }));
    iptalEdilen.push({ anahtar: g.anahtar, guid: g.guid, zaman: Date.now() });
    r.bhIptalEdilenTahsilat = iptalEdilen;
    r.bhGonderilenTahsilat = (r.bhGonderilenTahsilat || []).filter((x: Rec) => x.guid !== g.guid);
    await yama(col, r, { bhGonderilenTahsilat: r.bhGonderilenTahsilat, bhIptalEdilenTahsilat: iptalEdilen, bhYarim: r.bhYarim });
  }
  const kalanSet = new Set(kalan.map((g) => g.anahtar));
  // Belirsiz tahsilat çözülene kadar bu belgeye yeni tahsilat gönderilmez
  for (const t of (faturaliTahsilatSorunu || bel.bekleyen ? [] : istenen)) {
    const a = anahtar(t);
    if (kalanSet.has(a)) continue;
    if (yarimT.includes("tahsilat:" + a)) { uyarilar.push(YARIM_UYARI); continue; }
    if (!musteriKod) throw new Error("BizimHesap'ta Perakende Müşteri carisi bulunamadı (Ayarlar)");
    const res = await paraGonder(P, a, (kimlik) => tahsilatEkle(musteriKod, {
      paymentType: ODEME[t.yontem] || "1", currency: "TL", amount: r2(num(t.tutar)), paymentDate: bhTarih(t.t),
      note: `${r.no} tahsilat · ${kimlik}`, cashId: t.kasaId || AYAR.kasalar?.[`${r.depo}|${t.yontem}`] || AYAR.kasalar?.[t.yontem] || undefined,
    }, m?.eposta));
    if (!res) { uyarilar.push(BELIRSIZ_YENI); break; }
    kalan.push({ anahtar: a, guid: res.guid, kimlik: res.kimlik });
    r.bhGonderilenTahsilat = [...kalan];
    await yama(col, r, { bhGonderilenTahsilat: r.bhGonderilenTahsilat, bhYarim: r.bhYarim });
  }
  r.bhGonderilenTahsilat = kalan;
  r.tahsilatlar = (r.tahsilatlar || []).map((t: Rec) => ({ ...t, bhAktarildi: t.yontem === "Veresiye" ? true : kalan.some((g) => g.anahtar === anahtar(t)) }));
  r.bhUyari = uyarilar.length ? [...new Set(uyarilar)].join(" ") : null;
  // Otomatik kontrolü süren belirsiz işlem varsa kayıt sırada kalır (cron yeniden bakar)
  r.bhAktarildi = !(bel.otomatik || paraSirada(r)); r.bhDegisti = false; r.bhHata = null;
}
const paraSirada = (r: Rec) => (r.bhBelirsiz || []).some((e: Rec) => e.durum === "kontrol");

// Satış faturası gövdesi. Satır tutarları yuvarlandıktan sonra toplam, programın toplamına
// (Σ adet×fiyat − iskonto) eşitlenir: kuruş farkı son satırın net tutarına eklenir.
async function stoklar(r: Rec) {
  const o: Record<string, Rec | null> = {};
  for (const k of r.kalemler || []) if (k.stokId && !(k.stokId in o)) o[k.stokId] = await getDoc("stok", k.stokId);
  return o;
}
export function faturaGovdesi(col: string, r: Rec, m: Rec | null, st: Record<string, Rec | null>) {
  const kalemler = (r.kalemler || []).filter((k: Rec) => num(k.adet) > 0);
  if (!kalemler.length) throw new Error("Kalem yok");
  const brut = kalemler.reduce((s: number, k: Rec) => s + num(k.adet) * num(k.fiyat), 0);
  const indirim = Math.min(num(r.indirim), brut), oran = brut > 0 ? (brut - indirim) / brut : 1;
  const hedef = r2(brut - indirim);
  const details: Rec[] = [];
  for (const k of kalemler) {
    const kdv = num(k.kdv), adet = num(k.adet), s = k.stokId ? st[k.stokId] : null;
    const birimHaric = num(k.fiyat) / (1 + kdv / 100);
    const gross = r2(adet * birimHaric), net = r2(gross * oran), disc = r2(gross - net), tax = r2(net * kdv / 100);
    const kod = s?.kod || (k.tip === "parca" ? (k.kod || "") : (AYAR.iscilikKod || "AKCAN-ISCILIK"));
    details.push({
      productId: kod || undefined,
      productName: s?.ad || k.ad || (k.tip === "parca" ? "Parça" : "İşçilik"),
      barcode: s?.barkod || undefined,
      warehouseId: AYAR.depolar?.[r.depo] || undefined,
      note: s ? "" : (k.ad || ""),
      taxRate: kdv, quantity: adet, unitPrice: r2(birimHaric), grossPrice: gross, discount: disc, net, tax, total: r2(net + tax),
    });
  }
  const topla = (a: string) => r2(details.reduce((x, d) => x + d[a], 0));
  const fark = r2(hedef - (topla("net") + topla("tax")));
  if (fark !== 0 && Math.abs(fark) < 1) {
    const son = details[details.length - 1];
    son.net = r2(son.net + fark); son.discount = r2(son.grossPrice - son.net); son.total = r2(son.net + son.tax);
  }
  const G = topla("grossPrice"), D = topla("discount"), N = topla("net"), T = topla("tax");
  const tarih = col === "satislar" ? r.tarih : (r.kapanis || r.teslim || r.giris);
  const plaka = r.plaka ? " · " + r.plaka : "";
  return {
    invoiceNo: r.no, invoiceType: 3,
    note: `${r.no}${plaka}${col === "isemirleri" ? " · Servis" : " · Akcan Oto Servis"}`,
    dates: { invoiceDate: bhTarih(tarih), dueDate: bhTarih(tarih) },
    customer: musteriBH(m),
    amounts: { currency: "TL", gross: G, discount: D, net: N, tax: T, total: r2(N + T) },
    details,
  };
}

// --- Alış faturası (invoiceType 5) ve tedarikçi ödemeleri
function tedarikciBH(t: Rec | null, ad: string) {
  return {
    customerId: String(t?.kod || "").trim() || undefined, title: t?.ad || ad || "Tedarikçi", address: t?.adres || "-",
    taxNo: String(t?.vergiNo || "").replace(/\D/g, "") || undefined, phone: telRakam(t?.tel || ""),
  };
}
async function odemeEkle(t: Rec | null, ad: string, o: Rec, not: string, depo?: string) {
  return await bhPostFirm("/b2b/AddSupplierPayment", {
    PaymentType: ODEME[o.yontem] || "1", Currency: "TL", Amount: r2(num(o.tutar)), PaymentDate: bhTarih(o.t), Note: not,
    CashId: o.kasaId || (depo ? AYAR.kasalar?.[`${depo}|${o.yontem}`] : undefined) || AYAR.kasalar?.[o.yontem] || undefined,
    Supplier: { SupplierId: t?.bhId || undefined, Title: t?.ad || ad, Email: t?.eposta || "tedarikci@akcangroup.com", TaxNo: String(t?.vergiNo || "").replace(/\D/g, "") || undefined },
  });
}
async function alisGonder(r: Rec) {
  const t = r.tedarikciId ? await getDoc("tedarikciler", r.tedarikciId) : null;
  const cari = String(r.tedarikciId || "");
  const uyarilar: string[] = [];
  // S-3c: yeniden gönderimde eski taslak iptalinden önce faturalaşma kontrolü
  if (r.bhYenidenGonder && !r.iptal && r.bhGuid && !r.bhFaturali && (r.bhUyari || (r.bhYarim || []).length)) {
    if ((await faturaDurumu("alislar", r, cari)) === "bilinmiyor") return ertele(r, uyarilar, IPTAL_ERTELENDI);
  }
  if (yenidenGonderIstegi(r, uyarilar) && !r.iptal) await eskiTaslagiIptal("alislar", r);
  const yarim: string[] = r.bhYarim || [];
  const ozet = await ozetAl(belgeIcerik("alislar", r));
  // Faturalaşmış alış iptal edildi: BizimHesap'taki fatura ve ödemelere dokunulmaz
  let faturaliKapali = !!r.iptal && !!r.bhGuid && !!r.bhFaturali;
  if (faturaliKapali) {
    uyarilar.push(FATURALI_IPTAL);
  } else if (r.iptal) {
    if (r.bhGuid && yarim.includes("iptal:" + r.bhGuid)) uyarilar.push(YARIM_UYARI);
    else if (r.bhGuid) {
      // S-3c: iptal isteğinden önce zorunlu faturalaşma kontrolü
      const fd = await faturaDurumu("alislar", r, cari);
      if (fd === "bilinmiyor") return ertele(r, uyarilar, IPTAL_ERTELENDI);
      if (fd === "faturali") { faturaliKapali = true; uyarilar.push(FATURALI_IPTAL); }
      else {
        const guid = r.bhGuid;
        await niyetli("alislar", r, "iptal:" + guid, () => bhPostFirm("/b2b/cancelinvoice", { guid }));
        r.bhGuid = null; r.bhBelgeOzet = null;
        await yama("alislar", r, { bhGuid: null, bhBelgeOzet: null, bhYarim: r.bhYarim });
      }
    }
  } else if (r.bhGuid && !r.bhBelgeOzet) {
    r.bhBelgeOzet = ozet;
  } else if (r.bhGuid && r.bhBelgeOzet !== ozet) {
    uyarilar.push(r.bhFaturali ? DEGISTI_UYARI_FATURA : DEGISTI_UYARI_TASLAK);
  } else if (!r.bhGuid && yarim.includes("belge")) {
    uyarilar.push(YARIM_UYARI);
  }
  if (!r.bhGuid && !r.iptal && !yarim.includes("belge") && !String(t?.kod || "").trim()) {
    // BizimHesap fatura API'si faturanın sahibini cari koduna göre buluyor; kodsuz tedarikçide yeni müşteri kartı açıyor
    // (ALS-261217-01). Kodsuz tedarikçiye alış faturası gönderilmez.
    uyarilar.push(TEDARIKCI_KODSUZ);
  } else if (!r.bhGuid && !r.iptal && !yarim.includes("belge")) {
    const kalemler = (r.kalemler || []).filter((k: Rec) => num(k.adet) > 0);
    if (!kalemler.length) throw new Error("Kalem yok");
    let N = 0, T = 0; const details: Rec[] = [];
    for (const k of kalemler) {
      const st = k.stokId ? await getDoc("stok", k.stokId) : null;
      const kdv = num(k.kdv), adet = num(k.adet), net = r2(adet * num(k.fiyat)), tax = r2(net * kdv / 100);
      N += net; T += tax;
      details.push({ productId: st?.kod || k.kod || undefined, productName: st?.ad || k.ad, barcode: st?.barkod || undefined,
        warehouseId: AYAR.depolar?.[r.depo] || undefined, taxRate: kdv, quantity: adet, unitPrice: r2(num(k.fiyat)), grossPrice: net, discount: 0, net, tax, total: r2(net + tax) });
    }
    const res = await niyetli("alislar", r, "belge", () => bhPostFirm("/b2b/addinvoice", {
      invoiceNo: String(r.faturaNo || "").trim() || r.no, invoiceType: 5, note: r.no,
      dates: { invoiceDate: bhTarih(r.tarih), dueDate: bhTarih(r.vade || r.tarih) },
      customer: tedarikciBH(t, r.tedarikciAd), amounts: { currency: "TL", gross: r2(N), discount: 0, net: r2(N), tax: r2(T), total: r2(N + T) }, details,
    }));
    r.bhGuid = res.guid; r.bhFaturali = false; r.bhGonderim = Date.now(); r.bhBelgeOzet = ozet;
    await yama("alislar", r, { bhGuid: r.bhGuid, bhFaturali: false, bhGonderim: r.bhGonderim, bhBelgeOzet: ozet, bhYarim: r.bhYarim });
  }
  const P: Para = { col: "alislar", r, alan: "bhGonderilenOdeme", niyet: "odeme", cari };
  const bel = await belirsizIsle(P, uyarilar);
  const yarimO: string[] = r.bhYarim || [];
  const gonderilen: Rec[] = r.bhGonderilenOdeme || [];
  const istenen = r.iptal ? [] : (r.odemeler || []).filter((o: Rec) => num(o.tutar) > 0);
  const anahtar = (o: Rec) => `${o.t}|${num(o.tutar)}|${o.yontem}`;
  const ist = new Set(istenen.map(anahtar)); const kalan: Rec[] = [];
  const iptalEdilen: Rec[] = r.bhIptalEdilenOdeme || [];
  // S-3c: gönderilmiş ödeme iptal edilecekse alış önce faturalaşma açısından kontrol edilir
  const iptalAday = !faturaliKapali && gonderilen.some((g) => !ist.has(g.anahtar) && !iptalEdilen.some((x) => x.guid === g.guid) && !yarimO.includes("odeme-iptal:" + g.guid));
  if (iptalAday && r.bhGuid && !r.bhFaturali && (await faturaDurumu("alislar", r, cari)) === "bilinmiyor") return ertele(r, uyarilar, IPTAL_ERTELENDI);
  const faturaliOdemeSorunu = !faturaliKapali && !!r.bhFaturali && gonderilen.some((g) => !ist.has(g.anahtar));
  if (faturaliOdemeSorunu) uyarilar.push(FATURALI_TAHSILAT);
  for (const g of gonderilen) {
    if (ist.has(g.anahtar) || faturaliKapali || faturaliOdemeSorunu) { kalan.push(g); continue; }
    if (g.guid && iptalEdilen.some((x) => x.guid === g.guid)) continue; // daha önce iptal edilmiş: ikinci istek yok
    if (!g.guid) { kalan.push(g); uyarilar.push(GUIDSIZ_IPTAL); continue; }
    if (yarimO.includes("odeme-iptal:" + g.guid)) { kalan.push(g); uyarilar.push(YARIM_UYARI); continue; }
    await niyetli("alislar", r, "odeme-iptal:" + g.guid, () => bhPostFirm("/document/CancelCollection", { guid: g.guid }));
    iptalEdilen.push({ anahtar: g.anahtar, guid: g.guid, zaman: Date.now() });
    r.bhIptalEdilenOdeme = iptalEdilen;
    await yama("alislar", r, { bhGonderilenOdeme: [...kalan, ...gonderilen.slice(gonderilen.indexOf(g) + 1)], bhIptalEdilenOdeme: iptalEdilen, bhYarim: r.bhYarim });
  }
  const ks = new Set(kalan.map((g) => g.anahtar));
  for (const o of (faturaliOdemeSorunu || bel.bekleyen ? [] : istenen)) {
    const a = anahtar(o);
    if (ks.has(a)) continue;
    if (yarimO.includes("odeme:" + a)) { uyarilar.push(YARIM_UYARI); continue; }
    const res = await paraGonder(P, a, (kimlik) => odemeEkle(t, r.tedarikciAd, o, `${r.no} ödeme · ${kimlik}`, r.depo));
    if (!res) { uyarilar.push(BELIRSIZ_YENI); break; }
    kalan.push({ anahtar: a, guid: res.guid, kimlik: res.kimlik });
    await yama("alislar", r, { bhGonderilenOdeme: [...kalan], bhYarim: r.bhYarim });
  }
  r.bhGonderilenOdeme = kalan;
  r.odemeler = (r.odemeler || []).map((o: Rec) => ({ ...o, bhAktarildi: kalan.some((g) => g.anahtar === anahtar(o)) }));
  r.bhUyari = uyarilar.length ? [...new Set(uyarilar)].join(" ") : null;
  r.bhAktarildi = !(bel.otomatik || paraSirada(r)); r.bhHata = null;
}
// Müşteri/tedarikçi ödemeleri: hangi ödemenin gittiği sunucuya ait bhGonderilenOdemeler listesinde tutulur
const odemeAnahtar = (o: Rec) => `${o.t}|${num(o.tutar)}|${o.yontem}`;
async function odemeleriGonder(col: string, x: Rec, cari: string, gonder: (o: Rec, kimlik: string) => Promise<Rec>) {
  const uyarilar: string[] = [];
  yenidenGonderIstegi(x, uyarilar);
  const P: Para = { col, r: x, alan: "bhGonderilenOdemeler", niyet: "odeme", cari };
  // S-3b: belirsiz ödemelerin mutabakatı; çözülene kadar bu kayda yeni ödeme gönderilmez
  const bel = await belirsizIsle(P, uyarilar);
  const gonderilen: Rec[] = x.bhGonderilenOdemeler || [];
  const yarim: string[] = x.bhYarim || [];
  for (const o of (bel.bekleyen ? [] : x.odemeler || [])) {
    const a = odemeAnahtar(o);
    if (num(o.tutar) <= 0 || o.bhAktarildi || gonderilen.some((g) => g.anahtar === a)) continue;
    if (yarim.includes("odeme:" + a)) { uyarilar.push(YARIM_UYARI); continue; }
    const res = await paraGonder(P, a, (kimlik) => gonder(o, kimlik));
    if (!res) { uyarilar.push(BELIRSIZ_YENI); break; }
    gonderilen.push({ anahtar: a, guid: res.guid, kimlik: res.kimlik });
    x.bhGonderilenOdemeler = gonderilen;
    await yama(col, x, { bhGonderilenOdemeler: gonderilen, bhYarim: x.bhYarim });
  }
  x.bhGonderilenOdemeler = gonderilen;
  x.odemeler = (x.odemeler || []).map((o: Rec) => {
    const g = gonderilen.find((y) => y.anahtar === odemeAnahtar(o));
    return g ? { ...o, bhAktarildi: true, bhGuid: g.guid } : o;
  });
  x.bhUyari = uyarilar.length ? [...new Set(uyarilar)].join(" ") : null;
  return bel.otomatik || paraSirada(x);
}
async function tedarikciOdemeGonder(t: Rec) {
  const sirada = await odemeleriGonder("tedarikciler", t, String(t.bhId || t.id || ""), (o, kimlik) => odemeEkle(t, t.ad, o, `${o.not || "Akcan Oto Servis tedarikçi ödemesi"} · ${kimlik}`));
  t.bhBekleyen = sirada; t.bhHata = null;
}

async function musteriGonder(m: Rec) {
  if (!m.bhId && m.bhAktarildi === false) {
    if (m.bhYenidenGonder && (m.bhUyari || (m.bhYarim || []).length)) m.bhYarim = (m.bhYarim || []).filter((x: string) => x !== "musteri");
    if ((m.bhYarim || []).includes("musteri")) throw new Error(YARIM_UYARI);
    const data = await niyetli("musteriler", m, "musteri", () => bhPostToken("/b2b/addcustomer", {
      customerId: m.id, title: m.ad, phone: telRakam(m.tel), email: m.eposta || "", address: m.adres || "", currency: "TL",
    }));
    m.bhId = data.code; m.bhKod = m.id; m.kaynak = "BizimHesap";
    await yama("musteriler", m, { bhId: m.bhId, bhKod: m.bhKod, kaynak: m.kaynak, bhYarim: m.bhYarim });
  }
  m.bhAktarildi = true;
  // S-3b: tek müşteri kimliği (faturadakiyle aynı); sırayla deneme yok
  const musteriKod = String(m.bhKod || m.bhId || "");
  const sirada = await odemeleriGonder("musteriler", m, String(m.bhId || ""), (o, kimlik) => tahsilatEkle(musteriKod, {
    paymentType: ODEME[o.yontem] || "1", currency: "TL", amount: r2(num(o.tutar)), paymentDate: bhTarih(o.t),
    note: `${o.not || "Akcan Oto Servis tahsilat"} · ${kimlik}`, cashId: o.kasaId || AYAR.kasalar?.[o.yontem] || undefined,
  }, m.eposta));
  m.bhBekleyen = sirada; m.bhHata = null;
}

async function stokGonder(s: Rec) {
  if (!s.kod) throw new Error("Stok kodu boş");
  await bhPostToken("/b2b/addproduct", {
    id: s.kod, title: s.ad, barcode: s.barkod || undefined, price: r2(num(s.satis) / (1 + num(s.kdv) / 100)),
    taxRate: num(s.kdv), currency: "TL", unit: s.birim && /^ad/i.test(s.birim) ? "Adet" : (s.birim || "Adet"),
    productType: s.tur === "hizmet" ? 2 : 1,
  });
  s.kaynak = "BizimHesap"; s.bhHata = null;
}

// Sunucunun kayda geri yazdığı alanlar (geri kalanına dokunulmaz)
const YAZILAN: Record<string, string[]> = {
  satislar: ["bhGuid", "bhUrl", "bhFaturali", "bhGonderim", "bhBelgeOzet", "bhYarim", "bhUyari", "bhYenidenGonder", "bhGonderilenTahsilat", "bhIptalEdilenTahsilat", "bhBelirsiz", "bhFaturaKontrol", "tahsilatlar", "bhAktarildi", "bhDegisti", "bhHata"],
  alislar: ["bhGuid", "bhFaturali", "bhGonderim", "bhBelgeOzet", "bhYarim", "bhUyari", "bhYenidenGonder", "bhGonderilenOdeme", "bhIptalEdilenOdeme", "bhBelirsiz", "bhFaturaKontrol", "odemeler", "bhAktarildi", "bhHata"],
  musteriler: ["bhId", "bhKod", "kaynak", "bhAktarildi", "bhGonderilenOdemeler", "bhYarim", "bhUyari", "bhYenidenGonder", "bhBelirsiz", "odemeler", "bhBekleyen", "bhHata"],
  tedarikciler: ["bhGonderilenOdemeler", "bhYarim", "bhUyari", "bhYenidenGonder", "bhBelirsiz", "odemeler", "bhBekleyen", "bhHata"],
  stok: ["kaynak", "bhHata"],
};
YAZILAN.isemirleri = YAZILAN.satislar;
const sec = (o: Rec, k: string[]) => Object.fromEntries(k.filter((x) => x in o).map((x) => [x, o[x] ?? null]));

function gerekli(col: string, d: Rec) {
  if (col === "isemirleri" || col === "satislar") {
    if (d.bhAktarildi !== false) return "gerek yok";
    if (col === "isemirleri" && !KAPALI.includes(d.durum) && !d.bhGuid) return "açık iş emri";
  } else if (col === "musteriler") { if (!(d.bhAktarildi === false || d.bhBekleyen === true)) return "gerek yok"; }
  else if (col === "alislar") { if (d.bhAktarildi !== false) return "gerek yok"; }
  else if (col === "tedarikciler") { if (d.bhBekleyen !== true) return "gerek yok"; }
  else if (col === "stok") { if (d.kaynak === "BizimHesap") return "gerek yok"; }
  else return "bilinmeyen";
  return "";
}

export async function isle(col: string, id: string) {
  const ilk = await getDoc(col, id);
  if (!ilk) return "yok";
  const neden = gerekli(col, ilk);
  if (neden) return neden;
  // Atomik kilit: başka bir gönderim sürüyorsa bu kayda dokunma
  const sahip = crypto.randomUUID();
  const { data: d, error: kErr } = await sb.rpc("akcan_bh_kilit_al", { p_col: col, p_id: id, p_sahip: sahip, p_sure_sn: 150 });
  if (kErr) return "hata: kilit alınamadı: " + kErr.message;
  if (!d) return "kilitli (başka gönderim sürüyor)";
  BAGLAM.set(d, { sahip, guncelleme: d.guncelleme == null ? null : String(d.guncelleme) });
  const neden2 = gerekli(col, d);
  if (neden2) { await yama(col, d, {}, true); return neden2; }
  try {
    if (col === "isemirleri" || col === "satislar") await satisGonder(col, d);
    else if (col === "musteriler") await musteriGonder(d);
    else if (col === "alislar") await alisGonder(d);
    else if (col === "tedarikciler") await tedarikciOdemeGonder(d);
    else if (col === "stok") await stokGonder(d);
    await yama(col, d, sec(d, YAZILAN[col]), true);
    return d.bhUyari ? "uyarı: " + d.bhUyari : "tamam";
  } catch (e) {
    const msg = String((e as Error).message || e).slice(0, 300);
    // Hata olsa bile o ana kadar BizimHesap'ta oluşan belge/tahsilat bilgisi korunur
    const koru = sec(d, YAZILAN[col].filter((k) => !["bhAktarildi", "bhDegisti", "tahsilatlar", "odemeler", "bhBekleyen", "bhHata"].includes(k)));
    await yama(col, d, { ...koru, bhHata: msg }, true).catch(() => {});
    return "hata: " + msg;
  }
}

Deno.serve(async (req) => {
  if (!(await sistemYetkili(req, sb))) return json({ error: "yetkisiz" }, 401);
  if (!TOKEN) return json({ error: "BH_TOKEN tanımlı değil" }, 500);
  AYAR = (await getDoc("ayarlar", "bh")) || {};
  const body = await req.json().catch(() => ({}));
  const sonuc: Record<string, string> = {};
  if (body.col && body.id) {
    sonuc[`${body.col}/${body.id}`] = await isle(body.col, body.id);
  } else {
    // Tarama: sıra önemli (önce stok ve yeni müşteriler)
    for (const col of ["stok", "musteriler", "isemirleri", "satislar", "alislar", "tedarikciler"]) {
      const { data, error } = await sb.from("docs").select("id,data").eq("col", col).or(
        col === "stok" ? "data->>kaynak.is.null,data->>kaynak.neq.BizimHesap"
        : col === "musteriler" ? "data->>bhAktarildi.eq.false,data->>bhBekleyen.eq.true"
        : col === "tedarikciler" ? "data->>bhBekleyen.eq.true,data->>bhBekleyen.eq.true"
        : "data->>bhAktarildi.eq.false",
      );
      if (error) { sonuc[col] = "sorgu hatası: " + error.message; continue; }
      for (const row of data || []) {
        // Hata veren kayıtları en fazla 10 dakikada bir dene
        if (row.data.bhHata && row.data.bhSon && Date.now() - row.data.bhSon < 9 * 60_000) continue;
        sonuc[`${col}/${row.id}`] = await isle(col, row.id);
      }
    }
  }
  return json({ sonuc });
});
