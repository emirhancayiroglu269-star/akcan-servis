-- 035 geri dönüş: kayıt tetikleyicisi, fonksiyonlar ve günlük temizlik kaldırılır. İşlem geçmişi tablosu VERİ KAYBI olmasın
-- diye silinmez (değiştirilemez kalır); tamamen kaldırmak gerekirse ayrıca, açık onayla yapılır.
begin;
drop trigger if exists akcan_z_denetim on public.docs;
drop function if exists private.akcan_denetim_docs();
drop function if exists public.akcan_denetim_ekle(jsonb);
drop function if exists public.akcan_denetim_liste(timestamptz, timestamptz, text, text, text, text, text, int);
do $$ begin
  if to_regnamespace('cron') is null then return; end if;
  if exists (select 1 from cron.job where jobname = 'akcan-denetim-temizle') then perform cron.unschedule('akcan-denetim-temizle'); end if;
end $$;
drop function if exists private.akcan_denetim_temizle();
commit;
