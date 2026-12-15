-- Disposable PostgreSQL 17 fixture for migration 016 (eski adı 009_uid_role_authorization). Contains synthetic users only.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;

create schema auth;
create table auth.users (
  id uuid primary key,
  email text,
  email_confirmed_at timestamptz,
  deleted_at timestamptz,
  is_sso_user boolean default false
);
create or replace function auth.uid()
returns uuid language sql stable
as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create or replace function auth.jwt()
returns jsonb language sql stable
as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb) $$;
grant usage on schema auth to authenticated, service_role;
grant execute on function auth.uid() to authenticated, service_role;
grant execute on function auth.jwt() to authenticated, service_role;

create table public.docs (
  col text not null,
  id text not null,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz default now(),
  primary key (col,id)
);
alter table public.docs enable row level security;

create table public.stok_cikis (
  gun date,
  stok_id text,
  depo text,
  cikis numeric
);
create table public.stok_son (
  stok_id text,
  depo text,
  miktar numeric,
  guncelleme timestamptz,
  ilk timestamptz
);
create or replace function public.bh_cagir(text)
returns void language plpgsql as $$ begin return; end; $$;

insert into auth.users(id,email,email_confirmed_at) values
 ('11111111-1111-4111-8111-111111111111','admin1@example.test',now()),
 ('22222222-2222-4222-8222-222222222222','admin2@example.test',now()),
 ('33333333-3333-4333-8333-333333333333','cashier@example.test',now()),
 ('44444444-4444-4444-8444-444444444444','technician@example.test',now());

insert into public.docs(col,id,data) values
 ('ayarlar','kullanicilar',
  '{"liste":[{"eposta":"admin1@example.test","ad":"Test Admin 1","rol":"yonetici"},{"eposta":"admin2@example.test","ad":"Test Admin 2","rol":"yonetici"},{"eposta":"cashier@example.test","ad":"Test Cashier","rol":"kasiyer"},{"eposta":"technician@example.test","ad":"Test Technician","rol":"usta"}]}'::jsonb),
 ('maliyet','test-maliyet','{"tutar":123}'::jsonb),
 ('alislar','test-alis','{"tutar":456}'::jsonb),
 ('genel','test-genel','{"acik":true}'::jsonb),
 ('ayarlar','genel','{"firma":"Test"}'::jsonb),
 ('musteriler','test-musteri','{}'::jsonb),
 ('araclar','test-arac','{}'::jsonb),
 ('isemirleri','test-is','{"kalemler":[{"stokId":"test-stok","alis":125.50,"fiyat":200}]}'::jsonb),
 ('stok','test-stok','{"alis":125.50,"ad":"Test Stok"}'::jsonb),
 ('stok','test-stok-2','{"alis":225.50,"ad":"Test Stok 2"}'::jsonb),
 ('stok','test-stok-no-cost','{"ad":"Test Stok Without Cost"}'::jsonb),
 ('randevular','test-randevu','{}'::jsonb),
 ('paketler','test-paket','{}'::jsonb),
 ('satislar','test-satis','{"kalemler":[{"stokId":"test-stok","alis":125.50,"fiyat":200}]}'::jsonb),
 ('kasakapanis','test-kasa','{}'::jsonb),
 ('giderler','test-gider','{}'::jsonb),
 ('tedarikciler','test-tedarikci','{}'::jsonb),
 ('bhhareket','test-bh','{}'::jsonb);


-- Legacy objects are intentionally present so migration 016 (eski adı 009_uid_role_authorization) must replace them.
create or replace function public.akcan_maliyet_yetkili()
returns boolean language sql stable as $$ select true $$;
create or replace function public.akcan_maliyet_ayir()
returns trigger language plpgsql as $$
begin
  perform public.akcan_maliyet_yetkili();
  return new;
end;
$$;
create trigger akcan_maliyet_ayir
before insert or update on public.docs
for each row execute function public.akcan_maliyet_ayir();
