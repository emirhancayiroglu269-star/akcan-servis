-- 016 MALİYET TAŞIMA DOĞRULAMASI (salt okunur; hiçbir şeyi değiştirmez)
-- ÖNCE (016'dan hemen önce, canlıda): "beklenen" parmak izini ve kart kart beklenen değerleri üretir.
--   Beklenen kural = 016'nın kendi kuralı: maliyet kaydı := (mevcut maliyet kaydı veya {}) || {alis: stok kartındaki alış}
--   Diğer bütün maliyet kayıtları (fiş snapshot'ları dahil) DEĞİŞMEMELİ.
-- SONRA (016'dan hemen sonra): "gerçek" parmak izi. İkisi birebir aynı olmalı; değilse DUR ve yedekten karar ver.
-- Kullanım: psql -v asama=once -f ...   veya   psql -v asama=sonra -f ...

\if :{?asama}
\else
\set asama once
\endif

select :'asama' = 'once' as once_mi \gset

\if :once_mi
with s as (select id, data->'alis' a from public.docs where col='stok' and data ? 'alis'),
beklenen as (
  select m.id, case when s.id is not null then coalesce(m.data,'{}'::jsonb) || jsonb_build_object('alis', s.a) else m.data end as data
  from public.docs m left join s on s.id = m.id where m.col='maliyet'
  union all
  select s.id, jsonb_build_object('alis', s.a) from s
  where not exists (select 1 from public.docs m where m.col='maliyet' and m.id=s.id)
)
select 'BEKLENEN' as tur, count(*) as kayit, md5(string_agg(id||'='||data::text, '|' order by id)) as parmak_izi,
       (select count(*) from s) as tasinacak_kart
from beklenen;
\else
select 'GERCEK' as tur, count(*) as kayit, md5(string_agg(id||'='||data::text, '|' order by id)) as parmak_izi,
       (select count(*) from public.docs where col='stok' and data ? 'alis') as stokta_kalan_alis
from public.docs where col='maliyet';
\endif
