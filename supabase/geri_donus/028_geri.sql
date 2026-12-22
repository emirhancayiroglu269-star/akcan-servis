-- 028 geri dönüş: sürüm kontrolü kapatılır (tetikleyici ve fonksiyon kaldırılır), yazımlar 028 öncesi gibi kabul edilir.
-- surum / yazan / seri sütunları ve data._surum alanı yerinde bırakılır: veri kaybı yok, programlar bu alanları yok sayar;
-- 028 yeniden uygulanırsa kaldığı yerden devam eder. Sütunları kaldırmak gerekirse (ayrı onayla):
--   alter table public.docs drop column if exists surum, drop column if exists yazan, drop column if exists seri;
begin;
drop trigger if exists akcan_a_surum_koru on public.docs;
drop function if exists private.akcan_surum_koru();
commit;
