-- 031: Eski / yeni program sürümüyle yapılan kayıtların izlenmesi (en düşük sürümü 2'ye çıkarmadan önce).
-- 028 her yazımda docs.yazan sütununa "kullanıcı:eski|yeni" yazar ama yalnız SON yazanı tutar; sunucu sonradan aynı
-- kaydı güncellerse iz kaybolur. Bu göç her kullanıcı yazımını kullanıcı + sürüm bazında küçük bir sayaca işler.
-- İzleme hiçbir koşulda kaydı engellemez (hata yutulur). Veri ve mevcut kurallar değişmez; ayarlar/istemci.min'e dokunmaz.
begin;

create table if not exists private.akcan_istemci_iz (
  kim   text not null,                       -- auth kullanıcı kimliği
  surum text not null check (surum in ('eski', 'yeni')),
  ilk   timestamptz not null default now(),
  son   timestamptz not null default now(),
  sayi  bigint not null default 1,
  primary key (kim, surum)
);
revoke all on private.akcan_istemci_iz from public, anon, authenticated;

create or replace function private.akcan_istemci_izle()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $$
declare
  claims jsonb;
begin
  -- yalnız giriş yapmış kullanıcının programdan yaptığı yazımlar (sunucu ve tetikleyici içi yazımlar sayılmaz)
  if pg_catalog.pg_trigger_depth() > 1 or new.yazan is null or new.yazan !~ ':(eski|yeni)$' then return null; end if;
  claims := coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb;
  if coalesce(claims->>'role', '') <> 'authenticated' then return null; end if;
  insert into private.akcan_istemci_iz as i (kim, surum)
  values (split_part(new.yazan, ':', 1), split_part(new.yazan, ':', 2))
  on conflict (kim, surum) do update set son = now(), sayi = i.sayi + 1;
  return null;
exception when others then
  return null; -- izleme kaydı asla engellemez
end;
$$;
revoke all on function private.akcan_istemci_izle() from public, anon, authenticated;

drop trigger if exists akcan_z_istemci_izle on public.docs;
create trigger akcan_z_istemci_izle after insert or update on public.docs
  for each row execute function private.akcan_istemci_izle();

-- Başlangıç: 028'den bu yana docs.yazan'da kalmış izler (son yazan bilgisi) sayaca aktarılır
insert into private.akcan_istemci_iz (kim, surum, ilk, son, sayi)
select split_part(yazan, ':', 1), split_part(yazan, ':', 2), min(updated_at), max(updated_at), count(*)
  from public.docs where yazan ~ '^.+:(eski|yeni)$'
 group by 1, 2
on conflict (kim, surum) do nothing;

-- Yönetici için özet: en düşük sürüm ayarı ve kullanıcı bazında son eski/yeni yazım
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
