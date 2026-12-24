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
begin;

create or replace function private.akcan_bh_satis_satir(p_bas date, p_bit date)
returns table (guid text, sira int, tarih date, urun text, urun_id text, anahtar text, miktar numeric, net numeric, tutar numeric,
               ort numeric, alis_fiyati numeric, maliyet numeric)
language sql stable security definer set search_path = pg_catalog, public, private
as $$
  with kod as (
    select distinct on (upper(btrim(d.data->>'kod'))) upper(btrim(d.data->>'kod')) kod, d.id, d.data->>'tur' as tur
      from public.docs d where d.col = 'stok' and coalesce(btrim(d.data->>'kod'), '') <> '' order by upper(btrim(d.data->>'kod')), d.id
  ), s as (
    select k.guid, k.sira, k.tarih, k.urun, k.urun_id, k.miktar, k.net, k.tutar,
           coalesce(k.urun_id, 'ad:' || upper(btrim(k.urun))) as anahtar,
           coalesce(k1.id, k2.id) as stok_id, coalesce(k1.tur, k2.tur) as stok_tur
      from public.bh_kalem k
      left join kod k1 on k1.kod = upper(btrim(k.urun)) or k1.kod = upper(split_part(btrim(k.urun), ' ', 1))
      left join kod k2 on k1.id is null and k2.kod = upper(split_part(btrim(k.urun), ' ', 1) || ' ' || split_part(btrim(k.urun), ' ', 2))
     where k.tur = 'satis' and coalesce(k.durum, '') <> 'İptal'
       and k.tarih >= coalesce(p_bas, '-infinity'::date) and k.tarih < coalesce(p_bit, 'infinity'::date)
  ), o as (
    select s.guid, s.sira, sum(a.net) / nullif(sum(a.miktar), 0) as ort
      from s join private.akcan_alis_iz a
        on (a.urun_id = s.urun_id or (a.stok_id is not null and a.stok_id = s.stok_id))
       and a.tarih <= s.tarih and a.tarih > (s.tarih - interval '12 months')::date
     group by s.guid, s.sira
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

commit;
