-- 029 geri dönüş: satış fonksiyonu kaldırılır. Program fonksiyonu bulamayınca satışı 029 öncesi yolla
-- (belge, sonra stok kartı; 028 sürüm kontrolüyle) kaydeder; yeniden yayın gerekmez. Veri değişmez.
begin;
drop function if exists public.akcan_satis_kaydet(jsonb);
commit;
