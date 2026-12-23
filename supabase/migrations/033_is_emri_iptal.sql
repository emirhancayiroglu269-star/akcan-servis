-- 033: İş emri fiziksel silinmez; gerekçeli iptal + ters stok hareketi tek işlemde.
-- Önce: programdaki "Sil" önce belgeyi siliyor, sonra stoğu ayrı yazımlarla geri yüklüyordu; ikinci adım başarısız olursa
-- belge yok ama stok düşük kalıyordu, iz de kalmıyordu.
--  * akcan_is_emri_kaydet (032) genişletildi: iş emri "İptal"e geçerken gerekçe zorunlu (AKCAN_IPTAL_GEREKCE); iptal eden
--    ve zaman sunucuda yazılır; iptal geri alınırsa bilgi iptalGecmisi'ne taşınır. Stok etkisi sıfırlanır → düşülen parçalar
--    aynı işlemde depoya geri eklenir; stok kartına "İş emri iptali <no>" hareketi (+ adet) yazılır.
--  * Kritik belgeler (iş emri, satış, alış) giriş yapmış kullanıcı tarafından silinemez (AKCAN_SILME). Programda satış/alış
--    silme yolu zaten yok; iş emri "Sil" düğmesi "İptal et" oldu. Eski sürüm cihazların silme isteği de reddedilir.
--    Sunucu (service_role) bakım işleri etkilenmez. Mevcut kayıtlara dokunulmaz.
begin;

create or replace function public.akcan_is_emri_kaydet(p_is jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $$
declare
  v_id text := p_is->>'id';
  v_rol text := public.akcan_rol();
  v_islem text := nullif(p_is->>'_islem', '');
  v_eski jsonb;
  v_depo text;
  v_kapali boolean;
  v_yeni jsonb := '{}'::jsonb;
  v_onceki jsonb;
  v_fark jsonb := '{}'::jsonb;
  v_kalem jsonb;
  v_sid text;
  v_key text;
  v_n numeric;
  v_ids text[];
  v_stok record;
  v_miktar jsonb;
  v_har jsonb;
  v_k text;
  v_d numeric;
  v_dp text;
  v_simdi bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint;
  v_no text := coalesce(p_is->>'no', '');
  v_eksi jsonb := '[]'::jsonb;
  v_stoklar jsonb := '[]'::jsonb;
  v_veri jsonb;
  v_claims jsonb := coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb;
  v_kim text;
  v_iptal_eski boolean;
  v_iptal_yeni boolean;
  v_ger text;
  v_gecmis jsonb;
begin
  if v_rol is distinct from 'yonetici' and not ('isemirleri' = any(coalesce(private.akcan_kol_yaz(), '{}'))) then
    raise exception 'AKCAN_YETKI: İş emri kaydetme yetkiniz yok.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_is) is distinct from 'object' or v_id is null or v_id !~ '^[A-Za-z0-9_-]{6,64}$' then
    raise exception 'AKCAN_IS: Geçersiz iş emri kimliği.' using errcode = '22023';
  end if;
  if p_is ? 'kalemler' and jsonb_typeof(p_is->'kalemler') is distinct from 'array' then
    raise exception 'AKCAN_IS: Kalemler geçersiz.' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('akcan_is:' || v_id, 0));
  select d.data into v_eski from public.docs d where d.col = 'isemirleri' and d.id = v_id for update;

  -- Tekrar gönderim: bu deneme zaten yazılmış
  if v_islem is not null and v_eski is not null and v_eski->>'_islem' = v_islem then
    return jsonb_build_object('tekrar', true, 'is', v_eski, 'stoklar', '[]'::jsonb, 'eksi', '[]'::jsonb);
  end if;

  -- Depo: iş emrindeki, yoksa ayarlardaki ilk depo (programdaki kuralla aynı)
  v_depo := nullif(btrim(coalesce(p_is->>'depo', '')), '');
  if v_depo is null then
    select nullif(btrim(split_part(coalesce(d.data->>'depolar', ''), ',', 1)), '') into v_depo
      from public.docs d where d.col = 'ayarlar' and d.id = 'genel';
    v_depo := coalesce(v_depo, 'Depo');
  end if;

  -- İstenen etki (yalnız kapalı iş emrinde)
  v_kapali := coalesce(p_is->>'durum', '') in ('Tamamlandı', 'Teslim Edildi');
  if v_kapali then
    for v_kalem in select x from jsonb_array_elements(coalesce(p_is->'kalemler', '[]'::jsonb)) x loop
      if jsonb_typeof(v_kalem) is distinct from 'object' then continue; end if;
      v_sid := nullif(btrim(coalesce(v_kalem->>'stokId', '')), '');
      if coalesce(v_kalem->>'tip', '') <> 'parca' or v_sid is null then continue; end if;
      if exists (select 1 from public.docs d where d.col = 'stok' and d.id = v_sid and d.data->>'tur' = 'hizmet') then continue; end if;
      v_key := v_sid || '|' || v_depo;
      v_n := coalesce(public.akcan_bh_sayi(v_kalem->'adet'), 0);
      v_yeni := jsonb_set(v_yeni, array[v_key], to_jsonb(trim_scale(round(coalesce((v_yeni->>v_key)::numeric, 0) + v_n, 2))));
    end loop;
  end if;

  -- Önceki etki satırın kendisinden; fark = yeni - önceki
  v_onceki := case when jsonb_typeof(v_eski->'stokEtkisi') = 'object' then v_eski->'stokEtkisi' else '{}'::jsonb end;
  for v_k in select k from jsonb_object_keys(v_yeni) k union select k from jsonb_object_keys(v_onceki) k loop
    v_d := round(coalesce(public.akcan_bh_sayi(v_yeni->v_k), 0) - coalesce(public.akcan_bh_sayi(v_onceki->v_k), 0), 2);
    if v_d <> 0 then v_fark := jsonb_set(v_fark, array[v_k], to_jsonb(trim_scale(v_d))); end if;
  end loop;

  -- 1) İş emri (028 sürüm kontrolü ve diğer koruma tetikleyicileri burada çalışır)
  v_veri := (p_is - '_islem') || jsonb_build_object('id', v_id, 'stokEtkisi', v_yeni, '_istemci', 2, 'guncelleme', v_simdi)
            || case when v_islem is null then '{}'::jsonb else jsonb_build_object('_islem', v_islem) end;
  -- İptal: gerekçe zorunlu; kim ve ne zaman sunucuda yazılır, programdan gelen iptal alanları kullanılmaz.
  -- İptal geri alınırsa önceki iptal bilgisi iptalGecmisi'ne taşınır. (İptal yetkisi ve faturalı belge kuralı 024
  -- akcan_bh_yetki_koru tetikleyicisinde, çağıranın kimliğiyle uygulanır.)
  v_iptal_eski := coalesce(v_eski->>'durum', '') = 'İptal';
  v_iptal_yeni := coalesce(p_is->>'durum', '') = 'İptal';
  v_kim := coalesce((select u.email from auth.users u where u.id::text = v_claims->>'sub'), nullif(v_claims->>'email', ''), nullif(v_claims->>'sub', ''), 'sunucu');
  v_gecmis := case when jsonb_typeof(v_eski->'iptalGecmisi') = 'array' then v_eski->'iptalGecmisi' else '[]'::jsonb end;
  v_veri := v_veri - 'iptalGerekce' - 'iptalEden' - 'iptalTarih' - 'iptalGecmisi';
  if v_iptal_yeni and not v_iptal_eski then
    v_ger := left(nullif(btrim(coalesce(p_is->>'iptalGerekce', '')), ''), 500);
    if v_ger is null or char_length(v_ger) < 3 then
      raise exception 'AKCAN_IPTAL_GEREKCE: İptal gerekçesi yazın (en az 3 karakter).' using errcode = '22023';
    end if;
    v_veri := v_veri || jsonb_build_object('iptalGerekce', v_ger, 'iptalEden', v_kim, 'iptalTarih', v_simdi);
  elsif v_iptal_yeni then
    v_veri := v_veri || jsonb_strip_nulls(jsonb_build_object('iptalGerekce', v_eski->'iptalGerekce', 'iptalEden', v_eski->'iptalEden', 'iptalTarih', v_eski->'iptalTarih'));
  elsif v_iptal_eski then
    v_gecmis := v_gecmis || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('gerekce', v_eski->'iptalGerekce', 'eden', v_eski->'iptalEden',
                  't', v_eski->'iptalTarih', 'geriAlan', v_kim, 'geriTarih', v_simdi)));
  end if;
  if jsonb_array_length(v_gecmis) > 0 then v_veri := v_veri || jsonb_build_object('iptalGecmisi', v_gecmis); end if;

  insert into public.docs (col, id, data) values ('isemirleri', v_id, v_veri)
    on conflict (col, id) do update set data = excluded.data;

  -- 2) Stok kartları (kimlik sırasıyla kilitlenir; kart yoksa atlanır — programdaki kuralla aynı)
  select coalesce(array_agg(distinct left(k, length(k) - strpos(reverse(k), '|'))), '{}') into v_ids from jsonb_object_keys(v_fark) k;
  for v_stok in select d.id, d.data from public.docs d where d.col = 'stok' and d.id = any(v_ids) order by d.id for update loop
    v_miktar := case when jsonb_typeof(v_stok.data->'miktar') = 'object' then v_stok.data->'miktar' else '{}'::jsonb end;
    v_har := case when jsonb_typeof(v_stok.data->'hareketler') = 'array' then v_stok.data->'hareketler' else '[]'::jsonb end;
    for v_k, v_d in select k, (v_fark->>k)::numeric from jsonb_object_keys(v_fark) k
                     where left(k, length(k) - strpos(reverse(k), '|')) = v_stok.id order by k loop
      v_dp := right(v_k, strpos(reverse(v_k), '|') - 1);
      v_miktar := jsonb_set(v_miktar, array[v_dp], to_jsonb(trim_scale(round(coalesce(public.akcan_bh_sayi(v_miktar->v_dp), 0) - v_d, 2))));
      v_har := jsonb_build_array(jsonb_build_object('t', v_simdi, 'depo', v_dp, 'degisim', trim_scale(-v_d), 'aciklama', case when v_iptal_yeni then 'İş emri iptali ' else 'İş emri ' end || v_no)) || v_har;
      if (v_miktar->>v_dp)::numeric < 0 then
        v_eksi := v_eksi || jsonb_build_object('id', v_stok.id, 'ad', v_stok.data->>'ad', 'depo', v_dp, 'miktar', v_miktar->v_dp);
      end if;
    end loop;
    v_har := coalesce((select jsonb_agg(a.h order by a.o) from jsonb_array_elements(v_har) with ordinality a(h, o) where a.o <= 80), '[]'::jsonb);
    update public.docs set data = v_stok.data || jsonb_build_object('miktar', v_miktar, 'hareketler', v_har, 'guncelleme', v_simdi, '_istemci', 2)
     where col = 'stok' and id = v_stok.id;
  end loop;

  if v_rol = 'yonetici' or 'stok' = any(coalesce(private.akcan_kol_oku(), '{}')) then
    select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'data', d.data)), '[]'::jsonb) into v_stoklar
      from public.docs d where d.col = 'stok' and d.id = any(v_ids);
  end if;
  return jsonb_build_object('tekrar', false,
    'is', (select d.data from public.docs d where d.col = 'isemirleri' and d.id = v_id),
    'stoklar', v_stoklar, 'eksi', v_eksi);
end;
$$;

revoke all on function public.akcan_is_emri_kaydet(jsonb) from public, anon;
grant execute on function public.akcan_is_emri_kaydet(jsonb) to authenticated;
comment on function public.akcan_is_emri_kaydet(jsonb) is '033: iş emri + stok düşümü + hareket tek işlemde; iptalde gerekçe zorunlu ve ters stok hareketi; tekrar gönderim güvenli.';

create or replace function private.akcan_belge_silme_koru()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $$
declare
  rol text := coalesce(coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb->>'role', '');
begin
  if old.col in ('isemirleri', 'satislar', 'alislar') and rol in ('authenticated', 'anon') then
    raise exception 'AKCAN_SILME: İş emri, satış ve alış belgeleri silinmez; gerekçe yazarak iptal edin.' using errcode = '42501';
  end if;
  return old;
end;
$$;
revoke all on function private.akcan_belge_silme_koru() from public, anon, authenticated;
drop trigger if exists akcan_belge_silme_koru on public.docs;
create trigger akcan_belge_silme_koru before delete on public.docs
  for each row execute function private.akcan_belge_silme_koru();

-- Programın başka yollarından (doğrudan kayıt, eski sürüm) yapılan iptal de gerekçesiz geçemez
create or replace function private.akcan_is_iptal_gerekce()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $$
declare
  rol text := coalesce(coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb->>'role', '');
begin
  if new.col = 'isemirleri' and rol = 'authenticated'
     and coalesce(new.data->>'durum', '') = 'İptal'
     and (case when tg_op = 'INSERT'
               -- upsert: satır zaten varsa (ör. eski iptal kaydı yeniden kaydediliyor) geçiş yoktur
               then not exists (select 1 from public.docs d where d.col = new.col and d.id = new.id and coalesce(d.data->>'durum', '') = 'İptal')
               else coalesce(old.data->>'durum', '') <> 'İptal' end)
     and char_length(btrim(coalesce(new.data->>'iptalGerekce', ''))) < 3 then
    raise exception 'AKCAN_IPTAL_GEREKCE: İptal gerekçesi yazın (en az 3 karakter).' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function private.akcan_is_iptal_gerekce() from public, anon, authenticated;
drop trigger if exists akcan_is_iptal_gerekce on public.docs;
create trigger akcan_is_iptal_gerekce before insert or update on public.docs
  for each row execute function private.akcan_is_iptal_gerekce();

commit;
