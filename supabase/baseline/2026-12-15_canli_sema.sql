-- CANLI ŞEMA BASELINE'I — akcan-servis (amtgrdyongsmkrfdmhgq), PostgreSQL 17.12
-- Alınış: 15.12.2026, yalnız salt okunur katalog sorgularıyla (pg_get_functiondef,
-- pg_get_triggerdef, pg_policies, information_schema). Canlıda hiçbir şey değiştirilmedi.
--
-- AMAÇ: Canlının migration geçmişinden SAPMIŞ gerçek halini kayda geçirmek.
--   * supabase_migrations tablosunda 12 kayıt var (17–18.11.2026); sonrası kayıtsız.
--   * 004'ün akcan_maliyet_ayir / akcan_maliyet_yetkili nesneleri canlıda YOK.
--   * Hiçbir dalda olmayan akcan_stok_maliyet_koru + docs_stok_maliyet_koru canlıda VAR.
--   * akcan_stok_tuketim canlıda 017'nin (eski 010) yönetici-only kontrolünü içeriyor
--     (Türkçe karakterleri bozuk: 'G?n say?s?'), yani o dosya elle uygulanmış.
--   * bh_push_tetikle Vault'tan URL okuyor ama vault.secrets BOŞ → anlık gönderim
--     hiç tetiklenmiyor; gönderim yalnız 5 dakikalık cron (bh_cagir → akcan_gizli) ile oluyor.
--
-- Bu dosya MIGRATION DEĞİLDİR, canlıya uygulanmaz. Yerel/staging provasında
-- "canlının bugünkü hali" olarak kurulur (tests/canli-oncesi/zincir.sh).
-- Supabase'e özgü şemalar (auth, storage, vault, net, cron) burada yoktur.

-- ===================== Eklentiler (bilgi) =====================
-- ext pg_cron 1.6.4 (schema pg_catalog)
-- ext pgcrypto 1.3 (schema extensions)
-- ext uuid-ossp 1.1 (schema extensions)
-- ext pg_stat_statements 1.11 (schema extensions)
-- ext supabase_vault 0.3.2 (schema vault)
-- ext pg_net 0.20.4 (schema public)   <-- Supabase uyarısı: public şemada

-- ===================== Tablolar =====================
create table if not exists public.akcan_gizli (
  ad text not null,
  deger text not null,
  constraint akcan_gizli_pkey PRIMARY KEY (ad)
);
alter table public.akcan_gizli enable row level security;

create table if not exists public.bh_ekstre (
  id text not null,
  ad text,
  kod text,
  data jsonb,
  updated_at timestamp with time zone default now(),
  constraint bh_ekstre_pkey PRIMARY KEY (id)
);
alter table public.bh_ekstre enable row level security;

create table if not exists public.docs (
  col text not null,
  id text not null,
  data jsonb not null,
  updated_at timestamp with time zone not null default now(),
  constraint docs_pkey PRIMARY KEY (col, id)
);
alter table public.docs enable row level security;

create table if not exists public.stok_cikis (
  gun date not null,
  stok_id text not null,
  depo text not null,
  cikis numeric not null default 0,
  constraint stok_cikis_pkey PRIMARY KEY (gun, stok_id, depo)
);
alter table public.stok_cikis enable row level security;

create table if not exists public.stok_son (
  stok_id text not null,
  depo text not null,
  miktar numeric not null default 0,
  guncelleme timestamp with time zone not null default now(),
  ilk timestamp with time zone not null default now(),
  constraint stok_son_pkey PRIMARY KEY (stok_id, depo)
);
alter table public.stok_son enable row level security;

CREATE INDEX IF NOT EXISTS docs_col_idx ON public.docs USING btree (col);

-- ===================== Fonksiyonlar =====================
CREATE OR REPLACE FUNCTION public.akcan_rol()
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case
    when not exists (select 1 from docs where col='ayarlar' and id='kullanicilar' and jsonb_array_length(coalesce(data->'liste','[]'::jsonb))>0) then 'yonetici'
    else coalesce((select k->>'rol' from docs d, jsonb_array_elements(d.data->'liste') k
                   where d.col='ayarlar' and d.id='kullanicilar' and lower(k->>'eposta')=lower(auth.jwt()->>'email') limit 1), 'yok')
  end
$function$;

CREATE OR REPLACE FUNCTION public.bh_cagir(fn text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare url text; sec text;
begin
  select deger into url from public.akcan_gizli where ad = 'fn_url';
  select deger into sec from public.akcan_gizli where ad = 'fn_secret';
  if url is null then return; end if;
  perform net.http_post(url := url || '/' || fn, body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type','application/json','x-akcan-secret', coalesce(sec,'')),
    timeout_milliseconds := 120000);
end $function$;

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

CREATE OR REPLACE FUNCTION public.akcan_stok_izle()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare n integer;
begin
  with simdi as (
    select d.id as stok_id, m.key as depo,
           coalesce(nullif(m.value #>> '{}', '')::numeric, 0) as miktar
    from docs d, jsonb_each(d.data->'miktar') m
    where d.col = 'stok' and jsonb_typeof(d.data->'miktar') = 'object'
      and coalesce(d.data->>'tur', '') <> 'hizmet'
  ), dusus as (
    select s.stok_id, s.depo, o.miktar - s.miktar as fark
    from simdi s join stok_son o using (stok_id, depo)
    where s.miktar < o.miktar
  ), ekle as (
    insert into stok_cikis (gun, stok_id, depo, cikis)
    select (now() at time zone 'Europe/Istanbul')::date, stok_id, depo, fark from dusus
    on conflict (gun, stok_id, depo) do update set cikis = stok_cikis.cikis + excluded.cikis
    returning 1
  ), son as (
    insert into stok_son (stok_id, depo, miktar, guncelleme)
    select stok_id, depo, miktar, now() from simdi
    on conflict (stok_id, depo) do update set miktar = excluded.miktar, guncelleme = now()
      where stok_son.miktar is distinct from excluded.miktar
    returning 1
  )
  select count(*) into n from ekle;
  delete from stok_cikis where gun < (now() at time zone 'Europe/Istanbul')::date - 400;
  return n;
end $function$;

CREATE OR REPLACE FUNCTION public.akcan_stok_izleme_baslangic()
 RETURNS timestamp with time zone
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case when public.akcan_rol() <> 'yok' then min(ilk) end from stok_son
$function$;

-- KAYIT DIŞI (hiçbir dalda yok): 09.12.2026 civarında elle eklenmiş.
CREATE OR REPLACE FUNCTION public.akcan_stok_maliyet_koru()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
    IF current_user = 'authenticated'
       AND public.akcan_rol() IS DISTINCT FROM 'yonetici'
    THEN
        IF TG_OP = 'INSERT' AND NEW.col = 'stok' THEN
            NEW.data := COALESCE(NEW.data, '{}'::jsonb) - 'alis';

        ELSIF TG_OP = 'UPDATE'
          AND (OLD.col = 'stok' OR NEW.col = 'stok') THEN

            IF OLD.col = 'stok' AND NEW.col = 'stok' THEN
                IF OLD.data ? 'alis' THEN
                    NEW.data := jsonb_set(
                        COALESCE(NEW.data, '{}'::jsonb),
                        '{alis}',
                        OLD.data->'alis',
                        true
                    );
                ELSE
                    NEW.data := COALESCE(NEW.data, '{}'::jsonb) - 'alis';
                END IF;
            ELSE
                NEW.data := COALESCE(NEW.data, '{}'::jsonb) - 'alis';
            END IF;
        END IF;
    END IF;

    RETURN NEW;
END;
$function$;

-- Canlıdaki hali (Türkçe karakterler canlıda bozuk olduğu için burada da '?' ile).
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

CREATE OR REPLACE FUNCTION public.bh_push_tetikle()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare d jsonb := new.data; gerek boolean := false; url text; sec text;
begin
  if tg_op = 'UPDATE' and (new.data->>'bhSon') is distinct from (old.data->>'bhSon') then return new; end if;
  if new.col in ('isemirleri','satislar','alislar') and coalesce(d->>'bhAktarildi','') = 'false' then gerek := true; end if;
  if new.col = 'musteriler' and (coalesce(d->>'bhAktarildi','') = 'false' or coalesce(d->>'bhBekleyen','') = 'true') then gerek := true; end if;
  if new.col = 'tedarikciler' and coalesce(d->>'bhBekleyen','') = 'true' then gerek := true; end if;
  if new.col = 'stok' and coalesce(d->>'kaynak','') <> 'BizimHesap' then gerek := true; end if;
  if gerek then
    select decrypted_secret into url from vault.decrypted_secrets where name = 'akcan_fn_url';
    select decrypted_secret into sec from vault.decrypted_secrets where name = 'akcan_fn_secret';
    if url is not null then
      perform net.http_post(url := url || '/bh-push', body := jsonb_build_object('col', new.col, 'id', new.id),
        headers := jsonb_build_object('Content-Type','application/json','x-akcan-secret', coalesce(sec,'')));
    end if;
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.docs_touch()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin new.updated_at := now(); return new; end $function$;

-- ===================== Tetikleyiciler =====================
CREATE TRIGGER docs_touch BEFORE INSERT OR UPDATE ON public.docs FOR EACH ROW EXECUTE FUNCTION docs_touch();
CREATE TRIGGER bh_push_tetikle AFTER INSERT OR UPDATE ON public.docs FOR EACH ROW EXECUTE FUNCTION bh_push_tetikle();
CREATE TRIGGER docs_stok_maliyet_koru BEFORE INSERT OR UPDATE ON public.docs FOR EACH ROW EXECUTE FUNCTION akcan_stok_maliyet_koru();

-- ===================== RLS politikaları =====================
create policy "yetkili ekler" on public.docs as PERMISSIVE for INSERT to authenticated with check (((( SELECT akcan_rol() AS akcan_rol) <> 'yok'::text) AND ((col <> ALL (ARRAY['ayarlar'::text, 'maliyet'::text, 'alislar'::text, 'tedarikciler'::text])) OR (( SELECT akcan_rol() AS akcan_rol) = 'yonetici'::text))));
create policy "yetkili gunceller" on public.docs as PERMISSIVE for UPDATE to authenticated using (((( SELECT akcan_rol() AS akcan_rol) <> 'yok'::text) AND ((col <> ALL (ARRAY['ayarlar'::text, 'maliyet'::text, 'alislar'::text, 'tedarikciler'::text])) OR (( SELECT akcan_rol() AS akcan_rol) = 'yonetici'::text)))) with check (((( SELECT akcan_rol() AS akcan_rol) <> 'yok'::text) AND ((col <> ALL (ARRAY['ayarlar'::text, 'maliyet'::text, 'alislar'::text, 'tedarikciler'::text])) OR (( SELECT akcan_rol() AS akcan_rol) = 'yonetici'::text))));
create policy "yetkili okur" on public.docs as PERMISSIVE for SELECT to authenticated using (((( SELECT akcan_rol() AS akcan_rol) = 'yonetici'::text) OR ((( SELECT akcan_rol() AS akcan_rol) <> 'yok'::text) AND (col <> ALL (ARRAY['maliyet'::text, 'alislar'::text])) AND (NOT ((col = 'ayarlar'::text) AND (id = 'kullanicilar'::text))))));
create policy "yonetici siler" on public.docs as PERMISSIVE for DELETE to authenticated using ((( SELECT akcan_rol() AS akcan_rol) = 'yonetici'::text));

-- ===================== Yetkiler (canlıdaki hali) =====================
-- Tablolar: docs -> authenticated: SELECT, INSERT, UPDATE, DELETE; service_role: tümü.
--           akcan_gizli, bh_ekstre, stok_cikis, stok_son -> yalnız service_role. anon: hiçbir tablo.
revoke all on public.docs, public.akcan_gizli, public.bh_ekstre, public.stok_cikis, public.stok_son from public, anon, authenticated;
grant select, insert, update, delete on public.docs to authenticated;
grant all on public.docs, public.akcan_gizli, public.bh_ekstre, public.stok_cikis, public.stok_son to service_role;
-- Fonksiyonlar (proacl):
revoke all on function public.akcan_simdi_esitle(), public.akcan_rol(), public.akcan_stok_izleme_baslangic(),
  public.akcan_stok_tuketim(integer), public.bh_cagir(text), public.bh_push_tetikle(), public.akcan_stok_izle(),
  public.akcan_stok_maliyet_koru() from public, anon;
grant execute on function public.akcan_simdi_esitle(), public.akcan_rol(), public.akcan_stok_izleme_baslangic(),
  public.akcan_stok_tuketim(integer) to authenticated, service_role;
grant execute on function public.bh_cagir(text), public.bh_push_tetikle(), public.akcan_stok_izle() to service_role;
-- docs_touch(): PUBLIC (varsayılan)

-- ===================== Zamanlanmış işler (bilgi) =====================
-- cron akcan-bh-pull     | */5 * * * *      | select public.bh_cagir('bh-pull')
-- cron akcan-bh-push     | 2-59/5 * * * *   | select public.bh_cagir('bh-push')
-- cron akcan-bh-hareket  | 4-59/5 * * * *   | select public.bh_cagir('bh-hareket')
-- cron akcan-yedek       | 7 0 * * *        | select public.bh_cagir('yedek')
-- cron akcan-stok-izle   | 11 * * * *       | select public.akcan_stok_izle()

-- ===================== Gizli ayar adları (değerler yok) =====================
-- public.akcan_gizli: fn_url, fn_secret     vault.secrets: (boş)

-- ---------------------------------------------------------------------------
-- FONKSİYON YETKİLERİ: canlıdaki proacl birebir (15.12.2026 salt okunur okundu).
-- Supabase public şemasında yeni fonksiyonlara varsayılan olarak anon/authenticated/service_role
-- EXECUTE verir; yetkiler burada açıkça sabitlenir ki baseline her ortamda canlıyla aynı olsun.
-- ---------------------------------------------------------------------------
revoke all on function public.akcan_rol() from public, anon, authenticated, service_role;
grant execute on function public.akcan_rol() to authenticated, service_role;
revoke all on function public.akcan_simdi_esitle() from public, anon, authenticated, service_role;
grant execute on function public.akcan_simdi_esitle() to authenticated, service_role;
revoke all on function public.akcan_stok_izle() from public, anon, authenticated, service_role;
grant execute on function public.akcan_stok_izle() to service_role;
revoke all on function public.akcan_stok_izleme_baslangic() from public, anon, authenticated, service_role;
grant execute on function public.akcan_stok_izleme_baslangic() to authenticated, service_role;
revoke all on function public.akcan_stok_maliyet_koru() from public, anon, authenticated, service_role;
revoke all on function public.akcan_stok_tuketim(integer) from public, anon, authenticated, service_role;
grant execute on function public.akcan_stok_tuketim(integer) to authenticated, service_role;
revoke all on function public.bh_cagir(text) from public, anon, authenticated, service_role;
grant execute on function public.bh_cagir(text) to service_role;
revoke all on function public.bh_push_tetikle() from public, anon, authenticated, service_role;
grant execute on function public.bh_push_tetikle() to service_role;
grant execute on function public.docs_touch() to public, anon, authenticated, service_role;
