-- YEDEK ROLÜ İZİN YENİLEME — 016 (private şeması) ve sonraki migration'lardan SONRA çalıştırılır.
-- Yalnız SELECT/USAGE verir; tekrar çalıştırılabilir; uygulama verisini değiştirmez.
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'akcan_yedek_okuyucu')
     and exists (select 1 from pg_namespace where nspname = 'private') then
    execute 'grant usage on schema private to akcan_yedek_okuyucu';
    execute 'grant select on all tables in schema private to akcan_yedek_okuyucu';
  end if;
end $$;
