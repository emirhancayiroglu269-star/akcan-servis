-- 039: BizimHesap ekstre senkronu ve sunucu kaynaklı veri değişiklikleri için işlem geçmişi.
--  1) ayarlar/bhhareket'in rutin durum güncellemesi (bh-hareket her 5 dakikada; bh-pull ve bh-push sayaç/bekleme)
--     kaydedilmez. Hata, istek sınırı, okunamayan cari, silme güvenliği uyarısı ve düzelme kaydedilir
--     ('entegrasyon' / 'hata' ya da 'uyari').
--  2) Sunucudan (BizimHesap senkronu) gelen gerçek veri değişiklikleri artık kaydedilir: ürün/stok kartı ekleme ve
--     değişikliği (stok farkıyla), cari, tedarikçi, BizimHesap satış/tahsilat hareketi. 035'te bunlar hiç
--     kaydedilmiyordu; silmeler zaten kaydediliyordu. İçeriği değişmeyen yeniden yazımlar kaydedilmez.
-- Tetikleyici, tablo, yetkiler, temizlik ve eski denetim kayıtları değişmez. Kullanıcı yazımları aynen.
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

  -- 039: BizimHesap ekstre senkronunun (bh-hareket; bh-pull ve bh-push sayaç/bekleme) rutin durum güncellemesi
  -- (ayarlar/bhhareket) kaydedilmez: yalnız sayaç, imleç, ilerleme, son çalışma, bakiye eşlemesi ve çalışma özeti
  -- değişmiş; durum "tamam", hata/uyarı listesi boş, istek sınırında değil. Hata, uyarı, istek sınırı, bekleme
  -- değişimi, düzelme, ekleme/silme, başka alan değişimi ve kullanıcı yazımları kaydedilir.
  if v_sunucu and tg_op = 'UPDATE' and v_col = 'ayarlar' and v_id = 'bhhareket'
     and v_alanlar <@ array['son', 'imlec', 'okunan', 'yazilan', 'silinen', 'kalan', 'sayac', 'perakendeSon', 'bakiye',
                             'faturaKontrolSon', 'calisma', 'sonBasarili', 'tekrar']::text[]
     and coalesce(n->>'durum', 'tamam') = 'tamam' and coalesce(o->>'durum', 'tamam') = 'tamam'
     and coalesce(n->>'sinirda', 'false') <> 'true'
     and coalesce(jsonb_array_length(case when jsonb_typeof(n->'hatalar') = 'array' then n->'hatalar' end), 0) = 0
     and coalesce(jsonb_array_length(case when jsonb_typeof(n->'uyarilar') = 'array' then n->'uyarilar' end), 0) = 0 then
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

  -- 039: BizimHesap ekstre senkronu hata / istek sınırı / uyarı
  if v_col = 'ayarlar' and v_id = 'bhhareket' and n is not null then
    if coalesce(n->>'durum', '') = 'hata' then
      v_tur := 'entegrasyon'; v_seviye := 'hata'; v_mesaj := 'BizimHesap ekstre senkronu hatası: ' || left(coalesce(n->>'hata', ''), 300);
    elsif coalesce(n->>'sinirda', 'false') = 'true' then
      v_tur := 'entegrasyon'; v_seviye := 'uyari'; v_mesaj := 'BizimHesap ekstre istek sınırına takıldı; okuma bir saat ertelendi';
    elsif coalesce(jsonb_array_length(case when jsonb_typeof(n->'hatalar') = 'array' then n->'hatalar' end), 0) > 0 then
      v_tur := 'entegrasyon'; v_seviye := 'uyari';
      v_mesaj := 'BizimHesap ekstresi okunamayan cari: ' || jsonb_array_length(n->'hatalar') || ' (' || left(n->'hatalar'->>0, 250) || ')';
    elsif coalesce(jsonb_array_length(case when jsonb_typeof(n->'uyarilar') = 'array' then n->'uyarilar' end), 0) > 0 then
      v_tur := 'entegrasyon'; v_seviye := 'uyari'; v_mesaj := 'BizimHesap ekstre senkronu uyarısı: ' || left(n->'uyarilar'->>0, 300);
    elsif o is not null and (coalesce(o->>'durum', '') = 'hata' or coalesce(o->>'sinirda', 'false') = 'true'
          or coalesce(jsonb_array_length(case when jsonb_typeof(o->'hatalar') = 'array' then o->'hatalar' end), 0) > 0) then
      v_tur := 'durum'; v_mesaj := 'BizimHesap ekstre senkronu normale döndü';
    end if;
  end if;

  -- Sunucu yazımlarından yalnız önemli olanlar. 039: BizimHesap'tan gelen gerçek veri değişiklikleri de kaydedilir —
  -- ürün/stok kartı, cari, tedarikçi ve BizimHesap satış/tahsilat hareketi (ekleme ve içerik değişikliği; içeriği
  -- değişmeyen yeniden yazım zaten yukarıda atlanır).
  if v_sunucu and not (tg_op = 'DELETE' or v_col in ('ayarlar', 'stok', 'musteriler', 'tedarikciler', 'bhhareket') or v_tur = 'entegrasyon') then return null; end if;
  if v_sunucu and v_mesaj is null and v_col in ('stok', 'musteriler', 'tedarikciler', 'bhhareket') then
    v_mesaj := 'BizimHesap senkronu: ' || case tg_op when 'INSERT' then 'yeni kayıt' else 'güncelleme' end
               || coalesce(' · ' || nullif(left(coalesce(n->>'ad', n->>'musteriAd', ''), 120), ''), '');
  end if;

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
