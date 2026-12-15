import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
var BH = "https://uygulama.bizimhesap.com/api";
var TOKEN = Deno.env.get("BH_TOKEN") ?? "";
var sb = createClient(Deno.env.get("SUPABASE_URL"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"), {
  auth: { persistSession: false }
});
var KAPALI = ["Tamamlandı", "Teslim Edildi"];
var _secret = null;
async function yetkili(req) {
  if (_secret === null) {
    const { data } = await sb.from("akcan_gizli").select("deger").eq("ad", "fn_secret").maybeSingle();
    _secret = data?.deger ?? "";
  }
  const g = req.headers.get("x-akcan-secret") || "";
  return !!_secret && g.length === _secret.length && g === _secret;
}
var json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json" } });
function trNum(v) {
  if (typeof v === "number") return isFinite(v) ? v : 0;
  let s = String(v ?? "").replace(/TL|\s/gi, "");
  if (!s) return 0;
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  const n = Number(s);
  return isFinite(n) ? n : 0;
}
var num = (v) => {
  if (typeof v === "number") return isFinite(v) ? v : 0;
  return trNum(v);
};
var r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
async function bhPostToken(path, body) {
  const r = await fetch(BH + path, { method: "POST", headers: { Token: TOKEN, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const t = await r.text();
  let j;
  try {
    j = JSON.parse(t);
  } catch {
    throw new Error(`BizimHesap ${path} HTTP ${r.status}: ${t.slice(0, 200)}`);
  }
  if (!r.ok) throw new Error(`BizimHesap ${path} HTTP ${r.status}: ${j.ExceptionMessage || j.Message || ""}`);
  if (j.resultCode !== 1) throw new Error(`BizimHesap ${path}: ${j.errorText || "hata"}`);
  return j.data;
}
async function bhPostFirm(path, body) {
  const r = await fetch(BH + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ firmId: TOKEN, ...body }) });
  const t = await r.text();
  let j;
  try {
    j = JSON.parse(t);
  } catch {
    throw new Error(`BizimHesap ${path} HTTP ${r.status}: ${t.slice(0, 200)}`);
  }
  if (!r.ok) throw new Error(`BizimHesap ${path} HTTP ${r.status}: ${j.ExceptionMessage || j.Message || ""}`);
  if (j.error) throw new Error(`BizimHesap ${path}: ${j.error}`);
  if (j.status !== void 0 && String(j.status) === "-1") throw new Error(`BizimHesap ${path}: işlem başarısız`);
  return j;
}
async function getDoc(col, id) {
  const { data, error } = await sb.from("docs").select("data").eq("col", col).eq("id", id).maybeSingle();
  if (error) throw error;
  return data?.data ?? null;
}
async function putDoc(col, id, data) {
  const { error } = await sb.from("docs").upsert({ col, id, data: { ...data, id } });
  if (error) throw error;
}
function bhTarih(ms) {
  const d = new Date((ms || Date.now()) + 3 * 36e5);
  return d.toISOString().slice(0, 19);
}
var AYAR = {};
var ODEME = { "Nakit": "1", "Kredi Kartı": "2", "Havale/EFT": "3" };
var telRakam = (t) => {
  let d = String(t || "").replace(/\D/g, "");
  if (d.startsWith("90") && d.length === 12) d = d.slice(2);
  if (d.startsWith("0")) d = d.slice(1);
  return d;
};
function musteriBH(m) {
  if (!m) {
    return { customerId: AYAR.perakendeKod || AYAR.perakendeId || "", title: AYAR.perakendeAd || "Perakende M\xFCşteri", address: "-" };
  }
  return {
    customerId: m.bhKod || m.bhId || m.id,
    title: m.ad,
    address: m.adres || "-",
    phone: telRakam(m.tel),
    email: m.eposta || "",
    taxNo: String(m.vergi || "").replace(/\D/g, "").length >= 10 ? String(m.vergi).replace(/\D/g, "").slice(-11) : ""
  };
}
async function tahsilatEkle(adaylar, govde, eposta) {
  let son = null;
  for (const id of adaylar) {
    try {
      return await bhPostFirm("/b2b/AddCollection", { ...govde, customer: { customerId: id, email: eposta || "musteri@akcangroup.com" } });
    } catch (e) {
      son = e;
      if (!/HTTP 500/.test(String(e.message))) throw e;
    }
  }
  throw son || new Error("Tahsilat eklenemedi");
}
async function satisGonder(col, r) {
  const aktif = col === "satislar" ? !r.iptal : KAPALI.includes(r.durum);
  const m = r.musteriId ? await getDoc("musteriler", r.musteriId) : null;
  const adaylar = [...new Set((m ? [m.bhKod, m.bhId] : [AYAR.perakendeKod, AYAR.perakendeId]).filter(Boolean))];
  if (!aktif) {
    if (r.bhGuid) {
      await bhPostFirm("/b2b/cancelinvoice", { guid: r.bhGuid });
      r.bhGuid = null;
      r.bhUrl = null;
    }
  } else {
    const kalemler = (r.kalemler || []).filter((k) => num(k.adet) > 0);
    if (!kalemler.length) throw new Error("Kalem yok");
    const brut = kalemler.reduce((s, k) => s + num(k.adet) * num(k.fiyat), 0);
    const indirim = Math.min(num(r.indirim), brut), oran = brut > 0 ? (brut - indirim) / brut : 1;
    let G = 0, D = 0, N = 0, T = 0;
    const details = [];
    for (const k of kalemler) {
      const kdv = num(k.kdv), adet = num(k.adet);
      const st = k.stokId ? await getDoc("stok", k.stokId) : null;
      const birimHaric = num(k.fiyat) / (1 + kdv / 100);
      const gross = r2(adet * birimHaric), net = r2(gross * oran), disc = r2(gross - net), tax = r2(net * kdv / 100);
      G += gross;
      D += disc;
      N += net;
      T += tax;
      const kod = st?.kod || (k.tip === "parca" ? k.kod || "" : AYAR.iscilikKod || "AKCAN-ISCILIK");
      details.push({
        productId: kod || void 0,
        productName: st?.ad || k.ad || (k.tip === "parca" ? "Par\xE7a" : "İş\xE7ilik"),
        barcode: st?.barkod || void 0,
        warehouseId: AYAR.depolar?.[r.depo] || void 0,
        note: st ? "" : k.ad || "",
        taxRate: kdv,
        quantity: adet,
        unitPrice: r2(birimHaric),
        grossPrice: gross,
        discount: disc,
        net,
        tax,
        total: r2(net + tax)
      });
    }
    const tarih = col === "satislar" ? r.tarih : r.kapanis || r.teslim || r.giris;
    const plaka = r.plaka ? " \xB7 " + r.plaka : "";
    const res = await bhPostFirm("/b2b/addinvoice", {
      invoiceNo: r.no,
      invoiceType: 3,
      note: `${r.no}${plaka}${col === "isemirleri" ? " \xB7 Servis" : " \xB7 Akcan Oto Servis"}`,
      dates: { invoiceDate: bhTarih(tarih), dueDate: bhTarih(tarih) },
      customer: musteriBH(m),
      amounts: { currency: "TL", gross: r2(G), discount: r2(D), net: r2(N), tax: r2(T), total: r2(N + T) },
      details
    });
    r.bhGuid = res.guid;
    r.bhUrl = res.url;
    r.bhFaturali = false;
    r.bhGonderim = Date.now();
    r.bhSon = Date.now();
    await putDoc(col, r.id, r);
  }
  const gonderilen = r.bhGonderilenTahsilat || [];
  const istenen = aktif ? (r.tahsilatlar || []).filter((t) => t.yontem !== "Veresiye" && num(t.tutar) > 0) : [];
  const anahtar = (t) => `${t.t}|${num(t.tutar)}|${t.yontem}`;
  const istenenSet = new Set(istenen.map(anahtar));
  const kalan = [];
  for (const g of gonderilen) {
    if (istenenSet.has(g.anahtar)) kalan.push(g);
    else {
      await bhPostFirm("/document/CancelCollection", { guid: g.guid });
    }
  }
  const kalanSet = new Set(kalan.map((g) => g.anahtar));
  for (const t of istenen) {
    if (kalanSet.has(anahtar(t))) continue;
    if (!adaylar.length) throw new Error("BizimHesap'ta Perakende M\xFCşteri carisi bulunamadı (Ayarlar)");
    const res = await tahsilatEkle(adaylar, {
      paymentType: ODEME[t.yontem] || "1",
      currency: "TL",
      amount: r2(num(t.tutar)),
      paymentDate: bhTarih(t.t),
      note: `${r.no} tahsilat`,
      cashId: t.kasaId || AYAR.kasalar?.[`${r.depo}|${t.yontem}`] || AYAR.kasalar?.[t.yontem] || void 0
    }, m?.eposta);
    kalan.push({ anahtar: anahtar(t), guid: res.guid });
  }
  r.bhGonderilenTahsilat = kalan;
  r.tahsilatlar = (r.tahsilatlar || []).map((t) => ({ ...t, bhAktarildi: t.yontem === "Veresiye" ? true : kalan.some((g) => g.anahtar === anahtar(t)) }));
  r.bhAktarildi = true;
  r.bhDegisti = false;
  r.bhHata = null;
}
function tedarikciBH(t, ad) {
  return {
    customerId: t?.kod || t?.bhId || void 0,
    title: t?.ad || ad || "Tedarik\xE7i",
    address: t?.adres || "-",
    taxNo: String(t?.vergiNo || "").replace(/\D/g, "") || void 0,
    phone: telRakam(t?.tel || "")
  };
}
async function odemeEkle(t, ad, o, not, depo) {
  return await bhPostFirm("/b2b/AddSupplierPayment", {
    PaymentType: ODEME[o.yontem] || "1",
    Currency: "TL",
    Amount: r2(num(o.tutar)),
    PaymentDate: bhTarih(o.t),
    Note: not,
    CashId: o.kasaId || (depo ? AYAR.kasalar?.[`${depo}|${o.yontem}`] : void 0) || AYAR.kasalar?.[o.yontem] || void 0,
    Supplier: { SupplierId: t?.bhId || void 0, Title: t?.ad || ad, Email: t?.eposta || "tedarikci@akcangroup.com", TaxNo: String(t?.vergiNo || "").replace(/\D/g, "") || void 0 }
  });
}
async function alisGonder(r) {
  const t = r.tedarikciId ? await getDoc("tedarikciler", r.tedarikciId) : null;
  if (r.iptal) {
    if (r.bhGuid) {
      await bhPostFirm("/b2b/cancelinvoice", { guid: r.bhGuid });
      r.bhGuid = null;
    }
  } else {
    const kalemler = (r.kalemler || []).filter((k) => num(k.adet) > 0);
    if (!kalemler.length) throw new Error("Kalem yok");
    let N = 0, T = 0;
    const details = [];
    for (const k of kalemler) {
      const st = k.stokId ? await getDoc("stok", k.stokId) : null;
      const kdv = num(k.kdv), adet = num(k.adet), net = r2(adet * num(k.fiyat)), tax = r2(net * kdv / 100);
      N += net;
      T += tax;
      details.push({
        productId: st?.kod || k.kod || void 0,
        productName: st?.ad || k.ad,
        barcode: st?.barkod || void 0,
        warehouseId: AYAR.depolar?.[r.depo] || void 0,
        taxRate: kdv,
        quantity: adet,
        unitPrice: r2(num(k.fiyat)),
        grossPrice: net,
        discount: 0,
        net,
        tax,
        total: r2(net + tax)
      });
    }
    const res = await bhPostFirm("/b2b/addinvoice", {
      invoiceNo: r.no,
      invoiceType: 5,
      note: `${r.no}${r.faturaNo ? " \xB7 Fatura " + r.faturaNo : ""} \xB7 Akcan Oto Servis alış`,
      dates: { invoiceDate: bhTarih(r.tarih), dueDate: bhTarih(r.vade || r.tarih) },
      customer: tedarikciBH(t, r.tedarikciAd),
      amounts: { currency: "TL", gross: r2(N), discount: 0, net: r2(N), tax: r2(T), total: r2(N + T) },
      details
    });
    r.bhGuid = res.guid;
    r.bhFaturali = false;
    r.bhGonderim = Date.now();
    r.bhSon = Date.now();
    await putDoc("alislar", r.id, r);
  }
  const gonderilen = r.bhGonderilenOdeme || [];
  const istenen = r.iptal ? [] : (r.odemeler || []).filter((o) => num(o.tutar) > 0);
  const anahtar = (o) => `${o.t}|${num(o.tutar)}|${o.yontem}`;
  const ist = new Set(istenen.map(anahtar));
  const kalan = [];
  for (const g of gonderilen) {
    if (ist.has(g.anahtar)) kalan.push(g);
    else await bhPostFirm("/document/CancelCollection", { guid: g.guid });
  }
  const ks = new Set(kalan.map((g) => g.anahtar));
  for (const o of istenen) {
    if (ks.has(anahtar(o))) continue;
    const res = await odemeEkle(t, r.tedarikciAd, o, `${r.no} \xF6deme`, r.depo);
    kalan.push({ anahtar: anahtar(o), guid: res.guid });
  }
  r.bhGonderilenOdeme = kalan;
  r.odemeler = (r.odemeler || []).map((o) => ({ ...o, bhAktarildi: kalan.some((g) => g.anahtar === anahtar(o)) }));
  r.bhAktarildi = true;
  r.bhHata = null;
}
async function tedarikciOdemeGonder(t) {
  for (const o of t.odemeler || []) {
    if (o.bhAktarildi || num(o.tutar) <= 0) continue;
    const res = await odemeEkle(t, t.ad, o, o.not || "Akcan Oto Servis tedarik\xE7i \xF6demesi");
    o.bhAktarildi = true;
    o.bhGuid = res.guid;
  }
  t.bhBekleyen = false;
  t.bhHata = null;
}
async function musteriGonder(m) {
  if (!m.bhId && m.bhAktarildi === false) {
    const data = await bhPostToken("/b2b/addcustomer", {
      customerId: m.id,
      title: m.ad,
      phone: telRakam(m.tel),
      email: m.eposta || "",
      address: m.adres || "",
      currency: "TL"
    });
    m.bhId = data.code;
    m.bhKod = m.id;
    m.kaynak = "BizimHesap";
  }
  m.bhAktarildi = true;
  const adaylar = [...new Set([m.bhKod, m.bhId].filter(Boolean))];
  const odemeler = m.odemeler || [];
  for (const o of odemeler) {
    if (o.bhAktarildi || num(o.tutar) <= 0) continue;
    const res = await tahsilatEkle(adaylar, {
      paymentType: ODEME[o.yontem] || "1",
      currency: "TL",
      amount: r2(num(o.tutar)),
      paymentDate: bhTarih(o.t),
      note: o.not || "Akcan Oto Servis tahsilat",
      cashId: o.kasaId || AYAR.kasalar?.[o.yontem] || void 0
    }, m.eposta);
    o.bhAktarildi = true;
    o.bhGuid = res.guid;
  }
  m.odemeler = odemeler;
  m.bhBekleyen = false;
  m.bhHata = null;
}
async function stokGonder(s) {
  if (!s.kod) throw new Error("Stok kodu boş");
  await bhPostToken("/b2b/addproduct", {
    id: s.kod,
    title: s.ad,
    barcode: s.barkod || void 0,
    price: r2(num(s.satis) / (1 + num(s.kdv) / 100)),
    taxRate: num(s.kdv),
    currency: "TL",
    unit: s.birim && /^ad/i.test(s.birim) ? "Adet" : s.birim || "Adet",
    productType: s.tur === "hizmet" ? 2 : 1
  });
  s.kaynak = "BizimHesap";
  s.bhHata = null;
}
async function isle(col, id) {
  const d = await getDoc(col, id);
  if (!d) return "yok";
  try {
    if (col === "isemirleri" || col === "satislar") {
      if (d.bhAktarildi !== false) return "gerek yok";
      if (col === "isemirleri" && !KAPALI.includes(d.durum) && !d.bhGuid) return "a\xE7ık iş emri";
      await satisGonder(col, d);
    } else if (col === "musteriler") {
      if (!(d.bhAktarildi === false || d.bhBekleyen === true)) return "gerek yok";
      await musteriGonder(d);
    } else if (col === "alislar") {
      if (d.bhAktarildi !== false) return "gerek yok";
      await alisGonder(d);
    } else if (col === "tedarikciler") {
      if (d.bhBekleyen !== true) return "gerek yok";
      await tedarikciOdemeGonder(d);
    } else if (col === "stok") {
      if (d.kaynak === "BizimHesap") return "gerek yok";
      await stokGonder(d);
    } else return "bilinmeyen";
    d.bhSon = Date.now();
    await putDoc(col, id, d);
    return "tamam";
  } catch (e) {
    const fresh = await getDoc(col, id);
    if (fresh) {
      fresh.bhHata = String(e.message || e).slice(0, 300);
      fresh.bhSon = Date.now();
      await putDoc(col, id, fresh);
    }
    return "hata: " + e.message;
  }
}
Deno.serve(async (req) => {
  if (!await yetkili(req)) return json({ error: "yetkisiz" }, 401);
  if (!TOKEN) return json({ error: "BH_TOKEN tanımlı değil" }, 500);
  AYAR = await getDoc("ayarlar", "bh") || {};
  const body = await req.json().catch(() => ({}));
  const sonuc = {};
  if (body.col && body.id) {
    sonuc[`${body.col}/${body.id}`] = await isle(body.col, body.id);
  } else {
    for (const col of ["stok", "musteriler", "isemirleri", "satislar", "alislar", "tedarikciler"]) {
      const { data, error } = await sb.from("docs").select("id,data").eq("col", col).or(
        col === "stok" ? "data->>kaynak.is.null,data->>kaynak.neq.BizimHesap" : col === "musteriler" ? "data->>bhAktarildi.eq.false,data->>bhBekleyen.eq.true" : col === "tedarikciler" ? "data->>bhBekleyen.eq.true,data->>bhBekleyen.eq.true" : "data->>bhAktarildi.eq.false"
      );
      if (error) {
        sonuc[col] = "sorgu hatası: " + error.message;
        continue;
      }
      for (const row of data || []) {
        if (row.data.bhHata && row.data.bhSon && Date.now() - row.data.bhSon < 9 * 6e4) continue;
        sonuc[`${col}/${row.id}`] = await isle(col, row.id);
      }
    }
  }
  return json({ sonuc });
});
