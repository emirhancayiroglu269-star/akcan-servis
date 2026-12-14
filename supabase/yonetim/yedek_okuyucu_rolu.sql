-- SALT OKUNUR YEDEK ROLÜ — MIGRATION DEĞİLDİR, otomatik uygulanmaz.
-- 05.12.2026 kararı: canlı yedek okuması postgres rolüyle değil, ayrı salt okunur rolle yapılacak.
-- Canlıda oluşturulması AYRICA ONAY gerektirir. Supabase panelinde SQL Editor'den,
-- <GUCLU_PAROLA> yerine parola yöneticisinde üretilmiş uzun bir parola yazılarak çalıştırılır.
-- Parola bu dosyaya, GitHub'a veya sohbete yazılmaz; yalnız AKCAN_YEDEK_DB_URL secret'ına girer.
--
-- Neden BYPASSRLS: pg_dump, RLS açık tablolarda politikaları atlayamayan bir rolle çalışınca durur.
-- Rol yazma yetkisi almaz; oturumları varsayılan olarak salt okunurdur.

create role akcan_yedek_okuyucu with login password '<GUCLU_PAROLA>' bypassrls nocreatedb nocreaterole noinherit
  connection limit 2;
alter role akcan_yedek_okuyucu set default_transaction_read_only = on;
alter role akcan_yedek_okuyucu set statement_timeout = '10min';

grant usage on schema public, supabase_migrations to akcan_yedek_okuyucu;
grant select on all tables in schema public to akcan_yedek_okuyucu;
grant select on all sequences in schema public to akcan_yedek_okuyucu;
grant select on supabase_migrations.schema_migrations to akcan_yedek_okuyucu;
-- 016 sonrası oluşan özel şema (varsa)
do $$ begin
  if exists (select 1 from pg_namespace where nspname = 'private') then
    execute 'grant usage on schema private to akcan_yedek_okuyucu';
    execute 'grant select on all tables in schema private to akcan_yedek_okuyucu';
  end if;
end $$;
-- auth.users: yalnız kimlik eşlemesi için gereken sütunlar (şifre özeti YOK)
grant usage on schema auth to akcan_yedek_okuyucu;
grant select (id, email, email_confirmed_at, deleted_at, is_sso_user) on auth.users to akcan_yedek_okuyucu;
grant usage on schema cron to akcan_yedek_okuyucu;
grant select (jobname, schedule, command, active) on cron.job to akcan_yedek_okuyucu;
-- akcan_gizli: yedek betiği içeriğini almaz; yalnız satır sayısını okur.

-- Geri alma (gerekirse):
--   drop owned by akcan_yedek_okuyucu; drop role akcan_yedek_okuyucu;
