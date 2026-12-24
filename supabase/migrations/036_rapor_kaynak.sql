-- 036: Raporlarda veri kaynağı ayrımı — BizimHesap satış özeti.
-- Sorun: Raporlar'daki satış ve brüt kâr yalnız AKCAN programındaki belgelerden (canlıda Kasım'dan beri birkaç belge),
-- giderler ise BizimHesap'tan aktarılan tüm şirket giderlerinden (Mart'tan beri) geliyordu; net kâr iki farklı kapsamı
-- karıştırıyordu. Şimdi rapor kaynağı seçilebilir ve BizimHesap satışları için sunucu özeti var.
--  * private.akcan_bh_satis_satir(bas, bit): BizimHesap satış kalemleri, her biri kendi tarihine göre maliyetlenmiş
--    (034 kuralı: önceki 12 ayın ağırlıklı ortalaması, yoksa alış fiyatı; hizmet / 0 fiyat bilinmiyor).
--  * akcan_bh_urun_kar (034) bu ortak satırları kullanır; çıktısı aynıdır.
--  * akcan_rapor_bh(bas, bit): dönemin BizimHesap satış özeti (iptaller hariç): belge sayısı, KDV dahil toplam (tüm belgeler),
--    KDV hariç tutar / KDV / tahmini kâr (kalemleri okunmuş belgeler), maliyeti bilinen satış, kalemleri okunmamış belgeler,
--    programdan gönderilmiş belgelerin BizimHesap kimlikleri (birleşik raporda çift sayılmasın diye) ve günlük toplamlar.
--    Yalnız yönetici. Veri değiştirmez.
-- KDV düzeltmesi: bh_kalem.net "miktar × birim fiyat" idi. BizimHesap'ta satışların çoğu KDV dahil fiyatla, alışlar KDV hariç
-- ve satır indirimiyle girildiği için satış "KDV hariç" tutarı aslında KDV dahil, indirimli alışlar ise indirimsizdi (kâr şişiyordu).
-- Artık net = KDV dahil satır toplamı ÷ (1 + KDV oranı). Alış maliyeti önbelleği yeniden kurulur; programdaki fişlere sabitlenmiş
-- maliyetler DEĞİŞMEZ.
begin;

create or replace view public.bh_kalem with (security_invoker = true) as
select b.guid, b.tur, b.tarih, b.cari, b.cari_guid, b.belge_no, b.durum, k.sira::int as sira,
       k.x->>'dsProduct' as urun,
       nullif(k.x->>'idProduct', '') as urun_id,
       nullif(k.x->>'dsVariant', '') as varyant,
       public.akcan_bh_sayi(k.x->'mtQuantity') as miktar,
       public.akcan_bh_sayi(k.x->'mtUnitPrice') as birim_fiyat,          -- BizimHesap'ta girildiği gibi (satışlarda çoğunlukla KDV dahil, alışlarda KDV hariç, indirim öncesi)
       public.akcan_bh_sayi(k.x->'mtTaxRate') as kdv,
       public.akcan_bh_sayi(k.x->'mtTotal') as tutar,                     -- KDV dahil
       -- KDV hariç satır tutarı, KDV dahil satır toplamından (indirimli ve KDV dahil fiyatlı satırlarda da doğru);
       -- satır toplamı yoksa eskisi gibi miktar × birim fiyat.
       coalesce(round(public.akcan_bh_sayi(k.x->'mtTotal') / (1 + coalesce(public.akcan_bh_sayi(k.x->'mtTaxRate'), 0) / 100), 2),
                round(coalesce(public.akcan_bh_sayi(k.x->'mtQuantity'), 0) * coalesce(public.akcan_bh_sayi(k.x->'mtUnitPrice'), 0), 2)) as net,
       nullif(k.x->>'dsNote', '') as not_
from public.bh_belge b
cross join lateral jsonb_array_elements(case when jsonb_typeof(b.kalemler) = 'array' then b.kalemler else '[]'::jsonb end)
  with ordinality as k(x, sira);


-- Hız: ürün adı → stok kodu eşleştirmesi ve alış eşleştirmesi "ya da" koşulu yerine eşitlik birleşimleriyle yapılır
-- (canlıda bir ayın satırları ~7 sn'den saniyenin altına iner). Sonuç 034'teki "ya da" eşleştirmesiyle birebir aynıdır:
-- ad ya da ilk kelime bir koda uyarsa o kart(lar), uymazsa ilk iki kelime; alış, ürün numarası ya da stok kartı tutarsa sayılır.
create or replace function private.akcan_bh_satis_satir(p_bas date, p_bit date)
returns table (guid text, sira int, tarih date, urun text, urun_id text, anahtar text, miktar numeric, net numeric, tutar numeric,
               ort numeric, alis_fiyati numeric, maliyet numeric)
language sql stable security definer set search_path = pg_catalog, public, private
as $$
  with kod as materialized (
    select distinct on (upper(btrim(d.data->>'kod'))) upper(btrim(d.data->>'kod')) kod, d.id, d.data->>'tur' as tur
      from public.docs d where d.col = 'stok' and coalesce(btrim(d.data->>'kod'), '') <> '' order by upper(btrim(d.data->>'kod')), d.id
  ), s0 as materialized (
    select k.guid, k.sira, k.tarih, k.urun, k.urun_id, k.miktar, k.net, k.tutar,
           coalesce(k.urun_id, 'ad:' || upper(btrim(k.urun))) as anahtar,
           upper(btrim(k.urun)) as a_tam, upper(split_part(btrim(k.urun), ' ', 1)) as a_bir,
           upper(split_part(btrim(k.urun), ' ', 1) || ' ' || split_part(btrim(k.urun), ' ', 2)) as a_iki
      from public.bh_kalem k
     where k.tur = 'satis' and coalesce(k.durum, '') <> 'İptal'
       and k.tarih >= coalesce(p_bas, '-infinity'::date) and k.tarih < coalesce(p_bit, 'infinity'::date)
  ), e1 as (   -- ad ya da ilk kelime (aynı kart iki yoldan bir kez)
    select distinct x.guid, x.sira, kd.id, kd.tur
      from (select s0.guid, s0.sira, s0.a_tam as a from s0 union all select s0.guid, s0.sira, s0.a_bir from s0) x
      join kod kd on kd.kod = x.a
  ), s1 as (
    select s0.*, e1.id as k1_id, e1.tur as k1_tur from s0 left join e1 on e1.guid = s0.guid and e1.sira = s0.sira
  ), s as materialized (
    select s1.guid, s1.sira, s1.tarih, s1.urun, s1.urun_id, s1.miktar, s1.net, s1.tutar, s1.anahtar,
           coalesce(s1.k1_id, k2.id) as stok_id, coalesce(s1.k1_tur, k2.tur) as stok_tur
      from s1 left join kod k2 on s1.k1_id is null and k2.kod = s1.a_iki
  ), o as (    -- ürün numarası ya da stok kartı tutan alışlar; aynı alış satırı bir kez
    select x.guid, x.sira, sum(x.net) / nullif(sum(x.miktar), 0) as ort
      from (select s.guid, s.sira, s.stok_id, a.kaynak, a.belge, a.sira as a_sira, a.net, a.miktar
              from s join private.akcan_alis_iz a on a.urun_id = s.urun_id
               and a.tarih <= s.tarih and a.tarih > (s.tarih - interval '12 months')::date
            union
            select s.guid, s.sira, s.stok_id, a.kaynak, a.belge, a.sira, a.net, a.miktar
              from s join private.akcan_alis_iz a on a.stok_id = s.stok_id
               and a.tarih <= s.tarih and a.tarih > (s.tarih - interval '12 months')::date) x
     group by x.guid, x.sira
  )
  select s.guid, s.sira, s.tarih, s.urun, s.urun_id, s.anahtar, s.miktar, s.net, s.tutar, o.ort, af.alis_fiyati, coalesce(o.ort, af.alis_fiyati)
    from s left join o on o.guid = s.guid and o.sira = s.sira
    left join public.docs md on md.col = 'maliyet' and md.id = s.stok_id
    cross join lateral (select case when coalesce(s.stok_tur, '') <> 'hizmet' then nullif(public.akcan_bh_sayi(md.data->'alis'), 0) end as alis_fiyati) af
$$;
revoke all on function private.akcan_bh_satis_satir(date, date) from public, anon, authenticated;

create or replace function public.akcan_bh_urun_kar(p_bas date, p_bit date)
returns table (urun text, urun_id text, satis_belge bigint, miktar numeric, satis_net numeric, ort_satis numeric,
               ort_alis numeric, alis_miktar numeric, tahmini_kar numeric, bilinen_net numeric,
               ortalama_miktar numeric, alis_fiyati_miktar numeric)
language plpgsql stable security definer set search_path = pg_catalog, public, private
as $$
begin
  if public.akcan_rol() is distinct from 'yonetici' then return; end if;
  return query
  select max(m.urun), max(m.urun_id), count(distinct m.guid), sum(m.miktar), round(sum(m.net), 2),
         round(sum(m.net) / nullif(sum(m.miktar), 0), 2),
         round(sum(m.maliyet * m.miktar) filter (where m.maliyet is not null) / nullif(sum(m.miktar) filter (where m.maliyet is not null), 0), 2),
         sum(m.miktar) filter (where m.maliyet is not null),
         case when count(m.maliyet) = 0 then null else round(sum(m.net - m.maliyet * m.miktar) filter (where m.maliyet is not null), 2) end,
         round(sum(m.net) filter (where m.maliyet is not null), 2),
         sum(m.miktar) filter (where m.ort is not null),
         sum(m.miktar) filter (where m.ort is null and m.alis_fiyati is not null)
    from private.akcan_bh_satis_satir(p_bas, p_bit) m group by m.anahtar
   order by 5 desc nulls last
   limit 1000;
end;
$$;
revoke all on function public.akcan_bh_urun_kar(date, date) from public, anon;
grant execute on function public.akcan_bh_urun_kar(date, date) to authenticated;

create or replace function public.akcan_rapor_bh(p_bas date, p_bit date)
returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, private
as $$
declare r jsonb;
begin
  if public.akcan_rol() is distinct from 'yonetici' then
    raise exception 'AKCAN_YETKI: BizimHesap raporunu yalnız yönetici görebilir.' using errcode = '42501';
  end if;
  with b as (
    select x.guid, x.tarih, x.tutar, x.detayli from public.bh_belge x
     where x.tur = 'satis' and coalesce(x.durum, '') <> 'İptal'
       and x.tarih >= coalesce(p_bas, '-infinity'::date) and x.tarih < coalesce(p_bit, 'infinity'::date)
  ), l as (select * from private.akcan_bh_satis_satir(p_bas, p_bit)),
  lb as (select l.guid, sum(l.net) net, sum(l.tutar) tutar from l group by l.guid)
  select jsonb_build_object(
    'belge', (select count(*) from b),
    'toplam', (select round(coalesce(sum(b.tutar), 0), 2) from b),
    'net', (select round(coalesce(sum(lb.net), 0), 2) from lb),
    'kdv', (select round(coalesce(sum(lb.tutar - lb.net), 0), 2) from lb),
    'kalemli_toplam', (select round(coalesce(sum(lb.tutar), 0), 2) from lb),
    'kar', (select round(coalesce(sum(l.net - l.maliyet * l.miktar) filter (where l.maliyet is not null), 0), 2) from l),
    'bilinen_net', (select round(coalesce(sum(l.net) filter (where l.maliyet is not null), 0), 2) from l),
    'maliyetsiz_net', (select round(coalesce(sum(l.net) filter (where l.maliyet is null), 0), 2) from l),
    'detaysiz_belge', (select count(*) from b where not exists (select 1 from lb where lb.guid = b.guid)),
    'detaysiz_toplam', (select round(coalesce(sum(b.tutar), 0), 2) from b where not exists (select 1 from lb where lb.guid = b.guid)),
    'iptal_belge', (select count(*) from public.bh_belge x where x.tur = 'satis' and x.durum = 'İptal'
                     and x.tarih >= coalesce(p_bas, '-infinity'::date) and x.tarih < coalesce(p_bit, 'infinity'::date)),
    'programdan', coalesce((select jsonb_agg(distinct upper(d.data->>'bhGuid')) from public.docs d join b on b.guid = upper(d.data->>'bhGuid')
                             where d.col in ('satislar', 'isemirleri') and coalesce(d.data->>'bhGuid', '') <> ''), '[]'::jsonb),
    'gunluk', coalesce((select jsonb_agg(jsonb_build_object('gun', g.tarih, 'toplam', g.t) order by g.tarih)
                          from (select b.tarih, round(sum(b.tutar), 2) t from b group by b.tarih) g), '[]'::jsonb),
    'son_okuma', (select max(v.updated_at) from public.bh_veri v where v.kaynak = 'retails/getalldocuments'))
  into r;
  return r;
end;
$$;
revoke all on function public.akcan_rapor_bh(date, date) from public, anon;
grant execute on function public.akcan_rapor_bh(date, date) to authenticated;


-- Alış maliyet önbelleği yeni KDV hariç tutarlarla
select private.akcan_alis_iz_yenile();

commit;
