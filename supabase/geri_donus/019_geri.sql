-- 019 GERİ DÖNÜŞ: RLS politikalarını 016'daki haline döndürür. Veri değiştirmez.
begin;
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
      (col = 'ayarlar' and id <> 'kullanicilar')
      or col in ('musteriler','araclar','isemirleri','stok','randevular','paketler')
      or (
        (select public.akcan_rol()) = 'kasiyer'
        and col in ('satislar','kasakapanis')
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
    and col in ('musteriler','araclar','isemirleri','stok','randevular','paketler','satislar','kasakapanis')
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
    and col in ('musteriler','araclar','isemirleri','stok','randevular','paketler','satislar','kasakapanis')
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
    and col in ('musteriler','araclar','isemirleri','stok','randevular','paketler','satislar','kasakapanis')
  )
);

commit;
