-- 026 bh görünümleri: ayrıştırma (TL, virgüllü sayı), belge/kalem/hesap görünümleri, raporlar, yalnız yönetici
\set ON_ERROR_STOP 1
\i supabase/migrations/025_bh_veri.sql
\i supabase/migrations/026_bh_gorunumler.sql
\i supabase/migrations/026_bh_gorunumler.sql

set role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',false);
select public.akcan_yonetici_rol_guncelle('33333333-3333-4333-8333-333333333333','cashier@example.test','Test Cashier','kasiyer','upsert');
reset role;

-- Örnek veri (yönetici olarak, eklentinin yazdığı biçimde)
set role authenticated;
select set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}',false);
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
insert into public.bh_veri(kaynak,id,iz,data) values
 ('retails/getalldocuments','AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA1','1','{"istek":{"salesPurchase":"2"},"kayit":["AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA1","21.11.2026","OTO İSMAİL","8A85AD46A53A45B5BB43B5EF9ECC774C","MSI1","1.272,84 TL","Faturalaşmış"]}'),
 ('retails/getalldocuments','AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA2','1','{"istek":{"salesPurchase":"1"},"kayit":["AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA2","19.12.2026 16:44","PERAKENDE CARİ","48A7630F2E474FA4AB78755C806C5704","","1.200,00 TL","Faturalaşmış"]}'),
 ('retails/getalldocuments','AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA3','1','{"istek":{"salesPurchase":"1"},"kayit":["AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA3","19.12.2026 10:00","X","","","600,00 TL","İptal"]}'),
 ('retails/getalldocuments','istek:abc','1','{"istek":{"salesPurchase":"1"},"kayit":{"data":[]}}'),
 ('retails/getdocumentdetails/:id','AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA1','1','{"kayit":{"desc":"Kullanıcı : F","items":[{"dsProduct":"TERMOSTAT","idProduct":84451494,"mtQuantity":2,"mtUnitPrice":"530,35","mtTaxRate":"20","mtTotal":1272.84}]}}'),
 ('retails/getdocumentdetails/:id','AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA2','1','{"kayit":{"items":[{"dsProduct":"TERMOSTAT","idProduct":84451494,"mtQuantity":1,"mtUnitPrice":"1.000,00","mtTaxRate":"20","mtTotal":1200}]}}'),
 ('retails/getdocumentdetails/:id','AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA3','1','{"kayit":{"items":[{"dsProduct":"TERMOSTAT","idProduct":84451494,"mtQuantity":1,"mtUnitPrice":"500,00","mtTaxRate":"20","mtTotal":600}]}}'),
 ('cashs/getallcreditscashiers','2B19E90CA2BB4AE09DFE2077A4CF845F','1','{"kayit":{"dsNote":"ANA KASA","dsCashType":"Kasa","mtBalance":-195442.6,"flHidden":false}}'),
 ('sayfa/web/ngn/acc/ngnaccount','iz:1','1','{"url":"/web/ngn/acc/ngnaccount?rc=1&guid=2b19e90ca2bb4ae09dfe2077a4cf845f","sira":0,"kayit":{"Tarih":"17.12.2026","İşlem":"Ödeme","Kullanıcı":"F","Hesap":"KİRA","Açıklama":"EKİM","Borç":"","Alacak":"10.000,00","Bakiye":"14.352,63"}}'),
 ('sayfa/web/ngn/acc/ngnaccount','iz:2','1','{"url":"/web/ngn/acc/ngnaccount?rc=1&guid=2b19e90ca2bb4ae09dfe2077a4cf845f","sira":1,"kayit":{"Tarih":"Tarih","İşlem":"İşlem"}}');

do $$ declare r record; begin
  if public.akcan_bh_sayi('"6.500,00 TL"') <> 6500 or public.akcan_bh_sayi('"196,666667"') <> 196.666667 or public.akcan_bh_sayi('250') <> 250 or public.akcan_bh_sayi('""') is not null then raise exception 'sayı ayrıştırma hatalı'; end if;
  if (select count(*) from public.bh_belge) <> 3 then raise exception 'bh_belge sayısı % (istek: satırı dahil edilmemeli)', (select count(*) from public.bh_belge); end if;
  select * into r from public.bh_belge where guid='AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA2';
  if r.tur<>'satis' or r.tarih<>'2026-12-19' or r.saat<>'16:44' or r.tutar<>1200 or not r.detayli or r.belge_no is not null then raise exception 'bh_belge alanları hatalı: %', row_to_json(r); end if;
  select * into r from public.bh_kalem where guid='AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA1';
  if r.tur<>'alis' or r.miktar<>2 or r.birim_fiyat<>530.35 or r.net<>1060.70 or r.tutar<>1272.84 or r.urun_id<>'84451494' then raise exception 'bh_kalem hatalı: %', row_to_json(r); end if;
  if (select count(*) from public.akcan_bh_belgeler('alis','2026-11-01','2026-12-01')) <> 1 then raise exception 'akcan_bh_belgeler dönem süzmüyor'; end if;
  if (select jsonb_array_length(kalemler) from public.akcan_bh_belgeler('alis',null,null)) <> 1 then raise exception 'belge kalemleri gelmedi'; end if;
  select * into r from public.akcan_bh_urun_kar('2026-12-01','2027-01-01');
  if r.miktar<>1 or r.satis_net<>1000 or r.ort_alis<>530.35 or r.tahmini_kar<>469.65 then raise exception 'ürün kârı hatalı (iptal sayılmamalı): %', row_to_json(r); end if;
  select * into r from public.akcan_bh_hesaplar();
  if r.ad<>'ANA KASA' or r.bakiye<>-195442.6 or r.hareket<>1 then raise exception 'hesaplar hatalı: %', row_to_json(r); end if;
  select * into r from public.akcan_bh_hesap_hareketleri('2b19e90ca2bb4ae09dfe2077a4cf845f',null,null);
  if r.alacak<>10000 or r.bakiye<>14352.63 or r.borc is not null or r.karsi<>'KİRA' then raise exception 'hesap hareketi hatalı: %', row_to_json(r); end if;
end $$;
reset role;

-- Kasiyer: görünümler ve raporlar boş (bh_veri yalnız yönetici); anon hiç erişemez
set role authenticated;
select set_config('request.jwt.claims','{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}',false);
select set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false);
do $$ begin
  if (select count(*) from public.bh_belge)+(select count(*) from public.bh_kalem)+(select count(*) from public.bh_hesap)+(select count(*) from public.bh_hesap_hareket)
     +(select count(*) from public.akcan_bh_belgeler('alis',null,null))+(select count(*) from public.akcan_bh_urun_kar(null,null))+(select count(*) from public.akcan_bh_hesaplar()) <> 0
  then raise exception 'kasiyer BizimHesap ham verisini görüyor'; end if;
end $$;
reset role;
do $$ begin
  if has_table_privilege('anon','public.bh_belge','SELECT') or has_table_privilege('anon','public.bh_hesap_hareket','SELECT')
     or has_function_privilege('anon','public.akcan_bh_urun_kar(date,date)','EXECUTE') or has_function_privilege('anon','public.akcan_bh_belgeler(text,date,date)','EXECUTE')
  then raise exception 'anon erişimi var'; end if;
  if exists (select 1 from pg_class c where c.relname in ('bh_belge','bh_kalem','bh_hesap','bh_hesap_hareket') and not coalesce(c.reloptions::text,'') like '%security_invoker=true%')
  then raise exception 'görünüm security_invoker değil'; end if;
end $$;

-- 027: listede olmayan (POS) hesaplar: başlık kaydıyla adlı, yoksa "Hesap XXXXXX"
\i supabase/migrations/027_bh_hesap_pos.sql
\i supabase/migrations/027_bh_hesap_pos.sql
set role authenticated;
select set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}',false);
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
insert into public.bh_veri(kaynak,id,iz,data) values
 ('bh/hesap','152BFA23833A47509B2AA58AEEC4B12D','1','{"kayit":{"ad":"VELİBABA ÖDEAL POS","bakiye":"1.250,00"}}'),
 ('bh/hesap','2B19E90CA2BB4AE09DFE2077A4CF845F','1','{"kayit":{"ad":"BAŞLIKTAKİ AD","bakiye":"9,00"}}'),
 ('sayfa/web/ngn/acc/ngnaccount','iz:3','1','{"url":"/web/ngn/acc/ngnaccount?rc=1&guid=152bfa23833a47509b2aa58aeec4b12d","sira":0,"kayit":{"Tarih":"18.12.2026","İşlem":"Tahsilat","Borç":"1.250,00","Bakiye":"1.250,00"}}'),
 ('sayfa/web/ngn/acc/ngnaccount','iz:4','1','{"url":"/web/ngn/acc/ngnaccount?rc=1&guid=ecf77ecf220149e48fa13ca9564aeb5f","sira":0,"kayit":{"Tarih":"18.12.2026","İşlem":"Tahsilat","Borç":"5,00","Bakiye":"5,00"}}');
do $$ declare r record; begin
  if (select count(*) from public.akcan_bh_hesaplar()) <> 3 then raise exception 'hesap sayısı %', (select count(*) from public.akcan_bh_hesaplar()); end if;
  select * into r from public.akcan_bh_hesaplar() where guid='152BFA23833A47509B2AA58AEEC4B12D';
  if r.ad<>'VELİBABA ÖDEAL POS' or r.tur<>'POS' or r.bakiye<>1250 or r.hareket<>1 then raise exception 'POS hesabı hatalı: %', row_to_json(r); end if;
  select * into r from public.akcan_bh_hesaplar() where guid='ECF77ECF220149E48FA13CA9564AEB5F';
  if r.ad<>'Hesap ECF77E' or r.bakiye is not null or r.hareket<>1 then raise exception 'adı bilinmeyen hesap hatalı: %', row_to_json(r); end if;
  select * into r from public.akcan_bh_hesaplar() where guid='2B19E90CA2BB4AE09DFE2077A4CF845F';
  if r.ad<>'ANA KASA' or r.bakiye<>-195442.6 then raise exception 'listedeki hesap başlıkla ezildi: %', row_to_json(r); end if;
end $$;
reset role;
\i supabase/geri_donus/027_geri.sql
do $$ begin if (select count(*) from public.bh_hesap) <> 1 then raise exception '027 geri dönüşü çalışmadı'; end if; end $$;
\i supabase/migrations/027_bh_hesap_pos.sql

-- Geri dönüş ve yeniden ileri (027 uygulanmışken doğrudan 026 geri dönüşü de çalışmalı)
\i supabase/geri_donus/026_geri.sql
do $$ begin if to_regclass('public.bh_belge') is not null or to_regprocedure('public.akcan_bh_urun_kar(date,date)') is not null then raise exception 'geri dönüş eksik'; end if;
  if to_regclass('public.bh_veri') is null then raise exception 'geri dönüş bh_veri''yi silmemeli'; end if; end $$;
\i supabase/migrations/026_bh_gorunumler.sql
\i supabase/migrations/027_bh_hesap_pos.sql
select '026 bh görünümleri testleri TAMAM' as sonuc;
