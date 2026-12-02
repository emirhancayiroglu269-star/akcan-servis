// Y-1 / Y-2 sunucu tarafı yetki testleri: gerçek PostgreSQL motoru (PGlite, bellekte) üzerinde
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
  await db.exec(`update docs set data = jsonb_set(data,'{liste}', data->'liste' || '[{"eposta":"${USTA}","rol":"usta"},{"eposta":"${KASIYER}","rol":"kasiyer"}]') where col='ayarlar' and id='kullanicilar'`);
  const satis = (o) => JSON.stringify({ no: "STS", iptal: false, kalemler: [{ ad: "A", adet: 1, fiyat: 100, kdv: 20 }], tahsilatlar: [], bhAktarildi: true, guncelleme: 1, ...o });
  await db.exec(`
    insert into docs values ('satislar','TASLAK','${satis({ id: "TASLAK", bhGuid: "G1", bhUyari: "içerik değişti" })}');
    insert into docs values ('satislar','FAT','${satis({ id: "FAT", bhGuid: "G2", bhFaturali: true, bhUyari: "faturalı belge değişti", bhGonderilenTahsilat: [{ anahtar: "a", guid: "T1" }] })}');
    insert into docs values ('satislar','YENI','${satis({ id: "YENI", bhAktarildi: false })}');
    insert into docs values ('satislar','SAKIN','${satis({ id: "SAKIN", bhGuid: "G3" })}');
    insert into docs values ('isemirleri','IFAT','${JSON.stringify({ id: "IFAT", no: "SRV", durum: "Teslim Edildi", bhGuid: "G4", bhFaturali: true, bhAktarildi: true })}');
    insert into docs values ('isemirleri','IACIK','${JSON.stringify({ id: "IACIK", no: "SRV2", durum: "İşlemde" })}');
    insert into docs values ('alislar','AFAT','${JSON.stringify({ id: "AFAT", no: "ALS", iptal: false, bhGuid: "G5", bhFaturali: true, bhAktarildi: true })}');
    insert into docs values ('musteriler','M1','${JSON.stringify({ id: "M1", ad: "Ali", bhYarim: ["odeme:x"] })}');
  `);

  // --- 3/4: usta ve kasiyer satış iptal edemez
  let h = await yaz(USTA, "satislar", "YENI", { iptal: true });
  ok("3. usta satış iptal edemiyor (sunucu reddediyor)", /AKCAN_YETKI/.test(h || "") && (await al("satislar", "YENI")).iptal === false, h);
  h = await yaz(KASIYER, "satislar", "YENI", { iptal: true });
  ok("4. kasiyer satış iptal edemiyor (sunucu reddediyor)", /AKCAN_YETKI/.test(h || "") && (await al("satislar", "YENI")).iptal === false, h);
  h = await yaz(USTA, "isemirleri", "IACIK", { durum: "İptal" });
  ok("   usta iş emrini 'İptal' yapamıyor", /AKCAN_YETKI/.test(h || "") && (await al("isemirleri", "IACIK")).durum === "İşlemde", h);

  // --- 5/6: usta ve kasiyer yeniden gönderim isteyemez
  h = await yaz(USTA, "satislar", "TASLAK", { bhYenidenGonder: true, bhAktarildi: false });
  let d = await al("satislar", "TASLAK");
  ok("5. usta bhYenidenGonder alanını değiştiremiyor", h === null && d.bhYenidenGonder !== true, JSON.stringify({ h, y: d.bhYenidenGonder }));
  h = await yaz(KASIYER, "satislar", "TASLAK", { bhYenidenGonder: true, bhAktarildi: false });
  d = await al("satislar", "TASLAK");
  ok("6. kasiyer bhYenidenGonder alanını değiştiremiyor", h === null && d.bhYenidenGonder !== true, JSON.stringify({ h, y: d.bhYenidenGonder }));
  h = await yaz(USTA, "musteriler", "M1", { bhYenidenGonder: true });
  ok("   usta müşteri ödemesi için de yeniden gönderim isteyemiyor", (await al("musteriler", "M1")).bhYenidenGonder !== true, h);

  // --- 2: faturalaşmış belgede doğrudan API ile yeniden gönderim (yönetici dahil) reddediliyor
  h = await yaz(SAHIP, "satislar", "FAT", { bhYenidenGonder: true, bhAktarildi: false, bhGuid: null });
  d = await al("satislar", "FAT");
  ok("2. faturalaşmış satışta doğrudan API ile yeniden gönderim reddediliyor (yönetici dahil)", d.bhYenidenGonder !== true, JSON.stringify({ h, y: d.bhYenidenGonder }));
  ok("8. eski bhGuid korunuyor", d.bhGuid === "G2" && d.bhFaturali === true && d.bhGonderilenTahsilat.length === 1, d.bhGuid);

  // --- 7: faturalaşmış satış/iş emri/alış programdan iptal edilemez (yönetici dahil)
  h = await yaz(SAHIP, "satislar", "FAT", { iptal: true, bhAktarildi: false });
  ok("7. faturalaşmış satış programdan iptal edilemiyor (yönetici dahil)", /AKCAN_FATURALI_IPTAL/.test(h || "") && (await al("satislar", "FAT")).iptal === false, h);
  h = await yaz(SAHIP, "isemirleri", "IFAT", { durum: "İptal", bhAktarildi: false });
  ok("   faturalaşmış iş emri 'İptal' yapılamıyor", /AKCAN_FATURALI_IPTAL/.test(h || "") && (await al("isemirleri", "IFAT")).durum === "Teslim Edildi", h);
  h = await yaz(SAHIP, "alislar", "AFAT", { iptal: true, bhAktarildi: false });
  ok("   faturalaşmış alış iptal edilemiyor", /AKCAN_FATURALI_IPTAL/.test(h || "") && (await al("alislar", "AFAT")).iptal === false, h);
  h = await sil(SAHIP, "satislar", "SAKIN");
  ok("   BizimHesap'a gönderilmiş belge silinemiyor (yönetici dahil)", /AKCAN_BH_SILINEMEZ/.test(h || "") && !!(await al("satislar", "SAKIN")), h);
  h = await sil(SAHIP, "isemirleri", "IFAT");
  ok("   faturalaşmış iş emri silinemiyor", /AKCAN_BH_SILINEMEZ/.test(h || "") && !!(await al("isemirleri", "IFAT")), h);

  // --- 11: yönetici yetkili işlemlerini yapabiliyor
  h = await yaz(SAHIP, "satislar", "TASLAK", { bhYenidenGonder: true, bhAktarildi: false });
  ok("11. yönetici uyarılı taslakta yeniden gönderim isteyebiliyor", h === null && (await al("satislar", "TASLAK")).bhYenidenGonder === true, h);
  h = await yaz(SAHIP, "satislar", "SAKIN", { bhYenidenGonder: true, bhAktarildi: false });
  ok("    uyarı yokken (eski kopya) yeniden gönderim isteği yok sayılıyor", h === null && (await al("satislar", "SAKIN")).bhYenidenGonder !== true, h);
  h = await yaz(SAHIP, "satislar", "YENI", { iptal: true, bhAktarildi: false });
  ok("    yönetici faturalaşmamış satışı iptal edebiliyor", h === null && (await al("satislar", "YENI")).iptal === true, h);
  h = await yaz(SAHIP, "satislar", "YENI", { iptal: false });
  ok("    yönetici iptali geri alabiliyor", h === null && (await al("satislar", "YENI")).iptal === false, h);
  h = await yaz(SAHIP, "isemirleri", "IACIK", { durum: "İptal" });
  ok("    yönetici faturalaşmamış iş emrini iptal edebiliyor", h === null && (await al("isemirleri", "IACIK")).durum === "İptal", h);
  await ic(); await q(`insert into docs values ('satislar','BOS','{"id":"BOS","no":"X"}')`);
  ok("    yönetici BizimHesap'a gitmemiş kaydı silebiliyor", (await sil(SAHIP, "satislar", "BOS")) === null);

  // --- 10: normal işler bozulmuyor
  h = await yaz(USTA, "satislar", "SAKIN", { kalemler: [{ ad: "A", adet: 2, fiyat: 100, kdv: 20 }], tahsilatlar: [{ t: 5, tutar: 240, yontem: "Nakit" }], bhAktarildi: false });
  d = await al("satislar", "SAKIN");
  ok("10. usta normal satış düzenlemesi ve tahsilat ekleyebiliyor", h === null && d.tahsilatlar.length === 1 && d.kalemler[0].adet === 2 && d.bhGuid === "G3", h);
  h = await yaz(KASIYER, "satislar", "FAT", { tahsilatlar: [{ t: 6, tutar: 120, yontem: "Kredi Kartı" }], bhAktarildi: false });
  ok("    kasiyer faturalaşmış satışa tahsilat ekleyebiliyor (iptal etmeden)", h === null && (await al("satislar", "FAT")).tahsilatlar.length === 1, h);
  h = await yaz(USTA, "isemirleri", "IFAT", { durum: "Tamamlandı" });
  ok("    usta faturalaşmış iş emrinin durumunu (iptal dışı) değiştirebiliyor", h === null, h);
  await ic(); await q(`insert into docs values ('stok','P1','{"id":"P1","miktar":{"Sultanbeyli":3}}')`);
  h = await yaz(KASIYER, "stok", "P1", { miktar: { Sultanbeyli: 2 } });
  ok("    stok yazımı etkilenmiyor", h === null && (await al("stok", "P1")).miktar.Sultanbeyli === 2, h);

  // --- Sunucu (service_role) kurallardan etkilenmez
  await kim("x", "service_role");
  await q(`update docs set data = data || '{"bhYenidenGonder":false,"bhUyari":null}' where col='satislar' and id='TASLAK'`);
  ok("    sunucu (bh-push) yeniden gönderim işaretini sıfırlayabiliyor", (await al("satislar", "TASLAK")).bhYenidenGonder === false);

  // --- Tekrar çalıştırma ve geri dönüş
  await ic(); await db.exec(MIG("011_bh_yetki.sql"));
  let t = (await q(`select count(*) n from pg_trigger where tgrelid='public.docs'::regclass and tgname='akcan_bh_yetki_koru'`))[0].n;
  ok("    011 tekrar çalıştırılabiliyor, tetikleyici tek", Number(t) === 1);
  await db.exec(GERI("011_geri.sql")); await db.exec(GERI("011_geri.sql"));
  t = (await q(`select count(*) n from pg_trigger where tgrelid='public.docs'::regclass and tgname='akcan_bh_yetki_koru'`))[0].n;
  const t10 = (await q(`select count(*) n from pg_trigger where tgrelid='public.docs'::regclass and tgname='akcan_bh_alan_koru'`))[0].n;
  ok("    011 geri dönüşü tetikleyiciyi kaldırıyor, 010 korumasına dokunmuyor", Number(t) === 0 && Number(t10) === 1);
  await db.exec(MIG("011_bh_yetki.sql"));
  h = await yaz(USTA, "satislar", "SAKIN", { iptal: true });
  ok("    yeniden uygulamadan sonra kurallar çalışıyor", /AKCAN_YETKI/.test(h || ""), h);

  console.log(sonuc.join("\n"));
  console.log(hata ? `errors ['${hata} kontrol başarısız']` : "errors []");
  process.exit(hata ? 1 : 0);
})().catch((e) => { console.log("FAIL", e.stack); process.exit(1); });
