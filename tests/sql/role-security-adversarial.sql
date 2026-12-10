-- Adversarial authorization checks on disposable PostgreSQL 17 only.
\set ON_ERROR_STOP on

do $$
begin
  if exists (
    select 1 from pg_trigger
    where tgrelid='public.docs'::regclass
      and tgname='akcan_maliyet_ayir'
      and not tgisinternal
  ) then
    raise exception 'Eski akcan_maliyet_ayir tetikleyicisi migration sonrasında kaldı';
  end if;
  if to_regprocedure('public.akcan_maliyet_ayir()') is not null
     or to_regprocedure('public.akcan_maliyet_yetkili()') is not null then
    raise exception 'Eski maliyet yetki fonksiyonları migration sonrasında kaldı';
  end if;
  if not exists (
    select 1 from pg_trigger
    where tgrelid='public.docs'::regclass
      and tgname='akcan_docs_strip_embedded_cost'
      and not tgisinternal
  ) then
    raise exception 'Yeni maliyet temizleme tetikleyicisi kurulmadı';
  end if;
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
  if has_function_privilege('authenticated','private.akcan_docs_snapshot_cost()','EXECUTE')
     or has_function_privilege('service_role','private.akcan_docs_snapshot_cost()','EXECUTE') then
    raise exception 'Snapshot trigger fonksiyonu doğrudan istemci veya service_role tarafından çağrılabiliyor';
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
  select count(*) into n from public.docs where col='ayarlar' and id='genel';
  if n <> 1 then raise exception 'Normal kullanıcı genel ayarları okuyamıyor'; end if;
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

-- Usta: servis, araç, müşteri, stok, randevu ve paket kayıtları.
set role authenticated;
select set_config('request.jwt.claim.sub','44444444-4444-4444-8444-444444444444',false);
select set_config('request.jwt.claims','{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}',false);
do $$
declare n integer;
begin
  if public.akcan_rol() <> 'usta' then raise exception 'Usta rolü çözümlenemedi'; end if;
  if (select count(*) from public.docs where
      (col,id) in (
        ('musteriler','test-musteri'),
        ('araclar','test-arac'),
        ('isemirleri','test-is'),
        ('stok','test-stok'),
        ('randevular','test-randevu'),
        ('paketler','test-paket')
      )) <> 6 then
    raise exception 'Usta operasyon fixture kayıtlarını okuyamıyor';
  end if;
  if (select count(*) from public.docs where col in ('satislar','kasakapanis','giderler','alislar','tedarikciler','bhhareket','maliyet')) <> 0 then
    raise exception 'Usta yetkisiz satış/kasa/finans kaydı okuyabiliyor';
  end if;
  if (select count(*) from public.docs where col='ayarlar' and id='genel') <> 1 then
    raise exception 'Usta genel ayarları okuyamıyor';
  end if;
  insert into public.docs(col,id,data) values ('isemirleri','usta-yeni-is','{}'::jsonb);
  insert into public.docs(col,id,data) values
    ('isemirleri','snapshot-workorder',
     '{"kalemler":[{"stokId":"test-stok","alis":999},{"stokId":"test-stok","alis":888},{"stokId":"test-stok-2","alis":777}]}'::jsonb);
  if (select data ? 'alis' from public.docs where col='isemirleri' and id='snapshot-workorder') then
    raise exception 'İş emri snapshot testi gömülü maliyeti temizleyemedi';
  end if;
  begin
    insert into public.docs(col,id,data) values ('satislar','usta-yasak-satis','{}'::jsonb);
    raise exception 'Usta satış kaydı ekleyebildi';
  exception when insufficient_privilege then null;
  end;
  update public.docs set data='{"x":1}'::jsonb where col='giderler' and id='test-gider';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'Usta gider kaydı güncelledi'; end if;
  delete from public.docs where col='isemirleri' and id='usta-yeni-is';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'Usta kayıt silebildi'; end if;
end $$;
reset role;

-- Kasiyer: usta ekranlarına ek olarak satış ve kasa kayıtları.
set role authenticated;
select set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false);
select set_config('request.jwt.claims','{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}',false);
do $$
declare n integer;
begin
  if public.akcan_rol() <> 'kasiyer' then raise exception 'Kasiyer rolü çözümlenemedi'; end if;
  -- Usta senaryosu daha önce kendi test kaydını oluşturur; yalnızca sekiz fixture
  -- kaydını sayarak testler arası veri sızıntısından etkilenme.
  if (select count(*) from public.docs where
      (col,id) in (
        ('musteriler','test-musteri'),
        ('araclar','test-arac'),
        ('isemirleri','test-is'),
        ('stok','test-stok'),
        ('randevular','test-randevu'),
        ('paketler','test-paket'),
        ('satislar','test-satis'),
        ('kasakapanis','test-kasa')
      )) <> 8 then
    raise exception 'Kasiyer sekiz fixture operasyon kaydının tamamını okuyamıyor. rol=%, görünen=%',
      public.akcan_rol(),
      (select count(*) from public.docs where
        (col,id) in (
          ('musteriler','test-musteri'),
          ('araclar','test-arac'),
          ('isemirleri','test-is'),
          ('stok','test-stok'),
          ('randevular','test-randevu'),
          ('paketler','test-paket'),
          ('satislar','test-satis'),
          ('kasakapanis','test-kasa')
        ));
  end if;
  if (select count(*) from public.docs where col in ('giderler','alislar','tedarikciler','bhhareket','maliyet')) <> 0 then
    raise exception 'Kasiyer yetkisiz finans kaydı okuyabiliyor';
  end if;
  insert into public.docs(col,id,data) values ('satislar','kasiyer-yeni-satis','{}'::jsonb);
  insert into public.docs(col,id,data) values
    ('satislar','snapshot-sale',
     '{"kalemler":[{"stokId":"test-stok","alis":999},{"stokId":"test-stok","alis":888},{"stokId":"test-stok-2","alis":777}]}'::jsonb);
  insert into public.docs(col,id,data) values ('kasakapanis','kasiyer-yeni-kasa','{}'::jsonb);
  begin
    insert into public.docs(col,id,data) values ('giderler','kasiyer-yasak-gider','{}'::jsonb);
    raise exception 'Kasiyer gider kaydı ekleyebildi';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- Gömülü maliyet alanları operasyon JSON'undan çıkarılmış olmalı.
set role authenticated;
select set_config('request.jwt.claim.sub','44444444-4444-4444-8444-444444444444',false);
select set_config('request.jwt.claims','{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}',false);
do $$
declare d jsonb;
begin
  select data into d from public.docs where col='stok' and id='test-stok';
  if d ? 'alis' then raise exception 'Usta stok JSON içinden alış maliyetini okuyabiliyor'; end if;
  select data into d from public.docs where col='isemirleri' and id='test-is';
  if exists(select 1 from jsonb_array_elements(d->'kalemler') k where k ? 'alis') then
    raise exception 'Usta iş emri satırında alış maliyetini okuyabiliyor';
  end if;
  update public.docs set data='{"alis":999,"ad":"Manipüle stok"}'::jsonb where col='stok' and id='test-stok';
  select data into d from public.docs where col='stok' and id='test-stok';
  if d ? 'alis' then raise exception 'Usta gömülü maliyet alanını tekrar yazabildi'; end if;
  select data into d from public.docs where col='maliyet' and id='test-stok';
  if d->>'alis' <> '125.50' then
    raise exception 'Usta stok alış maliyetini ayrı maliyet kaydında değiştirebildi: %', d;
  end if;
end $$;
reset role;

set role authenticated;
select set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false);
select set_config('request.jwt.claims','{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}',false);
do $$
declare d jsonb;
begin
  select data into d from public.docs where col='satislar' and id='test-satis';
  if exists(select 1 from jsonb_array_elements(d->'kalemler') k where k ? 'alis') then
    raise exception 'Kasiyer satış satırında alış maliyetini okuyabiliyor';
  end if;
  insert into public.docs(col,id,data) values
    ('satislar','kasiyer-maliyet-denemesi','{"kalemler":[{"stokId":"test-stok","alis":999,"fiyat":200}]}');
  select data into d from public.docs where col='satislar' and id='kasiyer-maliyet-denemesi';
  if exists(select 1 from jsonb_array_elements(d->'kalemler') k where k ? 'alis') then
    raise exception 'Kasiyer yeni satışa alış maliyeti yazabildi';
  end if;
  if (select count(*) from public.docs where col='maliyet') <> 0 then
    raise exception 'Kasiyer korumalı maliyet koleksiyonunu okuyabiliyor';
  end if;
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

-- Yönetici maliyetleri ayrı koleksiyondan okuyabilir; operasyon satırlarına gömemez.
set role authenticated;
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',false);
select set_config('request.jwt.claims','{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}',false);
do $$
declare d jsonb;
begin
  select data into d from public.docs where col='maliyet' and id='test-stok';
  if d->>'alis' <> '125.50' then
    raise exception 'Maliyet backfill stok alış fiyatını korumadı: %', d;
  end if;
  select data into d from public.docs where col='maliyet' and id='fis:isemirleri:test-is';
  if d->'alis'->>'test-stok' <> '125.50' then
    raise exception 'Maliyet backfill iş emri satır maliyetini korumadı: %', d;
  end if;
  select data into d from public.docs where col='maliyet' and id='fis:isemirleri:snapshot-workorder';
  if d->'alis'->>'test-stok' <> '125.50'
     or d->'alis'->>'test-stok-2' <> '225.50'
     or (select count(*) from jsonb_object_keys(d->'alis')) <> 2 then
    raise exception 'İş emri maliyet snapshot değeri yanlış veya aynı stok satırı mükerrer yazıldı: %', d;
  end if;
  select data into d from public.docs where col='maliyet' and id='fis:satislar:snapshot-sale';
  if d->'alis'->>'test-stok' <> '125.50'
     or d->'alis'->>'test-stok-2' <> '225.50'
     or (select count(*) from jsonb_object_keys(d->'alis')) <> 2 then
    raise exception 'Satış maliyet snapshot değeri yanlış veya aynı stok satırı mükerrer yazıldı: %', d;
  end if;
  update public.docs set data='{"alis":777,"ad":"Yönetici güncelledi"}'::jsonb
    where col='stok' and id='test-stok';
  select data into d from public.docs where col='stok' and id='test-stok';
  if d ? 'alis' then raise exception 'Yönetici operasyon kaydına gömülü maliyet yazabildi'; end if;
  select data into d from public.docs where col='maliyet' and id='test-stok';
  if d->>'alis' <> '777' then
    raise exception 'Yönetici stok alış maliyeti ayrı koleksiyona kaydedilmedi: %', d;
  end if;
end $$;
reset role;

-- Maliyet kartı sonradan değişse bile eski kayıtların snapshot değerleri değişmemeli.
update public.docs set data='{"alis":175.00}'::jsonb where col='maliyet' and id='test-stok';
update public.docs set data='{"alis":275.00}'::jsonb where col='maliyet' and id='test-stok-2';

set role authenticated;
select set_config('request.jwt.claim.sub','44444444-4444-4444-8444-444444444444',false);
select set_config('request.jwt.claims','{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}',false);
update public.docs set data=data || '{"not":"snapshot immutability test"}'::jsonb
where col='isemirleri' and id='snapshot-workorder';
reset role;

set role authenticated;
select set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false);
select set_config('request.jwt.claims','{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}',false);
update public.docs set data=data || '{"not":"snapshot immutability test"}'::jsonb
where col='satislar' and id='snapshot-sale';
insert into public.docs(col,id,data) values
  ('satislar','snapshot-sale-after-cost-change',
   '{"kalemler":[{"stokId":"test-stok","alis":1},{"stokId":"test-stok-2","alis":2}]}'::jsonb),
  ('satislar','snapshot-sale-no-cost-at-time',
   '{"kalemler":[{"stokId":"test-stok-no-cost","alis":999,"fiyat":200}]}'::jsonb);
reset role;

set role authenticated;
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',false);
select set_config('request.jwt.claims','{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}',false);
do $$
declare d jsonb;
begin
  select data into d from public.docs where col='maliyet' and id='fis:isemirleri:snapshot-workorder';
  if d->'alis'->>'test-stok' <> '125.50' or d->'alis'->>'test-stok-2' <> '225.50' then
    raise exception 'İş emri geçmiş maliyetleri stok kartı değişince değişti: %', d;
  end if;
  select data into d from public.docs where col='maliyet' and id='fis:satislar:snapshot-sale';
  if d->'alis'->>'test-stok' <> '125.50' or d->'alis'->>'test-stok-2' <> '225.50' then
    raise exception 'Satış geçmiş maliyetleri stok kartı değişince değişti: %', d;
  end if;
  select data into d from public.docs where col='maliyet' and id='fis:satislar:snapshot-sale-after-cost-change';
  if d->'alis'->>'test-stok' <> '175.00' or d->'alis'->>'test-stok-2' <> '275.00' then
    raise exception 'Yeni satış güncel maliyetleri snapshot olarak almadı: %', d;
  end if;

  -- İşlem anında maliyeti olmayan ürün için null snapshot tutulmalı.
  insert into public.docs(col,id,data)
    values ('maliyet','test-stok-no-cost','{"alis":50.00}'::jsonb)
    on conflict (col,id) do update set data=excluded.data;
  update public.docs set data=data || '{"not":"missing cost immutability"}'::jsonb
    where col='satislar' and id='snapshot-sale-no-cost-at-time';
  select data into d from public.docs where col='maliyet' and id='fis:satislar:snapshot-sale-no-cost-at-time';
  if d is null
     or not ((d->'alis') ? 'test-stok-no-cost')
     or (d->'alis'->'test-stok-no-cost') is distinct from 'null'::jsonb then
    raise exception 'İşlem anında olmayan maliyet sonradan geçmiş fişe yazıldı: %', d;
  end if;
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

-- STOK_TUKETIM_ROLE_TEST_V1
-- Only managers may read stock consumption reports.
reset role;

insert into public.stok_cikis(gun, stok_id, depo, cikis)
values (current_date, 'test-stok', 'test-depo', 5);

-- Manager access must succeed.
set role authenticated;
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',false);
select set_config('request.jwt.claims','{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}',false);

do $$
declare n integer;
begin
  select count(*) into n from public.akcan_stok_tuketim(30);
  if n <> 1 then
    raise exception 'Manager could not read stock consumption report: %', n;
  end if;
end $$;
reset role;

-- Technician access must be denied.
set role authenticated;
select set_config('request.jwt.claim.sub','44444444-4444-4444-8444-444444444444',false);
select set_config('request.jwt.claims','{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}',false);

do $$
begin
  begin
    perform 1 from public.akcan_stok_tuketim(30);
    raise exception 'Technician unexpectedly read stock consumption report';
  exception
    when insufficient_privilege then null;
  end;
end $$;
reset role;

-- Cashier access must be denied.
set role authenticated;
select set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false);
select set_config('request.jwt.claims','{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}',false);

do $$
begin
  begin
    perform 1 from public.akcan_stok_tuketim(30);
    raise exception 'Cashier unexpectedly read stock consumption report';
  exception
    when insufficient_privilege then null;
  end;
end $$;
reset role;

select 'Stock consumption role tests passed' as result;
