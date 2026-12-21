-- 025 GERİ DÖNÜŞ: bh_veri tablosunu ve tetikleyicisini kaldırır.
-- DİKKAT: Eklentinin topladığı veri silinir. Önce yedek alın; onay olmadan çalıştırmayın.
begin;
drop trigger if exists bh_veri_degismediyse_atla on public.bh_veri;
drop table if exists public.bh_veri;
drop function if exists private.bh_veri_degismediyse_atla();
commit;
