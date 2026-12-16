-- SALT OKUNUR YEDEK ROLÜ (v2, 15.12.2026) — MIGRATION DEĞİLDİR, otomatik uygulanmaz.
-- 05.12.2026 kararı: canlı yedek okuması postgres rolüyle değil, ayrı salt okunur rolle yapılır.
--
-- v1'e göre düzeltmeler (15.12 güvenlik incelemesi):
--  * akcan_gizli (Edge Function ortak sırrı) artık okunamaz: v1'deki "select on all tables in schema public"
--    bu tabloyu da kapsıyordu. Yedek betiği tabloyu tamamen dışarıda bırakır (-T); yapısı baseline'da durur.
--  * auth.users: canlıda postgres'in auth şemasını devretme yetkisi yok (v1'deki grant sessizce boşa düşerdi).
--    Onun yerine yalnız 5 sütunu (id, e-posta, doğrulama/silinme zamanı, SSO) döndüren bir fonksiyon:
--    akcan_yedek.auth_kullanicilar(). Şifre özeti, oturum, token, telefon, meta veri DÖNDÜRMEZ.
--    akcan_yedek şeması API'ye (PostgREST) açık değildir.
--  * Rol PAROLASIZ oluşturulur: parola sohbete, koda veya GitHub'a yazılmaz. Kullanıcı SQL Editor'de
--    ALTER ROLE ... PASSWORD ile kendisi belirler ve aynı parolayı AKCAN_YEDEK_DB_URL secret'ına yazar.
--  * 016 sonrası "private" şeması için izinler supabase/yonetim/yedek_okuyucu_yetki_yenile.sql ile verilir.
--
-- Neden BYPASSRLS: pg_dump, RLS açık tabloda politikaları atlayamayan rolle çalışınca durur. Rol yazamaz:
-- yalnız SELECT verilir ve oturumları varsayılan olarak salt okunurdur.
-- Geri alma: supabase/yonetim/yedek_okuyucu_rolu_geri.sql

begin;

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'akcan_yedek_okuyucu') then
    create role akcan_yedek_okuyucu with login bypassrls nocreatedb nocreaterole noinherit noreplication connection limit 2;
  end if;
end $$;
alter role akcan_yedek_okuyucu set default_transaction_read_only = on;
alter role akcan_yedek_okuyucu set statement_timeout = '10min';
alter role akcan_yedek_okuyucu set idle_in_transaction_session_timeout = '2min';

-- Uygulama verisi: yalnız okuma, gizli tablo hariç
grant usage on schema public to akcan_yedek_okuyucu;
grant select on public.docs, public.bh_ekstre, public.stok_son, public.stok_cikis to akcan_yedek_okuyucu;
revoke all on public.akcan_gizli from akcan_yedek_okuyucu;
grant usage on schema supabase_migrations to akcan_yedek_okuyucu;
grant select on supabase_migrations.schema_migrations to akcan_yedek_okuyucu;
-- cron şemasına doğrudan erişim YOK (022): iş listesi akcan_yedek.cron_isler() ile okunur.

-- Auth kullanıcı eşlemesi (yalnız 5 sütun)
create schema if not exists akcan_yedek;
revoke all on schema akcan_yedek from public, anon, authenticated, service_role;
create or replace function akcan_yedek.auth_kullanicilar()
returns table(id uuid, email text, email_confirmed_at timestamptz, deleted_at timestamptz, is_sso_user boolean)
language sql stable security definer set search_path = pg_catalog
as $$ select u.id, u.email::text, u.email_confirmed_at, u.deleted_at, coalesce(u.is_sso_user, false)
      from auth.users u order by u.id $$;
revoke all on function akcan_yedek.auth_kullanicilar() from public, anon, authenticated, service_role;
grant usage on schema akcan_yedek to akcan_yedek_okuyucu;
grant execute on function akcan_yedek.auth_kullanicilar() to akcan_yedek_okuyucu;
create or replace function akcan_yedek.cron_isler()
returns table(jobname text, schedule text, command text, active boolean)
language sql stable security definer set search_path = pg_catalog
as $$ select j.jobname::text, j.schedule::text, j.command::text, j.active
      from cron.job j order by j.jobname collate "C" $$;
revoke all on function akcan_yedek.cron_isler() from public, anon, authenticated, service_role;
grant execute on function akcan_yedek.cron_isler() to akcan_yedek_okuyucu;

-- 016 sonrası private şeması (varsa)
do $$ begin
  if exists (select 1 from pg_namespace where nspname = 'private') then
    execute 'grant usage on schema private to akcan_yedek_okuyucu';
    execute 'grant select on all tables in schema private to akcan_yedek_okuyucu';
  end if;
end $$;

commit;
