-- Supabase'e özgü parçaların düz PostgreSQL'de taklidi.
-- Geri yükleme provası ve canlı-öncesi zincir testi için kullanılır; canlıya UYGULANMAZ.
-- Tekrar çalıştırılabilir.
do $$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if;
  -- yedekteki GRANT satırları bu role atıf yapar; geri yüklemede giriş yetkisiz olarak bulunmalı
  if not exists (select 1 from pg_roles where rolname='akcan_yedek_okuyucu') then create role akcan_yedek_okuyucu nologin; end if;
  -- Supabase'in kendi rolleri: canlı yedekteki varsayılan yetki (ALTER DEFAULT PRIVILEGES) ve GRANT satırları bunlara atıf yapar
  declare r text; begin
    foreach r in array array['supabase_admin','supabase_auth_admin','supabase_storage_admin','supabase_realtime_admin',
                             'supabase_replication_admin','supabase_read_only_user','supabase_functions_admin',
                             'authenticator','dashboard_user','pgbouncer','supabase_etl_admin'] loop
      if not exists (select 1 from pg_roles where rolname = r) then execute format('create role %I nologin', r); end if;
    end loop;
  end;
end $$;
grant usage on schema public to anon, authenticated, service_role;
-- Supabase'in public şemasındaki varsayılan yetkileri (canlıda pg_default_acl, 15.12.2026 okundu):
-- yeni tablolar, fonksiyonlar ve diziler anon/authenticated/service_role'e açık doğar.
-- Testlerin canlıdan iyimser olmaması için aynısı uygulanır; migration'lar gereken yerde açıkça geri almalıdır.
alter default privileges for role postgres in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges for role postgres in schema public grant execute on functions to anon, authenticated, service_role;
alter default privileges for role postgres in schema public grant usage, select, update on sequences to anon, authenticated, service_role;

create schema if not exists auth;
create table if not exists auth.users (
  id uuid primary key, email text, email_confirmed_at timestamptz,
  deleted_at timestamptz, is_sso_user boolean default false
);
create or replace function auth.uid() returns uuid language sql stable
  as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create or replace function auth.jwt() returns jsonb language sql stable
  as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb) $$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on all functions in schema auth to anon, authenticated, service_role;

create schema if not exists net;
create table if not exists net.cagrilar (url text, body jsonb, t timestamptz default now());
create or replace function net.http_post(url text, body jsonb default '{}', params jsonb default '{}',
  headers jsonb default '{}', timeout_milliseconds int default 5000)
  returns bigint language sql as $$ insert into net.cagrilar(url, body) values (url, body) returning 1::bigint $$;

create schema if not exists vault;
create or replace view vault.decrypted_secrets as
  select null::text as name, null::text as decrypted_secret where false;
