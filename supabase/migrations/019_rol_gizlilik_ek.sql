-- 019 ROL GİZLİLİK EKİ (016'nın üzerine; yalnız RLS politikaları, VERİ DEĞİŞTİRMEZ)
-- 15.12.2026 canlı salt okunur denetimi bulguları:
--  * ayarlar/bhhareket belgesi 200 carinin BizimHesap bakiyesini taşıyor; 016'da usta/kasiyer okuyabiliyordu
--    (17.11.2026 kararı: usta ve kasiyer müşteri bakiyelerini görmez).
--  * kasakapanis (gün sonu, beklenen/sayılan kasa tutarları) 016'da kasiyere açıktı
--    (08.12.2026 kararı: gün sonunu yalnız yönetici yapar, kasiyer kasa-banka bakiyelerini görmez).
-- Değişiklik: bu iki veri yalnız yöneticiye açılır; diğer bütün izinler 016 ile birebir aynıdır.
-- Önkoşul: 016 uygulanmış olmalı. Tekrar çalıştırılabilir. Geri dönüş: supabase/geri_donus/019_geri.sql

begin;

do $$
begin
  if not exists (select 1 from pg_namespace where nspname = 'private') then
    raise exception '019 durduruldu: önce 016_uid_role_authorization uygulanmalı.';
  end if;
end $$;

drop policy if exists "yetkili okur" on public.docs;
drop policy if exists "yetkili ekler" on public.docs;
drop policy if exists "yetkili gunceller" on public.docs;

create policy "yetkili okur" on public.docs
for select to authenticated
using (
  (select public.akcan_rol()) = 'yonetici'
  or (
    (select public.akcan_rol()) in ('usta','kasiyer')
    and (
      (col = 'ayarlar' and id not in ('kullanicilar','bhhareket'))
      or col in ('musteriler','araclar','isemirleri','stok','randevular','paketler')
      or (
        (select public.akcan_rol()) = 'kasiyer'
        and col = 'satislar'
      )
    )
  )
);

create policy "yetkili ekler" on public.docs
for insert to authenticated
with check (
  (
    (select public.akcan_rol()) = 'yonetici'
    and not (col = 'ayarlar' and id = 'kullanicilar')
  )
  or (
    (select public.akcan_rol()) = 'usta'
    and col in ('musteriler','araclar','isemirleri','stok','randevular','paketler')
  )
  or (
    (select public.akcan_rol()) = 'kasiyer'
    and col in ('musteriler','araclar','isemirleri','stok','randevular','paketler','satislar')
  )
);

create policy "yetkili gunceller" on public.docs
for update to authenticated
using (
  (
    (select public.akcan_rol()) = 'yonetici'
    and not (col = 'ayarlar' and id = 'kullanicilar')
  )
  or (
    (select public.akcan_rol()) = 'usta'
    and col in ('musteriler','araclar','isemirleri','stok','randevular','paketler')
  )
  or (
    (select public.akcan_rol()) = 'kasiyer'
    and col in ('musteriler','araclar','isemirleri','stok','randevular','paketler','satislar')
  )
)
with check (
  (
    (select public.akcan_rol()) = 'yonetici'
    and not (col = 'ayarlar' and id = 'kullanicilar')
  )
  or (
    (select public.akcan_rol()) = 'usta'
    and col in ('musteriler','araclar','isemirleri','stok','randevular','paketler')
  )
  or (
    (select public.akcan_rol()) = 'kasiyer'
    and col in ('musteriler','araclar','isemirleri','stok','randevular','paketler','satislar')
  )
);

commit;
