-- 027 geri dönüş: bh_hesap görünümü 026'daki hâline döner (yalnız BizimHesap hesap listesi).
begin;
create or replace view public.bh_hesap with (security_invoker = true) as
select v.id as guid,
       v.data->'kayit'->>'dsNote' as ad,
       v.data->'kayit'->>'dsCashType' as tur,
       public.akcan_bh_sayi(v.data->'kayit'->'mtBalance') as bakiye,
       coalesce((v.data->'kayit'->>'flHidden')::boolean, false) as gizli,
       v.updated_at as guncelleme
from public.bh_veri v
where v.kaynak = 'cashs/getallcreditscashiers' and v.id ~ '^[0-9A-F]{32}$';
revoke all on public.bh_hesap from anon, public;
grant select on public.bh_hesap to authenticated;
commit;
