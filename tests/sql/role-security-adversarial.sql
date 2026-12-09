-- Adversarial authorization checks on disposable PostgreSQL 17 only.
\set ON_ERROR_STOP on

do $$
begin
  if has_table_privilege('anon','public.docs','SELECT') then
    raise exception 'anon public.docs okuyabiliyor';
  end if;
  if has_function_privilege('anon','public.akcan_rol()','EXECUTE') then
    raise exception 'anon akcan_rol çağırabiliyor';
  end if;
  if has_table_privilege('authenticated','private.akcan_user_roles','SELECT')
     or has_table_privilege('authenticated','private.akcan_user_roles','INSERT')
     or has_table_privilege('authenticated','private.akcan_user_roles','UPDATE')
     or has_table_privilege('authenticated','private.akcan_user_roles','DELETE') then
    raise exception 'authenticated özel rol tablosuna doğrudan erişebiliyor';
  end if;
  if has_function_privilege('authenticated','public.akcan_yonetici_rol_guncelle(uuid,text,text,text,text)','EXECUTE') then
    raise exception 'authenticated yönetici rol RPC çağırabiliyor';
  end if;
end $$;

-- Normal kullanıcı: hassas kayıtlar ve kullanıcı rol aynası görünmemeli/değişmemeli.
set role authenticated;
select set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false);
select set_config('request.jwt.claims','{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}',false);
do $$
declare n integer;
begin
  if public.akcan_rol() <> 'kasiyer' then raise exception 'Normal kullanıcı (kasiyer) rolü yanlış çözümlendi'; end if;
  select count(*) into n from public.docs where col='maliyet';
  if n <> 0 then raise exception 'Normal kullanıcı maliyet kaydını okuyabiliyor'; end if;
  select count(*) into n from public.docs where col='alislar';
  if n <> 0 then raise exception 'Normal kullanıcı alış kaydını okuyabiliyor'; end if;
  select count(*) into n from public.docs where col='ayarlar' and id='kullanicilar';
  if n <> 0 then raise exception 'Normal kullanıcı yönetici listesini okuyabiliyor'; end if;
  select count(*) into n from public.docs where col='genel' and id='test-genel';
  if n <> 1 then raise exception 'Normal kullanıcı genel iş kaydını okuyamıyor'; end if;
  update public.docs set data='{"liste":[]}'::jsonb where col='ayarlar' and id='kullanicilar';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'Normal kullanıcı rol listesini güncelledi'; end if;
  delete from public.docs where col='ayarlar' and id='kullanicilar';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'Normal kullanıcı rol listesini sildi'; end if;
  begin
    insert into public.docs(col,id,data) values ('ayarlar','kullanicilar','{"liste":[]}'::jsonb);
    raise exception 'Normal kullanıcı rol listesi ekleyebildi';
  exception when insufficient_privilege then
    null;
  end;
end $$;
reset role;

-- Yönetici rol listesine erişebilir ancak istemci üzerinden rol aynasını değiştiremez.
set role authenticated;
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',false);
select set_config('request.jwt.claims','{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}',false);
do $$
declare n integer;
begin
  if public.akcan_rol() <> 'yonetici' then raise exception 'Yönetici rolü çözümlenemedi'; end if;
  select count(*) into n from public.docs where col='ayarlar' and id='kullanicilar';
  if n <> 1 then raise exception 'Yönetici kullanıcı listesini okuyamıyor'; end if;
  update public.docs set data='{"liste":[]}'::jsonb where col='ayarlar' and id='kullanicilar';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'Yönetici doğrudan rol aynasını güncelledi'; end if;
  delete from public.docs where col='ayarlar' and id='kullanicilar';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'Yönetici doğrudan rol aynasını sildi'; end if;
  begin
    insert into public.docs(col,id,data) values ('ayarlar','kullanicilar','{"liste":[]}'::jsonb);
    raise exception 'Yönetici doğrudan rol aynası ekleyebildi';
  exception when insufficient_privilege then
    null;
  end;
end $$;
reset role;

-- Yetki kaldırma Auth kullanıcısını silmemeli; son yönetici koruması iki yönden sınanır.
set role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',false);
select public.akcan_yonetici_rol_guncelle(
  '11111111-1111-4111-8111-111111111111',
  'admin1@example.test','Test Admin 1','usta','upsert'
);
do $$
begin
  begin
    perform public.akcan_yonetici_rol_guncelle(
      '22222222-2222-4222-8222-222222222222',
      'admin2@example.test','Test Admin 2','usta','upsert'
    );
    raise exception 'Son yönetici yetkisi düşürülebildi';
  exception when others then
    if sqlerrm = 'Son yönetici yetkisi düşürülebildi' then raise; end if;
  end;
  begin
    perform public.akcan_yonetici_rol_guncelle(
      '22222222-2222-4222-8222-222222222222',
      'admin2@example.test','Test Admin 2',null,'cikar'
    );
    raise exception 'Son yönetici silinebildi';
  exception when others then
    if sqlerrm = 'Son yönetici silinebildi' then raise; end if;
  end;
end $$;
reset role;

do $$
begin
  if (select role from private.akcan_user_roles where user_id='22222222-2222-4222-8222-222222222222') <> 'yonetici' then
    raise exception 'Son yönetici kaydı korunmadı';
  end if;
  if not exists (select 1 from auth.users where id='11111111-1111-4111-8111-111111111111') then
    raise exception 'Rol kaldırma Auth hesabını sildi';
  end if;
  if (select role from private.akcan_user_roles where user_id='11111111-1111-4111-8111-111111111111') <> 'usta' then
    raise exception 'Yönetici rol düşürme işlemi beklenen şekilde uygulanmadı';
  end if;
end $$;

select '✓ Adversarial role security checks passed' as result;
