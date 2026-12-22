// Testler için sahte docs tablosu: 028 akcan_surum_koru tetikleyicisinin kuralının aynısı (SQL tarafı t67'de gerçek
// PostgreSQL ile ayrıca doğrulanır). Birden çok tarayıcı penceresi (eski ve yeni program) aynı tabloyu paylaşır.
// Supabase istemcisinin programın kullandığı kısmı taklit edilir: from("docs").upsert(...)[.select()], select/eq/maybeSingle, delete, rpc.
function yeniTablo() {
  const t = { satir: new Map(), enaz: 0, gunluk: [] };
  const k = (c, i) => c + "|" + i;
  const kopya = (o) => (o == null ? o : JSON.parse(JSON.stringify(o)));
  t.koy = (col, id, data) => t.satir.set(k(col, id), { data: kopya({ ...data, id }), surum: 0, yazan: null, seri: 0 });
  t.al = (col, id) => kopya((t.satir.get(k(col, id)) || {}).data || null);
  t.surum = (col, id) => (t.satir.get(k(col, id)) || {}).surum;
  // kim: "kullanici" (giriş yapmış) ya da "sunucu"
  t.yaz = (kim, col, id, data) => {
    data = kopya(data);
    const istemci = /^\d+$/.test(String(data._istemci ?? "")) ? Number(data._istemci) : null;
    const gelen = /^\d+$/.test(String(data._surum ?? "")) ? Number(data._surum) : 0;
    const sunucu = kim === "sunucu";
    if (!sunucu) {
      const enaz = col === "ayarlar" && id === "istemci" ? t.enaz : t.enaz; // ayarlar/istemci.min
      if ((istemci ?? 1) < enaz) return { message: "AKCAN_ESKI_SURUM: Program güncellendi; bu ekrandaki değişiklik kaydedilmedi. Girdiğiniz bilgileri not alıp sayfayı yenileyin, sonra tekrar kaydedin." };
    }
    const eski = t.satir.get(k(col, id));
    delete data._istemci;
    if (!eski) {
      const r = { data: { ...data, _surum: 1 }, surum: 1, seri: !sunucu && istemci == null ? 0 : 1, yazan: sunucu ? "sunucu" : kim + (istemci == null ? ":eski" : ":yeni") };
      t.satir.set(k(col, id), r); t.gunluk.push([kim, col, id, "ekle"]); return null;
    }
    if (!sunucu) {
      const eskiSeri = istemci == null && eski.yazan === kim + ":eski" && gelen >= eski.seri;
      if (gelen !== eski.surum && !eskiSeri) return { message: "AKCAN_CAKISMA: Bu kayıt siz düzenlerken başka bir cihazda değiştirildi; değişikliğiniz kaydedilmedi. Sayfayı yenileyip kaydın güncel hâlini kontrol edin ve tekrar kaydedin." };
      eski.seri = istemci == null ? (gelen === eski.surum ? gelen : eski.seri) : eski.surum + 1;
      eski.yazan = kim + (istemci == null ? ":eski" : ":yeni");
    } else {
      if ("_surum" in data && gelen !== eski.surum) return { message: "AKCAN_CAKISMA: kayıt okunduktan sonra değişti; yazılmadı." };
      eski.seri = eski.surum + 1; eski.yazan = "sunucu";
    }
    eski.surum += 1; eski.data = { ...data, _surum: eski.surum };
    t.gunluk.push([kim, col, id, "guncelle"]);
    return null;
  };
  t.istemci = (kim) => {
    const bekle = () => new Promise((r) => setTimeout(r, Math.random() * 6));
    const sb = {
      from: () => ({
        upsert: (row) => {
          const calis = async (sec) => { await bekle(); const error = t.yaz(kim, row.col, row.id, row.data); if (error) return { data: null, error }; return { data: sec ? [{ data: t.al(row.col, row.id) }] : null, error: null }; };
          const p = { select: () => calis(true), then: (a, b) => calis(false).then(a, b) };
          return p;
        },
        select: () => { const f = {}; const z = { eq: (c, v) => { f[c] = v; return z; }, maybeSingle: async () => { await bekle(); const d = t.al(f.col, f.id); return { data: d ? { data: d } : null, error: null }; } }; return z; },
        delete: () => { const f = {}; const z = { eq: (c, v) => { f[c] = v; if (f.col && f.id) { return Promise.resolve().then(() => { t.satir.delete(k(f.col, f.id)); return { error: null }; }); } return z; } }; return z; },
      }),
      rpc: async () => ({ data: null, error: null }),
      channel: () => ({ on: () => ({ subscribe: () => {} }) }),
    };
    return sb;
  };
  return t;
}
module.exports = { yeniTablo };
