-- 021 — İmzalı sistem çağrısı (B planı, 16.12.2026)
-- Amaç: pg_net kuyruğunda (net.http_request_queue) ham fn_secret anahtarı hiç bulunmasın.
-- public.bh_cagir artık x-akcan-secret yerine kısa ömürlü bir HMAC imzası gönderir:
--   x-akcan-imza: v1.<unix_saniye>.<hex HMAC-SHA256(fn_secret, 'v1|<fn>|<unix_saniye>|<sha256hex(gövde)>')>
-- Doğrulama: supabase/functions/_imza/imza.ts (geçerlilik 300 sn, fonksiyon ve gövdeye bağlı).
-- Gereken: pgcrypto (Supabase'te extensions şemasında). Fonksiyon dağıtımı bu migration'dan ÖNCE yapılır.
-- Geri dönüş: supabase/geri_donus/021_geri.sql (eski bh_cagir; fonksiyonlar da eski sürüme dönmelidir).

create extension if not exists pgcrypto with schema extensions;

create or replace function private.akcan_imza(fn text, govde text default '{}')
returns text
language plpgsql
volatile
security definer
set search_path = pg_catalog, extensions, public
as $$
declare
  sec text;
  ts  text;
begin
  if fn is null or fn !~ '^[a-z0-9-]{1,40}$' then
    raise exception 'Geçersiz fonksiyon adı' using errcode = '22023';
  end if;
  select deger into sec from public.akcan_gizli where ad = 'fn_secret';
  if sec is null or sec = '' then
    return null;
  end if;
  ts := floor(extract(epoch from clock_timestamp()))::bigint::text;
  return 'v1.' || ts || '.' || encode(
    extensions.hmac(
      convert_to('v1|' || fn || '|' || ts || '|' || encode(extensions.digest(convert_to(coalesce(govde, ''), 'UTF8'), 'sha256'), 'hex'), 'UTF8'),
      convert_to(sec, 'UTF8'),
      'sha256'),
    'hex');
end $$;

revoke all on function private.akcan_imza(text, text) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function private.akcan_imza(text, text) from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on function private.akcan_imza(text, text) from authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'revoke all on function private.akcan_imza(text, text) from service_role';
  end if;
end $$;

create or replace function public.bh_cagir(fn text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare url text; imza text;
begin
  select deger into url from public.akcan_gizli where ad = 'fn_url';
  if url is null then return; end if;
  imza := private.akcan_imza(fn, '{}');
  if imza is null then return; end if;
  perform net.http_post(url := url || '/' || fn, body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type','application/json','x-akcan-imza', imza),
    timeout_milliseconds := 120000);
end $function$;

revoke all on function public.bh_cagir(text) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function public.bh_cagir(text) from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on function public.bh_cagir(text) from authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.bh_cagir(text) to service_role';
  end if;
end $$;
