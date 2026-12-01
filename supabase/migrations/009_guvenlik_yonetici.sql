-- Güvenlik: kullanıcı listesi boşken giriş yapan herkesin yönetici sayılması kaldırılır.
-- 1) Sahip hesabı yönetici olarak listeye eklenir (liste yoksa).
-- 2) akcan_rol(): yalnızca listedeki e-postalar yetki alır; liste boş ya da kayıt yoksa herkes 'yok'.
-- Sıra önemli: önce liste, sonra kural (sahip kendini kilitlemesin).

insert into public.docs (col, id, data)
values ('ayarlar', 'kullanicilar', jsonb_build_object(
  'id', 'kullanicilar',
  'liste', jsonb_build_array(jsonb_build_object(
    'eposta', 'akcangroupotomotiv@gmail.com', 'ad', 'Yönetici', 'rol', 'yonetici',
    'eklenme', (extract(epoch from now()) * 1000)::bigint, 'ekleyen', 'kurulum'))))
on conflict (col, id) do nothing;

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
revoke all on function public.akcan_rol() from public, anon;
grant execute on function public.akcan_rol() to authenticated;
