-- 016 GERİ DÖNÜŞ (İŞLEVSEL; VERİ SİLMEZ) — 15.12.2026
-- Amaç: 016'yı, tüm veritabanını yedekten geri yüklemeden, uygulama davranışı açısından 015 sonrası
-- duruma döndürmek. Sıra: önce geri_donus/020, 019, 018 çalıştırılmış olmalı (018_geri eski maliyet
-- tetikleyicisini geri kurar). 017'nin ayrı geri dönüşü gerekmez: aşağıdaki public.akcan_stok_tuketim
-- kendi gövdesine döner ve private sürümü kullanılmaz hale gelir.
--
-- Ne yapar:
--   * maliyet ayırma/snapshot tetikleyicilerini kaldırır
--   * docs RLS politikalarını canlıdaki (baseline) tanımlarına döndürür
--   * public.akcan_rol'ü 009 tanımına (e-posta listesi, listede yoksa 'yok'),
--     akcan_simdi_esitle / akcan_stok_tuketim / akcan_stok_izleme_baslangic'i baseline tanımlarına döndürür
--   * 016'nın private fonksiyonlarını ve akcan_yonetici_rol_guncelle'yi kaldırır
-- Ne YAPMAZ (bilerek, veri kaybı olmasın):
--   * private.akcan_user_roles tablosu ve içindeki rol kayıtları silinmez (016 yeniden uygulanırsa kullanılır)
--   * maliyet koleksiyonuna taşınan alış fiyatları stok kartlarına geri yazılmaz: canlı bh-pull ve site
--     alış fiyatını zaten maliyet kayıtlarından birleştirerek okur (davranış aynı kalır)
--   * kullanıcı listesine eklenen uid alanları kaldırılmaz (eski kural bu alanı yok sayar)
-- Tek transaction; tekrar çalıştırılabilir.

begin;

drop trigger if exists akcan_docs_strip_embedded_cost on public.docs;
drop trigger if exists akcan_docs_snapshot_cost on public.docs;
drop function if exists public.akcan_docs_strip_embedded_cost();
drop function if exists private.akcan_docs_snapshot_cost();

drop policy if exists "yetkili okur" on public.docs;
drop policy if exists "yetkili ekler" on public.docs;
drop policy if exists "yetkili gunceller" on public.docs;
drop policy if exists "yonetici siler" on public.docs;
create policy "yetkili ekler" on public.docs as PERMISSIVE for INSERT to authenticated with check (((( SELECT akcan_rol() AS akcan_rol) <> 'yok'::text) AND ((col <> ALL (ARRAY['ayarlar'::text, 'maliyet'::text, 'alislar'::text, 'tedarikciler'::text])) OR (( SELECT akcan_rol() AS akcan_rol) = 'yonetici'::text))));
create policy "yetkili gunceller" on public.docs as PERMISSIVE for UPDATE to authenticated using (((( SELECT akcan_rol() AS akcan_rol) <> 'yok'::text) AND ((col <> ALL (ARRAY['ayarlar'::text, 'maliyet'::text, 'alislar'::text, 'tedarikciler'::text])) OR (( SELECT akcan_rol() AS akcan_rol) = 'yonetici'::text)))) with check (((( SELECT akcan_rol() AS akcan_rol) <> 'yok'::text) AND ((col <> ALL (ARRAY['ayarlar'::text, 'maliyet'::text, 'alislar'::text, 'tedarikciler'::text])) OR (( SELECT akcan_rol() AS akcan_rol) = 'yonetici'::text))));
create policy "yetkili okur" on public.docs as PERMISSIVE for SELECT to authenticated using (((( SELECT akcan_rol() AS akcan_rol) = 'yonetici'::text) OR ((( SELECT akcan_rol() AS akcan_rol) <> 'yok'::text) AND (col <> ALL (ARRAY['maliyet'::text, 'alislar'::text])) AND (NOT ((col = 'ayarlar'::text) AND (id = 'kullanicilar'::text))))));
create policy "yonetici siler" on public.docs as PERMISSIVE for DELETE to authenticated using ((( SELECT akcan_rol() AS akcan_rol) = 'yonetici'::text));

create or replace function public.akcan_rol() returns text
language sql stable security definer set search_path = public as $$
  select coalesce((
    select k->>'rol'
    from docs d, jsonb_array_elements(coalesce(d.data->'liste', '[]'::jsonb)) k
    where d.col = 'ayarlar' and d.id = 'kullanicilar'
      and lower(k->>'eposta') = lower(coalesce(auth.jwt()->>'email', ''))
      and k->>'rol' in ('yonetici', 'usta', 'kasiyer')
    limit 1), 'yok')
$$;

CREATE OR REPLACE FUNCTION public.akcan_simdi_esitle()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if public.akcan_rol() = 'yok' then raise exception 'yetkisiz'; end if;
  perform public.bh_cagir('bh-push');
  perform public.bh_cagir('bh-pull');
  perform public.bh_cagir('bh-hareket');
end $function$;

CREATE OR REPLACE FUNCTION public.akcan_stok_tuketim(gun_sayisi integer DEFAULT 30)
 RETURNS TABLE(stok_id text, depo text, tuketim numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
    IF public.akcan_rol() IS DISTINCT FROM 'yonetici' THEN
        RAISE EXCEPTION 'Yetkisiz.' USING ERRCODE = '42501';
    END IF;

    IF gun_sayisi < 1 OR gun_sayisi > 400 THEN
        RAISE EXCEPTION 'G?n say?s? 1 ile 400 aras?nda olmal?.';
    END IF;

    RETURN QUERY
    SELECT c.stok_id, c.depo, SUM(c.cikis)
    FROM public.stok_cikis c
    WHERE c.gun > (now() AT TIME ZONE 'Europe/Istanbul')::date - gun_sayisi
    GROUP BY c.stok_id, c.depo;
END;
$function$;

CREATE OR REPLACE FUNCTION public.akcan_stok_izleme_baslangic()
 RETURNS timestamp with time zone
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case when public.akcan_rol() <> 'yok' then min(ilk) end from stok_son
$function$;

drop function if exists public.akcan_yonetici_rol_guncelle(uuid, text, text, text, text);
drop function if exists private.akcan_rol();
drop function if exists private.akcan_simdi_esitle();
drop function if exists private.akcan_stok_tuketim(integer);
drop function if exists private.akcan_stok_izleme_baslangic();

-- yetkiler: canlıdaki (baseline) proacl ile birebir
revoke all on function public.akcan_rol() from public, anon, authenticated, service_role;
grant execute on function public.akcan_rol() to authenticated, service_role;
revoke all on function public.akcan_simdi_esitle() from public, anon, authenticated, service_role;
grant execute on function public.akcan_simdi_esitle() to authenticated, service_role;
revoke all on function public.akcan_stok_tuketim(integer) from public, anon, authenticated, service_role;
grant execute on function public.akcan_stok_tuketim(integer) to authenticated, service_role;
revoke all on function public.akcan_stok_izleme_baslangic() from public, anon, authenticated, service_role;
grant execute on function public.akcan_stok_izleme_baslangic() to authenticated, service_role;

commit;
