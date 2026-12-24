-- 034 geri dönüş: zamanlanmış yenileme ve önbellek kaldırılır; fiş anlık görüntüsü ve BizimHesap ürün kârı 016/026 hâline döner.
-- 034 sonrası sabitlenen fiş maliyetleri (ortalama ile) olduğu gibi kalır; yalnız yeni kayıtlar yeniden alış fiyatıyla sabitlenir.
begin;
do $$ begin
  if to_regnamespace('cron') is null then return; end if;
  if exists (select 1 from cron.job where jobname = 'akcan-alis-maliyet') then perform cron.unschedule('akcan-alis-maliyet'); end if;
end $$;
create or replace function private.akcan_docs_snapshot_cost()
returns trigger language plpgsql security definer set search_path = pg_catalog, public, private
as $$
declare v_fis_id text; v_existing jsonb := '{}'::jsonb; v_snapshot jsonb := '{}'::jsonb; v_item jsonb; v_stock_id text; v_cost jsonb;
begin
  if new.col not in ('isemirleri','satislar') or jsonb_typeof(new.data->'kalemler') is distinct from 'array' then return new; end if;
  v_fis_id := 'fis:' || new.col || ':' || new.id;
  select coalesce(d.data->'alis','{}'::jsonb) into v_existing from public.docs d where d.col='maliyet' and d.id=v_fis_id;
  v_snapshot := coalesce(v_existing,'{}'::jsonb);
  for v_item in select value from jsonb_array_elements(new.data->'kalemler') loop
    v_stock_id := nullif(btrim(v_item->>'stokId'),'');
    if v_stock_id is null or v_snapshot ? v_stock_id then continue; end if;
    select d.data->'alis' into v_cost from public.docs d where d.col='maliyet' and d.id=v_stock_id;
    if v_cost is not null and v_cost <> 'null'::jsonb then v_snapshot := jsonb_set(v_snapshot,array[v_stock_id],v_cost,true);
    else v_snapshot := jsonb_set(v_snapshot,array[v_stock_id],'null'::jsonb,true); end if;
  end loop;
  if v_snapshot is distinct from coalesce(v_existing,'{}'::jsonb) then
    insert into public.docs(col,id,data) values ('maliyet',v_fis_id,jsonb_build_object('alis',v_snapshot))
    on conflict (col,id) do update set data = coalesce(public.docs.data,'{}'::jsonb) || jsonb_build_object('alis',
      coalesce(excluded.data->'alis','{}'::jsonb) || coalesce(public.docs.data->'alis','{}'::jsonb)), updated_at=now();
  end if;
  return new;
end; $$;
revoke all on function private.akcan_docs_snapshot_cost() from public,anon,authenticated,service_role;
drop function if exists public.akcan_bh_urun_kar(date, date);
create function public.akcan_bh_urun_kar(p_bas date, p_bit date)
returns table (urun text, urun_id text, satis_belge bigint, miktar numeric, satis_net numeric, ort_satis numeric,
               ort_alis numeric, alis_miktar numeric, tahmini_kar numeric)
language sql stable security invoker set search_path = public, pg_catalog
as $$
  with s as (
    select coalesce(k.urun_id, 'ad:' || upper(btrim(k.urun))) as anahtar, max(k.urun) as urun, max(k.urun_id) as urun_id,
           count(distinct k.guid) as satis_belge, sum(k.miktar) as miktar, sum(k.net) as satis_net
    from public.bh_kalem k
    where k.tur = 'satis' and coalesce(k.durum, '') <> 'İptal'
      and k.tarih >= coalesce(p_bas, '-infinity'::date) and k.tarih < coalesce(p_bit, 'infinity'::date)
    group by 1
  ), a as (
    select coalesce(k.urun_id, 'ad:' || upper(btrim(k.urun))) as anahtar,
           sum(k.net) / nullif(sum(k.miktar), 0) as ort_alis, sum(k.miktar) as alis_miktar
    from public.bh_kalem k
    where k.tur = 'alis' and coalesce(k.durum, '') <> 'İptal' and coalesce(k.miktar, 0) > 0
    group by 1
  )
  select s.urun, s.urun_id, s.satis_belge, s.miktar, round(s.satis_net, 2),
         round(s.satis_net / nullif(s.miktar, 0), 2), round(a.ort_alis, 2), a.alis_miktar,
         case when a.ort_alis is null then null else round(s.satis_net - a.ort_alis * s.miktar, 2) end
  from s left join a using (anahtar)
  order by s.satis_net desc nulls last
  limit 1000
$$;
revoke all on function public.akcan_bh_urun_kar(date, date) from public, anon;
grant execute on function public.akcan_bh_urun_kar(date, date) to authenticated;
drop function if exists private.akcan_ort_maliyet(text, date);
drop function if exists private.akcan_alis_iz_yenile();
drop table if exists private.akcan_alis_iz;
commit;
