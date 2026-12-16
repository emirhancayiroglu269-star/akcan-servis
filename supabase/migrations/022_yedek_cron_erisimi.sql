-- 022 — A planı (16.12.2026): yedek okuma rolünün cron şemasına doğrudan erişimi kapatılır.
-- Sorun: akcan_yedek_okuyucu'ya 'usage on schema cron' verilmişti. cron.schedule/unschedule PUBLIC'e açık
-- olduğu için rol, kendi adına zamanlanmış iş oluşturabiliyordu (parola değişse bile çalışmaya devam eden iş).
-- Çözüm: yedek, iş listesini yalnız okuyan akcan_yedek.cron_isler() fonksiyonundan alır; şema erişimi kaldırılır.
-- Cron işleri postgres rolüne aittir ve bh_cagir SECURITY DEFINER'dır: eşitleme etkilenmez.
-- Geri dönüş: supabase/geri_donus/022_geri.sql

create or replace function akcan_yedek.cron_isler()
returns table(jobname text, schedule text, command text, active boolean)
language sql stable security definer
set search_path = pg_catalog
as $$ select j.jobname::text, j.schedule::text, j.command::text, j.active
      from cron.job j order by j.jobname collate "C" $$;

revoke all on function akcan_yedek.cron_isler() from public;
do $$
declare r text;
begin
  foreach r in array array['anon','authenticated','service_role'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on function akcan_yedek.cron_isler() from %I', r);
    end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'akcan_yedek_okuyucu') then
    execute 'grant execute on function akcan_yedek.cron_isler() to akcan_yedek_okuyucu';
    execute 'revoke select (jobname, schedule, command, active) on cron.job from akcan_yedek_okuyucu';
    execute 'revoke usage on schema cron from akcan_yedek_okuyucu';
  end if;
end $$;
