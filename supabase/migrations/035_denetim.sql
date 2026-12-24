-- 035: Merkezi işlem ve hata geçmişi (denetim kaydı).
-- Önce: hatalı kayıtlar, başarısız stok işlemleri ve kullanıcı müdahaleleri tek yerde izlenmiyordu (yalnız belge içi alanlar:
-- bhHata, durumGecmisi, iptal bilgisi; program hataları yalnız ekranda).
--  * private.akcan_denetim: yalnız eklenebilir kayıt defteri (değiştirilemez, silinemez; 24 aydan eskiler günlük temizlenir).
--  * private.akcan_denetim_docs: docs tablosundaki her KULLANICI yazımını (ekleme/değiştirme/silme) özetle kaydeder:
--    değişen alanlar, durum geçişi, iptal ve gerekçesi, stok miktar farkları. Sunucu yazımlarından yalnız önemli olanlar:
--    silme, ayarlar, BizimHesap aktarım hatası / belirsiz durum. Tetikleyici içi yazımlar sayılmaz. Hata olursa kaydı engellemez.
--  * akcan_denetim_ekle(p): programın kendi bildirdiği olaylar (geri alınan, yani veritabanında iz bırakmayan başarısız işlemler:
--    yetersiz stok, çakışma, eski sürüm, yetki; program hataları; kullanıcı müdahaleleri). Kişi/rol JWT'den alınır, programdan
--    gelen kimlik bilgisi kullanılmaz; kişi başı 10 dakikada en çok 60 kayıt.
--  * akcan_denetim_liste(...): yalnız yönetici okur.
-- Mevcut kayıtlara dokunulmaz.
begin;

create table if not exists private.akcan_denetim (
  id       bigint generated always as identity primary key,
  zaman    timestamptz not null default now(),
  kaynak   text not null check (kaynak in ('veritabani', 'program')),
  tur      text not null,
  seviye   text not null default 'bilgi' check (seviye in ('bilgi', 'uyari', 'hata')),
  kim      text,
  eposta   text,
  rol      text,
  col      text,
  belge    text,
  belge_no text,
  islem    text,
  mesaj    text,
  ayrinti  jsonb
);
create index if not exists akcan_denetim_zaman on private.akcan_denetim (zaman desc);
create index if not exists akcan_denetim_belge on private.akcan_denetim (col, belge, zaman desc);
create index if not exists akcan_denetim_tur on private.akcan_denetim (tur, zaman desc);
create index if not exists akcan_denetim_kim on private.akcan_denetim (kim, zaman desc);
revoke all on private.akcan_denetim from public, anon, authenticated;

-- Değiştirilemez: güncelleme, silme ve boşaltma yalnız temizlik fonksiyonunun açtığı bayrakla
create or replace function private.akcan_denetim_degismez()
returns trigger language plpgsql set search_path = pg_catalog as $$
begin
  if coalesce(current_setting('akcan.denetim_temizlik', true), '') = '1' and tg_op = 'DELETE' then return old; end if;
  raise exception 'AKCAN_DENETIM: İşlem geçmişi değiştirilemez ve silinemez.' using errcode = '42501';
end; $$;
drop trigger if exists akcan_denetim_degismez on private.akcan_denetim;
create trigger akcan_denetim_degismez before update or delete on private.akcan_denetim
  for each row execute function private.akcan_denetim_degismez();
drop trigger if exists akcan_denetim_bosaltma on private.akcan_denetim;
create trigger akcan_denetim_bosaltma before truncate on private.akcan_denetim
  for each statement execute function private.akcan_denetim_degismez();

create or replace function private.akcan_denetim_kisi(out kim text, out eposta text, out rol text, out jwt_rol text)
language plpgsql stable security definer set search_path = pg_catalog, public, private as $$
declare c jsonb := coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb;
begin
  jwt_rol := coalesce(c->>'role', '');
  kim := nullif(c->>'sub', '');
  if kim is not null then
    select u.email into eposta from auth.users u where u.id::text = kim;
    begin rol := public.akcan_rol(); exception when others then rol := null; end;
  end if;
  eposta := coalesce(eposta, nullif(c->>'email', ''));
end; $$;
revoke all on function private.akcan_denetim_kisi() from public, anon, authenticated;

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
drop trigger if exists akcan_z_denetim on public.docs;
create trigger akcan_z_denetim after insert or update or delete on public.docs
  for each row execute function private.akcan_denetim_docs();

-- Programın bildirdiği olaylar
create or replace function public.akcan_denetim_ekle(p jsonb)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $$
declare k record; v_tur text := left(coalesce(p->>'tur', ''), 30); v_seviye text := coalesce(p->>'seviye', 'uyari');
begin
  select * into k from private.akcan_denetim_kisi();
  if k.jwt_rol <> 'authenticated' or k.kim is null then raise exception 'AKCAN_YETKI: Giriş gerekli.' using errcode = '42501'; end if;
  if v_tur not in ('hata', 'stok', 'cakisma', 'surum', 'yetki', 'mudahale', 'entegrasyon') then
    raise exception 'AKCAN_DENETIM: Geçersiz olay türü.' using errcode = '22023';
  end if;
  if v_seviye not in ('bilgi', 'uyari', 'hata') then v_seviye := 'uyari'; end if;
  if (select count(*) from private.akcan_denetim where kim = k.kim and kaynak = 'program' and zaman > now() - interval '10 minutes') >= 60 then
    return; -- sel koruması: sessizce atla
  end if;
  insert into private.akcan_denetim (kaynak, tur, seviye, kim, eposta, rol, col, belge, belge_no, islem, mesaj, ayrinti)
  values ('program', v_tur, v_seviye, k.kim, k.eposta, k.rol, left(p->>'col', 40), left(p->>'belge', 80), left(p->>'belge_no', 60),
          left(p->>'islem', 60), left(coalesce(p->>'mesaj', ''), 500),
          case when jsonb_typeof(p->'ayrinti') = 'object' and octet_length((p->'ayrinti')::text) <= 4000 then p->'ayrinti' end);
end;
$$;
revoke all on function public.akcan_denetim_ekle(jsonb) from public, anon;
grant execute on function public.akcan_denetim_ekle(jsonb) to authenticated;

create or replace function public.akcan_denetim_liste(p_bas timestamptz default null, p_bit timestamptz default null,
  p_tur text default null, p_seviye text default null, p_col text default null, p_belge text default null,
  p_kim text default null, p_limit int default 300)
returns table (id bigint, zaman timestamptz, kaynak text, tur text, seviye text, kim text, eposta text, rol text,
               col text, belge text, belge_no text, islem text, mesaj text, ayrinti jsonb)
language plpgsql stable security definer set search_path = pg_catalog, public, private
as $$
begin
  if public.akcan_rol() is distinct from 'yonetici' then
    raise exception 'AKCAN_YETKI: İşlem geçmişini yalnız yönetici görebilir.' using errcode = '42501';
  end if;
  return query
  select d.id, d.zaman, d.kaynak, d.tur, d.seviye, d.kim, d.eposta, d.rol, d.col, d.belge, d.belge_no, d.islem, d.mesaj, d.ayrinti
    from private.akcan_denetim d
   where d.zaman >= coalesce(p_bas, '-infinity'::timestamptz) and d.zaman < coalesce(p_bit, 'infinity'::timestamptz)
     and (p_tur is null or d.tur = p_tur) and (p_seviye is null or d.seviye = p_seviye)
     and (p_col is null or d.col = p_col) and (p_belge is null or d.belge = p_belge) and (p_kim is null or d.kim = p_kim)
   order by d.zaman desc, d.id desc
   limit least(greatest(coalesce(p_limit, 300), 1), 1000);
end;
$$;
revoke all on function public.akcan_denetim_liste(timestamptz, timestamptz, text, text, text, text, text, int) from public, anon;
grant execute on function public.akcan_denetim_liste(timestamptz, timestamptz, text, text, text, text, text, int) to authenticated;

create or replace function private.akcan_denetim_temizle()
returns int language plpgsql security definer set search_path = pg_catalog, private as $$
declare n int;
begin
  perform set_config('akcan.denetim_temizlik', '1', true);
  delete from private.akcan_denetim where zaman < now() - interval '24 months';
  get diagnostics n = row_count;
  return n;
end; $$;
revoke all on function private.akcan_denetim_temizle() from public, anon, authenticated;

do $$ begin
  if to_regnamespace('cron') is null then return; end if;
  if exists (select 1 from cron.job where jobname = 'akcan-denetim-temizle') then perform cron.unschedule('akcan-denetim-temizle'); end if;
  perform cron.schedule('akcan-denetim-temizle', '23 3 * * *', 'select private.akcan_denetim_temizle()');
end $$;

commit;
