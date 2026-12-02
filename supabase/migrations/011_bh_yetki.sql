-- BizimHesap belgeleri için sunucu tarafı yetki kuralları (Y-1 / Y-2, 02.12.2026 denetimi).
-- Ön koşul: 009 (akcan_rol yalnızca kayıtlı kullanıcı listesine göre rol verir) ve 010 uygulanmış olmalı.
-- Kurallar yalnızca programdan (giriş yapmış kullanıcı, PostgREST 'authenticated') gelen yazımlara uygulanır;
-- sunucu işleri (service_role: bh-push, bh-pull, yedek) etkilenmez.
--
-- 1) İptal (satış/alış: iptal alanı; iş emri: durum 'İptal'), iki yönde de:
--    - Faturalaşmış belge programdan iptal edilemez ve iptali geri alınamaz (herkes için, yönetici dahil).
--    - Diğer belgelerde iptal yalnızca yönetici rolüyle yapılabilir.
--    İhlal: işlem reddedilir (hata).
-- 2) Yeniden gönderim isteği (bhYenidenGonder false → true):
--    - Yalnızca yönetici, faturalaşmamış belgede ve çözülecek bir BizimHesap uyarısı ya da yarım kalan
--      gönderim varken isteyebilir. Aksi halde istek yok sayılır (alan eski değerinde kalır).
--      (Hata yerine yok sayma: programdaki eski bir kopyanın normal kaydı engellenmesin.)
-- 3) BizimHesap'a gönderilmiş (bhGuid dolu) satış/iş emri/alış silinemez; iptal edilmelidir.

create or replace function public.akcan_bh_yetki_koru() returns trigger
language plpgsql security definer set search_path = public as $$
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
end $$;

revoke all on function public.akcan_bh_yetki_koru() from public, anon, authenticated;
drop trigger if exists akcan_bh_yetki_koru on public.docs;
create trigger akcan_bh_yetki_koru before update or delete on public.docs
  for each row execute function public.akcan_bh_yetki_koru();
