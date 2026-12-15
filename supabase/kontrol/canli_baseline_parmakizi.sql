-- CANLI ↔ BASELINE PARMAK İZİ (salt okunur; hiçbir şeyi değiştirmez)
-- Canlıda ve baseline yüklenmiş boş bir veritabanında aynı şekilde çalıştırılır; çıktılar diff ile karşılaştırılır.
-- Migration uygulamadan HEMEN ÖNCE tekrar çalıştırılmalı: fark varsa canlı, baseline alındıktan sonra değişmiştir -> DUR.
with f as (select 'fn|'||n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||')|'||md5(pg_get_functiondef(p.oid))||'|secdef='||p.prosecdef||'|acl='||coalesce(array_to_string(p.proacl,','),'') x
             from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private') and p.prokind='f'),
t as (select 'tg|'||c.relname||'.'||tg.tgname||'|'||md5(pg_get_triggerdef(tg.oid)) x
        from pg_trigger tg join pg_class c on c.oid=tg.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and not tg.tgisinternal),
po as (select 'pol|'||tablename||'.'||policyname||'|'||md5(coalesce(qual,'')||'#'||coalesce(with_check,'')||'#'||cmd||'#'||array_to_string(roles,',')) x from pg_policies where schemaname='public'),
co as (select 'col|'||table_name||'.'||column_name||'|'||data_type||'|'||is_nullable||'|'||coalesce(column_default,'') x from information_schema.columns where table_schema='public'),
g as (select 'grant|'||table_name||'|'||grantee||'|'||string_agg(privilege_type,',' order by privilege_type) x
        from information_schema.role_table_grants where table_schema='public' and grantee in ('anon','authenticated','service_role') group by table_name,grantee)
select x from (select x from f union all select x from t union all select x from po union all select x from co union all select x from g) a order by x;
