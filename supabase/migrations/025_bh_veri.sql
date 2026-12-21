-- 025 BH VERİ (Akcan Aktaran eklentisi) — MEVCUT VERİYİ DEĞİŞTİRMEZ
-- BizimHesap'ın API ile verilmeyen verileri (satış/alış belgeleri, tahsilat/ödeme, kasa/banka, çek/senet,
-- teklif, masraf, rapor) Chrome eklentisi "Akcan Aktaran" ile BizimHesap ekranlarından okunur ve buraya yazılır.
-- Neden ayrı tablo: program docs tablosunun tamamını her açılışta indirir ve canlı yayınla (realtime) dinler;
-- ham BizimHesap verisi docs'a yazılsaydı her cihazın indirme (egress) yükü büyürdü. bh_veri yayına eklenmez.
-- Mükerrer kayıt olmaz: anahtar (kaynak, id). Aynı kayıt tekrar gelirse güncellenir; içerik değişmediyse
-- (iz aynı) hiç yazılmaz. Eklenti hiçbir şeyi silmez ve BizimHesap'a hiçbir şey yazmaz.
-- Yetki: yalnız yönetici okur/yazar; silme yok. Yedek rolü okur (yedek kapsamına girer).
-- Tekrar çalıştırılabilir. Geri dönüş: supabase/geri_donus/025_geri.sql
begin;

create table if not exists public.bh_veri (
  kaynak text not null,                 -- BizimHesap veri kaynağı (ör. retails/GetAllDocuments)
  id text not null,                     -- BizimHesap kaydının kimliği (guid) ya da içerik izi
  iz text not null,                     -- içerik parmak izi (değişiklik tespiti)
  sayfa text,                           -- verinin okunduğu BizimHesap ekranı
  data jsonb not null,
  ilk_gorulme timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (kaynak, id)
);
comment on table public.bh_veri is 'Akcan Aktaran eklentisinin BizimHesap ekranlarından okuduğu ham veri (025). Yalnız yönetici; silme yok; canlı yayına eklenmez.';
create index if not exists bh_veri_updated_at on public.bh_veri (updated_at);

alter table public.bh_veri enable row level security;
revoke all on public.bh_veri from anon, authenticated;
grant select, insert, update on public.bh_veri to authenticated;

drop policy if exists "bh_veri yonetici okur" on public.bh_veri;
drop policy if exists "bh_veri yonetici ekler" on public.bh_veri;
drop policy if exists "bh_veri yonetici gunceller" on public.bh_veri;
create policy "bh_veri yonetici okur" on public.bh_veri for select to authenticated
  using ((select public.akcan_rol()) = 'yonetici');
create policy "bh_veri yonetici ekler" on public.bh_veri for insert to authenticated
  with check ((select public.akcan_rol()) = 'yonetici');
create policy "bh_veri yonetici gunceller" on public.bh_veri for update to authenticated
  using ((select public.akcan_rol()) = 'yonetici') with check ((select public.akcan_rol()) = 'yonetici');

-- İçerik değişmediyse güncellemeyi atla; ilk görülme tarihi korunur
create or replace function private.bh_veri_degismediyse_atla()
returns trigger language plpgsql set search_path = pg_catalog
as $$
begin
  if new.iz is not distinct from old.iz then return null; end if;
  new.ilk_gorulme := old.ilk_gorulme;
  new.updated_at := now();
  return new;
end; $$;
drop trigger if exists bh_veri_degismediyse_atla on public.bh_veri;
create trigger bh_veri_degismediyse_atla before update on public.bh_veri
  for each row execute function private.bh_veri_degismediyse_atla();

-- Yedek rolü (varsa) bu tabloyu da okur
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'akcan_yedek_okuyucu') then
    execute 'grant select on public.bh_veri to akcan_yedek_okuyucu';
  end if;
end $$;

commit;
