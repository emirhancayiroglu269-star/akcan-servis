-- Belirsiz BizimHesap tahsilat/ödeme işlemlerinin korunması (S-3b, 03.12.2026).
-- Ön koşul: 009 (akcan_rol yalnızca kayıtlı kullanıcı listesine göre rol verir) ve 010 uygulanmış olmalı.
-- 011, 012 ve 013'ten bağımsızdır; onlara dokunmaz. Eski migration'ları değiştirmez.
-- Geri dönüş: geri_donus/014_geri.sql
--
-- bh-push, HTTP 500 / zaman aşımı / yanıt kaybı gibi sonucu belirsiz tahsilat ve ödemeleri otomatik tekrar
-- göndermez; bunları data.bhBelirsiz listesine yazar ve BizimHesap hesap hareketlerinden (ekstre) işlem
-- kimliğiyle arar. Bulunamazsa karar yöneticinindir (data.bhBelirsizKarar).
--
-- Kurallar (yalnızca programdan, giriş yapmış kullanıcı 'authenticated' ile yapılan yazımlar; sunucu
-- işleri — service_role: bh-push, bh-pull, yedek — etkilenmez):
--   1) bhBelirsiz, bhFaturaKontrol ve bhBelirsizGecmis yalnızca sunucuya aittir. Program bu alanları
--      ekleyemez, değiştiremez, silemez (eski değer geri konur; yeni kayıtta alan kaldırılır).
--   2) bhBelirsizKarar: { "<işlem kimliği>": { "karar": "gonder" | "var", "zaman": <işlemin zamanı> } }
--      - Yalnızca yönetici yeni karar ekleyebilir ya da kararı değiştirebilir (AKCAN_YETKI).
--      - Karar, bhBelirsiz listesindeki bir işleme ve o işlemin zamanına karşılık gelmelidir (AKCAN_BELIRSIZ).
--      - "gonder" yalnızca otomatik kontrol bitmiş ve işlem BizimHesap'ta bulunamamışsa verilebilir
--        (durum 'bulunamadi'). "var" her belirsiz işlem için verilebilir (gönderilmiş sayılır, tekrar yok).
--      - Var olan kararlar programdan silinemez (eski değer geri konur).
--      - Karar, kararı verenin e-postası ve sunucu zamanıyla damgalanır; data.bhBelirsizGecmis'e eklenir.

create or replace function public.akcan_bh_belirsiz_koru() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  rol text := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'role', '');
  eposta text := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'email', '');
  simdi bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint;
  alan text;
  k text;
  v jsonb;
  e jsonb;
  karar text;
  eski jsonb;
  yeni jsonb;
  sonuc jsonb;
  yetki text;
  gecmis jsonb := '[]'::jsonb;
begin
  if rol <> 'authenticated' or new.col not in ('satislar', 'isemirleri', 'alislar', 'musteriler', 'tedarikciler') then
    return new;
  end if;

  -- Program upsert (insert ... on conflict do update) ile yazar: önce BEFORE INSERT çalışır ve önerilen satırı
  -- (excluded) değiştirir. Kayıt zaten varsa burada dokunulmaz; kurallar UPDATE aşamasında eski kayda göre uygulanır.
  if tg_op = 'INSERT' and exists (select 1 from public.docs d where d.col = new.col and d.id = new.id) then
    return new;
  end if;

  -- 1) Sunucu alanları
  foreach alan in array array['bhBelirsiz', 'bhFaturaKontrol', 'bhBelirsizGecmis'] loop
    if tg_op = 'UPDATE' and old.data ? alan then new.data := jsonb_set(new.data, array[alan], old.data->alan);
    else new.data := new.data - alan; end if;
  end loop;

  -- 2) Yönetici kararı
  if tg_op = 'INSERT' then
    new.data := new.data - 'bhBelirsizKarar';
    return new;
  end if;
  eski := case when jsonb_typeof(old.data->'bhBelirsizKarar') = 'object' then old.data->'bhBelirsizKarar' else '{}'::jsonb end;
  yeni := case when jsonb_typeof(new.data->'bhBelirsizKarar') = 'object' then new.data->'bhBelirsizKarar' else '{}'::jsonb end;
  sonuc := eski;  -- silinen kararlar geri konur
  for k, v in select j.key, j.value from jsonb_each(yeni) j loop
    continue when eski->k is not distinct from v;
    if yetki is null then yetki := public.akcan_rol(); end if;
    if yetki is distinct from 'yonetici' then
      raise exception 'AKCAN_YETKI: Belirsiz BizimHesap işlemi için karar yalnızca yönetici tarafından verilebilir.'
        using errcode = '42501';
    end if;
    karar := case when jsonb_typeof(v) = 'object' then v->>'karar' end;
    if karar is null or karar not in ('gonder', 'var') then
      raise exception 'AKCAN_BELIRSIZ: Geçersiz karar (%).', k using errcode = '22023';
    end if;
    e := null;
    select x into e from jsonb_array_elements(case when jsonb_typeof(old.data->'bhBelirsiz') = 'array' then old.data->'bhBelirsiz' else '[]'::jsonb end) x
      where x->>'kimlik' = k limit 1;
    if e is null then
      raise exception 'AKCAN_BELIRSIZ: Bu kimlikle belirsiz işlem yok (%).', k using errcode = '22023';
    end if;
    if (v->>'zaman') is distinct from (e->>'zaman') then
      raise exception 'AKCAN_BELIRSIZ: Karar güncel işleme ait değil; ekranı yenileyip tekrar deneyin (%).', k using errcode = '22023';
    end if;
    if karar = 'gonder' and coalesce(e->>'durum', '') <> 'bulunamadi' then
      raise exception 'AKCAN_BELIRSIZ: Otomatik kontrol bitmeden ve işlem BizimHesap''ta bulunamadan yeniden gönderim kararı verilemez (%).', k
        using errcode = '42501';
    end if;
    sonuc := sonuc || jsonb_build_object(k, jsonb_build_object('karar', karar, 'zaman', e->'zaman', 'eposta', eposta, 't', simdi));
    gecmis := gecmis || jsonb_build_array(jsonb_build_object('zaman', simdi, 'eposta', eposta, 'rol', yetki, 'kimlik', k,
      'karar', karar, 'tutar', e->'tutar', 'anahtar', e->'anahtar', 'durum', e->'durum'));
  end loop;

  if old.data ? 'bhBelirsizKarar' or sonuc <> '{}'::jsonb then
    new.data := jsonb_set(new.data, '{bhBelirsizKarar}', sonuc);
  else
    new.data := new.data - 'bhBelirsizKarar';
  end if;
  if jsonb_array_length(gecmis) > 0 then
    new.data := jsonb_set(new.data, '{bhBelirsizGecmis}',
      (case when jsonb_typeof(old.data->'bhBelirsizGecmis') = 'array' then old.data->'bhBelirsizGecmis' else '[]'::jsonb end) || gecmis);
  end if;
  return new;
end $$;

revoke all on function public.akcan_bh_belirsiz_koru() from public, anon, authenticated;
drop trigger if exists akcan_bh_belirsiz_koru on public.docs;
create trigger akcan_bh_belirsiz_koru before insert or update on public.docs
  for each row execute function public.akcan_bh_belirsiz_koru();
