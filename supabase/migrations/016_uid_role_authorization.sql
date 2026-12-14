-- FAZ 1 / GÖREV 2: UID tabanlı rol kaydı ve yetkilendirme sertleştirmesi
-- Bu migration yalnızca PR içinde hazırlanır. Canlıya ayrıca onay olmadan uygulanmaz.

begin;

-- Replace the legacy email-based cost trigger before installing the UID-based
-- cost pipeline below. RESTRICT intentionally fails if an unexpected object
-- still depends on either legacy helper.
drop trigger if exists akcan_maliyet_ayir on public.docs;
drop function if exists public.akcan_maliyet_ayir() restrict;
drop function if exists public.akcan_maliyet_yetkili() restrict;

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated, service_role;

create table if not exists private.akcan_user_roles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('yonetici', 'usta', 'kasiyer')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
revoke all on table private.akcan_user_roles from public, anon, authenticated, service_role;
alter table private.akcan_user_roles enable row level security;

-- Mevcut kullanıcı listesini e-posta ile Auth hesabına bağla; belirsiz eşleşmede
-- migration durur. Herhangi bir varsayılan yönetici oluşturulmaz.
do $$
declare
  v_roster jsonb;
  v_new_roster jsonb := '[]'::jsonb;
  v_item jsonb;
  v_uid uuid;
  v_count integer;
  v_admin_count integer := 0;
begin
  select data->'liste' into v_roster
  from public.docs
  where col = 'ayarlar' and id = 'kullanicilar'
  for update;

  if v_roster is null then
    raise exception 'Rol güvenliği migration durduruldu: kullanıcı listesi bulunamadı.';
  end if;
  if jsonb_typeof(v_roster) <> 'array' then
    raise exception 'Rol güvenliği migration durduruldu: kullanıcı listesi geçersiz.';
  end if;
  if jsonb_array_length(v_roster) = 0 then
    raise exception 'Rol güvenliği migration durduruldu: kullanıcı listesi boş.';
  end if;

  -- Aynı e-posta birden fazla satırda bulunursa tek UID için birden fazla rol
  -- yazılmasını ve yönetici sayısının yanlış hesaplanmasını önle.
  if exists (
    select 1
    from jsonb_array_elements(v_roster) as entry(value)
    group by lower(trim(entry.value->>'eposta'))
    having count(*) > 1
  ) then
    raise exception 'Rol güvenliği migration durduruldu: kullanıcı listesinde yinelenen e-posta var.';
  end if;

  for v_item in select value from jsonb_array_elements(v_roster)
  loop
    if coalesce(v_item->>'rol','') not in ('yonetici','usta','kasiyer') then
      raise exception 'Rol güvenliği migration durduruldu: geçersiz rol kaydı.';
    end if;
    if coalesce(trim(v_item->>'eposta'),'') = '' then
      raise exception 'Rol güvenliği migration durduruldu: e-posta alanı eksik.';
    end if;

    select count(*) into v_count
    from auth.users
    where lower(email) = lower(trim(v_item->>'eposta'))
      and deleted_at is null
      and email_confirmed_at is not null
      and coalesce(is_sso_user,false) = false;

    if v_count <> 1 then
      raise exception 'Rol güvenliği migration durduruldu: bir kullanıcı kaydı tek bir Auth UID ile eşleşmiyor.';
    end if;

    select id into v_uid
    from auth.users
    where lower(email) = lower(trim(v_item->>'eposta'))
      and deleted_at is null
      and email_confirmed_at is not null
      and coalesce(is_sso_user,false) = false
    limit 1;

    insert into private.akcan_user_roles(user_id, role)
    values (v_uid, v_item->>'rol')
    on conflict (user_id) do update
      set role = excluded.role, updated_at = now();

    if v_item->>'rol' = 'yonetici' then v_admin_count := v_admin_count + 1; end if;
    v_new_roster := v_new_roster || jsonb_build_array(v_item || jsonb_build_object('uid', v_uid::text));
  end loop;

  if v_admin_count < 1 then
    raise exception 'Rol güvenliği migration durduruldu: en az bir yönetici bulunmalı.';
  end if;

  update public.docs
  set data = jsonb_set(data, '{liste}', v_new_roster, true), updated_at = now()
  where col = 'ayarlar' and id = 'kullanicilar';

  if not found then
    raise exception 'Rol güvenliği migration durduruldu: kullanıcı ayar kaydı bulunamadı.';
  end if;
end $$;

-- Tek yetki kaynağı Auth UID -> private role tablosudur.
create or replace function private.akcan_rol()
returns text
language sql
stable
security definer
set search_path = pg_catalog, private, auth
as $$
  select case
    when coalesce(auth.jwt()->'app_metadata'->>'akcan_password_setup_required', 'false') = 'true' then 'yok'
    else coalesce(
      (select r.role from private.akcan_user_roles r where r.user_id = auth.uid()),
      'yok'
    )
  end;
$$;
revoke all on function private.akcan_rol() from public, anon;
grant execute on function private.akcan_rol() to authenticated, service_role;

-- İstemci uyumluluğu için public RPC yalnızca invoker wrapper'dır.
create or replace function public.akcan_rol()
returns text
language sql
stable
security invoker
set search_path = pg_catalog, public, private
as $$
  select private.akcan_rol();
$$;
revoke all on function public.akcan_rol() from public, anon;
grant execute on function public.akcan_rol() to authenticated, service_role;

-- Rol ekleme/değiştirme/silme yalnızca service_role kullanan kullanıcı-yonet
-- Edge Function üzerinden yapılabilir. Rol tablosu ve UI aynası tek transaction'dır.
create or replace function public.akcan_yonetici_rol_guncelle(
  p_user_id uuid,
  p_eposta text,
  p_ad text,
  p_rol text,
  p_islem text default 'upsert'
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, private, auth
as $$
declare
  v_email text := lower(trim(coalesce(p_eposta,'')));
  v_list jsonb;
  v_next jsonb;
  v_match_count integer;
  v_admin_count integer;
  v_auth_email text;
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role' then
    raise exception 'Bu işlem yalnızca güvenilir sunucu tarafından yapılabilir.' using errcode = '42501';
  end if;

  -- Son yönetici kontrolü ve rol/list aynası güncellemeleri eşzamanlı işlemlerde
  -- yarışmasın; tüm rol yazımları aynı transaction kilidinden geçer.
  perform pg_advisory_xact_lock(hashtext('akcan_user_roles_admin_lock'));

  if p_user_id is null then raise exception 'Auth UID zorunludur.'; end if;

  select lower(email) into v_auth_email
  from auth.users where id = p_user_id and deleted_at is null;

  if p_islem = 'cikar' then
    select count(*) into v_admin_count
    from private.akcan_user_roles
    where role = 'yonetici' and user_id <> p_user_id;
    if v_admin_count < 1 then raise exception 'En az bir yönetici kalmalı.'; end if;

    delete from private.akcan_user_roles where user_id = p_user_id;

    select coalesce(jsonb_agg(value order by ord), '[]'::jsonb)
    into v_next
    from jsonb_array_elements(coalesce((
      select data->'liste' from public.docs where col='ayarlar' and id='kullanicilar'
    ), '[]'::jsonb)) with ordinality as x(value,ord)
    where value->>'uid' <> p_user_id::text;

  elsif p_islem = 'upsert' then
    if p_rol not in ('yonetici','usta','kasiyer') then raise exception 'Geçersiz rol.'; end if;
    if v_auth_email is null or v_auth_email <> v_email then
      raise exception 'Auth UID ve e-posta eşleşmiyor.' using errcode = '42501';
    end if;

    if p_rol <> 'yonetici' then
      select count(*) into v_admin_count
      from private.akcan_user_roles
      where role='yonetici' and user_id <> p_user_id;
      if exists (select 1 from private.akcan_user_roles where user_id=p_user_id and role='yonetici')
         and v_admin_count < 1 then
        raise exception 'En az bir yönetici kalmalı.';
      end if;
    end if;

    insert into private.akcan_user_roles(user_id,role)
    values (p_user_id,p_rol)
    on conflict (user_id) do update set role=excluded.role, updated_at=now();

    select count(*) into v_match_count
    from jsonb_array_elements(coalesce((
      select data->'liste' from public.docs where col='ayarlar' and id='kullanicilar'
    ), '[]'::jsonb)) as x(value)
    where x.value->>'uid'=p_user_id::text;

    select coalesce(jsonb_agg(
      case when value->>'uid'=p_user_id::text then
        value || jsonb_build_object('uid',p_user_id::text,'eposta',v_email,
          'ad',coalesce(nullif(trim(p_ad),''),v_email),'rol',p_rol)
      else value end order by ord
    ), '[]'::jsonb)
    into v_next
    from jsonb_array_elements(coalesce((
      select data->'liste' from public.docs where col='ayarlar' and id='kullanicilar'
    ), '[]'::jsonb)) with ordinality as x(value,ord);

    if v_match_count=0 then
      v_next := v_next || jsonb_build_array(jsonb_build_object(
        'uid',p_user_id::text,'eposta',v_email,'ad',coalesce(nullif(trim(p_ad),''),v_email),
        'rol',p_rol,'eklenme',(extract(epoch from clock_timestamp())*1000)::bigint
      ));
    end if;
  else
    raise exception 'Geçersiz işlem.';
  end if;

  update public.docs
  set data=jsonb_set(data,'{liste}',v_next,true), updated_at=now()
  where col='ayarlar' and id='kullanicilar';

  if not found then raise exception 'Kullanıcı listesi kaydı bulunamadı.'; end if;
  return v_next;
end;
$$;
revoke all on function public.akcan_yonetici_rol_guncelle(uuid,text,text,text,text) from public, anon, authenticated;
grant execute on function public.akcan_yonetici_rol_guncelle(uuid,text,text,text,text) to service_role;

-- Senkronizasyon gibi ayrıcalıklı iş yalnızca yöneticide; worker private şemada kalır.
create or replace function private.akcan_simdi_esitle()
returns void language plpgsql security definer
set search_path = pg_catalog, private, public
as $$
begin
  if private.akcan_rol() <> 'yonetici' then
    raise exception 'Bu işlem yalnızca yönetici tarafından yapılabilir.' using errcode='42501';
  end if;
  perform public.bh_cagir('bh-push');
  perform public.bh_cagir('bh-pull');
  perform public.bh_cagir('bh-hareket');
end;
$$;
revoke all on function private.akcan_simdi_esitle() from public, anon;
grant execute on function private.akcan_simdi_esitle() to authenticated, service_role;

create or replace function public.akcan_simdi_esitle()
returns void language sql security invoker
set search_path = pg_catalog, public, private
as $$ select private.akcan_simdi_esitle(); $$;
revoke all on function public.akcan_simdi_esitle() from public, anon;
grant execute on function public.akcan_simdi_esitle() to authenticated, service_role;

-- Stok raporlarının güvenli worker'ları private şemada; public fonksiyonlar invoker wrapper.
create or replace function private.akcan_stok_tuketim(gun_sayisi integer default 30)
returns table(stok_id text, depo text, tuketim numeric)
language plpgsql stable security definer
set search_path = pg_catalog, private, public
as $$
begin
  if private.akcan_rol() = 'yok' then
    raise exception 'Yetkisiz.' using errcode='42501';
  end if;
  if gun_sayisi < 1 or gun_sayisi > 400 then
    raise exception 'Gün sayısı 1 ile 400 arasında olmalı.';
  end if;
  return query
    select c.stok_id, c.depo, sum(c.cikis)
    from public.stok_cikis c
    where c.gun > (now() at time zone 'Europe/Istanbul')::date - gun_sayisi
    group by c.stok_id,c.depo;
end;
$$;
revoke all on function private.akcan_stok_tuketim(integer) from public, anon;
grant execute on function private.akcan_stok_tuketim(integer) to authenticated, service_role;

create or replace function public.akcan_stok_tuketim(gun_sayisi integer default 30)
returns table(stok_id text, depo text, tuketim numeric)
language sql stable security invoker
set search_path = pg_catalog, public, private
as $$ select * from private.akcan_stok_tuketim(gun_sayisi); $$;
revoke all on function public.akcan_stok_tuketim(integer) from public, anon;
grant execute on function public.akcan_stok_tuketim(integer) to authenticated, service_role;

create or replace function private.akcan_stok_izleme_baslangic()
returns timestamptz language plpgsql stable security definer
set search_path = pg_catalog, private, public
as $$
begin
  if private.akcan_rol() = 'yok' then return null; end if;
  return (select min(ilk) from public.stok_son);
end;
$$;
revoke all on function private.akcan_stok_izleme_baslangic() from public, anon;
grant execute on function private.akcan_stok_izleme_baslangic() to authenticated, service_role;

create or replace function public.akcan_stok_izleme_baslangic()
returns timestamptz language sql stable security invoker
set search_path = pg_catalog, public, private
as $$ select private.akcan_stok_izleme_baslangic(); $$;
revoke all on function public.akcan_stok_izleme_baslangic() from public, anon;
grant execute on function public.akcan_stok_izleme_baslangic() to authenticated, service_role;

-- Maliyet verisini operasyon kayıtlarından ayır.
insert into public.docs(col,id,data)
select 'maliyet', d.id, jsonb_build_object('alis', d.data->'alis')
from public.docs d
where d.col = 'stok' and d.data ? 'alis' and d.data->'alis' is not null and d.data->'alis' <> 'null'::jsonb
on conflict (col,id) do update
-- Stok kartındaki alış fiyatı BizimHesap'tan (bh-pull) gelen GÜNCEL değerdir;
-- canlıda 09.12.2026'dan beri maliyet koleksiyonu güncellenmediği için stok
-- kartındaki değer kazanır. (Canlı ölçüm 15.12.2026: 176 kartın 6'sında maliyet
-- kaydı eski, 16'sında hiç yok.) Maliyet kaydındaki diğer alanlar korunur.
set data = coalesce(public.docs.data, '{}'::jsonb) || excluded.data, updated_at = now();
insert into public.docs(col,id,data)
select 'maliyet', 'fis:' || d.col || ':' || d.id,
       jsonb_build_object('alis', jsonb_object_agg(k->>'stokId', k->'alis'))
from public.docs d
cross join lateral jsonb_array_elements(case when jsonb_typeof(d.data->'kalemler')='array' then d.data->'kalemler' else '[]'::jsonb end) as item(k)
where d.col in ('isemirleri','satislar')
  and coalesce(k->>'stokId','') <> '' and k ? 'alis' and k->'alis' <> 'null'::jsonb
group by d.col,d.id
on conflict (col,id) do update
set data = (coalesce(public.docs.data, '{}'::jsonb) - 'alis')
  || jsonb_build_object('alis', coalesce(excluded.data->'alis','{}'::jsonb)
    || coalesce(public.docs.data->'alis','{}'::jsonb));

update public.docs set data = data - 'alis', updated_at = now()
where col = 'stok' and data ? 'alis';
update public.docs d set data = jsonb_set(d.data,'{kalemler}',
  coalesce((select jsonb_agg(k - 'alis' order by ord)
    from jsonb_array_elements(coalesce(d.data->'kalemler','[]'::jsonb))
    with ordinality as item(k,ord)), '[]'::jsonb), true), updated_at=now()
where d.col in ('isemirleri','satislar') and jsonb_typeof(d.data->'kalemler')='array'
and exists(select 1 from jsonb_array_elements(d.data->'kalemler') k where k ? 'alis');

create or replace function public.akcan_docs_strip_embedded_cost()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private, auth
as $body$
begin
  if new.col='stok' then
    -- The legacy UI still sends stock purchase cost in docs.data. Persist it
    -- separately only for a manager (or trusted service_role), then always
    -- strip it from the operational stock document.
    if new.data ? 'alis' then
      if coalesce(auth.jwt()->>'role','') = 'service_role'
         or private.akcan_rol() = 'yonetici' then
        insert into public.docs(col,id,data)
        values ('maliyet',new.id,jsonb_build_object('alis',new.data->'alis'))
        on conflict (col,id) do update
          set data = coalesce(public.docs.data,'{}'::jsonb) || excluded.data,
              updated_at = now();
      end if;
      new.data := new.data - 'alis';
    end if;
  elsif new.col in ('isemirleri','satislar') and jsonb_typeof(new.data->'kalemler')='array' then
    new.data := jsonb_set(new.data,'{kalemler}',
      coalesce((select jsonb_agg(k - 'alis' order by ord)
        from jsonb_array_elements(new.data->'kalemler') with ordinality as item(k,ord)), '[]'::jsonb),true);
  end if;
  return new;
end;
$body$;
revoke all on function public.akcan_docs_strip_embedded_cost() from public,anon,authenticated,service_role;
drop trigger if exists akcan_docs_strip_embedded_cost on public.docs;
create trigger akcan_docs_strip_embedded_cost before insert or update on public.docs
for each row execute function public.akcan_docs_strip_embedded_cost();

-- Snapshot manager-controlled unit costs when a service order or sale is saved.
-- Existing snapshots are immutable: later stock-cost changes must not rewrite history.
-- The trigger runs for every operational role, while the protected collection remains
-- readable/writable only through the existing manager RLS policy.
create or replace function private.akcan_docs_snapshot_cost()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $$
declare
  v_fis_id text;
  v_existing jsonb := '{}'::jsonb;
  v_snapshot jsonb := '{}'::jsonb;
  v_item jsonb;
  v_stock_id text;
  v_cost jsonb;
begin
  if new.col not in ('isemirleri','satislar')
     or jsonb_typeof(new.data->'kalemler') is distinct from 'array' then
    return new;
  end if;

  v_fis_id := 'fis:' || new.col || ':' || new.id;
  select coalesce(d.data->'alis','{}'::jsonb)
    into v_existing
    from public.docs d
   where d.col='maliyet' and d.id=v_fis_id;

  v_snapshot := coalesce(v_existing,'{}'::jsonb);

  for v_item in
    select value from jsonb_array_elements(new.data->'kalemler')
  loop
    v_stock_id := nullif(btrim(v_item->>'stokId'),'');
    if v_stock_id is null or v_snapshot ? v_stock_id then
      continue;
    end if;

    select d.data->'alis'
      into v_cost
      from public.docs d
     where d.col='maliyet' and d.id=v_stock_id;

    if v_cost is not null and v_cost <> 'null'::jsonb then
      v_snapshot := jsonb_set(v_snapshot,array[v_stock_id],v_cost,true);
    else
      -- Maliyet yokluğunu da işlem anında sabitle; sonradan eklenen maliyet
      -- geçmiş fişin kârını geriye dönük değiştirmemelidir.
      v_snapshot := jsonb_set(v_snapshot,array[v_stock_id],'null'::jsonb,true);
    end if;
  end loop;

  if v_snapshot is distinct from coalesce(v_existing,'{}'::jsonb) then
    insert into public.docs(col,id,data)
    values ('maliyet',v_fis_id,jsonb_build_object('alis',v_snapshot))
    on conflict (col,id) do update
      set data = jsonb_build_object(
            'alis',
            coalesce(excluded.data->'alis','{}'::jsonb)
            || coalesce(public.docs.data->'alis','{}'::jsonb)
          ),
          updated_at=now();
  end if;

  return new;
end;
$$;
revoke all on function private.akcan_docs_snapshot_cost() from public,anon,authenticated,service_role;
drop trigger if exists akcan_docs_snapshot_cost on public.docs;
create trigger akcan_docs_snapshot_cost
after insert or update on public.docs
for each row execute function private.akcan_docs_snapshot_cost();


-- Kullanıcı rol listesinin aynası istemci tarafından değiştirilemez.
-- Ekran izinleri UI kolaylığıdır; asıl veri sınırı bu RLS politikalarıdır.
-- Bilinmeyen koleksiyonlar varsayılan olarak yalnızca yöneticiye açıktır.
drop policy if exists "yetkili okur" on public.docs;
drop policy if exists "yetkili ekler" on public.docs;
drop policy if exists "yetkili gunceller" on public.docs;
drop policy if exists "yonetici siler" on public.docs;

create policy "yetkili okur" on public.docs
for select to authenticated
using (
  (select public.akcan_rol()) = 'yonetici'
  or (
    (select public.akcan_rol()) in ('usta','kasiyer')
    and (
      (col = 'ayarlar' and id <> 'kullanicilar')
      or col in ('musteriler','araclar','isemirleri','stok','randevular','paketler')
      or (
        (select public.akcan_rol()) = 'kasiyer'
        and col in ('satislar','kasakapanis')
      )
    )
  )
);

create policy "yetkili ekler" on public.docs
for insert to authenticated
with check (
  (
    (select public.akcan_rol()) = 'yonetici'
    and not (col = 'ayarlar' and id = 'kullanicilar')
  )
  or (
    (select public.akcan_rol()) = 'usta'
    and col in ('musteriler','araclar','isemirleri','stok','randevular','paketler')
  )
  or (
    (select public.akcan_rol()) = 'kasiyer'
    and col in ('musteriler','araclar','isemirleri','stok','randevular','paketler','satislar','kasakapanis')
  )
);

create policy "yetkili gunceller" on public.docs
for update to authenticated
using (
  (
    (select public.akcan_rol()) = 'yonetici'
    and not (col = 'ayarlar' and id = 'kullanicilar')
  )
  or (
    (select public.akcan_rol()) = 'usta'
    and col in ('musteriler','araclar','isemirleri','stok','randevular','paketler')
  )
  or (
    (select public.akcan_rol()) = 'kasiyer'
    and col in ('musteriler','araclar','isemirleri','stok','randevular','paketler','satislar','kasakapanis')
  )
)
with check (
  (
    (select public.akcan_rol()) = 'yonetici'
    and not (col = 'ayarlar' and id = 'kullanicilar')
  )
  or (
    (select public.akcan_rol()) = 'usta'
    and col in ('musteriler','araclar','isemirleri','stok','randevular','paketler')
  )
  or (
    (select public.akcan_rol()) = 'kasiyer'
    and col in ('musteriler','araclar','isemirleri','stok','randevular','paketler','satislar','kasakapanis')
  )
);

-- Kayıt silme şimdilik yöneticiye özel kalır.
create policy "yonetici siler" on public.docs
for delete to authenticated
using (
  (select public.akcan_rol()) = 'yonetici'
  and not (col = 'ayarlar' and id = 'kullanicilar')
);

-- anon hiçbir iş verisine erişemez. authenticated erişimi yukarıdaki rol
-- bazlı RLS listeleriyle sınırlandırılır.
revoke all on table public.docs from anon;
revoke truncate, references, trigger, maintain on table public.docs from authenticated;
grant select, insert, update, delete on table public.docs to authenticated;

commit;
