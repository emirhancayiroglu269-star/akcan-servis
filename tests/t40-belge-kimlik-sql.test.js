// S-1 belge kimlik koruması testleri (013): belgenin koleksiyonu (col) ve kimliği (id) değiştirilemez: gerçek PostgreSQL motoru (PGlite, bellekte) üzerinde
// 009 + 010 + 011 uygulanır; kullanıcılar programın yaptığı gibi doğrudan tabloya yazar (arayüz atlanır).
// Canlı veritabanına bağlanmaz.
const fs = require("fs"), path = require("path");
const { PGlite } = require("@electric-sql/pglite");
const MIG = (f) => fs.readFileSync(path.join(__dirname, "..", "supabase", "migrations", f), "utf8");
const GERI = (f) => fs.readFileSync(path.join(__dirname, "..", "supabase", "geri_donus", f), "utf8");

(async () => {
  const db = new PGlite();
  const sonuc = []; let hata = 0;
  const ok = (ad, k, det) => { sonuc.push((k ? "OK   " : "HATA ") + ad + (det !== undefined ? " :: " + det : "")); if (!k) hata++; };
  const q = async (sql, p) => (await db.query(sql, p)).rows;
  const kim = async (eposta, rol = "authenticated") => {
    await db.exec(`reset role; select set_config('request.jwt.claims', '${JSON.stringify({ role: rol, email: eposta })}', false); set role ${rol};`);
  };
  const ic = async () => db.exec(`reset role; select set_config('request.jwt.claims', '', false);`);
  const SAHIP = "akcangroupotomotiv@gmail.com", USTA = "usta@ornek.com", KASIYER = "kasiyer@ornek.com";
  const al = async (col, id) => { await ic(); return (await q("select data from docs where col=$1 and id=$2", [col, id]))[0]?.data; };
  // Programın yazma biçimi: upsert (insert ... on conflict do update) — tetikleyici bu yolda da çalışmalı
  const yaz = async (eposta, col, id, yama) => {
    const d = await al(col, id);
    await kim(eposta);
    try {
      await q(`insert into docs (col,id,data) values ($1,$2,$3::jsonb) on conflict (col,id) do update set data = excluded.data`, [col, id, JSON.stringify({ ...d, ...yama })]);
      return null;
    } catch (e) { return String(e.message || e); }
  };
  const sil = async (eposta, col, id) => {
    await kim(eposta);
    try { const r = await db.query("delete from docs where col=$1 and id=$2", [col, id]); return r.affectedRows > 0 ? null : "silinmedi"; }
    catch (e) { return String(e.message || e); }
  };

  // Supabase ortamı + canlıdaki kurallar (t31 ile aynı)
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
  await db.exec(MIG("009_guvenlik_yonetici.sql"));
  await db.exec(MIG("010_bh_kilit.sql"));
  await db.exec(MIG("011_bh_yetki.sql"));
  await db.exec(MIG("012_tahsilat_yetki.sql"));
  await db.exec(MIG("013_belge_kimlik_koruma.sql"));
  await db.exec(`update docs set data = jsonb_set(data,'{liste}', data->'liste' || '[{"eposta":"${USTA}","rol":"usta"},{"eposta":"${KASIYER}","rol":"kasiyer"}]') where col='ayarlar' and id='kullanicilar'`);


  const T1 = { t: 1001, tutar: 500, yontem: "Nakit", bhAktarildi: true };
  await db.exec(`
    insert into docs values ('satislar','S1','${JSON.stringify({ id: "S1", no: "STS-1", iptal: false, bhGuid: "G1", bhFaturali: true, bhAktarildi: true, tahsilatlar: [T1], bhGonderilenTahsilat: [{ anahtar: "1001|500|Nakit", guid: "C1" }] })}');
    insert into docs values ('satislar','S2','${JSON.stringify({ id: "S2", no: "STS-2", iptal: false, tahsilatlar: [], bhAktarildi: true })}');
    insert into docs values ('isemirleri','I1','${JSON.stringify({ id: "I1", no: "SRV-1", durum: "İşlemde", tahsilatlar: [T1], bhGonderilenTahsilat: [{ anahtar: "1001|500|Nakit", guid: "C2" }] })}');
    insert into docs values ('musteriler','M1','${JSON.stringify({ id: "M1", ad: "Ali", odemeler: [{ t: 2001, tutar: 300, yontem: "Nakit", bhAktarildi: true }] })}');
  `);
  const ham = async (col, id) => JSON.stringify(await al(col, id));
  const sayi = async (col, id) => Number((await (async () => { await ic(); return q("select count(*) n from docs where col=$1 and id=$2", [col, id]); })())[0].n);
  // Doğrudan API ile ham UPDATE (PostgREST PATCH ile aynı: col/id sütunlarını değiştirir)
  const tasi = async (eposta, col, id, set, rol = "authenticated") => {
    if (eposta === null) await ic(); else await kim(eposta, rol);
    try { const r = await db.query(`update docs set ${set} where col=$1 and id=$2`, [col, id]); return r.affectedRows ? "etkilendi:" + r.affectedRows : "etkilenmedi"; }
    catch (e) { return String(e.message || e); }
  };
  const red = (h) => /AKCAN_KIMLIK/.test(h || "");
  let once, h;

  // 1–4: usta/kasiyer koleksiyon değiştiremez
  for (const [no, ad, kim_, col, id, hedef] of [
    [1, "usta satış belgesini", USTA, "satislar", "S1", "gizli"],
    [2, "kasiyer satış belgesini", KASIYER, "satislar", "S2", "gizli"],
    [3, "usta iş emrini", USTA, "isemirleri", "I1", "satislar"],
    [4, "kasiyer müşteri belgesini", KASIYER, "musteriler", "M1", "araclar"],
  ]) {
    once = await ham(col, id);
    h = await tasi(kim_, col, id, `col='${hedef}'`);
    ok(`${no}. ${ad} başka koleksiyona (${hedef}) taşıyamıyor`, red(h) && (await sayi(col, id)) === 1 && (await sayi(hedef, id)) === 0, h);
    ok(`7. ${ad} taşıma denemesinde belge ve tahsilatları değişmedi`, (await ham(col, id)) === once);
  }
  // 5: normal kullanıcı id değiştiremez
  once = await ham("satislar", "S1");
  h = await tasi(USTA, "satislar", "S1", `id='S1-gizli'`);
  ok("5. usta belge ID'sini değiştiremiyor", red(h) && (await ham("satislar", "S1")) === once && (await sayi("satislar", "S1-gizli")) === 0, h);
  h = await tasi(KASIYER, "satislar", "S2", `id='S9', col='satislar'`);
  ok("5. kasiyer belge ID'sini değiştiremiyor", red(h) && (await sayi("satislar", "S2")) === 1, h);
  h = await tasi(USTA, "satislar", "S2", `data = jsonb_set(data, '{id}', '"S1"')`);
  ok("   usta belge içindeki kimliği (data.id) başka belgeninkiyle değiştiremiyor", red(h) && (await al("satislar", "S2")).id === "S2", h);
  // 6: yönetici de değiştiremez
  h = await tasi(SAHIP, "satislar", "S1", `col='gizli'`);
  ok("6. yönetici koleksiyonu değiştiremiyor", red(h) && (await sayi("satislar", "S1")) === 1, h);
  h = await tasi(SAHIP, "isemirleri", "I1", `id='I2'`);
  ok("6. yönetici ID'yi değiştiremiyor", red(h) && (await sayi("isemirleri", "I1")) === 1, h);
  // Sistem işlemleri de istisna değil (hiçbiri col/id değiştirmiyor)
  h = await tasi("x", "satislar", "S2", `col='gizli'`, "service_role");
  ok("   service_role (sunucu işleri) de koleksiyon değiştiremiyor", red(h) && (await sayi("satislar", "S2")) === 1, h);
  h = await tasi(null, "satislar", "S2", `id='S3'`);
  ok("   veritabanı sahibi de tetikleyici açıkken ID değiştiremiyor", red(h) && (await sayi("satislar", "S2")) === 1, h);
  await kim(USTA);
  try { await q(`insert into docs values ('satislar','S5','{"id":"S1","no":"sahte"}')`); h = null; } catch (e) { h = e.message; }
  ok("   yeni belge başka belgenin kimliğiyle (data.id) eklenemiyor", red(h) && (await sayi("satislar", "S5")) === 0, h);

  // 8: normal işlemler çalışıyor (programın upsert yolu, yeni belge, sunucu yazımları)
  h = await yaz(USTA, "satislar", "S2", { not: "müşteri aradı", tahsilatlar: [{ t: 3001, tutar: 50, yontem: "Nakit" }] });
  ok("8. usta normal güncelleme ve tahsilat ekleme yapabiliyor", h === null && (await al("satislar", "S2")).tahsilatlar.length === 1, h);
  await kim(KASIYER);
  try { await q(`insert into docs (col,id,data) values ('satislar','S6','{"id":"S6","no":"STS-6","tahsilatlar":[]}') on conflict (col,id) do update set data = excluded.data`); h = null; } catch (e) { h = e.message; }
  ok("8. kasiyer yeni satış ekleyebiliyor", h === null && (await sayi("satislar", "S6")) === 1, h);
  await kim(USTA);
  try { await q(`insert into docs (col,id,data) values ('randevular','R1','{"no":"kimliksiz"}')`); h = null; } catch (e) { h = e.message; }
  ok("8. içinde kimlik alanı olmayan belge eskisi gibi eklenebiliyor", h === null, h);
  await kim("x", "service_role");
  try {
    await q(`insert into docs (col,id,data) values ('musteriler','M2','{"id":"M2","ad":"BH müşteri"}') on conflict (col,id) do update set data = excluded.data`);
    await q(`update docs set data = data || '{"bhFaturali":true}' where col='satislar' and id='S2'`);
    h = null;
  } catch (e) { h = e.message; }
  ok("8. sunucu yazımları (bh-pull upsert, bh-push yaması) çalışıyor", h === null && (await al("satislar", "S2")).bhFaturali === true, h);
  // (akcan_maliyet_ayir canlı şemada; gerçek PostgreSQL provasında 013 ile birlikte denenir)

  // 9: 010/011/012 korumaları bozulmadı
  h = await yaz(USTA, "satislar", "S1", { bhGonderilenTahsilat: [], bhGuid: null });
  let d = await al("satislar", "S1");
  ok("9. 010: BizimHesap gönderim alanları korunuyor", h === null && d.bhGuid === "G1" && d.bhGonderilenTahsilat.length === 1, h);
  h = await yaz(USTA, "satislar", "S2", { iptal: true });
  ok("9. 011: usta satış iptal edemiyor", /AKCAN_YETKI|AKCAN_FATURALI_IPTAL/.test(h || ""), h);
  h = await yaz(SAHIP, "satislar", "S1", { iptal: true });
  ok("9. 011: faturalaşmış satış iptal edilemiyor", /AKCAN_FATURALI_IPTAL/.test(h || ""), h);
  h = await sil(SAHIP, "satislar", "S1");
  ok("9. 011: BizimHesap'a gönderilmiş belge silinemiyor", /AKCAN_BH_SILINEMEZ/.test(h || ""), h);
  h = await yaz(KASIYER, "isemirleri", "I1", { tahsilatlar: [] });
  ok("9. 012: kasiyer tahsilat silemiyor", /AKCAN_TAHSILAT_YETKI/.test(h || ""), h);
  h = await yaz(SAHIP, "satislar", "S1", { tahsilatlar: [] });
  ok("9. 012: faturalaşmış satışın gitmiş tahsilatı iptal edilemiyor", /AKCAN_FATURALI_TAHSILAT/.test(h || ""), h);

  // 10: tekrar çalıştırma
  const tet = async () => (await q(`select string_agg(tgname, ',' order by tgname) t from pg_trigger where tgrelid='public.docs'::regclass and not tgisinternal`))[0].t;
  const fnSay = async (ad) => Number((await q(`select count(*) n from pg_proc where proname=$1`, [ad]))[0].n);
  await ic(); const oncekiTet = await tet();
  let hata10 = null; try { await db.exec(MIG("013_belge_kimlik_koruma.sql")); await db.exec(MIG("013_belge_kimlik_koruma.sql")); } catch (e) { hata10 = e.message; }
  ok("10. 013 tekrar çalıştırılınca hata vermiyor, tetikleyici tek", hata10 === null && (await tet()) === oncekiTet && (oncekiTet.match(/akcan_belge_kimlik_koru/g) || []).length === 1, hata10 || oncekiTet);

  // 11: geri dönüş yalnızca 013 nesnelerini kaldırıyor
  const fnOnce = { a: await fnSay("akcan_rol"), b: await fnSay("akcan_bh_alan_koru"), c: await fnSay("akcan_bh_yetki_koru"), d: await fnSay("akcan_tahsilat_koru"), e: await fnSay("akcan_sayi"), f: await fnSay("akcan_bh_kilit_al"), g: await fnSay("akcan_bh_yama") };
  const veriOnce = JSON.stringify((await q("select col,id,data from docs order by col,id")));
  await db.exec(GERI("013_geri.sql")); await db.exec(GERI("013_geri.sql"));
  const fnSonra = { a: await fnSay("akcan_rol"), b: await fnSay("akcan_bh_alan_koru"), c: await fnSay("akcan_bh_yetki_koru"), d: await fnSay("akcan_tahsilat_koru"), e: await fnSay("akcan_sayi"), f: await fnSay("akcan_bh_kilit_al"), g: await fnSay("akcan_bh_yama") };
  ok("11. geri dönüş yalnızca 013 tetikleyicisini ve fonksiyonunu kaldırıyor (iki kez çalıştırıldı)",
    (await tet()) === oncekiTet.split(",").filter((x) => x !== "akcan_belge_kimlik_koru").join(",") && (await fnSay("akcan_belge_kimlik_koru")) === 0 && JSON.stringify(fnOnce) === JSON.stringify(fnSonra), await tet());
  ok("11. geri dönüş veriyi değiştirmiyor", JSON.stringify((await q("select col,id,data from docs order by col,id"))) === veriOnce);

  // 12: geri dönüş sonrasında 009–012 çalışıyor
  h = await yaz(KASIYER, "isemirleri", "I1", { tahsilatlar: [] });
  ok("12. geri dönüş sonrası 012 çalışıyor", /AKCAN_TAHSILAT_YETKI/.test(h || ""), h);
  h = await yaz(USTA, "satislar", "S2", { iptal: true });
  ok("12. geri dönüş sonrası 011 çalışıyor", /AKCAN_YETKI|AKCAN_FATURALI_IPTAL/.test(h || ""), h);
  h = await yaz(USTA, "satislar", "S1", { bhGuid: null });
  ok("12. geri dönüş sonrası 010 çalışıyor", (await al("satislar", "S1")).bhGuid === "G1", h);
  await kim("yabanci@ornek.com"); const gorulen = (await q("select count(*) n from docs"))[0].n;
  ok("12. geri dönüş sonrası 009 çalışıyor (listede olmayan 0 kayıt görüyor)", Number(gorulen) === 0, gorulen);
  h = await tasi(USTA, "satislar", "S2", `col='gizli'`);
  ok("    beklendiği gibi: 013 kaldırılınca taşıma yeniden mümkün (S-1 açılır)", /etkilendi/.test(h || ""), h);
  await ic(); await q(`update docs set col='satislar' where col='gizli' and id='S2'`);
  await db.exec(MIG("013_belge_kimlik_koruma.sql"));
  h = await tasi(USTA, "satislar", "S2", `col='gizli'`);
  ok("    yeniden uygulamadan sonra koruma çalışıyor", red(h), h);

  console.log(sonuc.join("\n"));
  console.log(hata ? `errors ['${hata} kontrol başarısız']` : "errors []");
  process.exit(hata ? 1 : 0);
})().catch((e) => { console.log("FAIL", e.stack); process.exit(1); });
