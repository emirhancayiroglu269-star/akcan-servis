-- 026: Akcan Aktaran ham verisinden (bh_veri) okunur görünümler ve yönetici raporları.
-- Yalnız okuma: bh_veri'ye ve docs'a hiçbir şey yazılmaz. Görünümler çağıranın yetkisiyle çalışır
-- (security_invoker), bu yüzden bh_veri'nin "yalnız yönetici" kuralı aynen geçerlidir.
begin;

-- "6.500,00 TL", "196,666667", 250, "20" → numeric (boş/bozuksa null)
create or replace function public.akcan_bh_sayi(v jsonb)
returns numeric language sql immutable parallel safe set search_path = pg_catalog
as $$
  select case
    when v is null or jsonb_typeof(v) = 'null' then null
    when jsonb_typeof(v) = 'number' then (v #>> '{}')::numeric
    else nullif(replace(replace(regexp_replace(v #>> '{}', '[^0-9,.\-]', '', 'g'), '.', ''), ',', '.'), '')::numeric
  end
$$;

-- Belgeler (satış / alış / sipariş-servis) ve kalemleri
create or replace view public.bh_belge with (security_invoker = true) as
select v.id as guid,
       case v.data->'istek'->>'salesPurchase' when '1' then 'satis' when '2' then 'alis' when '3' then 'siparis'
            else coalesce(v.data->'istek'->>'salesPurchase', '?') end as tur,
       to_date(left(v.data->'kayit'->>1, 10), 'DD.MM.YYYY') as tarih,
       nullif(btrim(substr(v.data->'kayit'->>1, 12)), '') as saat,
       v.data->'kayit'->>2 as cari,
       nullif(v.data->'kayit'->>3, '') as cari_guid,
       nullif(v.data->'kayit'->>4, '') as belge_no,
       public.akcan_bh_sayi(v.data->'kayit'->5) as tutar,
       v.data->'kayit'->>6 as durum,
       d.data->'kayit'->'items' as kalemler,
       d.data->'kayit'->>'desc' as aciklama,
       (d.id is not null) as detayli,
       greatest(v.updated_at, d.updated_at) as guncelleme
from public.bh_veri v
left join public.bh_veri d on d.kaynak = 'retails/getdocumentdetails/:id' and d.id = v.id
where v.kaynak = 'retails/getalldocuments'
  and v.id ~ '^[0-9A-F]{32}$'
  and jsonb_typeof(v.data->'kayit') = 'array'
  and v.data->'kayit'->>1 ~ '^\d{2}\.\d{2}\.\d{4}';

create or replace view public.bh_kalem with (security_invoker = true) as
select b.guid, b.tur, b.tarih, b.cari, b.cari_guid, b.belge_no, b.durum, k.sira::int as sira,
       k.x->>'dsProduct' as urun,
       nullif(k.x->>'idProduct', '') as urun_id,
       nullif(k.x->>'dsVariant', '') as varyant,
       public.akcan_bh_sayi(k.x->'mtQuantity') as miktar,
       public.akcan_bh_sayi(k.x->'mtUnitPrice') as birim_fiyat,          -- KDV hariç
       public.akcan_bh_sayi(k.x->'mtTaxRate') as kdv,
       public.akcan_bh_sayi(k.x->'mtTotal') as tutar,                     -- KDV dahil
       round(coalesce(public.akcan_bh_sayi(k.x->'mtQuantity'), 0) * coalesce(public.akcan_bh_sayi(k.x->'mtUnitPrice'), 0), 2) as net,
       nullif(k.x->>'dsNote', '') as not_
from public.bh_belge b
cross join lateral jsonb_array_elements(case when jsonb_typeof(b.kalemler) = 'array' then b.kalemler else '[]'::jsonb end)
  with ordinality as k(x, sira);

-- Kasa / banka / POS / kredi kartı hesapları ve hareketleri
create or replace view public.bh_hesap with (security_invoker = true) as
select v.id as guid,
       v.data->'kayit'->>'dsNote' as ad,
       v.data->'kayit'->>'dsCashType' as tur,
       public.akcan_bh_sayi(v.data->'kayit'->'mtBalance') as bakiye,
       coalesce((v.data->'kayit'->>'flHidden')::boolean, false) as gizli,
       v.updated_at as guncelleme
from public.bh_veri v
where v.kaynak = 'cashs/getallcreditscashiers' and v.id ~ '^[0-9A-F]{32}$';

create or replace view public.bh_hesap_hareket with (security_invoker = true) as
select v.id,
       upper(substring(v.data->>'url' from '[?&]guid=([0-9A-Fa-f]{32})')) as hesap_guid,
       to_date(v.data->'kayit'->>'Tarih', 'DD.MM.YYYY') as tarih,
       v.data->'kayit'->>'İşlem' as islem,
       v.data->'kayit'->>'Kullanıcı' as kullanici,
       nullif(v.data->'kayit'->>'Hesap', '') as karsi,
       nullif(v.data->'kayit'->>'Açıklama', '') as aciklama,
       public.akcan_bh_sayi(v.data->'kayit'->'Borç') as borc,
       public.akcan_bh_sayi(v.data->'kayit'->'Alacak') as alacak,
       public.akcan_bh_sayi(v.data->'kayit'->'Bakiye') as bakiye,
       (v.data->>'sira')::int as sira,
       v.updated_at as guncelleme
from public.bh_veri v
where v.kaynak = 'sayfa/web/ngn/acc/ngnaccount'
  and v.data->'kayit'->>'Tarih' ~ '^\d{2}\.\d{2}\.\d{4}$';

-- Program ekranları için yönetici raporları (sunucuda süzülür: yalnız gereken satırlar indirilir)
create or replace function public.akcan_bh_belgeler(p_tur text, p_bas date, p_bit date)
returns table (guid text, tarih date, saat text, cari text, cari_guid text, belge_no text, tutar numeric, durum text,
               aciklama text, detayli boolean, kalemler jsonb)
language sql stable security invoker set search_path = public, pg_catalog
as $$
  select b.guid, b.tarih, b.saat, b.cari, b.cari_guid, b.belge_no, b.tutar, b.durum, b.aciklama, b.detayli,
         (select coalesce(jsonb_agg(jsonb_build_object('urun', k.urun, 'miktar', k.miktar, 'birim', k.birim_fiyat,
                  'kdv', k.kdv, 'tutar', k.tutar, 'not', k.not_) order by k.sira), '[]'::jsonb)
          from public.bh_kalem k where k.guid = b.guid)
  from public.bh_belge b
  where b.tur = p_tur and b.tarih >= coalesce(p_bas, '-infinity'::date) and b.tarih < coalesce(p_bit, 'infinity'::date)
  order by b.tarih desc, b.saat desc nulls last, b.guid
  limit 3000
$$;

create or replace function public.akcan_bh_hesaplar()
returns table (guid text, ad text, tur text, bakiye numeric, gizli boolean, hareket bigint, ilk date, son date)
language sql stable security invoker set search_path = public, pg_catalog
as $$
  select h.guid, h.ad, h.tur, h.bakiye, h.gizli, count(x.id), min(x.tarih), max(x.tarih)
  from public.bh_hesap h left join public.bh_hesap_hareket x on x.hesap_guid = h.guid
  group by h.guid, h.ad, h.tur, h.bakiye, h.gizli
  order by h.gizli, h.tur, h.ad
$$;

create or replace function public.akcan_bh_hesap_hareketleri(p_hesap text, p_bas date, p_bit date)
returns table (tarih date, islem text, kullanici text, karsi text, aciklama text, borc numeric, alacak numeric, bakiye numeric, sira int)
language sql stable security invoker set search_path = public, pg_catalog
as $$
  select x.tarih, x.islem, x.kullanici, x.karsi, x.aciklama, x.borc, x.alacak, x.bakiye, x.sira
  from public.bh_hesap_hareket x
  where x.hesap_guid = upper(p_hesap) and x.tarih >= coalesce(p_bas, '-infinity'::date) and x.tarih < coalesce(p_bit, 'infinity'::date)
  order by x.tarih desc, x.sira
  limit 3000
$$;

-- Satılan parçalar: dönem içindeki satış kalemleri, ortalama alış fiyatı (tüm alışlardan, miktar ağırlıklı) ve tahmini kâr.
-- İptal belgeler sayılmaz. Tutarlar KDV hariçtir.
create or replace function public.akcan_bh_urun_kar(p_bas date, p_bit date)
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

revoke all on public.bh_belge, public.bh_kalem, public.bh_hesap, public.bh_hesap_hareket from anon, public;
grant select on public.bh_belge, public.bh_kalem, public.bh_hesap, public.bh_hesap_hareket to authenticated;
revoke execute on function public.akcan_bh_belgeler(text, date, date), public.akcan_bh_hesaplar(),
  public.akcan_bh_hesap_hareketleri(text, date, date), public.akcan_bh_urun_kar(date, date) from anon, public;
grant execute on function public.akcan_bh_sayi(jsonb), public.akcan_bh_belgeler(text, date, date), public.akcan_bh_hesaplar(),
  public.akcan_bh_hesap_hareketleri(text, date, date), public.akcan_bh_urun_kar(date, date) to authenticated;

commit;
