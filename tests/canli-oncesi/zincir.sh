#!/usr/bin/env bash
# CANLI-ÖNCESİ ZİNCİR PROVASI (canlıya bağlanmaz)
# Boş bir PostgreSQL 17 veritabanında:
#   1) Supabase'in gereken parçalarını taklit eder (roller, auth, net, vault)
#   2) Canlının BUGÜNKÜ halini kurar (supabase/baseline/2026-12-15_canli_sema.sql)
#   3) Canlıdaki durumu taklit eden sentetik veriyi yükler (gerçek müşteri verisi yok)
#   4) 009 → 018 migration'larını sırayla uygular
#   5) Maliyet gizliliği, rol, RPC yetkisi ve veri bütünlüğü kontrollerini çalıştırır
#   6) Tekrar çalıştırma ve 018 geri dönüş / yeniden uygulama provası yapar
# Kullanım: PGHOST=... PGPORT=... PGUSER=postgres [PGPASSWORD=...] bash tests/canli-oncesi/zincir.sh
set -euo pipefail
KOK="$(cd "$(dirname "$0")/../.." && pwd)"
DB="zincir_$(date +%s)"
PSQL=(psql -X -q -v ON_ERROR_STOP=1)
"${PSQL[@]}" -d postgres -c "create database $DB" >/dev/null
trap '"${PSQL[@]}" -d postgres -c "drop database if exists $DB" >/dev/null 2>&1 || true' EXIT
q() { "${PSQL[@]}" -d "$DB" "$@"; }

echo "== 1) Supabase taklidi"
q -f "$KOK/scripts/yedek/supabase_taklit.sql"

echo "== 2) Canlı baseline"
q -f "$KOK/supabase/baseline/2026-12-15_canli_sema.sql"
q -c "insert into public.akcan_gizli values ('fn_url','https://sahte.test'),('fn_secret','sahte')"

echo "== 3) Sentetik canlı-benzeri veri"
q <<'SQL'
set session_replication_role = replica;  -- yükleme sırasında tetikleyiciler çalışmasın
insert into auth.users(id,email,email_confirmed_at) values
 ('feabf446-3197-4f5e-a7c6-0638f1fc71a9','yonetici1@ornek.test',now()),
 ('cd49cd84-fbb2-4cd0-a5cb-25d51580d5d0','yonetici2@ornek.test',now()),
 ('44444444-4444-4444-8444-444444444444','usta@ornek.test',now()),
 ('55555555-5555-4555-8555-555555555555','kasiyer@ornek.test',now());
insert into public.docs(col,id,data) values
 ('ayarlar','kullanicilar','{"id":"kullanicilar","liste":[{"eposta":"yonetici1@ornek.test","ad":"Y1","rol":"yonetici"},{"eposta":"yonetici2@ornek.test","ad":"Y2","rol":"yonetici"}]}'),
 ('ayarlar','genel','{"id":"genel","firma":"Test"}');
-- 200 stok kartı: 1-154 alış = maliyet; 155-160 alış != maliyet (stok güncel); 161-176 maliyet yok; 177-200 alış yok
insert into public.docs(col,id,data)
select 'stok','S'||g, jsonb_build_object('id','S'||g,'ad','Parça '||g,'kaynak','BizimHesap','satis',g*2,
        'miktar',jsonb_build_object('Sultanbeyli',g%7,'Velibaba',g%3)) ||
       case when g<=176 then jsonb_build_object('alis', g*1.5) else '{}'::jsonb end
from generate_series(1,200) g;
insert into public.docs(col,id,data)
select 'maliyet','S'||g, jsonb_build_object('id','S'||g,'alis', case when g<=154 then g*1.5 else 0 end)
from generate_series(1,160) g;
insert into public.docs(col,id,data) values
 ('satislar','SAT1','{"id":"SAT1","no":"STS-1","kalemler":[{"stokId":"S1","adet":1,"fiyat":10}],"bhAktarildi":true,"bhFaturali":true,"iptal":false}'),
 ('maliyet','fis:satislar:SAT1','{"alis":{"S1":1.5}}'),
 ('musteriler','M1','{"id":"M1","ad":"Sentetik Müşteri","devir":1250.75}'),
 ('musteriler','M2','{"id":"M2","ad":"Sıfır Devir","devir":0}'),
 ('musteriler','M3','{"id":"M3","ad":"Avanslı","devir":-120.5}'),
 ('musteriler','M4','{"id":"M4","ad":"Devir alanı yok"}'),
 ('araclar','A1','{"id":"A1","plaka":"34TEST01"}'),
 ('ayarlar','bhhareket','{"id":"bhhareket","bakiye":{"M1":1250.5}}'),
 ('ayarlar','bh','{"id":"bh","kasaListesi":[{"id":"K1","title":"Nakit"}]}'),
 ('kasakapanis','KK1','{"id":"KK1","beklenen":5000,"sayilan":5000}'),
 ('tedarikciler','T1','{"id":"T1","ad":"Tedarikçi"}'),
 ('giderler','G1','{"id":"G1","tutar":100}');
set session_replication_role = origin;
SQL
q -At -c "select 'stok_alisli='||count(*) from docs where col='stok' and data ? 'alis'"

q -At -c "select string_agg(id||'='||coalesce(data->>'devir','YOK'),'|' order by id) from docs where col='musteriler'" > /tmp/devir_once.txt
echo "== 4) Migration'lar 009 → 020"
for f in $(ls "$KOK"/supabase/migrations/0{09,1[0-9],20}_*.sql | sort); do
  echo "   -> $(basename "$f")"; q -f "$f"
done

echo "== 5) Kontroller"
q <<'SQL'
do $$
declare n int; v text;
begin
  -- Maliyet bütünlüğü
  select count(*) into n from docs where col='stok' and data ? 'alis';
  if n <> 0 then raise exception 'HATA: % stok kartında alış fiyatı kaldı', n; end if;
  select count(*) into n from docs s join docs m on m.col='maliyet' and m.id=s.id
   where s.col='stok' and m.id not like 'fis:%' and jsonb_typeof(m.data->'alis')='number'
     and substr(s.id,2)::int <= 176 and (m.data->>'alis')::numeric = substr(s.id,2)::int*1.5;
  if n <> 176 then raise exception 'HATA: 176 kartın maliyeti eşleşmedi (%)', n; end if;
  select count(*) into n from docs where col='maliyet' and id like 'S%' and jsonb_typeof(data->'alis')='number' and (data->>'alis')::numeric = 0;
  if n <> 0 then raise exception 'HATA: eski (0) maliyet değeri güncel stok değerinin üstüne yazıldı (% kayıt)', n; end if;
  if (select data->'alis'->>'S1' from docs where col='maliyet' and id='fis:satislar:SAT1') <> '1.5' then
    raise exception 'HATA: geçmiş fiş maliyet snapshot''ı değişti'; end if;
  if (select count(*) from docs where col='stok') <> 200 then raise exception 'HATA: stok kart sayısı değişti'; end if;
  -- Kayıt dışı tetikleyici kaldırıldı, yeni boru hattı kurulu
  if exists (select 1 from pg_trigger where tgname='docs_stok_maliyet_koru') then raise exception 'HATA: eski tetikleyici duruyor'; end if;
  if not exists (select 1 from pg_trigger where tgname='akcan_docs_strip_embedded_cost') then raise exception 'HATA: maliyet ayırma tetikleyicisi yok'; end if;
  -- RPC yetkileri: SECURITY DEFINER çalışanlar public şemada kalmadı
  select string_agg(p.proname, ',') into v from pg_proc p join pg_namespace s on s.oid=p.pronamespace
   where s.nspname='public' and p.prosecdef and has_function_privilege('authenticated', p.oid, 'EXECUTE');
  if v is not null then raise exception 'HATA: authenticated public SECURITY DEFINER çağırabiliyor: %', v; end if;
  if has_function_privilege('anon','public.akcan_rol()','EXECUTE') then raise exception 'HATA: anon akcan_rol çağırabiliyor'; end if;
  -- Rol tablosu
  select count(*) into n from private.akcan_user_roles where role='yonetici';
  if n <> 2 then raise exception 'HATA: 2 yönetici UID eşlenmedi (%)', n; end if;
  raise notice 'OK maliyet bütünlüğü, tetikleyiciler, RPC yetkileri, UID rol eşleşmesi';
end $$;

-- Rol testleri (Supabase'deki gibi JWT iddiası + rol)
insert into private.akcan_user_roles(user_id, role) values
 ('44444444-4444-4444-8444-444444444444','usta'), ('55555555-5555-4555-8555-555555555555','kasiyer');

-- boş/kimliksiz oturum
set role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated"}',false), set_config('request.jwt.claim.sub','',false);
do $$ begin
  if public.akcan_rol() <> 'yok' then raise exception 'HATA: kimliksiz oturum yetki aldı'; end if;
  if (select count(*) from docs) <> 0 then raise exception 'HATA: kimliksiz oturum kayıt okuyor'; end if;
end $$;
reset role;

-- usta
set role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","sub":"44444444-4444-4444-8444-444444444444"}',false),
       set_config('request.jwt.claim.sub','44444444-4444-4444-8444-444444444444',false);
do $$ declare n int; ok boolean := false; begin
  if public.akcan_rol() <> 'usta' then raise exception 'HATA: usta rolü çözülmedi'; end if;
  select count(*) into n from docs where col='maliyet'; if n <> 0 then raise exception 'HATA: usta maliyet okuyor (%)', n; end if;
  select count(*) into n from docs where data ? 'alis'; if n <> 0 then raise exception 'HATA: usta alış alanı görüyor'; end if;
  select count(*) into n from docs where col='satislar'; if n <> 0 then raise exception 'HATA: usta satışları görüyor'; end if;
  select count(*) into n from docs where col='ayarlar' and id='kullanicilar'; if n <> 0 then raise exception 'HATA: usta kullanıcı listesini görüyor'; end if;
  begin perform * from public.akcan_stok_tuketim(30); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'HATA: usta stok tüketim raporunu çalıştırdı'; end if;
  -- usta stok kartını güncellerken alış fiyatı sokamaz / eski fiyatı geri getiremez
  update docs set data = data || '{"alis":1}'::jsonb where col='stok' and id='S5';
  if (select data ? 'alis' from docs where col='stok' and id='S5') then raise exception 'HATA: usta stok kartına alış yazdı'; end if;
  ok := false; begin delete from docs where col='stok' and id='S5'; get diagnostics n = row_count; ok := (n = 0); end;
  if not ok then raise exception 'HATA: usta kayıt sildi'; end if;
  select count(*) into n from docs where col='ayarlar' and id='bhhareket'; if n <> 0 then raise exception 'HATA: usta cari bakiyelerini görüyor'; end if;
  select count(*) into n from docs where col in ('kasakapanis','tedarikciler','giderler','alislar'); if n <> 0 then raise exception 'HATA: usta kasa/tedarikçi/gider görüyor (%)', n; end if;
  raise notice 'OK usta: maliyet/alış/satış/kullanıcı listesi kapalı, tüketim RPC reddedildi, silme yok';
end $$;
reset role;
do $$ begin
  if (select (data->>'alis')::numeric from docs where col='maliyet' and id='S5') <> 7.5 then raise exception 'HATA: usta güncellemesi maliyeti değiştirdi'; end if;
end $$;

-- kasiyer
set role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","sub":"55555555-5555-4555-8555-555555555555"}',false),
       set_config('request.jwt.claim.sub','55555555-5555-4555-8555-555555555555',false);
do $$ declare n int; begin
  if public.akcan_rol() <> 'kasiyer' then raise exception 'HATA: kasiyer rolü çözülmedi'; end if;
  select count(*) into n from docs where col='maliyet'; if n <> 0 then raise exception 'HATA: kasiyer maliyet okuyor'; end if;
  select count(*) into n from docs where data ? 'alis'; if n <> 0 then raise exception 'HATA: kasiyer alış alanı görüyor'; end if;
  select count(*) into n from docs where col='ayarlar' and id='bhhareket'; if n <> 0 then raise exception 'HATA: kasiyer cari bakiyelerini görüyor'; end if;
  select count(*) into n from docs where col in ('kasakapanis','tedarikciler','giderler','alislar'); if n <> 0 then raise exception 'HATA: kasiyer kasa/tedarikçi/gider görüyor (%)', n; end if;
  select count(*) into n from docs where col='ayarlar' and id='bh'; if n <> 1 then raise exception 'HATA: kasiyer kasa adlarını (satış için gerekli) göremiyor'; end if;
  select count(*) into n from docs where col='satislar'; if n < 1 then raise exception 'HATA: kasiyer satışları göremiyor'; end if;
  begin
    insert into docs(col,id,data) values ('kasakapanis','KK2','{"id":"KK2"}');
    raise exception 'HATA: kasiyer gün sonu kaydı ekledi';
  exception when insufficient_privilege then null; end;
  raise notice 'OK kasiyer: maliyet, alış, cari bakiye, kasa kapanışı, tedarikçi ve gider kapalı; satış ve kasa adları açık';
end $$;
reset role;

-- yönetici
set role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","sub":"feabf446-3197-4f5e-a7c6-0638f1fc71a9"}',false),
       set_config('request.jwt.claim.sub','feabf446-3197-4f5e-a7c6-0638f1fc71a9',false);
do $$ declare n int; begin
  if public.akcan_rol() <> 'yonetici' then raise exception 'HATA: yönetici rolü çözülmedi'; end if;
  select count(*) into n from docs where col='maliyet'; if n < 160 then raise exception 'HATA: yönetici maliyetleri göremiyor'; end if;
  perform * from public.akcan_stok_tuketim(30);
  select count(*) into n from docs where col='kasakapanis' or (col='ayarlar' and id='bhhareket'); if n <> 2 then raise exception 'HATA: yönetici kasa kapanışı/cari bakiye göremiyor'; end if;
  raise notice 'OK yönetici: maliyet, cari bakiye, kasa kapanışı okunuyor, tüketim raporu çalışıyor';
end $$;
reset role;

-- service_role (bh-pull) yeni alış fiyatı yazınca maliyete taşınır, stokta kalmaz
set role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',false);
update docs set data = data || '{"alis":99}'::jsonb where col='stok' and id='S10';
reset role;
do $$ begin
  if (select data ? 'alis' from docs where col='stok' and id='S10') then raise exception 'HATA: servis yazımı stokta alış bıraktı'; end if;
  if (select (data->>'alis')::numeric from docs where col='maliyet' and id='S10') <> 99 then raise exception 'HATA: servis alışı maliyete taşınmadı'; end if;
  raise notice 'OK bh-pull yolu: yeni alış fiyatı maliyete taşındı';
end $$;
SQL


echo "== 5b) 020 cari devir gizliliği"
q -At -c "select string_agg(m.id||'='||coalesce(g.data->>'devir','YOK'),'|' order by m.id) from docs m left join docs g on g.col='carigizli' and g.id=m.id where m.col='musteriler'" > /tmp/devir_sonra.txt
diff /tmp/devir_once.txt /tmp/devir_sonra.txt && echo "OK 020: her müşterinin devir değeri carigizli'de birebir (sıfır, eksi ve olmayan dahil)"
q <<'SQL'
do $$ declare n int; begin
  select count(*) into n from docs where col='musteriler' and data ? 'devir'; if n<>0 then raise exception 'HATA: müşteri kaydında devir kaldı (%)', n; end if;
end $$;
insert into private.akcan_user_roles(user_id, role) values
 ('44444444-4444-4444-8444-444444444444','usta'), ('55555555-5555-4555-8555-555555555555','kasiyer') on conflict do nothing;
-- usta ve kasiyer: carigizli kapalı, müşteri kaydında devir yok, devir yazamaz
set role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","sub":"55555555-5555-4555-8555-555555555555"}',false), set_config('request.jwt.claim.sub','55555555-5555-4555-8555-555555555555',false);
do $$ declare n int; begin
  select count(*) into n from docs where col='carigizli'; if n<>0 then raise exception 'HATA: kasiyer carigizli okuyor'; end if;
  select count(*) into n from docs where col='musteriler' and data ? 'devir'; if n<>0 then raise exception 'HATA: kasiyer devir görüyor'; end if;
end $$;
-- kalıcı güncelleme (hata yakalama bloğu dışında): devir yok sayılmalı, telefon kaydedilmeli
update docs set data = data || '{"devir":999999,"tel":"0500"}'::jsonb where col='musteriler' and id='M1';
do $$ begin
  insert into docs(col,id,data) values ('carigizli','M9','{"devir":1}');
  raise exception 'HATA: kasiyer carigizli yazdı';
exception when insufficient_privilege then null;
end $$;
reset role;
do $$ begin
  if (select data->>'tel' from docs where col='musteriler' and id='M1') <> '0500' then raise exception 'HATA: kasiyerin telefon güncellemesi kaydedilmedi'; end if;
  if (select data->>'devir' from docs where col='carigizli' and id='M1') <> '1250.75' then raise exception 'HATA: kasiyer güncellemesi devri değiştirdi'; end if;
  if (select data ? 'devir' from docs where col='musteriler' and id='M1') then raise exception 'HATA: kasiyerin yazdığı devir müşteri kaydında kaldı'; end if;
  raise notice 'OK 020 kasiyer: devir görünmüyor; yazdığı devir (999999) yok sayıldı, gerçek devir 1250.75 korundu; telefon güncellemesi kalıcı; carigizli yazamıyor';
end $$;
set role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","sub":"44444444-4444-4444-8444-444444444444"}',false), set_config('request.jwt.claim.sub','44444444-4444-4444-8444-444444444444',false);
do $$ declare n int; begin
  select count(*) into n from docs where col='carigizli'; if n<>0 then raise exception 'HATA: usta carigizli okuyor'; end if;
  raise notice 'OK 020 usta: carigizli kapalı';
end $$;
reset role;
-- yönetici: okur ve değiştirir
set role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","sub":"feabf446-3197-4f5e-a7c6-0638f1fc71a9"}',false), set_config('request.jwt.claim.sub','feabf446-3197-4f5e-a7c6-0638f1fc71a9',false);
do $$ declare n int; begin
  select count(*) into n from docs where col='carigizli'; if n<3 then raise exception 'HATA: yönetici carigizli göremiyor (%)', n; end if;
  update docs set data = data || '{"devir":300}'::jsonb where col='musteriler' and id='M2';
  if (select data->>'devir' from docs where col='carigizli' and id='M2') <> '300' then raise exception 'HATA: yönetici devir güncellemesi kaydedilmedi'; end if;
  if (select data ? 'devir' from docs where col='musteriler' and id='M2') then raise exception 'HATA: devir müşteri kaydında kaldı'; end if;
  raise notice 'OK 020 yönetici: devir okunuyor ve güncellenebiliyor';
end $$;
reset role;
-- bh-pull (service_role) yolu
set role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',false);
update docs set data = data || '{"devir":77.5}'::jsonb where col='musteriler' and id='M4';
reset role;
do $$ begin
  if (select data->>'devir' from docs where col='carigizli' and id='M4') <> '77.5' then raise exception 'HATA: bh-pull devri carigizli''ye yazılmadı'; end if;
  delete from docs where col='musteriler' and id='M4';
  if exists (select 1 from docs where col='carigizli' and id='M4') then raise exception 'HATA: silinen müşterinin devri kaldı'; end if;
  raise notice 'OK 020 bh-pull yolu ve silme temizliği';
end $$;
SQL

echo "== 6) Tekrar çalıştırma ve 018 geri dönüş provası"
for f in 009 010 011 012 013 014 015 017 018 019 020; do q -f "$(ls "$KOK"/supabase/migrations/${f}_*.sql)"; done
q -f "$KOK/supabase/geri_donus/018_geri.sql"
q -At -c "select 'geri_donus_sonrasi_eski_tetikleyici='||count(*) from pg_trigger where tgname='docs_stok_maliyet_koru'"
q -f "$KOK/supabase/migrations/018_canli_uyum.sql"
q -At -c "select 'yeniden_uygulama_sonrasi_eski_tetikleyici='||count(*) from pg_trigger where tgname='docs_stok_maliyet_koru'"
echo "ZİNCİR PROVASI BAŞARILI"

echo "== 7) 019 geri dönüş / yeniden uygulama provası"
q -f "$KOK/supabase/geri_donus/019_geri.sql"
q -At -c "select 'geri_donus_sonrasi_bhhareket_kurali='||(position('bhhareket' in qual)>0) from pg_policies where tablename='docs' and policyname='yetkili okur'"
q -f "$KOK/supabase/migrations/019_rol_gizlilik_ek.sql"
q -At -c "select 'yeniden_uygulama_sonrasi_bhhareket_kurali='||(position('bhhareket' in qual)>0) from pg_policies where tablename='docs' and policyname='yetkili okur'"
echo "== 8) 020 geri dönüş provası"
q -f "$KOK/supabase/geri_donus/020_geri.sql"
q -At -c "select 'geri_donus_sonrasi_musteride_devir='||count(*) from docs where col='musteriler' and data ? 'devir'"
q -f "$KOK/supabase/migrations/020_cari_devir_gizlilik.sql"
q -At -c "select 'yeniden_uygulama_sonrasi_musteride_devir='||count(*) from docs where col='musteriler' and data ? 'devir'"
echo "ZİNCİR PROVASI (020 DAHİL) BAŞARILI"
