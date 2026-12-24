-- 038: İşlem geçmişinde BizimHesap senkron gürültüsü. bh-pull 5 dakikada bir ayarlar/senkron kaydını sunucu olarak
-- günceller (son, not, urun, musteri) ve 035'teki "sunucunun ayarlar yazımları kaydedilir" istisnası her çalışmayı
-- kaydediyordu. Yalnız bu rutin başarılı güncelleme hariç tutulur; senkron hataları artık 'entegrasyon / hata'
-- olarak kaydedilir. Tetikleyici, tablo, yetkiler, temizlik ve eski denetim kayıtları değişmez; diğer ayarlar
-- kayıtları (bh, bhhareket, genel, istemci, kullanicilar) ve belge/stok denetimleri aynen kalır.
begin;

create or replace function private.akcan_denetim_docs()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $$
declare
  k record;
  o jsonb := case when tg_op in ('UPDATE', 'DELETE') then old.data else null end;
  n jsonb := case when tg_op in ('INSERT', 'UPDATE') then new.data else null end;
  v_col text := coalesce(new.col, old.col);
  v_id text := coalesce(new.id, old.id);
  v_tur text := 'kayit';
  v_seviye text := 'bilgi';
  v_islem text := case tg_op when 'INSERT' then 'ekleme' when 'UPDATE' then 'degistirme' else 'silme' end;
  v_mesaj text;
  v_ayr jsonb := '{}'::jsonb;
  v_alanlar text[];
  v_stok jsonb;
  v_sunucu boolean;
begin
  if pg_trigger_depth() > 1 then return null; end if;      -- tetikleyici içi yazımlar (maliyet fişi vb.)
  if v_col in ('maliyet', 'carigizli') and tg_op <> 'DELETE' then return null; end if; -- yardımcı kayıtlar
  select * into k from private.akcan_denetim_kisi();
  v_sunucu := k.jwt_rol <> 'authenticated';

  -- Değişen üst alanlar (gürültü alanları hariç)
  select coalesce(array_agg(x order by x), '{}') into v_alanlar from (
    select key x from jsonb_each(coalesce(n, '{}'::jsonb)) where coalesce(o, '{}'::jsonb)->key is distinct from value
    union select key from jsonb_each(coalesce(o, '{}'::jsonb)) where not (coalesce(n, '{}'::jsonb) ? key)
  ) z where x not in ('guncelleme', '_surum', '_istemci', '_islem', 'hareketler');
  if tg_op = 'UPDATE' and cardinality(v_alanlar) = 0 then return null; end if; -- içerik değişmemiş
  if cardinality(v_alanlar) > 0 and tg_op = 'UPDATE' then v_ayr := v_ayr || jsonb_build_object('alanlar', to_jsonb(v_alanlar[1:30])); end if;

  -- 038: BizimHesap otomatik senkronunun rutin başarılı güncellemesi (ayarlar/senkron, tamam → tamam,
  -- yalnız son/not/urun/musteri değişmiş) kaydedilmez. Hata, düzelme, ekleme/silme, başka alan değişimi ve
  -- kullanıcı yazımları kaydedilmeye devam eder.
  if v_sunucu and tg_op = 'UPDATE' and v_col = 'ayarlar' and v_id = 'senkron'
     and coalesce(n->>'durum', '') = 'tamam' and coalesce(o->>'durum', '') = 'tamam'
     and v_alanlar <@ array['son', 'not', 'urun', 'musteri']::text[] then
    return null;
  end if;

  if tg_op = 'DELETE' then
    v_tur := 'silme'; v_seviye := 'uyari'; v_mesaj := 'Kayıt silindi';
  elsif coalesce(n->>'durum', '') = 'İptal' and coalesce(o->>'durum', '') <> 'İptal'
        or coalesce(n->>'iptal', '') = 'true' and coalesce(o->>'iptal', '') <> 'true' then
    v_tur := 'iptal'; v_seviye := 'uyari';
    v_mesaj := 'İptal edildi' || coalesce(': ' || nullif(left(coalesce(n->>'iptalGerekce', n->>'iptalNeden', ''), 300), ''), '');
  elsif o is not null and coalesce(n->>'durum', '') is distinct from coalesce(o->>'durum', '') and n ? 'durum' then
    v_tur := 'durum'; v_mesaj := coalesce(o->>'durum', '-') || ' → ' || coalesce(n->>'durum', '-');
  end if;
  if n ? 'durum' or o ? 'durum' then v_ayr := v_ayr || jsonb_strip_nulls(jsonb_build_object('durum_once', o->'durum', 'durum_sonra', n->'durum')); end if;

  -- Stok kartı miktar farkı (depo bazında)
  if v_col = 'stok' and (coalesce(o->'miktar', '{}'::jsonb) is distinct from coalesce(n->'miktar', '{}'::jsonb)) then
    select jsonb_object_agg(d, coalesce(public.akcan_bh_sayi(n->'miktar'->d), 0) - coalesce(public.akcan_bh_sayi(o->'miktar'->d), 0)) into v_stok
      from (select jsonb_object_keys(coalesce(n->'miktar', '{}'::jsonb)) d union select jsonb_object_keys(coalesce(o->'miktar', '{}'::jsonb))) z
     where coalesce(public.akcan_bh_sayi(n->'miktar'->d), 0) <> coalesce(public.akcan_bh_sayi(o->'miktar'->d), 0);
    if v_stok is not null then
      v_ayr := v_ayr || jsonb_build_object('stok_fark', v_stok);
      if v_tur = 'kayit' then v_tur := 'stok'; v_mesaj := coalesce(n->>'ad', o->>'ad', v_id); end if;
    end if;
  end if;

  -- BizimHesap aktarım hatası / belirsiz durum (sunucu ya da kullanıcı yazımı)
  if nullif(btrim(coalesce(n->>'bhHata', '')), '') is not null and coalesce(n->>'bhHata', '') is distinct from coalesce(o->>'bhHata', '') then
    v_tur := 'entegrasyon'; v_seviye := 'hata'; v_mesaj := 'BizimHesap aktarım hatası: ' || left(n->>'bhHata', 300);
  elsif coalesce(n->>'bhBelirsiz', '') not in ('', 'false') and coalesce(n->>'bhBelirsiz', '') is distinct from coalesce(o->>'bhBelirsiz', '') then
    v_tur := 'entegrasyon'; v_seviye := 'uyari'; v_mesaj := 'BizimHesap aktarımı belirsiz, kontrol gerekiyor';
  end if;

  -- 038: BizimHesap senkron hatası hata seviyesinde (İşlem geçmişinde hata filtresinde görünür)
  if v_col = 'ayarlar' and v_id = 'senkron' and coalesce(n->>'durum', '') = 'hata' then
    v_tur := 'entegrasyon'; v_seviye := 'hata'; v_mesaj := 'BizimHesap senkron hatası: ' || left(coalesce(n->>'not', ''), 300);
  end if;

  -- Sunucu yazımlarından yalnız önemli olanlar
  if v_sunucu and not (tg_op = 'DELETE' or v_col = 'ayarlar' or v_tur = 'entegrasyon') then return null; end if;

  insert into private.akcan_denetim (kaynak, tur, seviye, kim, eposta, rol, col, belge, belge_no, islem, mesaj, ayrinti)
  values ('veritabani', v_tur, v_seviye, case when v_sunucu then null else k.kim end, case when v_sunucu then null else k.eposta end,
          case when v_sunucu then 'sunucu' else k.rol end, v_col, v_id, nullif(coalesce(n->>'no', o->>'no'), ''), v_islem,
          left(v_mesaj, 500), nullif(v_ayr, '{}'::jsonb));
  return null;
exception when others then
  return null; -- denetim kaydı hiçbir koşulda asıl kaydı engellemez
end;
$$;
revoke all on function private.akcan_denetim_docs() from public, anon, authenticated;

commit;
