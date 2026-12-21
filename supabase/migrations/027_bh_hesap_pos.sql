-- 027: BizimHesap hesap listesinde olmayan hesaplar (POS hesapları) da Kasa / Banka ekranında görünsün.
-- Ad ve bakiye, eklentinin hesap hareket ekranının başlığından okuduğu kayıttan (kaynak 'bh/hesap') gelir;
-- o da yoksa hareketi olan hesap "Hesap XXXXXX" adıyla listelenir. Yalnız görünüm değişir; veri değişmez.
begin;
create or replace view public.bh_hesap with (security_invoker = true) as
with l as (
  select v.id as guid, v.data->'kayit'->>'dsNote' as ad, v.data->'kayit'->>'dsCashType' as tur,
         public.akcan_bh_sayi(v.data->'kayit'->'mtBalance') as bakiye,
         coalesce((v.data->'kayit'->>'flHidden')::boolean, false) as gizli, v.updated_at as guncelleme
  from public.bh_veri v
  where v.kaynak = 'cashs/getallcreditscashiers' and v.id ~ '^[0-9A-F]{32}$'
), b as (
  select v.id as guid, nullif(v.data->'kayit'->>'ad', '') as ad, public.akcan_bh_sayi(v.data->'kayit'->'bakiye') as bakiye, v.updated_at as guncelleme
  from public.bh_veri v
  where v.kaynak = 'bh/hesap' and v.id ~ '^[0-9A-F]{32}$'
), m as (
  select distinct x.hesap_guid as guid from public.bh_hesap_hareket x where x.hesap_guid is not null
)
select l.guid, coalesce(l.ad, b.ad) as ad, l.tur, l.bakiye, l.gizli, l.guncelleme
from l left join b using (guid)
union all
select b.guid, coalesce(b.ad, 'Hesap ' || left(b.guid, 6)), case when b.ad ~* 'pos' then 'POS' else 'Diğer' end, b.bakiye, false, b.guncelleme
from b where not exists (select 1 from l where l.guid = b.guid)
union all
select m.guid, 'Hesap ' || left(m.guid, 6), 'Diğer', null::numeric, false, null::timestamptz
from m where not exists (select 1 from l where l.guid = m.guid) and not exists (select 1 from b where b.guid = m.guid);

revoke all on public.bh_hesap from anon, public;
grant select on public.bh_hesap to authenticated;
commit;
