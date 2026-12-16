-- 024 KİŞİ BAZLI YETKİ (019'un üzerine; VERİ DEĞİŞTİRMEZ)
-- Rol (yönetici/usta/kasiyer) şablon olarak kalır. Yönetici, usta ve kasiyere kişi bazında izin EKLEYEBİLİR
-- ya da rolün varsayılan iznini ÇIKARABİLİR. Ek/çıkar yokken erişim 019 ile birebir aynıdır.
-- İzin anahtarları (sayfa → veri):
--   isemirleri, randevular, satislar, araclar, musteriler, stok(+paketler), alislar(+tedarikçi okuma),
--   tedarikciler, giderler, kasa(kasakapanis yazma + satış/iş emri/alış/tedarikçi/gider okuma), personel,
--   bhhareket(okuma), raporlar(satış/iş emri/gider/maliyet okuma), iptal (satış/iş emri/alış iptali), sil (izinli veride silme)
-- Değişmeyenler: yönetici her şeyi yapar; ayarlar/kullanıcılar, maliyet yazma, cari devir, belirsiz BH kararı,
-- tahsilat düzeltme/silme ve BH yeniden gönderim yalnız yöneticidedir. Varsayılan: usta = isemirleri, randevular,
-- araclar, musteriler, stok; kasiyer = bunlar + satislar.
-- Önkoşul: 016 ve 019 uygulanmış olmalı. Tekrar çalıştırılabilir. Geri dönüş: supabase/geri_donus/024_geri.sql
begin;

do $$ begin
  if to_regclass('private.akcan_user_roles') is null then raise exception '024 durduruldu: önce 016 uygulanmalı.'; end if;
end $$;

alter table private.akcan_user_roles add column if not exists izin_ekle text[] not null default '{}';
alter table private.akcan_user_roles add column if not exists izin_cikar text[] not null default '{}';

-- Geçerli izin anahtarları
create or replace function private.akcan_izin_katalog()
returns text[] language sql immutable set search_path = pg_catalog
as $$ select array['isemirleri','randevular','satislar','araclar','musteriler','stok','alislar','tedarikciler',
                   'giderler','kasa','personel','bhhareket','raporlar','iptal','sil']::text[]; $$;

create or replace function private.akcan_rol_varsayilan(p_rol text)
returns text[] language sql immutable set search_path = pg_catalog
as $$ select case p_rol
  when 'usta' then array['isemirleri','randevular','araclar','musteriler','stok']::text[]
  when 'kasiyer' then array['isemirleri','randevular','araclar','musteriler','stok','satislar']::text[]
  else '{}'::text[] end; $$;

-- Oturumdaki kullanıcının etkin izinleri (yönetici: hepsi; yetkisiz: boş)
create or replace function private.akcan_izinlerim()
returns text[] language sql stable security definer set search_path = pg_catalog, private, auth
as $$
  with r as (select private.akcan_rol() rol),
       k as (select izin_ekle, izin_cikar from private.akcan_user_roles where user_id = auth.uid())
  select case
    when (select rol from r) = 'yonetici' then private.akcan_izin_katalog()
    when (select rol from r) in ('usta','kasiyer') then coalesce((
      select array_agg(distinct x order by x) from unnest(
        private.akcan_rol_varsayilan((select rol from r)) || coalesce((select izin_ekle from k), '{}')) x
      where x = any(private.akcan_izin_katalog()) and not (x = any(coalesce((select izin_cikar from k), '{}')))), '{}')
    else '{}'::text[] end;
$$;

create or replace function private.akcan_izin(p text)
returns boolean language sql stable security definer set search_path = pg_catalog, private
as $$ select p = any(private.akcan_izinlerim()); $$;

-- İzinlerden okunabilen ve yazılabilen koleksiyonlar (yönetici dışındakiler için)
create or replace function private.akcan_kol_oku()
returns text[] language sql stable security definer set search_path = pg_catalog, private
as $$
  with i as (select private.akcan_izinlerim() a)
  select coalesce(array_agg(distinct c), '{}') from (
    select unnest(case when 'isemirleri' = any(a) then array['isemirleri'] end) c from i union all
    select unnest(case when 'randevular' = any(a) then array['randevular'] end) from i union all
    select unnest(case when 'satislar' = any(a) then array['satislar'] end) from i union all
    select unnest(case when 'araclar' = any(a) then array['araclar'] end) from i union all
    select unnest(case when 'musteriler' = any(a) then array['musteriler'] end) from i union all
    select unnest(case when 'stok' = any(a) then array['stok','paketler'] end) from i union all
    select unnest(case when 'alislar' = any(a) then array['alislar','tedarikciler'] end) from i union all
    select unnest(case when 'tedarikciler' = any(a) then array['tedarikciler'] end) from i union all
    select unnest(case when 'giderler' = any(a) then array['giderler'] end) from i union all
    select unnest(case when 'kasa' = any(a) then array['kasakapanis','satislar','isemirleri','alislar','tedarikciler','giderler'] end) from i union all
    select unnest(case when 'personel' = any(a) then array['personel'] end) from i union all
    select unnest(case when 'bhhareket' = any(a) then array['bhhareket'] end) from i union all
    select unnest(case when 'raporlar' = any(a) then array['satislar','isemirleri','giderler','maliyet'] end) from i
  ) x where c is not null;
$$;

create or replace function private.akcan_kol_yaz()
returns text[] language sql stable security definer set search_path = pg_catalog, private
as $$
  with i as (select private.akcan_izinlerim() a)
  select coalesce(array_agg(distinct c), '{}') from (
    select unnest(case when 'isemirleri' = any(a) then array['isemirleri'] end) c from i union all
    select unnest(case when 'randevular' = any(a) then array['randevular'] end) from i union all
    select unnest(case when 'satislar' = any(a) then array['satislar'] end) from i union all
    select unnest(case when 'araclar' = any(a) then array['araclar'] end) from i union all
    select unnest(case when 'musteriler' = any(a) then array['musteriler'] end) from i union all
    select unnest(case when 'stok' = any(a) then array['stok','paketler'] end) from i union all
    select unnest(case when 'alislar' = any(a) then array['alislar'] end) from i union all
    select unnest(case when 'tedarikciler' = any(a) then array['tedarikciler'] end) from i union all
    select unnest(case when 'giderler' = any(a) then array['giderler'] end) from i union all
    select unnest(case when 'kasa' = any(a) then array['kasakapanis'] end) from i union all
    select unnest(case when 'personel' = any(a) then array['personel'] end) from i
  ) x where c is not null;
$$;

revoke all on function private.akcan_izin_katalog(), private.akcan_rol_varsayilan(text), private.akcan_izinlerim(),
  private.akcan_izin(text), private.akcan_kol_oku(), private.akcan_kol_yaz() from public, anon;
grant execute on function private.akcan_izin_katalog(), private.akcan_rol_varsayilan(text), private.akcan_izinlerim(),
  private.akcan_izin(text), private.akcan_kol_oku(), private.akcan_kol_yaz() to authenticated, service_role;

-- İstemci: kendi etkin izinleri
create or replace function public.akcan_izinlerim()
returns text[] language sql stable security invoker set search_path = pg_catalog, public, private
as $$ select private.akcan_izinlerim(); $$;
revoke all on function public.akcan_izinlerim() from public, anon;
grant execute on function public.akcan_izinlerim() to authenticated, service_role;

-- Yönetici: kullanıcıların izinlerini listeler
create or replace function public.akcan_izin_liste()
returns table(user_id uuid, eposta text, rol text, izin_ekle text[], izin_cikar text[], varsayilan text[])
language plpgsql stable security definer set search_path = pg_catalog, private, auth
as $$ begin
  if private.akcan_rol() <> 'yonetici' then raise exception 'AKCAN_YETKI: Yalnızca yönetici.' using errcode = '42501'; end if;
  return query select r.user_id, u.email::text, r.role, r.izin_ekle, r.izin_cikar, private.akcan_rol_varsayilan(r.role)
    from private.akcan_user_roles r left join auth.users u on u.id = r.user_id order by u.email;
end $$;
revoke all on function public.akcan_izin_liste() from public, anon;
grant execute on function public.akcan_izin_liste() to authenticated, service_role;

-- Yönetici: bir kullanıcının ek/çıkar izinlerini ayarlar (yönetici hesaplarına uygulanmaz)
create or replace function public.akcan_izin_ayarla(p_user_id uuid, p_ekle text[], p_cikar text[])
returns text[] language plpgsql security definer set search_path = pg_catalog, private, auth
as $$ declare v_rol text; v_kat text[] := private.akcan_izin_katalog(); x text; begin
  if private.akcan_rol() <> 'yonetici' then raise exception 'AKCAN_YETKI: Yalnızca yönetici.' using errcode = '42501'; end if;
  select role into v_rol from private.akcan_user_roles where user_id = p_user_id;
  if v_rol is null then raise exception 'AKCAN_IZIN: Kullanıcı bulunamadı.' using errcode = '22023'; end if;
  if v_rol = 'yonetici' then raise exception 'AKCAN_IZIN: Yönetici her şeye erişir; izin ayarlanmaz.' using errcode = '22023'; end if;
  foreach x in array coalesce(p_ekle, '{}') || coalesce(p_cikar, '{}') loop
    if not (x = any(v_kat)) then raise exception 'AKCAN_IZIN: Geçersiz izin (%).', x using errcode = '22023'; end if;
  end loop;
  update private.akcan_user_roles set
    izin_ekle = coalesce((select array_agg(distinct e order by e) from unnest(coalesce(p_ekle,'{}')) e
                          where not (e = any(private.akcan_rol_varsayilan(v_rol)))), '{}'),
    izin_cikar = coalesce((select array_agg(distinct c order by c) from unnest(coalesce(p_cikar,'{}')) c
                          where c = any(private.akcan_rol_varsayilan(v_rol))), '{}'),
    updated_at = now()
  where user_id = p_user_id;
  return (select izin_ekle || izin_cikar from private.akcan_user_roles where user_id = p_user_id);
end $$;
revoke all on function public.akcan_izin_ayarla(uuid, text[], text[]) from public, anon;
grant execute on function public.akcan_izin_ayarla(uuid, text[], text[]) to authenticated, service_role;

-- RLS: varsayılanlarla 019'a eşit; ek/çıkar izinleri koleksiyon listelerinden gelir
drop policy if exists "yetkili okur" on public.docs;
drop policy if exists "yetkili ekler" on public.docs;
drop policy if exists "yetkili gunceller" on public.docs;
drop policy if exists "yonetici siler" on public.docs;

create policy "yetkili okur" on public.docs for select to authenticated
using (
  (select public.akcan_rol()) = 'yonetici'
  or (
    (select public.akcan_rol()) in ('usta','kasiyer')
    and (
      (col = 'ayarlar' and id not in ('kullanicilar','bhhareket'))
      or col = any(((select private.akcan_kol_oku()))::text[])
    )
  )
);

create policy "yetkili ekler" on public.docs for insert to authenticated
with check (
  ((select public.akcan_rol()) = 'yonetici' and not (col = 'ayarlar' and id = 'kullanicilar'))
  or ((select public.akcan_rol()) in ('usta','kasiyer') and col = any(((select private.akcan_kol_yaz()))::text[]))
);

create policy "yetkili gunceller" on public.docs for update to authenticated
using (
  ((select public.akcan_rol()) = 'yonetici' and not (col = 'ayarlar' and id = 'kullanicilar'))
  or ((select public.akcan_rol()) in ('usta','kasiyer') and col = any(((select private.akcan_kol_yaz()))::text[]))
)
with check (
  ((select public.akcan_rol()) = 'yonetici' and not (col = 'ayarlar' and id = 'kullanicilar'))
  or ((select public.akcan_rol()) in ('usta','kasiyer') and col = any(((select private.akcan_kol_yaz()))::text[]))
);

create policy "yonetici siler" on public.docs for delete to authenticated
using (
  ((select public.akcan_rol()) = 'yonetici' and not (col = 'ayarlar' and id = 'kullanicilar'))
  or ((select public.akcan_rol()) in ('usta','kasiyer') and (select private.akcan_izin('sil')) and col = any(((select private.akcan_kol_yaz()))::text[]))
);

-- İptal: yönetici ya da 'iptal' izni olan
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
      if yetki <> 'yonetici' and not private.akcan_izin('iptal') then
        raise exception 'AKCAN_YETKI: İptal için yönetici yetkisi ya da iptal izni gerekir.' using errcode = '42501';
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

commit;
