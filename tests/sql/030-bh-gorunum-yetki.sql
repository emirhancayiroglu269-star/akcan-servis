-- 030: BizimHesap görünümlerinde yalnız SELECT; okuma bh_veri RLS'iyle yalnız yönetici; görünümden yazma yolu kapalı.
\set ON_ERROR_STOP 1
\i supabase/migrations/025_bh_veri.sql
\i supabase/migrations/026_bh_gorunumler.sql
\i supabase/migrations/027_bh_hesap_pos.sql

set role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',false);
select public.akcan_yonetici_rol_guncelle('33333333-3333-4333-8333-333333333333','cashier@example.test','Test Cashier','kasiyer','upsert');
select public.akcan_yonetici_rol_guncelle('44444444-4444-4444-8444-444444444444','technician@example.test','Test Technician','usta','upsert');
reset role;

-- Canlıdaki durumu canlandır: Supabase varsayılan yetkileri authenticated'a görünümlerde tüm yetkileri vermişti
grant all on public.bh_belge, public.bh_kalem, public.bh_hesap, public.bh_hesap_hareket to authenticated;
do $$ begin
  if not has_table_privilege('authenticated','public.bh_hesap_hareket','INSERT') then raise exception 'ön koşul kurulamadı'; end if;
end $$;

-- Örnek veri (yönetici, Akcan Aktaran'ın yazdığı biçimde)
set role authenticated;
select set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}',false);
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
insert into public.bh_veri(kaynak,id,iz,data) values
 ('retails/getalldocuments','AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA1','1','{"istek":{"salesPurchase":"1"},"kayit":["AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA1","19.12.2026 16:44","PERAKENDE CARİ","48A7630F2E474FA4AB78755C806C5704","","1.200,00 TL","Faturalaşmış"]}'),
 ('retails/getdocumentdetails/:id','AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA1','1','{"kayit":{"items":[{"dsProduct":"TERMOSTAT","idProduct":84451494,"mtQuantity":1,"mtUnitPrice":"1.000,00","mtTaxRate":"20","mtTotal":1200}]}}'),
 ('cashs/getallcreditscashiers','2B19E90CA2BB4AE09DFE2077A4CF845F','1','{"kayit":{"dsNote":"ANA KASA","dsCashType":"Kasa","mtBalance":-195442.6,"flHidden":false}}'),
 ('sayfa/web/ngn/acc/ngnaccount','iz:1','1','{"url":"/web/ngn/acc/ngnaccount?rc=1&guid=2b19e90ca2bb4ae09dfe2077a4cf845f","sira":0,"kayit":{"Tarih":"17.12.2026","İşlem":"Ödeme","Hesap":"KİRA","Alacak":"10.000,00","Bakiye":"14.352,63"}}');
reset role;

-- 1) Göç öncesi açık: yönetici görünüm üzerinden bh_veri'ye yazabiliyor (030'un kapattığı yol)
set role authenticated;
select set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}',false);
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
do $$ declare n int; begin
  begin
    update public.bh_hesap_hareket set id = id where true;
    get diagnostics n = row_count;
    raise notice 'ÖNCE: görünüm üzerinden güncelleme mümkün (% satır)', n;
  exception when others then raise notice 'ÖNCE: görünüm üzerinden güncelleme reddedildi (%)', sqlerrm; end;
end $$;
reset role;

-- 2) Göç (iki kez: tekrar uygulanabilir)
\i supabase/migrations/030_bh_gorunum_yetki.sql
\i supabase/migrations/030_bh_gorunum_yetki.sql

-- 3) Yetki tablosu
do $$ declare v text; p text; begin
  foreach v in array array['bh_belge','bh_kalem','bh_hesap','bh_hesap_hareket'] loop
    if not has_table_privilege('authenticated','public.'||v,'SELECT') then raise exception '% SELECT kalmadı', v; end if;
    foreach p in array array['INSERT','UPDATE','DELETE','TRUNCATE','TRIGGER','REFERENCES'] loop
      if has_table_privilege('authenticated','public.'||v,p) then raise exception '% üzerinde authenticated % yetkisi duruyor', v, p; end if;
    end loop;
    if has_table_privilege('anon','public.'||v,'SELECT') then raise exception '% anon okuyabiliyor', v; end if;
  end loop;
  -- Genel bekçi: public şemasında authenticated'ın yazabildiği görünüm kalmamalı
  if exists (select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='v'
             and (has_table_privilege('authenticated',c.oid,'INSERT') or has_table_privilege('authenticated',c.oid,'UPDATE') or has_table_privilege('authenticated',c.oid,'DELETE')))
  then raise exception 'authenticated yazabildiği bir görünüm var'; end if;
  -- bh_veri değişmedi
  if not has_table_privilege('authenticated','public.bh_veri','INSERT') or not has_table_privilege('authenticated','public.bh_veri','UPDATE')
     or has_table_privilege('authenticated','public.bh_veri','DELETE') then raise exception 'bh_veri yetkileri değişti'; end if;
  if (select count(*) from pg_policies where tablename='bh_veri') <> 3 then raise exception 'bh_veri politikaları değişti'; end if;
end $$;

-- 4) Yönetici: okuma ve raporlar çalışıyor; görünüm üzerinden her türlü yazma reddediliyor; bh_veri'ye (Aktaran yolu) yazabiliyor
set role authenticated;
select set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}',false);
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
do $$ declare r record; ok boolean; begin
  if (select count(*) from public.bh_belge) <> 1 or (select count(*) from public.bh_kalem) <> 1 or (select count(*) from public.bh_hesap) < 1 or (select count(*) from public.bh_hesap_hareket) <> 1
  then raise exception 'yönetici görünümleri okuyamıyor'; end if;
  if (select count(*) from public.akcan_bh_belgeler('satis',null,null)) <> 1 then raise exception 'akcan_bh_belgeler çalışmıyor'; end if;
  select * into r from public.akcan_bh_hesaplar() where guid='2B19E90CA2BB4AE09DFE2077A4CF845F';
  if r.bakiye <> -195442.6 then raise exception 'akcan_bh_hesaplar çalışmıyor'; end if;
  if (select count(*) from public.akcan_bh_hesap_hareketleri('2b19e90ca2bb4ae09dfe2077a4cf845f',null,null)) <> 1 then raise exception 'hesap hareketleri çalışmıyor'; end if;
  if (select count(*) from public.akcan_bh_urun_kar(null,null)) <> 1 then raise exception 'ürün kârı çalışmıyor'; end if;
  ok := false; begin update public.bh_hesap_hareket set id = id where true; exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'görünüm üzerinden UPDATE hâlâ mümkün'; end if;
  ok := false; begin delete from public.bh_hesap_hareket where true; exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'görünüm üzerinden DELETE hâlâ mümkün'; end if;
  ok := false; begin insert into public.bh_hesap_hareket(id) values ('x'); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'görünüm üzerinden INSERT hâlâ mümkün'; end if;
  ok := false; begin execute 'truncate public.bh_belge'; exception when insufficient_privilege or wrong_object_type then ok := true; end;
  if not ok then raise exception 'TRUNCATE reddedilmedi'; end if;
  insert into public.bh_veri(kaynak,id,iz,data) values ('cashs/getallcreditscashiers','152BFA23833A47509B2AA58AEEC4B12D','1','{"kayit":{"dsNote":"POS","mtBalance":5}}');
  update public.bh_veri set data = data || '{"x":1}' where id='152BFA23833A47509B2AA58AEEC4B12D';
  if (select count(*) from public.bh_veri) <> 5 then raise exception 'yönetici bh_veri yazamıyor (Aktaran yolu)'; end if;
end $$;
reset role;

-- 5) Kasiyer ve usta: hiçbir BizimHesap verisi görünmüyor, yazamıyor
do $$ declare u text; begin
  foreach u in array array['33333333-3333-4333-8333-333333333333','44444444-4444-4444-8444-444444444444'] loop
    perform set_config('request.jwt.claims', json_build_object('sub',u,'role','authenticated')::text, false);
    perform set_config('request.jwt.claim.sub', u, false);
    set local role authenticated;
    if (select count(*) from public.bh_belge)+(select count(*) from public.bh_kalem)+(select count(*) from public.bh_hesap)+(select count(*) from public.bh_hesap_hareket)
       +(select count(*) from public.bh_veri)+(select count(*) from public.akcan_bh_belgeler(null,null,null))+(select count(*) from public.akcan_bh_hesaplar())+(select count(*) from public.akcan_bh_urun_kar(null,null)) <> 0
    then raise exception '% BizimHesap verisi görüyor', u; end if;
    begin insert into public.bh_veri(kaynak,id,iz,data) values ('x','y','1','{}'); raise exception '% bh_veri''ye yazabildi', u;
    exception when insufficient_privilege then null; end;
    reset role;
  end loop;
end $$;

-- 6) Anon: görünüm ve raporlara erişemez
set role anon;
do $$ declare ok boolean := false; begin
  begin perform 1 from public.bh_belge limit 1; exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'anon bh_belge okuyabildi'; end if;
end $$;
reset role;

-- 7) Geri dönüş ve yeniden ileri
\i supabase/geri_donus/030_geri.sql
do $$ begin if not has_table_privilege('authenticated','public.bh_hesap_hareket','UPDATE') then raise exception 'geri dönüş yetkileri geri vermedi'; end if; end $$;
\i supabase/migrations/030_bh_gorunum_yetki.sql
do $$ begin if has_table_privilege('authenticated','public.bh_hesap_hareket','UPDATE') then raise exception 'yeniden ileri uygulanamadı'; end if; end $$;

select '030 TAMAM' as sonuc;
