-- 010 GERİ DÖNÜŞ: kilit, alan yazımı ve alan koruma kaldırılır. Tekrar çalıştırılabilir.
-- ÖNCE kod geri alınmalı (yeni bh-push/bh-pull bu fonksiyonları çağırır; kaldırılırsa gönderimler
-- güvenli şekilde durur ama aktarım bekler). Kayıtlardaki bhKilit/bhYarim/bhUyari/bhBelgeOzet alanları
-- eski kod tarafından kullanılmaz ve zararsızdır; silinmez.
drop trigger if exists akcan_bh_alan_koru on public.docs;
drop function if exists public.akcan_bh_alan_koru();
drop function if exists public.akcan_bh_yama(text, text, text, text, jsonb, boolean);
drop function if exists public.akcan_bh_kilit_al(text, text, text, integer);
