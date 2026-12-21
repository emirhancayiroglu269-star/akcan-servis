-- 025 bh_veri: yetki ve mükerrer kayıt testleri (test veritabanı; 016 sonrası)
\set ON_ERROR_STOP 1
\i supabase/migrations/025_bh_veri.sql
\i supabase/migrations/025_bh_veri.sql

-- kasiyer kullanıcısı (idempotent)
set role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',false);
select public.akcan_yonetici_rol_guncelle('33333333-3333-4333-8333-333333333333','cashier@example.test','Test Cashier','kasiyer','upsert');
reset role;

do $$ begin
  if exists (select 1 from pg_publication_tables where tablename='bh_veri') then raise exception 'bh_veri canlı yayına eklenmemeli'; end if;
  if has_table_privilege('anon','public.bh_veri','SELECT') or has_table_privilege('anon','public.bh_veri','INSERT') then raise exception 'anon bh_veri erişimi var'; end if;
  if has_table_privilege('authenticated','public.bh_veri','DELETE') then raise exception 'authenticated silebiliyor'; end if;
end $$;

-- Yönetici yazar; aynı kayıt tekrar gelince tek satır kalır; iz aynıysa güncellenmez
set role authenticated;
select set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}',false);
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
insert into public.bh_veri(kaynak,id,iz,sayfa,data) values ('test/kaynak','A1','iz1','s','{"t":1}');
insert into public.bh_veri(kaynak,id,iz,sayfa,data) values ('test/kaynak','A1','iz1','s','{"t":1}')
  on conflict (kaynak,id) do update set iz=excluded.iz, sayfa=excluded.sayfa, data=excluded.data;
insert into public.bh_veri(kaynak,id,iz,sayfa,data) values ('test/kaynak','A1','iz2','s','{"t":2}')
  on conflict (kaynak,id) do update set iz=excluded.iz, sayfa=excluded.sayfa, data=excluded.data;
do $$ begin
  if (select count(*) from public.bh_veri where kaynak='test/kaynak') <> 1 then raise exception 'mükerrer kayıt oluştu'; end if;
  if (select data->>'t' from public.bh_veri where kaynak='test/kaynak' and id='A1') <> '2' then raise exception 'değişen içerik güncellenmedi'; end if;
end $$;
reset role;
-- iz aynıysa güncelleme atlanır (data değişmez)
update public.bh_veri set data='{"t":99}', iz='iz2' where kaynak='test/kaynak' and id='A1';
do $$ begin
  if (select data->>'t' from public.bh_veri where kaynak='test/kaynak' and id='A1') <> '2' then raise exception 'iz aynıyken kayıt değişti'; end if;
end $$;

-- Kasiyer okuyamaz, yazamaz
set role authenticated;
select set_config('request.jwt.claims','{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}',false);
select set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false);
do $$ begin
  if (select count(*) from public.bh_veri) <> 0 then raise exception 'kasiyer bh_veri okuyabiliyor'; end if;
  begin
    insert into public.bh_veri(kaynak,id,iz,data) values ('test/kaynak','K1','x','{}');
    raise exception 'kasiyer bh_veri yazabildi';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- Geri dönüş ve yeniden ileri
\i supabase/geri_donus/025_geri.sql
do $$ begin if to_regclass('public.bh_veri') is not null then raise exception 'geri dönüş tabloyu kaldırmadı'; end if; end $$;
\i supabase/migrations/025_bh_veri.sql
select '025 bh_veri testleri TAMAM';
