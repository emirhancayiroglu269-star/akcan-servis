-- 037: Cihazların güncelliği. 031 yalnız KAYIT yapan cihazı görür; hiç kayıt yapmayan (yalnız bakan) cihazın hangi
-- program sürümünde olduğu bilinmez. Program açıldığında, 10 dakikada bir ve öne geldiğinde sürümünü bildirir:
--   cihaz (bu tarayıcıya özgü rastgele kimlik), istemci sürümü (ISTEMCI), sayfa özeti, "yeni sürüm hazır" uyarısı
--   görünüyor mu (güncel değil), ekran ve kısa cihaz etiketi (ör. "Android · Chrome").
-- public.akcan_cihaz_bildir: giriş yapmış her kullanıcı yalnız kendi adına bildirir (kimlik JWT'den); aynı cihaz
--   dakikada bir kez yazılır; 180 günden eski bildirimler silinir. En düşük program sürümünü döndürür.
-- akcan_istemci_durum (031, yalnız yönetici) ek olarak cihaz listesini ve bütün kullanıcıları (son giriş) döndürür.
-- Hiçbir kaydı değiştirmez, kayıt yapmayı engellemez.
begin;

create table if not exists private.akcan_cihaz_iz (
  kim      text not null,                    -- auth kullanıcı kimliği (JWT)
  cihaz    text not null,                    -- tarayıcıya özgü rastgele kimlik
  istemci  int  not null,                    -- programdaki ISTEMCI
  ozet     text,                             -- açık sayfanın özeti
  guncel   boolean not null default true,    -- false: cihaz yeni sürümü görmüş, sayfa yenilenmemiş
  ekran    text,
  etiket   text,                             -- "Android · Chrome" gibi
  ilk      timestamptz not null default now(),
  son      timestamptz not null default now(),
  sayi     bigint not null default 1,
  primary key (kim, cihaz)
);
revoke all on private.akcan_cihaz_iz from public, anon, authenticated;

create or replace function public.akcan_cihaz_bildir(p jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public, private
as $$
declare
  v_kim text := auth.uid()::text;
  v_cihaz text := p->>'cihaz';
  v_ist text := p->>'istemci';
  enaz int;
begin
  if v_kim is null then
    raise exception 'AKCAN_YETKI: Oturum yok.' using errcode = '42501';
  end if;
  if v_cihaz is null or v_cihaz !~ '^[A-Za-z0-9_-]{8,64}$' or v_ist is null or v_ist !~ '^\d{1,4}$' then
    raise exception 'AKCAN_CIHAZ: Geçersiz cihaz bildirimi.' using errcode = '22023';
  end if;
  insert into private.akcan_cihaz_iz as i (kim, cihaz, istemci, ozet, guncel, ekran, etiket)
  values (v_kim, v_cihaz, v_ist::int, left(p->>'ozet', 32), coalesce((p->>'guncel')::boolean, true), left(p->>'ekran', 32), left(p->>'etiket', 60))
  on conflict (kim, cihaz) do update
     set istemci = excluded.istemci, ozet = excluded.ozet, guncel = excluded.guncel, ekran = excluded.ekran,
         etiket = excluded.etiket, son = now(), sayi = i.sayi + 1
   where i.son < now() - interval '1 minute'
      or i.istemci is distinct from excluded.istemci or i.ozet is distinct from excluded.ozet or i.guncel is distinct from excluded.guncel;
  delete from private.akcan_cihaz_iz where son < now() - interval '180 days';
  select case when (d.data->>'min') ~ '^\d{1,4}$' then (d.data->>'min')::int else 0 end into enaz
    from public.docs d where d.col = 'ayarlar' and d.id = 'istemci';
  return jsonb_build_object('min', coalesce(enaz, 0));
end;
$$;
revoke all on function public.akcan_cihaz_bildir(jsonb) from public, anon;
grant execute on function public.akcan_cihaz_bildir(jsonb) to authenticated;

create or replace function public.akcan_istemci_durum()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, private
as $$
begin
  if public.akcan_rol() is distinct from 'yonetici' then
    raise exception 'AKCAN_YETKI: Bu bilgiyi yalnız yönetici görebilir.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'min', (select d.data->'min' from public.docs d where d.col = 'ayarlar' and d.id = 'istemci'),
    'simdi', now(),
    'kullanicilar', coalesce((
      select jsonb_agg(jsonb_build_object('kim', i.kim, 'eposta', u.email, 'surum', i.surum, 'ilk', i.ilk, 'son', i.son, 'sayi', i.sayi)
                       order by i.son desc)
        from private.akcan_istemci_iz i
        left join auth.users u on u.id::text = i.kim), '[]'::jsonb),
    'cihazlar', coalesce((
      select jsonb_agg(jsonb_build_object('kim', c.kim, 'eposta', u.email, 'cihaz', right(c.cihaz, 6), 'istemci', c.istemci,
                                          'ozet', c.ozet, 'guncel', c.guncel, 'ekran', c.ekran, 'etiket', c.etiket,
                                          'ilk', c.ilk, 'son', c.son) order by c.son desc)
        from private.akcan_cihaz_iz c
        left join auth.users u on u.id::text = c.kim), '[]'::jsonb),
    'hesaplar', coalesce((
      select jsonb_agg(jsonb_build_object('kim', r.user_id::text, 'eposta', u.email, 'rol', r.role, 'son_giris', u.last_sign_in_at)
                       order by r.role, u.email)
        from private.akcan_user_roles r
        join auth.users u on u.id = r.user_id), '[]'::jsonb));
end;
$$;
revoke all on function public.akcan_istemci_durum() from public, anon;
grant execute on function public.akcan_istemci_durum() to authenticated;

commit;
