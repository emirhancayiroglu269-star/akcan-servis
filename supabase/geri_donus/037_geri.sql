-- 037 geri dönüş: cihaz bildirimi kaldırılır; akcan_istemci_durum 031 hâline döner (cihaz listesi silinir).
begin;
drop function if exists public.akcan_cihaz_bildir(jsonb);
drop table if exists private.akcan_cihaz_iz;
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
        left join auth.users u on u.id::text = i.kim), '[]'::jsonb));
end;
$$;
revoke all on function public.akcan_istemci_durum() from public, anon;
grant execute on function public.akcan_istemci_durum() to authenticated;
commit;
