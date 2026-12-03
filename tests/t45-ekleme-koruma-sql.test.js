// 015 (C-8): yeni kayıt ekleme yolunda BizimHesap alanlarının korunması. Gerçek PostgreSQL motoru (PGlite, bellekte)
// üzerinde 009–014, ardından 015. Önce/sonra kanıtı, roller, meşru kayıt, upsert, sunucu, tekrar ve geri alma.
// Kullanıcılar programın yaptığı gibi doğrudan tabloya yazar. Canlı veritabanına bağlanmaz.
const fs = require("fs"), path = require("path");
const { PGlite } = require("@electric-sql/pglite");
const MIG = (f) => fs.readFileSync(path.join(__dirname, "..", "supabase", "migrations", f), "utf8");
const GERI = (f) => fs.readFileSync(path.join(__dirname, "..", "supabase", "geri_donus", f), "utf8");

(async () => {
  const db = new PGlite();
  const sonuc = []; let hata = 0;
  const ok = (ad, k, det) => { sonuc.push((k ? "OK   " : "HATA ") + ad + (det !== undefined ? " :: " + det : "")); if (!k) hata++; };
  const q = async (sql, p) => (await db.query(sql, p)).rows;
  const kim = async (eposta, rol = "authenticated") => db.exec(`reset role; select set_config('request.jwt.claims', '${JSON.stringify({ role: rol, email: eposta })}', false); set role ${rol};`);
  const ic = async () => db.exec(`reset role; select set_config('request.jwt.claims', '', false);`);
  const SAHIP = "akcangroupotomotiv@gmail.com", USTA = "usta@ornek.com", KASIYER = "kasiyer@ornek.com";
  const al = async (col, id) => { await ic(); return (await q("select data from docs where col=$1 and id=$2", [col, id]))[0]?.data; };
  // Programın yazma yolu: upsert
  const ekle = async (eposta, col, id, data, rol = "authenticated") => {
    await kim(eposta, rol);
    try { await q(`insert into docs (col,id,data) values ($1,$2,$3::jsonb) on conflict (col,id) do update set data = excluded.data`, [col, id, JSON.stringify({ id, ...data })]); return null; }
    catch (e) { return String(e.message || e); } finally { await ic(); }
  };
  // jsonb anahtar sırasını normalleştirir; içerik karşılaştırması için
  const duz = (x) => Array.isArray(x) ? x.map(duz) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, duz(x[k])])) : x;
  const ayni = (a, b) => JSON.stringify(duz(a)) === JSON.stringify(duz(b));
  const parmakIzi = async () => { await ic(); return JSON.stringify(await q("select col, id, data from docs order by col, id")); };

  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
    grant usage on schema auth to anon, authenticated, service_role;
    create table public.docs (col text not null, id text not null, data jsonb not null default '{}'::jsonb, updated_at timestamptz default now(), primary key (col, id));
    alter table public.docs enable row level security;
    grant select, insert, update, delete on public.docs to authenticated, service_role;
    create function public.akcan_rol() returns text language sql stable security definer set search_path = public as $$ select 'yok' $$;
    grant execute on function public.akcan_rol() to authenticated;
    create policy "yetkili okur" on public.docs for select to authenticated using (((select akcan_rol()) <> 'yok') and ((col <> all (array['maliyet','alislar'])) or ((select akcan_rol()) = 'yonetici')));
    create policy "yetkili ekler" on public.docs for insert to authenticated with check (((select akcan_rol()) <> 'yok') and ((col <> all (array['ayarlar','maliyet','alislar','tedarikciler'])) or ((select akcan_rol()) = 'yonetici')));
    create policy "yetkili gunceller" on public.docs for update to authenticated using (((select akcan_rol()) <> 'yok') and ((col <> all (array['ayarlar','maliyet','alislar','tedarikciler'])) or ((select akcan_rol()) = 'yonetici'))) with check (((select akcan_rol()) <> 'yok') and ((col <> all (array['ayarlar','maliyet','alislar','tedarikciler'])) or ((select akcan_rol()) = 'yonetici')));
    create policy "yonetici siler" on public.docs for delete to authenticated using ((select akcan_rol()) = 'yonetici');
    create policy "servis" on public.docs for all to service_role using (true) with check (true);
  `);
  for (const m of ["009_guvenlik_yonetici.sql", "010_bh_kilit.sql", "011_bh_yetki.sql", "012_tahsilat_yetki.sql", "013_belge_kimlik_koruma.sql", "014_bh_belirsiz.sql"]) await db.exec(MIG(m));
  await db.exec(`update docs set data = jsonb_set(data,'{liste}', data->'liste' || '[{"eposta":"${USTA}","rol":"usta"},{"eposta":"${KASIYER}","rol":"kasiyer"}]') where col='ayarlar' and id='kullanicilar'`);
  // Mevcut (sunucunun BizimHesap'a gönderdiği) gerçek kayıtlar
  await q(`insert into docs values ('satislar','GERCEK',$1::jsonb), ('musteriler','M1',$2::jsonb), ('stok','P1','{"id":"P1","ad":"Filtre"}')`, [
    JSON.stringify({ id: "GERCEK", no: "STS-1", bhGuid: "GUID-BASKA-MUSTERI", bhFaturali: false, tahsilatlar: [{ t: 1, tutar: 500, yontem: "Nakit", bhAktarildi: true }], bhGonderilenTahsilat: [{ anahtar: "1|500|Nakit", guid: "TAHSILAT-GUID" }] }),
    JSON.stringify({ id: "M1", ad: "Ali", bhId: "BH-M1", bhKod: "MK1", odemeler: [] })]);
  const SAHTE = { no: "STS-SAHTE", iptal: true, bhAktarildi: false, bhGuid: "GUID-BASKA-MUSTERI", bhFaturali: false, tahsilatlar: [], bhGonderilenTahsilat: [{ anahtar: "1|500|Nakit", guid: "TAHSILAT-GUID" }] };
  let h, d;

  // ---- ÖNCE: 009–014 yüklü, 015 yok
  h = await ekle(USTA, "satislar", "SAHTE0", SAHTE);
  d = await al("satislar", "SAHTE0");
  ok("ÖNCE (015 yok): usta başka belgenin BizimHesap kimliğiyle sahte iptal kaydı ekleyebiliyor (C-8 açığı)", !h && d?.bhGuid === "GUID-BASKA-MUSTERI" && d?.bhGonderilenTahsilat?.[0]?.guid === "TAHSILAT-GUID", h);
  await q("delete from docs where col='satislar' and id='SAHTE0'");

  // ---- 015 uygulanır; mevcut kayıtlar değişmemeli
  const izOnce = await parmakIzi();
  await db.exec(MIG("015_bh_ekleme_koruma.sql"));
  ok("015 uygulandı, mevcut kayıtlar birebir aynı", (await parmakIzi()) === izOnce);

  // ---- Kötü niyetli eklemeler
  for (const [ad, e] of [["usta", USTA], ["kasiyer", KASIYER]]) {
    h = await ekle(e, "satislar", "SAHTE-" + ad, SAHTE);
    ok(`${ad}: başka belgenin bhGuid'i + tahsilat kimliğiyle sahte satış eklenemiyor (AKCAN_BH_EKLEME)`, /AKCAN_BH_EKLEME/.test(h || "") && !(await al("satislar", "SAHTE-" + ad)), h);
    h = await ekle(e, "satislar", "SAHTE2-" + ad, { no: "X", iptal: true, bhAktarildi: false, bhGuid: "GUID-BASKA-MUSTERI" });
    ok(`${ad}: yalnızca bhGuid taşıyan kayıt eklenemiyor`, /AKCAN_BH_EKLEME.*bhGuid/.test(h || ""), h);
    h = await ekle(e, "satislar", "SAHTE3-" + ad, { no: "X", bhAktarildi: false, tahsilatlar: [], bhGonderilenTahsilat: [{ anahtar: "1|500|Nakit", guid: "TAHSILAT-GUID" }] });
    ok(`${ad}: yalnızca gönderilmiş-tahsilat listesiyle (CancelCollection hedefi) kayıt eklenemiyor`, /AKCAN_BH_EKLEME.*bhGonderilenTahsilat/.test(h || ""), h);
    h = await ekle(e, "isemirleri", "SAHTE4-" + ad, { no: "IS", durum: "İptal", bhAktarildi: false, bhGuid: "GUID-BASKA-MUSTERI" });
    ok(`${ad}: iş emri yolu da kapalı`, /AKCAN_BH_EKLEME/.test(h || ""), h);
    h = await ekle(e, "satislar", "SAHTE5-" + ad, { no: "X", bhIptalEdilenTahsilat: [{ guid: "G" }] });
    ok(`${ad}: bhIptalEdilenTahsilat taşıyan kayıt eklenemiyor`, /AKCAN_BH_EKLEME.*bhIptalEdilenTahsilat/.test(h || ""), h);
    h = await ekle(e, "musteriler", "SAHTE6-" + ad, { ad: "Sahte", odemeler: [], bhGonderilenOdemeler: [{ anahtar: "1|1|Nakit", guid: "G" }] });
    ok(`${ad}: müşteri kaydında bhGonderilenOdemeler taşınamıyor`, /AKCAN_BH_EKLEME/.test(h || ""), h);
    h = await ekle(e, "satislar", "SAHTE7-" + ad, { no: "X", bhUrl: "https://baska-belge" });
    ok(`${ad}: bhUrl taşınamıyor`, /AKCAN_BH_EKLEME.*bhUrl/.test(h || ""), h);
  }
  h = await ekle(SAHIP, "alislar", "SAHTE-A", { no: "ALS", iptal: true, bhAktarildi: false, bhGuid: "GUID-ALIS", bhGonderilenOdeme: [{ anahtar: "1|1|Nakit", guid: "G" }], bhIptalEdilenOdeme: [] });
  ok("Yönetici de programdan BizimHesap kimliği taşıyan alış ekleyemiyor (veritabanı kuralı, arayüze bırakılmadı)", /AKCAN_BH_EKLEME/.test(h || ""), h);
  h = await ekle(SAHIP, "tedarikciler", "SAHTE-T", { ad: "T", bhGonderilenOdemeler: [{ anahtar: "1|1|Nakit", guid: "G" }] });
  ok("Tedarikçi kaydında da gönderilmiş ödeme listesi taşınamıyor", /AKCAN_BH_EKLEME/.test(h || ""), h);
  ok("Reddedilen eklemelerden hiçbiri tabloya yazılmadı", Number((await q("select count(*) n from docs where id like 'SAHTE%'"))[0].n) === 0);

  // ---- Durum alanları temizlenir, satır işaretleri kaldırılır
  h = await ekle(USTA, "satislar", "S-DURUM", { no: "STS-D", bhAktarildi: false, bhFaturali: true, bhGonderim: 1, bhBelgeOzet: "x", bhKilit: { sahip: "a", bitis: 9e15 }, bhYarim: ["tahsilat:1|1|Nakit"], bhUyari: "sahte", bhYenidenGonder: true,
    tahsilatGecmisi: [{ tur: "sahte" }], tahsilatlar: [{ t: 5, tutar: 100, yontem: "Nakit", bhAktarildi: true, bhGuid: "G-SATIR" }, { t: 6, tutar: 50, yontem: "Kart" }] });
  d = await al("satislar", "S-DURUM");
  ok("Sunucu durum alanları yeni kayıtta kaldırılıyor (faturalı, yarım, uyarı, kilit, özet, yeniden gönder, geçmiş)", !h && d && ["bhFaturali", "bhGonderim", "bhBelgeOzet", "bhKilit", "bhYarim", "bhUyari", "bhYenidenGonder", "tahsilatGecmisi"].every((k) => !(k in d)), h);
  ok("Tahsilat satırları kalıyor, yalnızca bhAktarildi/bhGuid işaretleri kaldırılıyor", d.tahsilatlar.length === 2 && d.tahsilatlar[0].tutar === 100 && !("bhAktarildi" in d.tahsilatlar[0]) && !("bhGuid" in d.tahsilatlar[0]) && d.tahsilatlar[1].yontem === "Kart" && d.bhAktarildi === false);
  h = await ekle(SAHIP, "musteriler", "M-OD", { ad: "Veli", bhBekleyen: true, odemeler: [{ t: 7, tutar: 10, yontem: "Nakit", bhAktarildi: true, bhGuid: "X" }] });
  d = await al("musteriler", "M-OD");
  ok("Müşteri ödeme satırında 'gönderildi' işareti kaldırılıyor (gönderimi bastıramaz)", !h && !("bhAktarildi" in d.odemeler[0]) && d.odemeler[0].tutar === 10, h);

  // ---- Meşru eklemeler
  const mesru = { no: "STS-100", tarih: 1, depo: "Sultanbeyli", musteriId: "M1", kalemler: [{ stokId: "P1", adet: 1, fiyat: 100, kdv: 20 }], indirim: 0, tahsilatlar: [{ t: 9, tutar: 120, yontem: "Nakit" }], iptal: false, bhAktarildi: false, stokEtkisi: { "P1|Sultanbeyli": 1 }, guncelleme: 1 };
  for (const [ad, e] of [["usta", USTA], ["kasiyer", KASIYER], ["yönetici", SAHIP]]) {
    h = await ekle(e, "satislar", "MESRU-" + ad, mesru);
    d = await al("satislar", "MESRU-" + ad);
    ok(`Meşru satış (${ad}) eklenebiliyor, veri birebir korunuyor`, !h && ayni(d, { id: "MESRU-" + ad, ...mesru }), h || JSON.stringify(d));
  }
  h = await ekle(KASIYER, "satislar", "MESRU-NULL", { no: "STS-N", bhAktarildi: false, bhGuid: null, bhUrl: "", bhGonderilenTahsilat: [], bhIptalEdilenTahsilat: [], bhFaturali: false, bhUyari: null, tahsilatlar: [] });
  d = await al("satislar", "MESRU-NULL");
  ok("Boş/null varsayılanlarla gelen meşru kayıt reddedilmiyor; boş alanlar kaldırılıyor", !h && d && !("bhGuid" in d) && !("bhGonderilenTahsilat" in d) && !("bhFaturali" in d) && d.bhAktarildi === false, h);
  h = await ekle(USTA, "isemirleri", "IS-YENI", { no: "IS-1", durum: "Açık", bhAktarildi: false, kalemler: [], tahsilatlar: [] });
  ok("Meşru iş emri eklenebiliyor", !h && (await al("isemirleri", "IS-YENI"))?.durum === "Açık", h);
  h = await ekle(KASIYER, "musteriler", "M-YENI", { ad: "Yeni Müşteri", tel: "555", odemeler: [], devir: 0, bhAktarildi: false });
  ok("Meşru müşteri eklenebiliyor", !h && (await al("musteriler", "M-YENI"))?.ad === "Yeni Müşteri", h);
  h = await ekle(SAHIP, "alislar", "A-YENI", { no: "ALS-1", tedarikciId: "T1", kalemler: [], odemeler: [{ t: 1, tutar: 5, yontem: "Nakit" }], iptal: false, bhAktarildi: false });
  ok("Meşru alış (yönetici) eklenebiliyor", !h && (await al("alislar", "A-YENI"))?.odemeler?.length === 1, h);
  h = await ekle(USTA, "satislar", "IPTAL-YENI", { no: "STS-I", iptal: true, bhAktarildi: false, tahsilatlar: [] });
  ok("BizimHesap kimliği olmayan iptal kaydı eklenebiliyor (iptal edilecek bir şey yok)", !h, h);
  h = await ekle(USTA, "randevular", "R1", { id: "R1", bhGuid: "herhangi" });
  ok("Kapsam dışı koleksiyon (randevular) etkilenmiyor", !h && (await al("randevular", "R1"))?.bhGuid === "herhangi", h);

  // ---- Upsert (mevcut kayıt): 015 dokunmaz, 010/011/012 korur
  d = await al("satislar", "GERCEK");
  h = await ekle(USTA, "satislar", "GERCEK", { ...d, not: "usta notu" });
  const g1 = await al("satislar", "GERCEK");
  ok("Mevcut kaydı upsert ile kaydetmek çalışıyor; bhGuid ve gönderilmiş tahsilatlar korunuyor", !h && g1.not === "usta notu" && g1.bhGuid === "GUID-BASKA-MUSTERI" && g1.bhGonderilenTahsilat.length === 1 && g1.tahsilatlar[0].bhAktarildi === true, h);
  h = await ekle(USTA, "satislar", "GERCEK", { ...g1, bhGuid: "BASKA", bhGonderilenTahsilat: [] });
  const g2 = await al("satislar", "GERCEK");
  ok("Mevcut kayıtta bhGuid'i değiştirme denemesi 010 ile eski değere dönüyor", !h && g2.bhGuid === "GUID-BASKA-MUSTERI" && g2.bhGonderilenTahsilat.length === 1, h);
  h = await ekle(USTA, "satislar", "GERCEK", { ...g2, iptal: true });
  ok("Mevcut kayıtta usta iptal edemiyor (011, 015 yüklüyken)", /AKCAN_YETKI/.test(h || ""), h);
  h = await ekle(USTA, "satislar", "GERCEK", { ...g2, tahsilatlar: [] });
  ok("Mevcut kayıtta usta gönderilmiş tahsilatı silemiyor (012, 015 yüklüyken)", /AKCAN_TAHSILAT_YETKI/.test(h || ""), h);

  // ---- 014 upsert davranışı bozulmadı
  await kim("", "service_role"); await q(`update docs set data = data || $1::jsonb where col='satislar' and id='GERCEK'`, [JSON.stringify({ bhBelirsiz: [{ kimlik: "AK1", zaman: 5, durum: "bulunamadi", tutar: 1, anahtar: "a" }] })]); await ic();
  d = await al("satislar", "GERCEK");
  h = await ekle(SAHIP, "satislar", "GERCEK", { ...d, bhBelirsizKarar: { AK1: { karar: "gonder", zaman: 5 } } });
  d = await al("satislar", "GERCEK");
  ok("014: yönetici kararı upsert ile kaydediliyor (015 yüklüyken)", !h && d.bhBelirsizKarar?.AK1?.karar === "gonder" && d.bhBelirsizKarar.AK1.eposta === SAHIP, h);
  h = await ekle(USTA, "satislar", "GERCEK", { ...d, bhBelirsizKarar: { AK1: { karar: "var", zaman: 5 } } });
  ok("014: usta karar veremiyor (015 yüklüyken)", /AKCAN_YETKI/.test(h || ""), h);
  h = await ekle(USTA, "satislar", "Y-014", { no: "Y", bhBelirsiz: [{ kimlik: "X" }], bhBelirsizKarar: { X: { karar: "gonder", zaman: 1 } } });
  d = await al("satislar", "Y-014");
  ok("014 + 015: yeni kayıtta belirsiz alanları da temizleniyor", !h && !("bhBelirsiz" in d) && !("bhBelirsizKarar" in d), h);

  // ---- Sunucu işleri serbest
  h = await ekle("", "satislar", "SUNUCU", { no: "STS-S", bhGuid: "G-S", bhGonderilenTahsilat: [{ anahtar: "a", guid: "b" }], bhFaturali: true, tahsilatGecmisi: [{ tur: "x" }] }, "service_role");
  d = await al("satislar", "SUNUCU");
  ok("Sunucu (service_role) BizimHesap alanlarıyla kayıt ekleyebiliyor (bh-push/bh-pull/yedek geri yükleme)", !h && d.bhGuid === "G-S" && d.bhFaturali === true && d.tahsilatGecmisi.length === 1, h);
  await kim("", "service_role"); await q(`update docs set data = data || '{"bhGuid":"G-YENI","bhFaturali":false}'::jsonb where col='satislar' and id='MESRU-usta'`); await ic();
  ok("Sunucu mevcut kayda bhGuid yazabiliyor (bh-push'ın normal akışı)", (await al("satislar", "MESRU-usta")).bhGuid === "G-YENI");

  // ---- 013 hâlâ çalışıyor
  h = await ekle(USTA, "satislar", "K1", { id: "BASKA-ID", no: "K" });
  ok("013: içteki kimlik satır kimliğiyle aynı olmalı (015 yüklüyken)", /AKCAN_KIMLIK/.test(h || ""), h);

  // ---- Tetikleyici sırası, tekrar uygulama, geri alma
  await ic();
  const sira = (await q(`select string_agg(tgname, ',' order by tgname) s from pg_trigger where tgrelid='public.docs'::regclass and not tgisinternal`))[0].s;
  ok("Tetikleyici sırası: 013 → 010 → 014 → 015 → 011 → 012", sira === "akcan_belge_kimlik_koru,akcan_bh_alan_koru,akcan_bh_belirsiz_koru,akcan_bh_ekleme_koru,akcan_bh_yetki_koru,akcan_tahsilat_koru", sira);
  const say = async (ad) => Number((await q(`select count(*) n from pg_trigger where tgrelid='public.docs'::regclass and tgname=$1`, [ad]))[0].n);
  const izTekrar = await parmakIzi();
  await db.exec(MIG("015_bh_ekleme_koruma.sql"));
  ok("015 ikinci kez çalıştırılabiliyor; tetikleyici tek; veri aynı", (await say("akcan_bh_ekleme_koru")) === 1 && (await parmakIzi()) === izTekrar);
  await db.exec(GERI("015_geri.sql")); await db.exec(GERI("015_geri.sql"));
  const digerleri = [];
  for (const t of ["akcan_belge_kimlik_koru", "akcan_bh_alan_koru", "akcan_bh_belirsiz_koru", "akcan_bh_yetki_koru", "akcan_tahsilat_koru"]) digerleri.push(await say(t));
  ok("015 geri dönüşü yalnızca kendi tetikleyicisini kaldırıyor (009–014 duruyor), iki kez çalıştırılabiliyor",
    (await say("akcan_bh_ekleme_koru")) === 0 && digerleri.every((n) => n === 1)
    && Number((await q(`select count(*) n from pg_proc where proname='akcan_bh_ekleme_koru'`))[0].n) === 0, digerleri.join(","));
  ok("015 geri dönüşü veri değiştirmiyor", (await parmakIzi()) === izTekrar);
  h = await ekle(USTA, "satislar", "GERI-SAHTE", SAHTE);
  ok("Geri dönüş sonrası açık yeniden açılıyor (beklenen; geri dönüş planında not)", !h && (await al("satislar", "GERI-SAHTE"))?.bhGuid === "GUID-BASKA-MUSTERI", h);
  await q("delete from docs where id='GERI-SAHTE'");
  await db.exec(MIG("015_bh_ekleme_koruma.sql"));
  h = await ekle(USTA, "satislar", "GERI-SAHTE2", SAHTE);
  ok("Yeniden uygulamadan sonra kural yine çalışıyor", /AKCAN_BH_EKLEME/.test(h || ""), h);
  await db.exec(GERI("014_geri.sql"));
  h = await ekle(KASIYER, "satislar", "BAGIMSIZ", SAHTE);
  ok("015, 014'ten bağımsız (014 geri alınınca da çalışıyor)", /AKCAN_BH_EKLEME/.test(h || ""), h);

  console.log(sonuc.join("\n"));
  console.log(hata ? `errors ['${hata} kontrol başarısız']` : "errors []");
  process.exit(hata ? 1 : 0);
})().catch((e) => { console.log("FAIL", e.stack); process.exit(1); });
