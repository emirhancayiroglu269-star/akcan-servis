#!/usr/bin/env bash
# 021 imzalı çağrı: ayrı, geçici bir veritabanında bh_cagir'in ham anahtar göndermediğini, imzanın
# beklenen biçimde ve doğru değerde olduğunu, yetkilerin kapalı olduğunu doğrular. Canlıya bağlanmaz.
set -euo pipefail
cd "$(dirname "$0")/../.."
DB=akcan_imza_test_$$
psql -X -q -d postgres -c "create database $DB" >/dev/null
trap 'psql -X -q -d postgres -c "drop database if exists $DB" >/dev/null' EXIT
P="psql -X -q -v ON_ERROR_STOP=1 -d $DB"
$P <<'SQL'
do $$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin; end if;
end $$;
create schema private; create schema extensions; create schema net;
create table public.akcan_gizli(ad text primary key, deger text);
insert into public.akcan_gizli values ('fn_url','https://ornek.test/functions/v1'),
  ('fn_secret','test-anahtari-0123456789abcdef0123456789abcdef0123456789abcdef0123');
create table net.istekler(url text, body jsonb, headers jsonb);
create function net.http_post(url text, body jsonb, headers jsonb, timeout_milliseconds int) returns bigint
  language sql as $$ insert into net.istekler values (url, body, headers); select 1::bigint $$;
SQL
$P -f supabase/migrations/021_imzali_cagri.sql
$P <<'SQL'
select public.bh_cagir('bh-pull');
do $$
declare h jsonb; i text; ts text; beklenen text;
begin
  select headers into h from net.istekler where url = 'https://ornek.test/functions/v1/bh-pull';
  if h is null then raise exception 'bh_cagir istek oluşturmadı'; end if;
  if h ? 'x-akcan-secret' then raise exception 'bh_cagir hâlâ ham anahtar gönderiyor'; end if;
  i := h->>'x-akcan-imza';
  if i !~ '^v1\.[0-9]{10}\.[0-9a-f]{64}$' then raise exception 'imza biçimi hatalı: %', left(i, 20); end if;
  ts := split_part(i, '.', 2);
  if abs(extract(epoch from now()) - ts::bigint) > 60 then raise exception 'imza zamanı hatalı'; end if;
  beklenen := encode(extensions.hmac(convert_to('v1|bh-pull|' || ts || '|' ||
      encode(extensions.digest(convert_to('{}','UTF8'),'sha256'),'hex'),'UTF8'),
      convert_to((select deger from public.akcan_gizli where ad='fn_secret'),'UTF8'),'sha256'),'hex');
  if split_part(i, '.', 3) <> beklenen then raise exception 'imza değeri hatalı'; end if;
  if position((select deger from public.akcan_gizli where ad='fn_secret') in h::text) > 0 then
    raise exception 'istek başlıklarında anahtar görünüyor'; end if;
  if has_function_privilege('authenticated','private.akcan_imza(text,text)','EXECUTE')
     or has_function_privilege('anon','private.akcan_imza(text,text)','EXECUTE')
     or has_function_privilege('service_role','private.akcan_imza(text,text)','EXECUTE') then
    raise exception 'akcan_imza istemci rollerine açık'; end if;
  if has_function_privilege('authenticated','public.bh_cagir(text)','EXECUTE')
     or has_function_privilege('anon','public.bh_cagir(text)','EXECUTE') then
    raise exception 'bh_cagir istemci rollerine açık'; end if;
  begin perform private.akcan_imza('Kotu Ad;'); raise exception 'geçersiz ad kabul edildi';
  exception when invalid_parameter_value then null; end;
  raise notice 'IMZALI CAGRI TAMAM';
end $$;
SQL
$P -f supabase/geri_donus/021_geri.sql
$P -c "select public.bh_cagir('yedek')" >/dev/null
$P -At -c "select case when headers ? 'x-akcan-secret' and not headers ? 'x-akcan-imza' then 'GERI DONUS TAMAM' else 'GERI DONUS HATALI' end from net.istekler where url like '%/yedek'" | grep -qx 'GERI DONUS TAMAM'
$P -f supabase/migrations/021_imzali_cagri.sql
echo "021 imzalı çağrı: ileri + geri + yeniden ileri TAMAM"
