// Akcan Aktaran — arka plan. Okunan veriyi temizler, kuyruğa alır ve Akcan veritabanına (bh_veri) yazar.
// Parola saklanmaz: yalnız Akcan oturum belirteci (yönetici hesabı) tarayıcının eklenti deposunda tutulur.
importScripts("ortak.js");
const A = globalThis.AKTARAN;

const SUPABASE = "https://amtgrdyongsmkrfdmhgq.supabase.co";
const ANAHTAR = "sb_publishable_o0c4V1Y-ElYjZcnHAX9Taw_DLy-0UNP"; // herkese açık anahtar (index.html ile aynı)
const PARTI = 250;
const KUYRUK_SINIRI = 20000;

const depo = {
  al: (k) => chrome.storage.local.get(k),
  koy: (o) => chrome.storage.local.set(o),
};

async function durumYaz(ek) {
  const { durum = {} } = await depo.al("durum");
  await depo.koy({ durum: Object.assign(durum, ek, { guncel: Date.now() }) });
}

// ---------- Akcan oturumu ----------
async function oturum() {
  const { oturum: o } = await depo.al("oturum");
  if (!o) return null;
  if (Date.now() < (o.bitis - 60_000)) return o;
  const r = await fetch(`${SUPABASE}/auth/v1/token?grant_type=refresh_token`, {
    method: "POST", headers: { apikey: ANAHTAR, "Content-Type": "application/json" }, body: JSON.stringify({ refresh_token: o.yenileme }),
  });
  if (!r.ok) { await depo.koy({ oturum: null }); await durumYaz({ hata: "Akcan oturumu sona erdi, eklentiden yeniden giriş yapın." }); return null; }
  const j = await r.json();
  const yeni = { erisim: j.access_token, yenileme: j.refresh_token, bitis: Date.now() + j.expires_in * 1000, eposta: o.eposta };
  await depo.koy({ oturum: yeni });
  return yeni;
}

async function girisYap(eposta, sifre) {
  const r = await fetch(`${SUPABASE}/auth/v1/token?grant_type=password`, {
    method: "POST", headers: { apikey: ANAHTAR, "Content-Type": "application/json" }, body: JSON.stringify({ email: eposta, password: sifre }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return { hata: "Giriş yapılamadı: e-posta veya şifre hatalı." };
  const o = { erisim: j.access_token, yenileme: j.refresh_token, bitis: Date.now() + j.expires_in * 1000, eposta };
  const rol = await fetch(`${SUPABASE}/rest/v1/rpc/akcan_rol`, {
    method: "POST", headers: { apikey: ANAHTAR, Authorization: "Bearer " + o.erisim, "Content-Type": "application/json" }, body: "{}",
  }).then((x) => x.json()).catch(() => null);
  if (rol !== "yonetici") return { hata: "Bu eklentiyi yalnızca yönetici hesabı kullanabilir." };
  await depo.koy({ oturum: o });
  await durumYaz({ hata: null });
  gonderPlanla(1000);
  return { ok: true };
}

// ---------- Kuyruk ----------
let yaziyor = false, zaman = null;
async function kuyrugaEkle(satirlar) {
  if (!satirlar.length) return;
  const { kuyruk = [], ayar = {} } = await depo.al(["kuyruk", "ayar"]);
  if (ayar.durdur) return;
  let yeni = kuyruk.concat(satirlar);
  if (yeni.length > KUYRUK_SINIRI) yeni = yeni.slice(yeni.length - KUYRUK_SINIRI);
  await depo.koy({ kuyruk: yeni });
  await durumYaz({ okunan: (((await depo.al("durum")).durum || {}).okunan || 0) + satirlar.length });
  gonderPlanla(3000);
}

function gonderPlanla(ms) { clearTimeout(zaman); zaman = setTimeout(gonder, ms); }

async function gonder() {
  if (yaziyor) return gonderPlanla(5000);
  yaziyor = true;
  try {
    for (let tur = 0; tur < 40; tur++) {
      const { kuyruk = [] } = await depo.al("kuyruk");
      if (!kuyruk.length) break;
      const o = await oturum();
      if (!o) { await durumYaz({ hata: "Akcan oturumu yok: eklenti simgesinden giriş yapın." }); break; }
      const parti = A.tekille(kuyruk.slice(0, PARTI));
      const r = await fetch(`${SUPABASE}/rest/v1/bh_veri?on_conflict=kaynak,id`, {
        method: "POST",
        headers: { apikey: ANAHTAR, Authorization: "Bearer " + o.erisim, "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify(parti),
      });
      if (!r.ok) {
        const metin = (await r.text().catch(() => "")).slice(0, 300);
        await durumYaz({ hata: `Veritabanına yazılamadı (HTTP ${r.status}). ${metin}` });
        gonderPlanla(5 * 60_000);
        break;
      }
      const { kuyruk: guncel = [], durum = {} } = await depo.al(["kuyruk", "durum"]);
      await depo.koy({ kuyruk: guncel.slice(Math.min(PARTI, kuyruk.length)) });
      await durumYaz({ gonderilen: (durum.gonderilen || 0) + parti.length, sonGonderim: Date.now(), hata: null });
    }
  } catch (e) {
    await durumYaz({ hata: "Gönderim hatası: " + String(e && e.message || e).slice(0, 200) });
    gonderPlanla(60_000);
  } finally { yaziyor = false; }
}

// ---------- Belge ayrıntıları: hangi belgenin kalemleri yeniden okunmalı ----------
async function belgeListesi(liste, sinir) {
  const { detayIz = {} } = await depo.al("detayIz");
  const { bekleyenDetay = {} } = await depo.al("bekleyenDetay");
  const guidler = [];
  for (const { guid, iz } of liste) {
    if (guidler.length >= (sinir || 150)) break;
    if (detayIz[guid] !== iz) { guidler.push(guid); bekleyenDetay[guid] = iz; }
  }
  await depo.koy({ bekleyenDetay });
  return { guidler };
}
async function detayGeldi(guid) {
  const { detayIz = {}, bekleyenDetay = {} } = await depo.al(["detayIz", "bekleyenDetay"]);
  detayIz[guid] = bekleyenDetay[guid] || detayIz[guid] || "elle";
  delete bekleyenDetay[guid];
  await depo.koy({ detayIz, bekleyenDetay });
}

// ---------- Mesajlar ----------
chrome.runtime.onMessage.addListener((m, gonderen, yanitla) => {
  (async () => {
    if (m.tip === "json") {
      const satirlar = A.jsonKayitlari({ url: m.url, yontem: m.yontem, istek: m.istek, yanit: m.yanit, sayfa: m.sayfa, zaman: Date.now() });
      for (const r of satirlar) if (r.kaynak === "retails/getdocumentdetails/:id") await detayGeldi(r.id);
      await kuyrugaEkle(satirlar);
      yanitla({ ok: true, n: satirlar.length });
    } else if (m.tip === "tablo") {
      const satirlar = A.tabloKayitlari({ url: m.url, tablolar: m.tablolar, sayfa: m.sayfa, zaman: Date.now() });
      await kuyrugaEkle(satirlar);
      yanitla({ ok: true, n: satirlar.length });
    } else if (m.tip === "hesapBaslik") {
      const satirlar = A.hesapBaslikKaydi({ url: m.url, ad: m.ad, bakiye: m.bakiye, zaman: Date.now() });
      await kuyrugaEkle(satirlar);
      yanitla({ ok: true, n: satirlar.length });
    } else if (m.tip === "belgeListesi") {
      yanitla(await belgeListesi(m.liste || [], m.sinir));
    } else if (m.tip === "adimBitti") {
      yanitla({ ok: true });
      await adimBitti(gonderen.tab && gonderen.tab.id, m.sonuc || {});
    } else if (m.tip === "oturumKapali") {
      yanitla({ ok: true });
      await durumYaz({ bhOturum: "kapalı", bhOturumZaman: Date.now() });
      const { tarama } = await depo.al("tarama");
      if (tarama && gonderen.tab && gonderen.tab.id === tarama.sekme) await taramaBitir("BizimHesap oturumu kapalı: BizimHesap'a giriş yapıp yeniden deneyin.");
    } else if (m.tip === "giris") {
      yanitla(await girisYap(String(m.eposta || "").trim(), String(m.sifre || "")));
    } else if (m.tip === "cikis") {
      await depo.koy({ oturum: null }); yanitla({ ok: true });
    } else if (m.tip === "durum") {
      const { durum = {}, kuyruk = [], oturum: o, ayar = {}, tara = {}, tarama } = await depo.al(["durum", "kuyruk", "oturum", "ayar", "tara", "tarama"]);
      yanitla({ durum, bekleyen: kuyruk.length, eposta: o && o.eposta, ayar,
        tarama: { calisiyor: !!tarama, kip: tarama && tarama.kip, sira: tarama ? tarama.sira : 0, toplam: tarama ? tarama.adimlar.length : 0, son: tara.son, sonDerin: tara.sonDerin } });
    } else if (m.tip === "tara") {
      yanitla(await taramaBaslat(m.kip === "derin" ? "derin" : "kisa"));
    } else if (m.tip === "durdur") {
      const { ayar = {} } = await depo.al("ayar");
      await depo.koy({ ayar: Object.assign(ayar, { durdur: !!m.deger }) });
      yanitla({ ok: true });
    } else if (m.tip === "gonder") {
      gonderPlanla(0); yanitla({ ok: true });
    } else yanitla({ hata: "bilinmeyen" });
  })();
  return true;
});

// ---------- Tarama: BizimHesap ekranlarını arka planda bir sekmede sırayla açar ----------
// kisa: listeler + son 3 sayfa belge + değişen belgelerin kalemleri (mesai içinde iki saatte bir)
// derin: tüm belge geçmişi + kalemler + her tedarikçinin ayrıntılı ekstresi (günde bir, ya da "Tüm geçmişi çek")
// Durum depoda tutulur: arka plan uyutulsa da kaldığı yerden devam eder.
async function tedarikciEkstreleri() {
  const o = await oturum();
  if (!o) return [];
  const r = await fetch(`${SUPABASE}/rest/v1/docs?col=eq.tedarikciler&select=id`, { headers: { apikey: ANAHTAR, Authorization: "Bearer " + o.erisim } });
  if (!r.ok) return [];
  const j = await r.json();
  return j.map((x) => String(x.id || "")).filter((g) => /^[0-9A-F]{32}$/i.test(g))
    .map((g) => ({ yol: "/web/ngn/rep/ngnaccountabstractdetails?rc=1&identity=" + g.toUpperCase() }));
}

async function taramaBaslat(kip) {
  const { tarama: eski } = await depo.al("tarama");
  if (eski && Date.now() - (eski.son || 0) < 45 * 60_000) return { hata: "Tarama zaten sürüyor." };
  if (eski) await taramaBitir("yarıda kaldı");
  const o = await oturum();
  if (!o) return { hata: "Önce Akcan hesabıyla giriş yapın." };
  const adimlar = A.ADIMLAR.map((a) => Object.assign({}, a));
  if (kip === "derin") adimlar.push(...(await tedarikciEkstreleri()));
  const sekme = await chrome.tabs.create({ url: A.BH_KOK + adimlar[0].yol, active: false });
  await depo.koy({ tarama: { kip, adimlar, sira: 0, sekme: sekme.id, basla: Date.now(), son: Date.now(), gonderildi: false, ozet: {} } });
  await durumYaz({ tarama: (kip === "derin" ? "tüm geçmiş " : "") + "başladı" });
  return { ok: true };
}

async function taramaBitir(not) {
  const { tarama } = await depo.al("tarama");
  await depo.koy({ tarama: null });
  if (tarama && tarama.sekme) chrome.tabs.remove(tarama.sekme).catch(() => {});
  const { tara = {} } = await depo.al("tara");
  tara.son = Date.now(); tara.not = not || "tamamlandı";
  if (tarama && tarama.kip === "derin" && !not) tara.sonDerin = Date.now();
  if (tarama) tara.ozet = tarama.ozet;
  await depo.koy({ tara });
  await durumYaz({ tarama: (tarama && tarama.kip === "derin" ? "tüm geçmiş " : "") + (not || "tamamlandı") });
  gonderPlanla(2000);
}

async function adimGonder(tarama) {
  const a = tarama.adimlar[tarama.sira];
  const derin = tarama.kip === "derin";
  tarama.gonderildi = true; tarama.son = Date.now();
  await depo.koy({ tarama });
  await durumYaz({ tarama: `${derin ? "tüm geçmiş " : ""}${tarama.sira + 1}/${tarama.adimlar.length}` });
  chrome.tabs.sendMessage(tarama.sekme, { tip: "adim", eylem: a.eylem || null, maxSayfa: derin ? 200 : 3, detaySiniri: derin ? 1500 : 150, tumu: derin }).catch(() => {});
}

async function adimBitti(sekmeId, sonuc) {
  const { tarama } = await depo.al("tarama");
  if (!tarama || sekmeId !== tarama.sekme) return;
  const a = tarama.adimlar[tarama.sira];
  if (sonuc.belge) tarama.ozet.belge = (tarama.ozet.belge || 0) + sonuc.belge;
  if (sonuc.detay) tarama.ozet.detay = (tarama.ozet.detay || 0) + sonuc.detay;
  if (sonuc.hata) tarama.ozet.hatalar = (tarama.ozet.hatalar || []).concat(a.yol + ": " + sonuc.hata).slice(-10);
  const var_ = new Set(tarama.adimlar.map((x) => x.yol));
  for (const b of sonuc.baglantilar || []) {
    const yol = A.yolAl(b) && (new URL(b)).pathname + (new URL(b)).search;
    if (yol && A.sayfaOkunur(b) && !var_.has(yol)) { tarama.adimlar.splice(tarama.sira + 1, 0, { yol }); var_.add(yol); }
  }
  tarama.sira++;
  tarama.gonderildi = false; tarama.son = Date.now();
  if (tarama.sira >= tarama.adimlar.length) { await depo.koy({ tarama }); return taramaBitir(); }
  await depo.koy({ tarama });
  chrome.tabs.update(tarama.sekme, { url: A.BH_KOK + tarama.adimlar[tarama.sira].yol }).catch(() => taramaBitir("sekme kapandı"));
}

chrome.tabs.onUpdated.addListener(async (id, bilgi) => {
  if (bilgi.status !== "complete") return;
  const { tarama } = await depo.al("tarama");
  if (!tarama || id !== tarama.sekme || tarama.gonderildi) return;
  adimGonder(tarama);
});
chrome.tabs.onRemoved.addListener(async (id) => {
  const { tarama } = await depo.al("tarama");
  if (tarama && id === tarama.sekme) { tarama.sekme = null; await depo.koy({ tarama }); await taramaBitir("sekme kapatıldı"); }
});

// Mesai içinde (08:00–21:00) iki saatte bir kısa tarama, günün ilk taramasında tüm geçmiş;
// kuyrukta kalan veri dakikada bir denenir; takılan tarama 45 dakikada kapatılır.
chrome.alarms.create("gonder", { periodInMinutes: 1 });
chrome.alarms.create("tara", { periodInMinutes: 120 });
chrome.alarms.onAlarm.addListener(async (a) => {
  if (a.name === "gonder") {
    const { tarama } = await depo.al("tarama");
    if (tarama && Date.now() - (tarama.son || 0) > 45 * 60_000) await taramaBitir("yanıt alınamadı (45 dk)");
    return gonder();
  }
  if (a.name === "tara") {
    const { ayar = {}, tara = {} } = await depo.al(["ayar", "tara"]);
    const saat = new Date().getHours();
    if (ayar.durdur || ayar.otomatikKapali || saat < 8 || saat >= 21) return;
    const bugun = new Date().toDateString();
    const derin = !tara.sonDerin || new Date(tara.sonDerin).toDateString() !== bugun;
    taramaBaslat(derin ? "derin" : "kisa");
  }
});
