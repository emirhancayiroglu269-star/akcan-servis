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

// ---------- Mesajlar ----------
chrome.runtime.onMessage.addListener((m, gonderen, yanitla) => {
  (async () => {
    if (m.tip === "json") {
      const satirlar = A.jsonKayitlari({ url: m.url, yontem: m.yontem, istek: m.istek, yanit: m.yanit, sayfa: m.sayfa, zaman: Date.now() });
      await kuyrugaEkle(satirlar);
      yanitla({ ok: true, n: satirlar.length });
    } else if (m.tip === "tablo") {
      const satirlar = A.tabloKayitlari({ url: m.url, tablolar: m.tablolar, sayfa: m.sayfa, zaman: Date.now() });
      await kuyrugaEkle(satirlar);
      yanitla({ ok: true, n: satirlar.length });
    } else if (m.tip === "oturumKapali") {
      await durumYaz({ bhOturum: "kapalı", bhOturumZaman: Date.now() });
      if (tarama.sekme && gonderen.tab && gonderen.tab.id === tarama.sekme) taramaBitir("BizimHesap oturumu kapalı: BizimHesap'a giriş yapıp yeniden deneyin.");
      yanitla({ ok: true });
    } else if (m.tip === "giris") {
      yanitla(await girisYap(String(m.eposta || "").trim(), String(m.sifre || "")));
    } else if (m.tip === "cikis") {
      await depo.koy({ oturum: null }); yanitla({ ok: true });
    } else if (m.tip === "durum") {
      const { durum = {}, kuyruk = [], oturum: o, ayar = {}, tara = {} } = await depo.al(["durum", "kuyruk", "oturum", "ayar", "tara"]);
      yanitla({ durum, bekleyen: kuyruk.length, eposta: o && o.eposta, ayar, tarama: { calisiyor: !!tarama.sekme, sira: tarama.sira, toplam: A.TUR.length, son: tara.son } });
    } else if (m.tip === "tara") {
      yanitla(await taramaBaslat());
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

// ---------- Otomatik tarama: BizimHesap listelerini arka planda bir sekmede sırayla açar ----------
const tarama = { sekme: null, sira: 0, zaman: null };
async function taramaBaslat() {
  if (tarama.sekme) return { hata: "Tarama zaten sürüyor." };
  const o = await oturum();
  if (!o) return { hata: "Önce Akcan hesabıyla giriş yapın." };
  tarama.sira = 0;
  const sekme = await chrome.tabs.create({ url: A.BH_KOK + A.TUR[0], active: false });
  tarama.sekme = sekme.id;
  await durumYaz({ tarama: "başladı" });
  return { ok: true };
}
async function taramaBitir(not) {
  const id = tarama.sekme; tarama.sekme = null; clearTimeout(tarama.zaman);
  if (id) chrome.tabs.remove(id).catch(() => {});
  await depo.koy({ tara: { son: Date.now(), not: not || "tamamlandı" } });
  await durumYaz({ tarama: not || "tamamlandı" });
  gonderPlanla(2000);
}
chrome.tabs.onUpdated.addListener((id, bilgi) => {
  if (id !== tarama.sekme || bilgi.status !== "complete") return;
  clearTimeout(tarama.zaman);
  // sayfanın listeleri yüklemesi için bekle, sonra sıradakine geç
  tarama.zaman = setTimeout(async () => {
    tarama.sira++;
    if (tarama.sira >= A.TUR.length) return taramaBitir();
    await durumYaz({ tarama: `${tarama.sira + 1}/${A.TUR.length}` });
    chrome.tabs.update(id, { url: A.BH_KOK + A.TUR[tarama.sira] }).catch(() => taramaBitir("sekme kapandı"));
  }, 15_000);
});
chrome.tabs.onRemoved.addListener((id) => { if (id === tarama.sekme) { tarama.sekme = null; durumYaz({ tarama: "sekme kapatıldı" }); } });

// Mesai içinde (08:00–21:00) iki saatte bir otomatik tarama; kuyrukta kalan veri dakikada bir denenir
chrome.alarms.create("gonder", { periodInMinutes: 1 });
chrome.alarms.create("tara", { periodInMinutes: 120 });
chrome.alarms.onAlarm.addListener(async (a) => {
  if (a.name === "gonder") return gonder();
  if (a.name === "tara") {
    const { ayar = {} } = await depo.al("ayar");
    const saat = new Date().getHours();
    if (ayar.durdur || ayar.otomatikKapali || saat < 8 || saat >= 21) return;
    taramaBaslat();
  }
});
