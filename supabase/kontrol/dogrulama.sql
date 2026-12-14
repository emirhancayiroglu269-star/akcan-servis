-- CANLI DOĞRULAMA SORGULARI (yalnızca okur). Migration öncesi ve sonrası çalıştırılıp sonuçlar karşılaştırılır.
-- Arka plandaki eşitleme işleri (bh-pull, bh-hareket, stok-izle) çalışmaya devam ettiği için bu işlerin
-- yazdığı alanlar parmak izinden çıkarılır: stok.miktar, musteriler.devir, tedarikciler.bakiye,
-- satış/iş emri/alış bhFaturali ve bhSon, guncelleme. Bu alanlar ayrıca (B) bölümünde gösterilir.

-- (A) Kayıt sayıları ve içerik parmak izleri (koleksiyon başına)
with veri as (
  select col, id,
    case col
      when 'stok'         then data - 'miktar' - 'guncelleme' - 'hareketler'
      when 'musteriler'   then data - 'devir' - 'guncelleme'
      when 'tedarikciler' then data - 'bakiye' - 'guncelleme'
      when 'satislar'     then data - 'bhFaturali' - 'bhSon' - 'guncelleme'
      when 'isemirleri'   then data - 'bhFaturali' - 'bhSon' - 'guncelleme'
      when 'alislar'      then data - 'bhFaturali' - 'bhSon' - 'guncelleme'
      else data - 'guncelleme' end as d
  from public.docs
  where col in ('satislar','isemirleri','alislar','stok','maliyet','musteriler','tedarikciler','araclar','giderler','randevular','kasakapanis','paketler')
)
select col, count(*) as kayit, md5(string_agg(id || '=' || d::text, '|' order by id)) as parmak_izi
from veri group by col order by col;

-- (B) Para ve stok toplamları (satış/tahsilat/ödeme tutarları değişmemeli)
select
  (select count(*) from docs where col='satislar' and coalesce(data->>'iptal','false')='false') as aktif_satis,
  (select coalesce(sum((t->>'tutar')::numeric),0) from docs, jsonb_array_elements(coalesce(data->'tahsilatlar','[]')) t where col in ('satislar','isemirleri')) as tahsilat_toplami,
  (select coalesce(sum((o->>'tutar')::numeric),0) from docs, jsonb_array_elements(coalesce(data->'odemeler','[]')) o where col in ('musteriler','tedarikciler','alislar')) as odeme_toplami,
  (select coalesce(sum((k->>'adet')::numeric * (k->>'fiyat')::numeric),0) from docs, jsonb_array_elements(coalesce(data->'kalemler','[]')) k where col in ('satislar','isemirleri')) as kalem_brut_toplami,
  (select coalesce(sum((m.value #>> '{}')::numeric),0) from docs, jsonb_each(case when jsonb_typeof(data->'miktar')='object' then data->'miktar' else '{}' end) m where col='stok') as stok_adet_toplami,
  (select count(*) from docs where data->>'bhGuid' is not null) as bh_belgeli_kayit,
  (select count(*) from docs where data->>'bhFaturali'='true') as faturali_kayit;

-- (C) Son 15 dakikada değişen kayıtlar (beklenen: eşitleme işleri + migration'ın eklediği ayarlar/kullanicilar)
select col, count(*) as degisen, max(updated_at) as son
from docs where updated_at > now() - interval '15 minutes' group by col order by col;

-- (D) Güvenlik, 010–014 nesneleri (yeni_fonksiyon_sayisi: 010 sonrası 3, 011 sonrası 4, 012 sonrası 5, 013 sonrası 6, 014 sonrası 7, 015 sonrası 8)
select
  (select count(*) from docs where col='ayarlar' and id='kullanicilar') as kullanici_listesi,
  (select string_agg(k->>'eposta' || ':' || (k->>'rol'), ', ') from docs d, jsonb_array_elements(d.data->'liste') k where d.col='ayarlar' and d.id='kullanicilar') as kullanicilar,
  (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('akcan_bh_kilit_al','akcan_bh_yama','akcan_bh_alan_koru','akcan_bh_yetki_koru','akcan_tahsilat_koru','akcan_belge_kimlik_koru','akcan_bh_belirsiz_koru','akcan_bh_ekleme_koru')) as yeni_fonksiyon_sayisi,
  (select string_agg(tgname, ', ' order by tgname) from pg_trigger where tgrelid='public.docs'::regclass and not tgisinternal) as tetikleyiciler,
  (select count(*) from docs where data ? 'bhKilit' and jsonb_typeof(data->'bhKilit')='object') as acik_kilit,
  (select count(*) from docs where jsonb_array_length(coalesce(data->'bhYarim','[]'))>0) as yarim_kalan_gonderim,
  (select count(*) from docs where jsonb_typeof(data->'bhBelirsiz')='array' and jsonb_array_length(data->'bhBelirsiz')>0) as belirsiz_islem,
  (select count(*) from docs where data->>'bhUyari' is not null) as bh_uyarili_kayit,
  (select count(*) from docs where data->>'bhAktarildi'='false' or data->>'bhBekleyen'='true') as bekleyen_gonderim;
