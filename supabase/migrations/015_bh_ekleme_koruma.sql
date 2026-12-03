-- C-8: programdan YENİ kayıt eklenirken BizimHesap'a ait sunucu alanlarının korunması (03.12.2026).
-- Ön koşul: yok (bağımsız). 009–014'e dokunmaz; eski migration'ları değiştirmez. Geri dönüş: geri_donus/015_geri.sql
--
-- Sorun: 010 (alan koruması), 011 (iptal/silme yetkisi) ve 012 (tahsilat yetkisi) yalnızca UPDATE/DELETE'te
-- çalışır. Programdan gelen yeni bir kayıt (INSERT) başka bir belgenin BizimHesap kimliğini (bhGuid) ya da
-- gönderilmiş-tahsilat listesini taşıyabiliyordu; bh-push bu kayıt üzerinden o belgeyi/tahsilatı BizimHesap'ta
-- iptal ettirebilirdi.
--
-- Kural (yalnızca 'authenticated' = programdan giriş yapmış kullanıcı, yönetici dahil; sunucu işleri — service_role:
-- bh-push, bh-pull, yedek — etkilenmez; yalnızca satislar, isemirleri, alislar, musteriler, tedarikciler):
--   * Kayıt zaten varsa hiçbir şey yapılmaz. Program upsert (insert ... on conflict do update) ile yazar; önce
--     BEFORE INSERT çalışır. Mevcut kayıtta korumayı UPDATE aşamasındaki 010/011/012 yapar (014 ile aynı kural).
--   * Gerçekten yeni kayıtta:
--     1) Başka kayda işaret eden kimlik ve para alanları DOLU gelirse ekleme reddedilir (AKCAN_BH_EKLEME):
--        bhGuid, bhUrl, bhGonderilenTahsilat, bhGonderilenOdeme, bhGonderilenOdemeler,
--        bhIptalEdilenTahsilat, bhIptalEdilenOdeme.
--        "Dolu": null, false, boş metin, boş liste ve boş nesne dışındaki her değer. Program yeni kayıtta bu alanları
--        hiç göndermez; boş/null gelirse yalnızca kaldırılır.
--     2) Yalnızca sunucunun yazdığı durum alanları kaldırılır: bhFaturali, bhGonderim, bhBelgeOzet, bhKilit,
--        bhYarim, bhUyari, bhYenidenGonder, tahsilatGecmisi.
--     3) tahsilatlar / odemeler satırlarındaki bhAktarildi ve bhGuid işaretleri kaldırılır (satır kendisi kalır).
--   * 014'ün alanları (bhBelirsiz, bhFaturaKontrol, bhBelirsizGecmis, bhBelirsizKarar) 014'te temizlenir.
-- Mevcut kayıtlara dokunulmaz (yalnızca yeni satırın değerleri ayarlanır).

create or replace function public.akcan_bh_ekleme_koru() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  rol text := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'role', '');
  alan text;
  v jsonb;
  satir_alan text;
  kimlik_alanlari text[] := array['bhGuid', 'bhUrl', 'bhGonderilenTahsilat', 'bhGonderilenOdeme', 'bhGonderilenOdemeler',
                                  'bhIptalEdilenTahsilat', 'bhIptalEdilenOdeme'];
  durum_alanlari text[] := array['bhFaturali', 'bhGonderim', 'bhBelgeOzet', 'bhKilit', 'bhYarim', 'bhUyari',
                                 'bhYenidenGonder', 'tahsilatGecmisi'];
begin
  if rol <> 'authenticated' or new.col not in ('satislar', 'isemirleri', 'alislar', 'musteriler', 'tedarikciler') then
    return new;
  end if;
  -- Kayıt varsa (upsert): kurallar UPDATE aşamasında 010/011/012 ile uygulanır
  if exists (select 1 from public.docs d where d.col = new.col and d.id = new.id) then
    return new;
  end if;

  -- 1) Kimlik ve para alanları: doluysa ret, boşsa kaldır
  foreach alan in array kimlik_alanlari loop
    v := new.data->alan;
    if v is not null and not (
         jsonb_typeof(v) = 'null'
      or v = 'false'::jsonb
      or v = '""'::jsonb
      or v = '[]'::jsonb
      or v = '{}'::jsonb) then
      raise exception 'AKCAN_BH_EKLEME: Yeni kayıt BizimHesap alanı (%) taşıyamaz; bu alanı yalnızca sunucu yazar (%/%).', alan, new.col, new.id
        using errcode = '42501';
    end if;
    new.data := new.data - alan;
  end loop;

  -- 2) Sunucu durum alanları
  foreach alan in array durum_alanlari loop
    new.data := new.data - alan;
  end loop;

  -- 3) Satır işaretleri
  foreach satir_alan in array array['tahsilatlar', 'odemeler'] loop
    if jsonb_typeof(new.data->satir_alan) = 'array' then
      new.data := jsonb_set(new.data, array[satir_alan], coalesce((
        select jsonb_agg(case when jsonb_typeof(x) = 'object' then x - 'bhAktarildi' - 'bhGuid' else x end order by o)
        from jsonb_array_elements(new.data->satir_alan) with ordinality as e(x, o)), '[]'::jsonb));
    end if;
  end loop;
  return new;
end $$;

revoke all on function public.akcan_bh_ekleme_koru() from public, anon, authenticated;
drop trigger if exists akcan_bh_ekleme_koru on public.docs;
create trigger akcan_bh_ekleme_koru before insert on public.docs
  for each row execute function public.akcan_bh_ekleme_koru();
