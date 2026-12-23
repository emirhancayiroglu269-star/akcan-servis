-- 030 geri dönüş: görünüm yetkilerini 030 öncesindeki (canlıdaki) hâline getirir.
-- Not: bu, kaldırılan fazla yazma yetkilerini geri verir; yalnızca 030 bir ekranı bozarsa kullanın.
begin;
grant select, insert, update, delete, truncate, references, trigger
  on public.bh_belge, public.bh_kalem, public.bh_hesap, public.bh_hesap_hareket to authenticated;
commit;
