-- YEDEK ROLÜ (akcan_yedek_okuyucu) GÜNCEL YETKİ DOĞRULAMASI — SALT OKUNUR
-- Veritabanı sahibi (postgres) ile çalıştırılır; hiçbir şey değiştirmez. Her satır: kontrol | beklenen | gerçek | sonuç.
-- Beklenen durum 016–020 sonrasıdır. Supabase eklentilerinin PUBLIC'e verdiği net/cron yetkileri bilgi olarak raporlanır
-- (sahibi supabase_admin; ayrı güvenlik incelemesi konusu), bu kontrolün başarısızlık ölçütü değildir.
begin transaction read only;
with r as (select 'akcan_yedek_okuyucu'::text ad),
kontrol(ad, beklenen, gercek) as (
  values
  ('rol var', 'true', (select (count(*) = 1)::text from pg_roles where rolname = 'akcan_yedek_okuyucu')),
  ('süper kullanıcı değil', 'false', (select rolsuper::text from pg_roles where rolname = 'akcan_yedek_okuyucu')),
  ('RLS atlama (pg_dump için gerekli)', 'true', (select rolbypassrls::text from pg_roles where rolname = 'akcan_yedek_okuyucu')),
  ('rol oluşturamaz / veritabanı oluşturamaz', 'false', (select (rolcreaterole or rolcreatedb)::text from pg_roles where rolname = 'akcan_yedek_okuyucu')),
  ('başka role üye değil', '0', (select count(*)::text from pg_auth_members where member = (select oid from pg_roles where rolname = 'akcan_yedek_okuyucu'))),
  ('bağlantı sınırı', '2', (select rolconnlimit::text from pg_roles where rolname = 'akcan_yedek_okuyucu')),
  ('oturum varsayılan salt okunur', 'true', (select (coalesce(rolconfig, '{}') @> array['default_transaction_read_only=on'])::text from pg_roles where rolname = 'akcan_yedek_okuyucu')),
  ('public.docs okuma', 'true', has_table_privilege('akcan_yedek_okuyucu', 'public.docs', 'SELECT')::text),
  ('public.docs yazma (herhangi)', 'false', has_table_privilege('akcan_yedek_okuyucu', 'public.docs', 'INSERT,UPDATE,DELETE,TRUNCATE')::text),
  ('private şema kullanımı', 'true', coalesce(has_schema_privilege('akcan_yedek_okuyucu', 'private', 'USAGE'), false)::text),
  ('private.akcan_user_roles okuma', 'true', coalesce(has_table_privilege('akcan_yedek_okuyucu', to_regclass('private.akcan_user_roles'), 'SELECT'), false)::text),
  ('private.akcan_user_roles yazma (herhangi)', 'false', coalesce(has_table_privilege('akcan_yedek_okuyucu', to_regclass('private.akcan_user_roles'), 'INSERT,UPDATE,DELETE,TRUNCATE'), false)::text),
  ('public.akcan_gizli erişimi (herhangi)', 'false', has_any_column_privilege('akcan_yedek_okuyucu', 'public.akcan_gizli', 'SELECT,INSERT,UPDATE,REFERENCES')::text),
  ('auth.users doğrudan okuma', 'false', has_table_privilege('akcan_yedek_okuyucu', 'auth.users', 'SELECT')::text),
  ('akcan_yedek.auth_kullanicilar() çalıştırma', 'true', coalesce((select bool_or(has_function_privilege('akcan_yedek_okuyucu', p.oid, 'EXECUTE')) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'akcan_yedek' and p.proname = 'auth_kullanicilar'), false)::text),
  ('public/private şemalarında nesne oluşturma', 'false', (has_schema_privilege('akcan_yedek_okuyucu', 'public', 'CREATE') or coalesce(has_schema_privilege('akcan_yedek_okuyucu', 'private', 'CREATE'), false))::text),
  ('veritabanında şema oluşturma', 'false', has_database_privilege('akcan_yedek_okuyucu', current_database(), 'CREATE')::text),
  ('public/private tablolarında yazma yetkisi olan tablo sayısı', '0', (select count(*)::text from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname in ('public', 'private') and c.relkind in ('r', 'p') and has_table_privilege('akcan_yedek_okuyucu', c.oid, 'INSERT,UPDATE,DELETE,TRUNCATE'))),
  ('BİLGİ: net/cron PUBLIC yazma yetkileri (supabase_admin)', '-', (select count(*)::text from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname in ('net', 'cron') and c.relkind = 'r' and has_table_privilege('akcan_yedek_okuyucu', c.oid, 'INSERT,UPDATE,DELETE')))
)
select ad as kontrol, beklenen, gercek, case when beklenen = '-' then 'BİLGİ' when beklenen = gercek then 'OK' else 'HATA' end as sonuc
from kontrol;
rollback;
