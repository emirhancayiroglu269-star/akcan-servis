-- 029: Satış tek PostgreSQL işleminde (akcan_satis_kaydet).
--
-- Program yeni satışı bu fonksiyonla kaydeder. Tek işlem içinde:
--   1) Satış kimliğiyle kilit alınır; aynı kimlikle satış zaten varsa hiçbir şey yazılmaz, kayıtlı satış döner
--      (aynı isteğin tekrar gönderilmesi mükerrer satış ya da ikinci stok düşümü oluşturmaz).
--   2) Stok etkisi sunucuda kalemlerden hesaplanır (programdaki istenenEtki ile aynı kural: tip "parca", stokId dolu,
--      stok kartı "hizmet" değil; satış deposu).
--   3) Etkilenen stok kartları kimlik sırasıyla FOR UPDATE kilitlenir (iki kasa aynı ürünü aynı anda satarsa ikincisi
--      bekler, sonra güncel miktarı görür). Depodaki miktar yetmezse hiçbir şey yazılmaz (negatif stok yok).
--   4) Stok kartlarında miktar düşülür ve hareket eklenir; satış belgesi stok etkisiyle birlikte eklenir.
--   Herhangi bir adım hata verirse (yetki, stok, mevcut koruma tetikleyicileri) işlemin tamamı geri alınır.
--
-- Belge numarası aynı gün başka satışta kullanılmışsa sıradaki numara verilir (numara kilidiyle).
-- Yetki: yönetici ya da "satislar" yazma izni olan kullanıcı (024 kişi bazlı izinler); stok kartları satışın parçası
-- olarak güncellenir. Yazımlar çağıranın oturumuyla yapılır: 011–015 korumaları ve 028 sürüm kontrolü aynen çalışır.
-- Eski satış kayıtlarına, iptale, BizimHesap aktarımına dokunulmaz (bh-push satışı eskisi gibi alır).
-- Mevcut veriyi değiştirmez. Tekrar çalıştırılabilir. Geri dönüş: geri_donus/029_geri.sql
begin;

create or replace function public.akcan_satis_kaydet(p_satis jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $$
declare
  v_id text := p_satis->>'id';
  v_rol text := public.akcan_rol();
  v_depo text := nullif(btrim(coalesce(p_satis->>'depo', '')), '');
  v_mevcut jsonb;
  v_etki jsonb := '{}'::jsonb;
  v_adet jsonb := '{}'::jsonb;            -- stokId → toplam adet
  v_ids text[];
  v_kalem jsonb;
  v_sid text;
  v_n numeric;
  v_stok record;
  v_var numeric;
  v_eksik text[] := '{}';
  v_miktar jsonb;
  v_har jsonb;
  v_simdi bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint;
  v_no text := nullif(btrim(coalesce(p_satis->>'no', '')), '');
  v_onek text;
  v_sira int;
  v_veri jsonb;
  v_stoklar jsonb := '[]'::jsonb;
begin
  if v_rol is distinct from 'yonetici' and not ('satislar' = any(coalesce(private.akcan_kol_yaz(), '{}'))) then
    raise exception 'AKCAN_YETKI: Satış kaydetme yetkiniz yok.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_satis) is distinct from 'object' or v_id is null or v_id !~ '^[A-Za-z0-9_-]{6,64}$' then
    raise exception 'AKCAN_SATIS: Geçersiz satış kimliği.' using errcode = '22023';
  end if;
  if v_depo is null then raise exception 'AKCAN_SATIS: Satış deposu seçilmemiş.' using errcode = '22023'; end if;
  if coalesce(p_satis->>'iptal', 'false') = 'true' then
    raise exception 'AKCAN_SATIS: İptal edilmiş satış bu yolla kaydedilmez.' using errcode = '22023';
  end if;
  if jsonb_typeof(p_satis->'kalemler') is distinct from 'array' or jsonb_array_length(p_satis->'kalemler') = 0 then
    raise exception 'AKCAN_SATIS: Satışta kalem yok.' using errcode = '22023';
  end if;

  -- 1) Aynı satış ikinci kez gelirse: kayıtlı olanı döndür, hiçbir şey yazma
  perform pg_advisory_xact_lock(hashtextextended('akcan_satis:' || v_id, 0));
  select d.data into v_mevcut from public.docs d where d.col = 'satislar' and d.id = v_id;
  if found then
    return jsonb_build_object('tekrar', true, 'satis', v_mevcut, 'stoklar', '[]'::jsonb);
  end if;

  -- 2) Kalemlerin stok ihtiyacı (adetler stok kartı bazında toplanır)
  for v_kalem in select x from jsonb_array_elements(p_satis->'kalemler') x loop
    if jsonb_typeof(v_kalem) is distinct from 'object' then continue; end if;
    v_sid := nullif(btrim(coalesce(v_kalem->>'stokId', '')), '');
    if coalesce(v_kalem->>'tip', '') <> 'parca' or v_sid is null then continue; end if;
    v_n := public.akcan_bh_sayi(v_kalem->'adet');
    if v_n is null or v_n <= 0 then
      raise exception 'AKCAN_SATIS: Geçersiz adet (%).', coalesce(v_kalem->>'ad', v_sid) using errcode = '22023';
    end if;
    v_adet := jsonb_set(v_adet, array[v_sid], to_jsonb(coalesce((v_adet->>v_sid)::numeric, 0) + v_n));
  end loop;
  select coalesce(array_agg(k order by k), '{}') into v_ids from jsonb_object_keys(v_adet) k;

  -- 3) Stok kartlarını sırayla kilitle, miktarı kontrol et
  if exists (select 1 from unnest(v_ids) i where not exists (select 1 from public.docs d where d.col = 'stok' and d.id = i)) then
    raise exception 'AKCAN_SATIS: Satıştaki bir ürünün stok kartı bulunamadı; sayfayı yenileyip tekrar deneyin.' using errcode = '22023';
  end if;
  for v_stok in select d.id, d.data from public.docs d where d.col = 'stok' and d.id = any(v_ids) order by d.id for update loop
    if coalesce(v_stok.data->>'tur', '') = 'hizmet' then
      v_adet := v_adet - v_stok.id;     -- hizmet kartı stok tutmaz
      continue;
    end if;
    v_var := coalesce(public.akcan_bh_sayi(v_stok.data->'miktar'->v_depo), 0);
    v_n := (v_adet->>v_stok.id)::numeric;
    if v_var - v_n < 0 then
      v_eksik := v_eksik || format('%s: %s deposunda %s, istenen %s', coalesce(v_stok.data->>'ad', v_stok.id), v_depo,
                                   trim(to_char(v_var, 'FM999999990.###')), trim(to_char(v_n, 'FM999999990.###')));
    end if;
  end loop;
  if cardinality(v_eksik) > 0 then
    raise exception 'AKCAN_STOK_YETERSIZ: Yetersiz stok, satış kaydedilmedi. %', array_to_string(v_eksik, '; ') using errcode = '23514';
  end if;

  -- 4) Belge numarası: aynı numara başka satışta varsa sıradaki
  perform pg_advisory_xact_lock(hashtextextended('akcan_satis_no', 0));
  if v_no is null or exists (select 1 from public.docs d where d.col = 'satislar' and d.data->>'no' = v_no) then
    v_onek := coalesce(substring(v_no from '^(.*-)\d+$'),
                       'STS-' || to_char((now() at time zone 'Europe/Istanbul'), 'YYMMDD') || '-');
    select coalesce(max((substring(d.data->>'no' from length(v_onek) + 1))::int), 0) + 1 into v_sira
      from public.docs d where d.col = 'satislar' and left(d.data->>'no', length(v_onek)) = v_onek
       and substring(d.data->>'no' from length(v_onek) + 1) ~ '^\d{1,6}$';
    v_no := v_onek || lpad(v_sira::text, 2, '0');
  end if;

  -- 5) Stok düşümü ve hareket (kartın kendi sürümüyle: 028 kontrolü geçer, başka yazımı ezmez — satır kilitli)
  for v_stok in select d.id, d.data from public.docs d where d.col = 'stok' and d.id in (select jsonb_object_keys(v_adet)) order by d.id loop
    v_n := (v_adet->>v_stok.id)::numeric;
    v_miktar := case when jsonb_typeof(v_stok.data->'miktar') = 'object' then v_stok.data->'miktar' else '{}'::jsonb end;
    v_miktar := jsonb_set(v_miktar, array[v_depo], to_jsonb(trim_scale(round(coalesce(public.akcan_bh_sayi(v_miktar->v_depo), 0) - v_n, 3))));
    v_har := jsonb_build_array(jsonb_build_object('t', v_simdi, 'depo', v_depo, 'degisim', -v_n, 'aciklama', 'Satış ' || v_no))
             || coalesce((select jsonb_agg(a.h order by a.o) from jsonb_array_elements(
                  case when jsonb_typeof(v_stok.data->'hareketler') = 'array' then v_stok.data->'hareketler' else '[]'::jsonb end) with ordinality a(h, o)
                  where a.o <= 79), '[]'::jsonb);
    update public.docs set data = v_stok.data || jsonb_build_object('miktar', v_miktar, 'hareketler', v_har, 'guncelleme', v_simdi, '_istemci', 2)
     where col = 'stok' and id = v_stok.id;
    v_etki := jsonb_set(v_etki, array[v_stok.id || '|' || v_depo], to_jsonb(v_n));
  end loop;

  -- 6) Satış belgesi (stok etkisiyle tek kayıt)
  -- BizimHesap ve sunucu alanları programdan gelemez (bh-push yazar); yeni satış her zaman "gönderilecek" başlar
  v_veri := (select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb) from jsonb_each(p_satis) e
              where e.key not like 'bh%' and e.key not in ('_surum', '_istemci', 'tahsilatGecmisi'))
            || jsonb_build_object('id', v_id, 'no', v_no, 'stokEtkisi', v_etki, 'iptal', false, 'bhAktarildi', false,
            'guncelleme', v_simdi, '_istemci', 2);
  if not (v_veri ? 'tarih') then v_veri := v_veri || jsonb_build_object('tarih', v_simdi); end if;
  insert into public.docs (col, id, data) values ('satislar', v_id, v_veri);

  if v_rol = 'yonetici' or 'stok' = any(coalesce(private.akcan_kol_oku(), '{}')) then
    select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'data', d.data)), '[]'::jsonb) into v_stoklar
      from public.docs d where d.col = 'stok' and d.id = any(v_ids);
  end if;
  return jsonb_build_object('tekrar', false,
    'satis', (select d.data from public.docs d where d.col = 'satislar' and d.id = v_id),
    'stoklar', v_stoklar);
end;
$$;

revoke all on function public.akcan_satis_kaydet(jsonb) from public, anon;
grant execute on function public.akcan_satis_kaydet(jsonb) to authenticated;
comment on function public.akcan_satis_kaydet(jsonb) is '029: satış + stok düşümü + hareket tek işlemde; tekrar gönderim güvenli; negatif stok yok.';

commit;
