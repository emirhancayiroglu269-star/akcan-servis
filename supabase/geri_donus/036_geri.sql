-- 036 geri dönüş: rapor özeti kaldırılır; akcan_bh_urun_kar 034 hâline (kendi içinde hesaplayan) döner.
begin;
drop function if exists public.akcan_rapor_bh(date, date);
commit;
\i supabase/migrations/034_agirlikli_maliyet.sql
begin;
drop function if exists private.akcan_bh_satis_satir(date, date);
commit;
