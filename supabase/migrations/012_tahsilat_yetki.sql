-- Tahsilat ve ödeme kayıtları için sunucu tarafı yetki ve denetim izi (K-1, 02.12.2026).
-- Ön koşul: 009 (akcan_rol yalnızca kayıtlı kullanıcı listesine göre rol verir), 010 ve 011 uygulanmış olmalı.
-- Mevcut migration'lara dokunmaz; bağımsızdır. Geri dönüş: geri_donus/012_geri.sql
--
-- Kapsam (programdan, giriş yapmış kullanıcı 'authenticated' ile yapılan yazımlar; sunucu işleri etkilenmez):
--   satislar, isemirleri   → tahsilatlar   (BizimHesap'a gidenler: bhGonderilenTahsilat)
--   alislar                → odemeler      (bhGonderilenOdeme)
--   musteriler, tedarikciler → odemeler    (bhGonderilenOdemeler)
-- Bir kayıt satırı "t" (oluşturma zamanı) ile tanınır. İşlem türleri:
--   ekleme   : yeni satır                      → herkes (rolün kayda yazma yetkisi varsa)
--   silme    : BizimHesap'a gitmemiş satır silindi
--   iptal    : BizimHesap'a gitmiş satır silindi (bh-push BizimHesap'ta tahsilatı iptal eder)
--   duzeltme : satırın tutarı / yöntemi / kasası / zamanı değişti (BizimHesap'ta eskisi iptal, yenisi eklenir)
-- Kurallar:
--   * silme, iptal, duzeltme yalnızca yönetici (akcan_rol(), kayıtlı kullanıcı listesi). Aksi halde işlem
--     reddedilir ve kayıt hiç değişmez (AKCAN_TAHSILAT_YETKI).
--   * Faturalaşmış belgede BizimHesap'a gitmiş tahsilat/ödeme programdan iptal edilemez ve düzeltilemez,
--     yönetici dahil (AKCAN_FATURALI_TAHSILAT). İşlem BizimHesap'ta yapılmalı.
--   * Her ekleme/silme/iptal/düzeltme, kim-ne-zaman bilgisiyle data.tahsilatGecmisi listesine sunucu
--     tarafından eklenir. Bu liste ve bh-push'un tuttuğu iptal kayıtları programdan değiştirilemez.

create or replace function public.akcan_sayi(v jsonb) returns numeric
language plpgsql immutable set search_path = public as $$
declare s text;
begin
  if v is null or jsonb_typeof(v) = 'null' then return 0; end if;
  if jsonb_typeof(v) = 'number' then return (v #>> '{}')::numeric; end if;
  s := regexp_replace(v #>> '{}', '(TL|\s)', '', 'gi');
  if s = '' then return 0; end if;
  if position(',' in s) > 0 then s := replace(replace(s, '.', ''), ',', '.'); end if;
  return s::numeric;
exception when others then
  return null;
end $$;
revoke all on function public.akcan_sayi(jsonb) from public, anon;
grant execute on function public.akcan_sayi(jsonb) to authenticated, service_role;

create or replace function public.akcan_tahsilat_koru() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  rol text := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'role', '');
  eposta text := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'email', '');
  yetki text;
  alan text;
  gonderilen_alan text;
  korunan text[];
  k text;
  faturali boolean;
  eski jsonb;
  yeni jsonb;
  gonderilen jsonb;
  e jsonb;
  n jsonb;
  tur text;
  gitti boolean;
  gecmis jsonb := '[]'::jsonb;
begin
  if rol <> 'authenticated' then return new; end if;

  if old.col in ('satislar', 'isemirleri') then
    alan := 'tahsilatlar'; gonderilen_alan := 'bhGonderilenTahsilat';
    korunan := array['tahsilatGecmisi', 'bhIptalEdilenTahsilat'];
  elsif old.col = 'alislar' then
    alan := 'odemeler'; gonderilen_alan := 'bhGonderilenOdeme';
    korunan := array['tahsilatGecmisi', 'bhIptalEdilenOdeme'];
  elsif old.col in ('musteriler', 'tedarikciler') then
    alan := 'odemeler'; gonderilen_alan := 'bhGonderilenOdemeler';
    korunan := array['tahsilatGecmisi'];
  else
    return new;
  end if;

  -- Denetim izi ve iptal kayıtları yalnızca sunucuya ait: programın gönderdiği değer yok sayılır
  foreach k in array korunan loop
    if old.data ? k then new.data := jsonb_set(new.data, array[k], old.data->k);
    else new.data := new.data - k; end if;
  end loop;

  eski := case when jsonb_typeof(old.data->alan) = 'array' then old.data->alan else '[]'::jsonb end;
  yeni := case when jsonb_typeof(new.data->alan) = 'array' then new.data->alan else '[]'::jsonb end;
  if eski = yeni then return new; end if;

  yetki := public.akcan_rol();
  faturali := coalesce(old.data->>'bhFaturali', 'false') = 'true';
  gonderilen := case when jsonb_typeof(old.data->gonderilen_alan) = 'array' then old.data->gonderilen_alan else '[]'::jsonb end;

  -- Mevcut satırlar: silindi mi, değişti mi?
  for e in select value from jsonb_array_elements(eski) loop
    select value into n from jsonb_array_elements(yeni) where value->>'t' = e->>'t' limit 1;
    if n is null then
      tur := 'silme';
    elsif public.akcan_sayi(e->'tutar') is distinct from public.akcan_sayi(n->'tutar')
       or coalesce(e->>'yontem', '') <> coalesce(n->>'yontem', '')
       or coalesce(e->>'kasaId', '') <> coalesce(n->>'kasaId', '') then
      tur := 'duzeltme';
    else
      continue;
    end if;
    gitti := coalesce(e->>'bhAktarildi', 'false') = 'true'
      or exists (select 1 from jsonb_array_elements(gonderilen) g where split_part(g->>'anahtar', '|', 1) = e->>'t');
    if tur = 'silme' and gitti then tur := 'iptal'; end if;

    if yetki <> 'yonetici' then
      raise exception 'AKCAN_TAHSILAT_YETKI: Tahsilat/ödeme silme, iptal ve düzeltme için yönetici yetkisi gerekir.'
        using errcode = '42501';
    end if;
    if faturali and gitti then
      raise exception 'AKCAN_FATURALI_TAHSILAT: Faturalaşmış belgenin BizimHesap''a gitmiş tahsilatı programdan iptal edilemez veya düzeltilemez. İşlemi BizimHesap''ta yapın.'
        using errcode = '42501';
    end if;
    gecmis := gecmis || jsonb_build_object('zaman', (extract(epoch from clock_timestamp()) * 1000)::bigint,
      'eposta', eposta, 'rol', yetki, 'tur', tur, 'once', e, 'sonra', n);
    n := null;
  end loop;

  -- Yeni satırlar (ekleme): denetim izine yazılır
  for n in select value from jsonb_array_elements(yeni) loop
    if not exists (select 1 from jsonb_array_elements(eski) x where x->>'t' = n->>'t') then
      gecmis := gecmis || jsonb_build_object('zaman', (extract(epoch from clock_timestamp()) * 1000)::bigint,
        'eposta', eposta, 'rol', yetki, 'tur', 'ekleme', 'once', null, 'sonra', n);
    end if;
  end loop;

  if jsonb_array_length(gecmis) > 0 then
    new.data := jsonb_set(new.data, '{tahsilatGecmisi}',
      (case when jsonb_typeof(old.data->'tahsilatGecmisi') = 'array' then old.data->'tahsilatGecmisi' else '[]'::jsonb end) || gecmis);
  end if;
  return new;
end $$;

revoke all on function public.akcan_tahsilat_koru() from public, anon, authenticated;
drop trigger if exists akcan_tahsilat_koru on public.docs;
create trigger akcan_tahsilat_koru before update on public.docs
  for each row execute function public.akcan_tahsilat_koru();
