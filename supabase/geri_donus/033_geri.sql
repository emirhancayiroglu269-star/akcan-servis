-- 033 geri dönüş: silme engeli kaldırılır, akcan_is_emri_kaydet 032 hâline döner (iptal gerekçesi zorunlu olmaz).
-- Kayıtlardaki iptalGerekce / iptalEden / iptalTarih / iptalGecmisi alanları olduğu gibi kalır.
begin;
drop trigger if exists akcan_belge_silme_koru on public.docs;
drop function if exists private.akcan_belge_silme_koru();
drop trigger if exists akcan_is_iptal_gerekce on public.docs;
drop function if exists private.akcan_is_iptal_gerekce();
commit;
\i supabase/migrations/032_is_emri_islem.sql
