-- 034: Satış kârında ağırlıklı ortalama maliyet.
-- Önce: programdaki satış / iş emri kaydedilince parça maliyeti o anki BizimHesap alış fiyatından (≈ son alış) sabitleniyordu;
-- BizimHesap satış raporu ise TÜM alışların ortalamasını kullandığı için satıştan SONRA yapılan alışlar da geçmiş kârı etkiliyordu.
-- Şimdi (yönetici kararı): birim maliyet = satış tarihinden önceki 12 ayın alışlarının miktar ağırlıklı ortalaması (KDV hariç);
-- bu pencerede alış yoksa BizimHesap alış fiyatı. İptal belgeler sayılmaz; satıştan sonraki alışlar hiç kullanılmaz.
--  * private.akcan_alis_iz: alış kalemleri önbelleği (BizimHesap alış faturaları + BizimHesap'a gitmemiş program alışları),
--    stok kartına ürün koduyla bağlanır. 30 dakikada bir ve göç sırasında yenilenir (akcan_alis_iz_yenile).
--  * private.akcan_ort_maliyet(stok, tarih): yukarıdaki kural; sonuç ve kaynağı ('ortalama' | 'alis_fiyati' | 'yok').
--  * Fiş maliyet anlık görüntüsü (016 akcan_docs_snapshot_cost) artık bu kuralı kullanır ve kaynağı da yazar.
--    Daha önce sabitlenmiş fişler DEĞİŞMEZ (yönetici kararı); anlık görüntü kuralı eskisi gibi değişmezdir.
--  * akcan_bh_urun_kar: her satış kalemi kendi tarihine göre maliyetlenir; yeni sütunlar: bilinen_net (maliyeti bilinen
--    satış), ortalama_miktar / alis_fiyati_miktar (hangi kaynakla maliyetlendiği).
-- Mevcut belge, stok ve maliyet kayıtlarına dokunulmaz.
begin;

create table if not exists private.akcan_alis_iz (
  kaynak   text not null,          -- 'bh' | 'program'
  belge    text not null,
  sira     int  not null,
  tarih    date not null,
  stok_id  text,                   -- programdaki stok kartı (kodla eşleşme)
  urun_id  text,                   -- BizimHesap ürün numarası
  urun     text,
  miktar   numeric not null,
  net      numeric not null,       -- KDV hariç satır tutarı
  primary key (kaynak, belge, sira)
);
create index if not exists akcan_alis_iz_stok on private.akcan_alis_iz (stok_id, tarih);
create index if not exists akcan_alis_iz_urun on private.akcan_alis_iz (urun_id, tarih);
revoke all on private.akcan_alis_iz from public, anon, authenticated;

create or replace function private.akcan_alis_iz_yenile()
returns int
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $$
declare n int;
begin
  perform pg_advisory_xact_lock(hashtextextended('akcan_alis_iz_yenile', 0));
  create temp table if not exists _akcan_kod on commit drop as
    select distinct on (upper(btrim(d.data->>'kod'))) upper(btrim(d.data->>'kod')) kod, d.id
      from public.docs d where d.col = 'stok' and coalesce(btrim(d.data->>'kod'), '') <> '' order by upper(btrim(d.data->>'kod')), d.id;
  delete from private.akcan_alis_iz;
  insert into private.akcan_alis_iz (kaynak, belge, sira, tarih, stok_id, urun_id, urun, miktar, net)
  select 'bh', k.guid, k.sira, k.tarih,
         coalesce(k1.id, k2.id), k.urun_id, k.urun, k.miktar, k.net
    from public.bh_kalem k
    left join _akcan_kod k1 on k1.kod = upper(btrim(k.urun))
                           or k1.kod = upper(split_part(btrim(k.urun), ' ', 1))
    left join _akcan_kod k2 on k1.id is null
                           and k2.kod = upper(split_part(btrim(k.urun), ' ', 1) || ' ' || split_part(btrim(k.urun), ' ', 2))
   where k.tur = 'alis' and coalesce(k.durum, '') <> 'İptal' and k.tarih is not null
     and coalesce(k.miktar, 0) > 0 and coalesce(k.net, 0) > 0
  on conflict do nothing;
  -- BizimHesap'a gönderilmemiş program alışları (gönderilenler zaten BizimHesap alışında var: çift sayılmaz)
  insert into private.akcan_alis_iz (kaynak, belge, sira, tarih, stok_id, urun_id, urun, miktar, net)
  select 'program', d.id, x.o::int,
         (to_timestamp(coalesce(public.akcan_bh_sayi(d.data->'tarih'), 0) / 1000) at time zone 'Europe/Istanbul')::date,
         x.k->>'stokId', null, x.k->>'ad', public.akcan_bh_sayi(x.k->'adet'),
         round(public.akcan_bh_sayi(x.k->'adet') * public.akcan_bh_sayi(x.k->'fiyat'), 2)
    from public.docs d
    cross join lateral jsonb_array_elements(case when jsonb_typeof(d.data->'kalemler') = 'array' then d.data->'kalemler' else '[]'::jsonb end) with ordinality x(k, o)
   where d.col = 'alislar' and coalesce(d.data->>'bhGuid', '') = '' and coalesce(d.data->>'iptal', 'false') <> 'true'
     and coalesce(x.k->>'stokId', '') <> '' and coalesce(public.akcan_bh_sayi(x.k->'adet'), 0) > 0 and coalesce(public.akcan_bh_sayi(x.k->'fiyat'), 0) > 0
  on conflict do nothing;
  select count(*) into n from private.akcan_alis_iz;
  drop table if exists _akcan_kod;
  return n;
end;
$$;
revoke all on function private.akcan_alis_iz_yenile() from public, anon, authenticated;

-- Birim maliyet: satış tarihinden önceki 12 ay (satış günü dahil) alışlarının ağırlıklı ortalaması; yoksa BizimHesap alış fiyatı.
create or replace function private.akcan_ort_maliyet(p_stok text, p_tarih date, out maliyet numeric, out kaynak text)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, private
as $$
begin
  select round(sum(a.net) / nullif(sum(a.miktar), 0), 4) into maliyet
    from private.akcan_alis_iz a
   where a.stok_id = p_stok and a.tarih <= p_tarih and a.tarih > (p_tarih - interval '12 months')::date;
  if maliyet is not null then kaynak := 'ortalama'; return; end if;
  -- Alış fiyatı 0 ya da hizmet kartı: maliyet bilinmiyor sayılır (kârı şişirmesin)
  select nullif(public.akcan_bh_sayi(d.data->'alis'), 0) into maliyet from public.docs d
   where d.col = 'maliyet' and d.id = p_stok
     and not exists (select 1 from public.docs s where s.col = 'stok' and s.id = p_stok and s.data->>'tur' = 'hizmet');
  kaynak := case when maliyet is null then 'yok' else 'alis_fiyati' end;
end;
$$;
revoke all on function private.akcan_ort_maliyet(text, date) from public, anon, authenticated;

-- Fiş maliyet anlık görüntüsü (016'nın yerine): kural ağırlıklı ortalama; var olan değerler asla değişmez.
create or replace function private.akcan_docs_snapshot_cost()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $$
declare
  v_fis_id text;
  v_existing jsonb := '{}'::jsonb;
  v_kaynak_eski jsonb := '{}'::jsonb;
  v_snapshot jsonb;
  v_kaynak jsonb;
  v_item jsonb;
  v_stock_id text;
  v_tarih date;
  v_m record;
begin
  if new.col not in ('isemirleri','satislar')
     or jsonb_typeof(new.data->'kalemler') is distinct from 'array' then
    return new;
  end if;

  v_fis_id := 'fis:' || new.col || ':' || new.id;
  select coalesce(d.data->'alis','{}'::jsonb), coalesce(d.data->'kaynak','{}'::jsonb)
    into v_existing, v_kaynak_eski
    from public.docs d
   where d.col='maliyet' and d.id=v_fis_id;
  v_existing := coalesce(v_existing, '{}'::jsonb); v_kaynak_eski := coalesce(v_kaynak_eski, '{}'::jsonb);
  v_snapshot := v_existing; v_kaynak := v_kaynak_eski;

  -- Satışın tarihi: satışta tarih, iş emrinde giriş; yoksa bugün (İstanbul)
  v_tarih := (to_timestamp(coalesce(public.akcan_bh_sayi(new.data->'tarih'), public.akcan_bh_sayi(new.data->'giris'),
              extract(epoch from now()) * 1000) / 1000) at time zone 'Europe/Istanbul')::date;

  for v_item in select value from jsonb_array_elements(new.data->'kalemler') loop
    v_stock_id := nullif(btrim(v_item->>'stokId'),'');
    if v_stock_id is null or v_snapshot ? v_stock_id then continue; end if;
    select * into v_m from private.akcan_ort_maliyet(v_stock_id, v_tarih);
    v_snapshot := jsonb_set(v_snapshot, array[v_stock_id], coalesce(to_jsonb(v_m.maliyet), 'null'::jsonb), true);
    v_kaynak := jsonb_set(v_kaynak, array[v_stock_id], to_jsonb(v_m.kaynak), true);
  end loop;

  if v_snapshot is distinct from v_existing then
    insert into public.docs(col,id,data)
    values ('maliyet', v_fis_id, jsonb_build_object('alis', v_snapshot, 'kaynak', v_kaynak, 'yontem', 'ort12'))
    on conflict (col,id) do update
      set data = coalesce(public.docs.data, '{}'::jsonb)
            || jsonb_build_object(
                 'alis', coalesce(excluded.data->'alis','{}'::jsonb) || coalesce(public.docs.data->'alis','{}'::jsonb),
                 'kaynak', coalesce(excluded.data->'kaynak','{}'::jsonb) || coalesce(public.docs.data->'kaynak','{}'::jsonb)),
          updated_at=now();
  end if;
  return new;
end;
$$;
revoke all on function private.akcan_docs_snapshot_cost() from public,anon,authenticated,service_role;

-- BizimHesap satış raporu: her satış kalemi kendi tarihine göre maliyetlenir
drop function if exists public.akcan_bh_urun_kar(date, date);
create function public.akcan_bh_urun_kar(p_bas date, p_bit date)
returns table (urun text, urun_id text, satis_belge bigint, miktar numeric, satis_net numeric, ort_satis numeric,
               ort_alis numeric, alis_miktar numeric, tahmini_kar numeric, bilinen_net numeric,
               ortalama_miktar numeric, alis_fiyati_miktar numeric)
language plpgsql stable security definer set search_path = pg_catalog, public, private
as $$
begin
  if public.akcan_rol() is distinct from 'yonetici' then return; end if; -- bh_veri ve maliyet yalnız yöneticinin
  return query
  with kod as (
    select distinct on (upper(btrim(d.data->>'kod'))) upper(btrim(d.data->>'kod')) kod, d.id, d.data->>'tur' as tur
      from public.docs d where d.col = 'stok' and coalesce(btrim(d.data->>'kod'), '') <> '' order by upper(btrim(d.data->>'kod')), d.id
  ), s as (
    select k.guid, k.sira, k.tarih, k.urun, k.urun_id, k.miktar, k.net,
           coalesce(k.urun_id, 'ad:' || upper(btrim(k.urun))) as anahtar,
           coalesce(k1.id, k2.id) as stok_id, coalesce(k1.tur, k2.tur) as stok_tur
      from public.bh_kalem k
      left join kod k1 on k1.kod = upper(btrim(k.urun)) or k1.kod = upper(split_part(btrim(k.urun), ' ', 1))
      left join kod k2 on k1.id is null and k2.kod = upper(split_part(btrim(k.urun), ' ', 1) || ' ' || split_part(btrim(k.urun), ' ', 2))
     where k.tur = 'satis' and coalesce(k.durum, '') <> 'İptal'
       and k.tarih >= coalesce(p_bas, '-infinity'::date) and k.tarih < coalesce(p_bit, 'infinity'::date)
  ), o as ( -- 12 aylık ağırlıklı ortalama: aynı BizimHesap ürünü ya da aynı stok kartı
    select s.guid, s.sira, sum(a.net) / nullif(sum(a.miktar), 0) as ort
      from s join private.akcan_alis_iz a
        on (a.urun_id = s.urun_id or (a.stok_id is not null and a.stok_id = s.stok_id))
       and a.tarih <= s.tarih and a.tarih > (s.tarih - interval '12 months')::date
     group by s.guid, s.sira
  ), m as (
    select s.*, o.ort, af.alis_fiyati, coalesce(o.ort, af.alis_fiyati) as maliyet
      from s left join o on o.guid = s.guid and o.sira = s.sira
      left join public.docs md on md.col = 'maliyet' and md.id = s.stok_id
      cross join lateral (select case when coalesce(s.stok_tur, '') <> 'hizmet' then nullif(public.akcan_bh_sayi(md.data->'alis'), 0) end as alis_fiyati) af
  )
  select max(m.urun), max(m.urun_id), count(distinct m.guid), sum(m.miktar), round(sum(m.net), 2),
         round(sum(m.net) / nullif(sum(m.miktar), 0), 2),
         round(sum(m.maliyet * m.miktar) filter (where m.maliyet is not null) / nullif(sum(m.miktar) filter (where m.maliyet is not null), 0), 2),
         sum(m.miktar) filter (where m.maliyet is not null),
         case when count(m.maliyet) = 0 then null else round(sum(m.net - m.maliyet * m.miktar) filter (where m.maliyet is not null), 2) end,
         round(sum(m.net) filter (where m.maliyet is not null), 2),
         sum(m.miktar) filter (where m.ort is not null),
         sum(m.miktar) filter (where m.ort is null and m.alis_fiyati is not null)
    from m group by m.anahtar
   order by 5 desc nulls last
   limit 1000;
end;
$$;
revoke all on function public.akcan_bh_urun_kar(date, date) from public, anon;
grant execute on function public.akcan_bh_urun_kar(date, date) to authenticated;

select private.akcan_alis_iz_yenile();
do $$ begin
  if to_regnamespace('cron') is null then return; end if; -- yerel test ortamında pg_cron yok
  if exists (select 1 from cron.job where jobname = 'akcan-alis-maliyet') then perform cron.unschedule('akcan-alis-maliyet'); end if;
  perform cron.schedule('akcan-alis-maliyet', '17,47 * * * *', 'select private.akcan_alis_iz_yenile()');
end $$;

commit;
