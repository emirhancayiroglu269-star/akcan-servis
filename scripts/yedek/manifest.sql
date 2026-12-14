-- YEDEK MANİFESTOSU: tablo/koleksiyon bazında kayıt sayısı ve içerik parmak izi.
-- Kaynakta (canlı) ve geri yüklenen kopyada aynı sorgu çalıştırılır; çıktılar birebir aynı olmalı.
-- Yalnızca okur. Gizli tablo (akcan_gizli) yedeğe alınmadığı için manifestte yer almaz.
-- Çıktı: "nesne<TAB>kayit<TAB>md5" satırları, sıralı.
select 'docs:' || col, count(*), md5(string_agg(id || '=' || data::text, '|' order by id))
  from public.docs group by col
union all
select 'tablo:public.stok_son', count(*), md5(coalesce(string_agg(stok_id||'|'||depo||'|'||miktar::text||'|'||ilk::text, ';' order by stok_id, depo), ''))
  from public.stok_son
union all
select 'tablo:public.stok_cikis', count(*), md5(coalesce(string_agg(gun::text||'|'||stok_id||'|'||depo||'|'||cikis::text, ';' order by gun, stok_id, depo), ''))
  from public.stok_cikis
union all
select 'tablo:public.bh_ekstre', count(*), md5(coalesce(string_agg(id||'|'||coalesce(data::text,''), ';' order by id), ''))
  from public.bh_ekstre
union all
select 'sema:fonksiyon', count(*), md5(string_agg(n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||')', ';' order by n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||')'))
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname in ('public','private') and p.prokind = 'f'
   and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
union all
select 'sema:tetikleyici', count(*), md5(string_agg(n.nspname||'.'||c.relname||'.'||t.tgname, ';' order by n.nspname||'.'||c.relname||'.'||t.tgname))
  from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
 where not t.tgisinternal and n.nspname in ('public','private')
union all
select 'sema:politika', count(*), md5(string_agg(schemaname||'.'||tablename||'.'||policyname, ';' order by schemaname||'.'||tablename||'.'||policyname))
  from pg_policies where schemaname in ('public','private')
order by 1;
