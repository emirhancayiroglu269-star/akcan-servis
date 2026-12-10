CREATE OR REPLACE FUNCTION private.akcan_stok_tuketim(
  gun_sayisi integer DEFAULT 30
)
RETURNS TABLE(
  stok_id text,
  depo text,
  tuketim numeric
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'private', 'public'
AS $function$
begin
  if private.akcan_rol() IS DISTINCT FROM 'yonetici' then
    raise exception 'Yetkisiz.' using errcode='42501';
  end if;

  if gun_sayisi < 1 or gun_sayisi > 400 then
    raise exception 'Gün sayısı 1 ile 400 arasında olmalı.';
  end if;

  return query
    select c.stok_id, c.depo, sum(c.cikis)
    from public.stok_cikis c
    where c.gun > (now() at time zone 'Europe/Istanbul')::date - gun_sayisi
    group by c.stok_id,c.depo;
end;
$function$;

REVOKE ALL ON FUNCTION private.akcan_stok_tuketim(integer)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION private.akcan_stok_tuketim(integer)
TO authenticated, service_role;
