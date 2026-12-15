#!/usr/bin/env bash
# CANLI GEÇİŞ PENCERESİ UYUM VE HACİM TESTİ (canlıya bağlanmaz; gerçek müşteri verisi yok)
#
# 1) Canlıyla aynı hacimde sentetik veri (docs ≈ 13.970 satır, ≈ 11 MB; stok_son 10.488; stok_cikis 411)
# 2) 009 → 020 her migration ayrı ayrı, süresi ölçülerek ve lock_timeout = 5 sn ile uygulanır
# 3) Geçiş penceresi: migration'lar bitti ama site ve Edge Function'lar henüz ESKİ sürümde.
#    Eski sitenin ve eski fonksiyonların yaptığı yazma/okuma çağrıları tek tek denenir.
# 4) Canlı şema parmak izinin baseline ile aynı olduğu (yerel baseline = canlı) kontrol edilir.
# Kullanım: PGHOST=... PGPORT=... PGUSER=postgres bash tests/canli-oncesi/gecis_uyum.sh [canli_sema_izi]
set -euo pipefail
KOK="$(cd "$(dirname "$0")/../.." && pwd)"
CANLI_IZ="${1:-}"
DB="gecis_$(date +%s)"
PSQL=(psql -X -q -v ON_ERROR_STOP=1)
"${PSQL[@]}" -d postgres -c "create database $DB" >/dev/null
trap '"${PSQL[@]}" -d postgres -c "drop database if exists $DB" >/dev/null 2>&1 || true' EXIT
q() { "${PSQL[@]}" -d "$DB" "$@"; }

q -f "$KOK/scripts/yedek/supabase_taklit.sql" >/dev/null
q -f "$KOK/supabase/baseline/2026-12-15_canli_sema.sql" >/dev/null
q -c "insert into public.akcan_gizli values ('fn_url','https://sahte.test'),('fn_secret','sahte')"

if [ -n "$CANLI_IZ" ]; then
  YEREL_IZ="$(q -At <<'SQL'
with f as (select 'fn|'||n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||')|'||md5(pg_get_functiondef(p.oid))||'|secdef='||p.prosecdef||'|acl='||coalesce(array_to_string(p.proacl,','),'') x from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private') and p.prokind='f'),
t as (select 'tg|'||c.relname||'.'||tg.tgname||'|'||md5(pg_get_triggerdef(tg.oid)) x from pg_trigger tg join pg_class c on c.oid=tg.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and not tg.tgisinternal),
po as (select 'pol|'||tablename||'.'||policyname||'|'||md5(coalesce(qual,'')||'#'||coalesce(with_check,'')||'#'||cmd||'#'||array_to_string(roles,',')) x from pg_policies where schemaname='public'),
co as (select 'col|'||table_name||'.'||column_name||'|'||data_type||'|'||is_nullable||'|'||coalesce(column_default,'') x from information_schema.columns where table_schema='public'),
g as (select 'grant|'||table_name||'|'||grantee||'|'||string_agg(privilege_type,',' order by privilege_type) x from information_schema.role_table_grants where table_schema='public' and grantee in ('anon','authenticated','service_role') group by table_name,grantee)
select md5(string_agg(x, E'\n' order by x collate "C")) from (select x from f union all select x from t union all select x from po union all select x from co union all select x from g) a;
SQL
)"
  if [ "$YEREL_IZ" = "$CANLI_IZ" ]; then echo "OK şema parmak izi: yerel baseline = canlı ($YEREL_IZ)"; else echo "HATA: yerel baseline izi $YEREL_IZ, canlı $CANLI_IZ"; exit 1; fi
fi

echo "== Canlı hacminde sentetik veri"
q <<'SQL'
set session_replication_role = replica;
insert into auth.users(id,email,email_confirmed_at) values
 ('feabf446-3197-4f5e-a7c6-0638f1fc71a9','yonetici@ornek.test',now()),
 ('cd49cd84-fbb2-4cd0-a5cb-25d51580d5d0','kasiyer@ornek.test',now()),
 ('44444444-4444-4444-8444-444444444444','yeni-usta@ornek.test',now());
insert into docs(col,id,data) values ('ayarlar','kullanicilar','{"id":"kullanicilar","liste":[{"eposta":"yonetici@ornek.test","ad":"Y","rol":"yonetici"},{"eposta":"kasiyer@ornek.test","ad":"K","rol":"kasiyer"}]}')
 on conflict (col,id) do update set data=excluded.data;
insert into docs(col,id,data) select 'stok','S'||g, jsonb_build_object('id','S'||g,'ad','Parça '||g,'kod','K-'||g,'satis',g*2,'kaynak','BizimHesap',
  'miktar',jsonb_build_object('Sultanbeyli',g%7,'Velibaba',g%3),
  'hareketler',(select jsonb_agg(jsonb_build_object('t',1794000000000+h,'tur','satis','adet',1,'not','sentetik hareket kaydı '||h)) from generate_series(1,8) h))
  || case when g<=176 then jsonb_build_object('alis', round((g*13.37)::numeric,6)) else '{}'::jsonb end
  from generate_series(1,5292) g;
insert into docs(col,id,data) select 'maliyet','S'||g, jsonb_build_object('id','S'||g,'alis', case when g<=154 then round((g*13.37)::numeric,6) when g<=158 then 1 else 0 end) from generate_series(1,160) g;
insert into docs(col,id,data) select 'maliyet','D'||g, jsonb_build_object('id','D'||g,'alis', g*1.5) from generate_series(1,5116) g;
insert into docs(col,id,data) select 'maliyet','fis:satislar:F'||g, '{"alis":{"S1":1}}' from generate_series(1,5) g;
insert into docs(col,id,data) select 'bhhareket','H'||g, jsonb_build_object('id','H'||g,'tutar',g,'musteriId','M'||(g%202+1),'tarih',1794000000000+g) from generate_series(1,2263) g;
insert into docs(col,id,data) select 'giderler','G'||g, jsonb_build_object('id','G'||g,'tutar',g,'kaynak','BizimHesap Excel') from generate_series(1,714) g;
insert into docs(col,id,data) select 'musteriler','M'||g, jsonb_build_object('id','M'||g,'ad','Müşteri '||g,'tel','0500','odemeler','[]'::jsonb,'devir', case when g<=34 then g*101.25 else 0 end) from generate_series(1,202) g;
insert into docs(col,id,data) select 'araclar','A'||g, jsonb_build_object('id','A'||g,'plaka','34T'||g,'musteriId','M'||g) from generate_series(1,115) g;
insert into docs(col,id,data) select 'tedarikciler','T'||g, jsonb_build_object('id','T'||g,'ad','Tedarikçi '||g) from generate_series(1,90) g;
insert into docs(col,id,data) select 'satislar','SAT'||g, jsonb_build_object('id','SAT'||g,'no','STS-'||g,'kalemler',jsonb_build_array(jsonb_build_object('stokId','S1','adet',1,'fiyat',10)),'bhAktarildi',true,'bhFaturali',g=1,'iptal',g>1) from generate_series(1,5) g;
insert into docs(col,id,data) values ('ayarlar','bhhareket','{"id":"bhhareket","bakiye":{"M1":12.5}}'),('ayarlar','bh','{"id":"bh","kasaListesi":[{"id":"K1","title":"Nakit"}]}'),
 ('ayarlar','genel','{"id":"genel"}'),('ayarlar','senkron','{"id":"senkron"}'),('kasakapanis','KK1','{"id":"KK1","beklenen":100}'),
 ('randevular','R1','{"id":"R1"}'),('randevular','R2','{"id":"R2"}') on conflict (col,id) do nothing;
insert into stok_son select 'S'||g,'Sultanbeyli',g%7,now(),now() from generate_series(1,10488) g;
insert into stok_cikis select current_date-(g%30),'S'||g,'Sultanbeyli',1 from generate_series(1,411) g;
SQL
q -At -c "select 'docs_satir='||count(*)||' docs_boyut='||pg_size_pretty(pg_total_relation_size('public.docs')) from docs"
q -At -c "select string_agg(id||'='||coalesce(data->>'devir','YOK'),'|' order by id) from docs where col='musteriler'" > /tmp/gecis_devir_once
q -At -c "with s as (select id, data->'alis' a from docs where col='stok' and data ? 'alis'), b as (select m.id, case when s.id is not null then coalesce(m.data,'{}'::jsonb)||jsonb_build_object('alis',s.a) else m.data end d from docs m left join s on s.id=m.id where m.col='maliyet' union all select s.id, jsonb_build_object('alis',s.a) from s where not exists (select 1 from docs m where m.col='maliyet' and m.id=s.id)) select md5(string_agg(id||'='||d::text,'|' order by id)) from b" > /tmp/gecis_maliyet_beklenen

echo "== 009 → 020 (her biri ayrı; lock_timeout 5 sn; süre ölçülür)"
for f in $(ls "$KOK"/supabase/migrations/0{09,1[0-9],20}_*.sql | sort); do
  b=$(date +%s%N)
  PGOPTIONS="-c lock_timeout=5s -c statement_timeout=120s" "${PSQL[@]}" -d "$DB" -f "$f" >/dev/null
  e=$(date +%s%N)
  printf '   %-40s %6d ms\n' "$(basename "$f")" $(( (e-b)/1000000 ))
done

echo "== Veri bütünlüğü"
GERCEK=$(q -At -c "select md5(string_agg(id||'='||data::text,'|' order by id)) from docs where col='maliyet'")
[ "$GERCEK" = "$(cat /tmp/gecis_maliyet_beklenen)" ] && echo "OK 016: maliyet koleksiyonu beklenen parmak iziyle birebir" || { echo "HATA: maliyet izi uyuşmadı"; exit 1; }
q -At -c "select string_agg(m.id||'='||coalesce(g.data->>'devir','YOK'),'|' order by m.id) from docs m left join docs g on g.col='carigizli' and g.id=m.id where m.col='musteriler'" > /tmp/gecis_devir_sonra
diff -q /tmp/gecis_devir_once /tmp/gecis_devir_sonra >/dev/null && echo "OK 020: 202 müşterinin devri carigizli'de birebir" || { echo "HATA: devir farkı"; exit 1; }
q -At -c "select 'stok_sayisi='||count(*)||' miktar_izi='||md5(string_agg(id||(data->'miktar')::text||(data->>'satis'),'|' order by id)) from docs where col='stok'" > /tmp/gecis_stok
echo "   $(cat /tmp/gecis_stok)"

echo "== Geçiş penceresi: ESKİ site ve ESKİ Edge Function'lar yeni şemada"
q <<'SQL'
\o /dev/null
-- (a) Eski site, yönetici: akcan_rol, tüketim raporu, izleme başlangıcı, tüm veriyi okuma
set role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","sub":"feabf446-3197-4f5e-a7c6-0638f1fc71a9","email":"yonetici@ornek.test"}',false), set_config('request.jwt.claim.sub','feabf446-3197-4f5e-a7c6-0638f1fc71a9',false);
do $$ declare r text; n int; begin
  r := public.akcan_rol(); if r <> 'yonetici' then raise exception 'HATA: eski site yönetici rolü %', r; end if;
  select count(*) into n from public.akcan_stok_tuketim(30);
  perform public.akcan_stok_izleme_baslangic();
  select count(*) into n from docs; if n < 13000 then raise exception 'HATA: yönetici tüm veriyi göremiyor (%)', n; end if;
  raise notice 'OK (a) eski site yönetici: rpc akcan_rol/akcan_stok_tuketim/akcan_stok_izleme_baslangic çalışıyor, % kayıt okunuyor', n;
end $$;
-- (b) Eski site yönetici stok kartını alış fiyatıyla kaydeder -> alış maliyete taşınır
insert into docs(col,id,data) values ('stok','S5', (select data || '{"alis":999.5,"ad":"Parça 5 (düzenlendi)"}'::jsonb from docs where col='stok' and id='S5'))
 on conflict (col,id) do update set data=excluded.data;
do $$ begin
  if (select data ? 'alis' from docs where col='stok' and id='S5') then raise exception 'HATA: alış stok kartında kaldı'; end if;
  if (select data->>'alis' from docs where col='maliyet' and id='S5') <> '999.5' then raise exception 'HATA: alış maliyete yazılmadı'; end if;
  raise notice 'OK (b) eski site yönetici stok kaydı: alış fiyatı maliyete taşındı, stok kartında yok';
end $$;
-- (c) Eski site yönetici müşteri kaydı: devir alanına dokunmadan (alan yok) -> carigizli değişmez
update docs set data = data || '{"tel":"0555"}'::jsonb where col='musteriler' and id='M1';
do $$ begin
  if (select data->>'devir' from docs where col='carigizli' and id='M1') <> '101.25' then raise exception 'HATA: devir değişti'; end if;
  raise notice 'OK (c) eski site müşteri kaydı (devir alanı gönderilmeden): devir korundu';
end $$;
-- (c2) Eski site yönetici devir alanını 0 olarak gönderirse: carigizli 0 olur (aşağıda bh-pull düzeltir)
update docs set data = data || '{"devir":0}'::jsonb where col='musteriler' and id='M2';
reset role;
-- (d) Eski bh-pull (service_role): BizimHesap bakiyesini yazar -> carigizli kendiliğinden düzelir
set role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',false), set_config('request.jwt.claim.sub','',false);
insert into docs(col,id,data) values ('musteriler','M2',(select data || '{"devir":202.5,"guncelleme":1}'::jsonb from docs where col='musteriler' and id='M2'))
 on conflict (col,id) do update set data=excluded.data;
-- eski bh-pull stok yazımı (alış dahil, maliyet birleştirilmiş)
insert into docs(col,id,data) values ('stok','S6',(select data || '{"alis":6.66}'::jsonb from docs where col='stok' and id='S6'))
 on conflict (col,id) do update set data=excluded.data;
-- eski bh-push: satış belgesine BizimHesap alanları yazar
update docs set data = data || '{"bhGuid":"GUID-1","bhAktarildi":true}'::jsonb where col='satislar' and id='SAT2';
reset role;
do $$ begin
  if (select data->>'devir' from docs where col='carigizli' and id='M2') <> '202.5' then raise exception 'HATA: bh-pull devri düzeltmedi'; end if;
  if (select data->>'alis' from docs where col='maliyet' and id='S6') <> '6.66' then raise exception 'HATA: bh-pull alışı maliyete yazmadı'; end if;
  if (select data->>'bhGuid' from docs where col='satislar' and id='SAT2') <> 'GUID-1' then raise exception 'HATA: eski bh-push yazamadı'; end if;
  raise notice 'OK (d) eski bh-pull/bh-push (service_role): devir ve alış doğru yere yazılıyor, (c2)deki yanlış 0 bir sonraki senkronda düzeldi; BizimHesap alanları yazılabiliyor';
end $$;
-- (e) Eski kullanici-yonet (service_role, e-posta listesi): yeni kullanıcıyı listeye "usta" ekler
set role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',false);
update docs set data = jsonb_set(data,'{liste}', data->'liste' || '[{"eposta":"yeni-usta@ornek.test","ad":"U","rol":"usta"}]'::jsonb) where col='ayarlar' and id='kullanicilar';
reset role;
set role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","sub":"44444444-4444-4444-8444-444444444444","email":"yeni-usta@ornek.test"}',false), set_config('request.jwt.claim.sub','44444444-4444-4444-8444-444444444444',false);
do $$ declare r text; n int; begin
  r := public.akcan_rol(); select count(*) into n from docs;
  if r <> 'yok' or n <> 0 then raise exception 'HATA: eski kullanici-yonet ile eklenen kullanıcı yetki aldı (% / %)', r, n; end if;
  raise notice 'OK (e) eski kullanici-yonet ile eklenen kullanıcı: rol "yok", 0 kayıt (güvenli tarafta kalır; yeni kullanici-yonet gerekli)';
end $$;
reset role;
-- (f) Eski site, kasiyer: satış ekler, stok miktarını düşürür, maliyet/devir/bakiye/gün sonu göremez
set role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","sub":"cd49cd84-fbb2-4cd0-a5cb-25d51580d5d0","email":"kasiyer@ornek.test"}',false), set_config('request.jwt.claim.sub','cd49cd84-fbb2-4cd0-a5cb-25d51580d5d0',false);
create temp table _once as select (data#>>'{miktar,Sultanbeyli}')::int m from docs where col='stok' and id='S7';
grant select on _once to authenticated;
insert into docs(col,id,data) values ('satislar','SATK','{"id":"SATK","no":"STS-K","kalemler":[{"stokId":"S7","adet":1,"fiyat":14}],"iptal":false,"tahsilatlar":[{"t":1,"tutar":14,"yontem":"Nakit"}]}');
update docs set data = jsonb_set(data,'{miktar,Sultanbeyli}', to_jsonb((data#>>'{miktar,Sultanbeyli}')::int - 1)) where col='stok' and id='S7';
do $$ declare n int; begin
  if public.akcan_rol() <> 'kasiyer' then raise exception 'HATA: kasiyer rolü'; end if;
  select count(*) into n from docs where col in ('maliyet','carigizli','kasakapanis','tedarikciler','giderler','alislar') or (col='ayarlar' and id in ('bhhareket','kullanicilar')) or (col='stok' and data ? 'alis') or (col='musteriler' and data ? 'devir');
  if n <> 0 then raise exception 'HATA: kasiyer gizli veri görüyor (%)', n; end if;
  if (select (data#>>'{miktar,Sultanbeyli}')::int from docs where col='stok' and id='S7') <> (select m - 1 from _once) then raise exception 'HATA: kasiyer stok düşemedi'; end if;
  if not exists (select 1 from docs where col='satislar' and id='SATK') then raise exception 'HATA: kasiyer satış ekleyemedi'; end if;
  begin perform public.akcan_stok_tuketim(30); raise exception 'HATA: kasiyer tüketim raporu çalıştırdı';
  exception when insufficient_privilege then null; end;
  raise notice 'OK (f) eski site kasiyer: satış ekleme ve stok düşme çalışıyor; maliyet, alış, devir, cari bakiye, gün sonu, tedarikçi, gider kapalı; tüketim raporu reddedildi';
end $$;
reset role;
-- (g) anonim
set role anon;
do $$ begin
  begin perform count(*) from docs; raise exception 'HATA: anon docs okudu'; exception when insufficient_privilege then null; end;
  begin perform public.akcan_rol(); raise exception 'HATA: anon akcan_rol çağırdı'; exception when insufficient_privilege then null; end;
  raise notice 'OK (g) anonim: docs ve RPC reddedildi';
end $$;
reset role;
SQL
echo "== 020 sonrası yetki envanteri (Supabase varsayılan yetkileri taklit edilerek)"
q -At -c "select '   anon çalıştırabilir: '||coalesce(string_agg(n.nspname||'.'||p.proname, ', ' order by 1),'(yok)') from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private') and p.prokind='f' and has_function_privilege('anon', p.oid, 'EXECUTE') and has_schema_privilege('anon', n.oid, 'USAGE')"
q -At -c "select '   authenticated çalıştırabilir (SECURITY DEFINER): '||string_agg(n.nspname||'.'||p.proname, ', ' order by 1) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private') and p.prokind='f' and p.prosecdef and has_function_privilege('authenticated', p.oid, 'EXECUTE') and has_schema_privilege('authenticated', n.oid, 'USAGE') and p.prorettype <> 'trigger'::regtype"
q -At -c "select '   anon tablo yetkisi: '||coalesce(string_agg(distinct table_schema||'.'||table_name, ', '),'(yok)') from information_schema.role_table_grants where grantee='anon' and table_schema in ('public','private')"
echo "GEÇİŞ UYUM TESTİ BAŞARILI"
