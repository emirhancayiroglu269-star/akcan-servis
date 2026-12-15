-- 018 CANLI UYUM: canlıda kayıt dışı kalmış maliyet tetikleyicisini kaldırır.
-- Arka plan: 09.12.2026 civarında canlıya elle (migration kaydı olmadan)
-- public.akcan_stok_maliyet_koru() + docs_stok_maliyet_koru tetikleyicisi eklenmiş,
-- 004'ün akcan_maliyet_ayir tetikleyicisi kaldırılmış. 016 maliyet ayrımını
-- akcan_docs_strip_embedded_cost ile yeniden kurar; eski tetikleyici artık gereksizdir
-- ve usta/kasiyer güncellemesinde eski alış fiyatını stok kartına geri yazabilir.
--
-- Önkoşul: 016 uygulanmış olmalı (yoksa durur).
-- Veri değiştirmez. Tekrar çalıştırılabilir. Geri dönüş: supabase/geri_donus/018_geri.sql

begin;

do $$
begin
  if not exists (
    select 1 from pg_trigger
    where tgrelid = 'public.docs'::regclass and tgname = 'akcan_docs_strip_embedded_cost'
  ) then
    raise exception '018 durduruldu: önce 016_uid_role_authorization uygulanmalı (maliyet ayırma tetikleyicisi yok).';
  end if;
end $$;

drop trigger if exists docs_stok_maliyet_koru on public.docs;
drop function if exists public.akcan_stok_maliyet_koru() restrict;

commit;
