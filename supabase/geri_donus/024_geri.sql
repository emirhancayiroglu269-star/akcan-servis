-- 024 geri dönüş: 019 RLS politikaları, özgün iptal tetikleyicisi; kişi bazlı izin fonksiyonları ve sütunları kaldırılır.
-- Kişiye özel ek/çıkar izinleri silinir (roller kalır). Veri belgelerine dokunmaz.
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


drop policy if exists "yonetici siler" on public.docs;
create policy "yonetici siler" on public.docs for delete to authenticated
using (((select public.akcan_rol()) = 'yonetici') and not (col = 'ayarlar' and id = 'kullanicilar'));

create or replace function public.akcan_bh_yetki_koru()
 returns trigger language plpgsql security definer set search_path to 'public'
as $function$
declare
  rol text := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'role', '');
  yetki text;
  faturali boolean;
  iptal_eski boolean;
  iptal_yeni boolean;
begin
  if rol <> 'authenticated' then
    return case when tg_op = 'DELETE' then old else new end;
  end if;

  if tg_op = 'DELETE' then
    if old.col in ('satislar', 'isemirleri', 'alislar') and coalesce(old.data->>'bhGuid', '') <> '' then
      raise exception 'AKCAN_BH_SILINEMEZ: BizimHesap''a gönderilmiş belge silinemez; bunun yerine iptal edin.'
        using errcode = '42501';
    end if;
    return old;
  end if;

  if old.col not in ('satislar', 'isemirleri', 'alislar', 'musteriler', 'tedarikciler') then return new; end if;
  yetki := public.akcan_rol();
  faturali := coalesce(old.data->>'bhFaturali', 'false') = 'true';

  -- 1) İptal
  if old.col in ('satislar', 'isemirleri', 'alislar') then
    if old.col = 'isemirleri' then
      iptal_eski := coalesce(old.data->>'durum', '') = 'İptal';
      iptal_yeni := coalesce(new.data->>'durum', '') = 'İptal';
    else
      iptal_eski := coalesce(old.data->>'iptal', 'false') = 'true';
      iptal_yeni := coalesce(new.data->>'iptal', 'false') = 'true';
    end if;
    if iptal_eski is distinct from iptal_yeni then
      if faturali then
        raise exception 'AKCAN_FATURALI_IPTAL: Faturalaşmış belge programdan iptal edilemez. İade/iptal işlemini BizimHesap''ta yapın.'
          using errcode = '42501';
      end if;
      if yetki <> 'yonetici' then
        raise exception 'AKCAN_YETKI: İptal için yönetici yetkisi gerekir.' using errcode = '42501';
      end if;
    end if;
  end if;

  -- 2) Yeniden gönderim isteği
  if coalesce(new.data->>'bhYenidenGonder', 'false') = 'true'
     and coalesce(old.data->>'bhYenidenGonder', 'false') <> 'true' then
    if yetki <> 'yonetici'
       or faturali
       or (coalesce(old.data->>'bhUyari', '') = ''
           and jsonb_array_length(case when jsonb_typeof(old.data->'bhYarim') = 'array' then old.data->'bhYarim' else '[]'::jsonb end) = 0) then
      if old.data ? 'bhYenidenGonder' then
        new.data := jsonb_set(new.data, '{bhYenidenGonder}', old.data->'bhYenidenGonder');
      else
        new.data := new.data - 'bhYenidenGonder';
      end if;
    end if;
  end if;

  return new;
end $function$;


drop function if exists public.akcan_izin_ayarla(uuid, text[], text[]);
drop function if exists public.akcan_izin_liste();
drop function if exists public.akcan_izinlerim();
drop function if exists private.akcan_kol_yaz();
drop function if exists private.akcan_kol_oku();
drop function if exists private.akcan_izin(text);
drop function if exists private.akcan_izinlerim();
drop function if exists private.akcan_rol_varsayilan(text);
drop function if exists private.akcan_izin_katalog();
alter table private.akcan_user_roles drop column if exists izin_ekle;
alter table private.akcan_user_roles drop column if exists izin_cikar;
commit;
