-- 026 geri dönüş: yalnız görünüm ve fonksiyonlar kaldırılır; bh_veri ve içindeki veri olduğu gibi kalır.
begin;
drop function if exists public.akcan_bh_urun_kar(date, date);
drop function if exists public.akcan_bh_hesap_hareketleri(text, date, date);
drop function if exists public.akcan_bh_hesaplar();
drop function if exists public.akcan_bh_belgeler(text, date, date);
drop view if exists public.bh_hesap;
drop view if exists public.bh_hesap_hareket;
drop view if exists public.bh_kalem;
drop view if exists public.bh_belge;
drop function if exists public.akcan_bh_sayi(jsonb);
commit;
