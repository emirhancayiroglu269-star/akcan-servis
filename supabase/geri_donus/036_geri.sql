-- 036 geri dönüş: rapor özeti kaldırılır; akcan_bh_urun_kar 034 hâline (kendi içinde hesaplayan) döner;
-- bh_kalem.net eski hesabına (miktar × birim fiyat) döner ve alış maliyet önbelleği yeniden kurulur.
begin;
drop function if exists public.akcan_rapor_bh(date, date);
create or replace view public.bh_kalem with (security_invoker = true) as
select b.guid, b.tur, b.tarih, b.cari, b.cari_guid, b.belge_no, b.durum, k.sira::int as sira,
       k.x->>'dsProduct' as urun,
       nullif(k.x->>'idProduct', '') as urun_id,
       nullif(k.x->>'dsVariant', '') as varyant,
       public.akcan_bh_sayi(k.x->'mtQuantity') as miktar,
       public.akcan_bh_sayi(k.x->'mtUnitPrice') as birim_fiyat,          -- KDV hariç
       public.akcan_bh_sayi(k.x->'mtTaxRate') as kdv,
       public.akcan_bh_sayi(k.x->'mtTotal') as tutar,                     -- KDV dahil
       round(coalesce(public.akcan_bh_sayi(k.x->'mtQuantity'), 0) * coalesce(public.akcan_bh_sayi(k.x->'mtUnitPrice'), 0), 2) as net,
       nullif(k.x->>'dsNote', '') as not_
from public.bh_belge b
cross join lateral jsonb_array_elements(case when jsonb_typeof(b.kalemler) = 'array' then b.kalemler else '[]'::jsonb end)
  with ordinality as k(x, sira);
commit;
\i supabase/migrations/034_agirlikli_maliyet.sql
begin;
drop function if exists private.akcan_bh_satis_satir(date, date);
select private.akcan_alis_iz_yenile();
commit;
