#!/usr/bin/env bash
# 037 cihaz bildirimi: giriş yapmış kullanıcı yalnız kendi adına bildirir; geçersiz bildirim reddedilir; anon bildiremez;
# dakikada bir yazılır (sürüm/özet/güncellik değişince hemen); en düşük sürüm döner; yönetici cihazları ve bütün hesapları
# (son giriş) görür, diğerleri göremez; tabloya doğrudan erişilemez; kayıtlar değişmez; geri dönüş ve yeniden ileri.
set -euo pipefail
cd "$(dirname "$0")/../.."
DB=akcan037_$$
psql -v ON_ERROR_STOP=1 -d postgres -qc "drop database if exists $DB" -c "create database $DB"
trap 'psql -d postgres -qc "drop database if exists $DB" >/dev/null 2>&1 || true' EXIT
P() { psql -v ON_ERROR_STOP=1 -q -d "$DB" "$@" 2> >(grep -v NOTICE >&2); }
for r in anon authenticated; do psql -d postgres -qtAc "select 1 from pg_roles where rolname='$r'" | grep -q 1 || psql -d postgres -qc "create role $r nologin"; done
psql -d postgres -qtAc "select 1 from pg_roles where rolname='service_role'" | grep -q 1 || psql -d postgres -qc "create role service_role nologin bypassrls"
grep -v '^create role' tests/sql/role-security-fixture.sql | P >/dev/null
P -c "alter table auth.users add column if not exists last_sign_in_at timestamptz; update auth.users set last_sign_in_at = now() - interval '3 days'" >/dev/null
for m in 016_uid_role_authorization 018_canli_uyum 020_cari_devir_gizlilik 024_kisi_bazli_yetki; do P -f supabase/migrations/$m.sql >/dev/null; done
P -c "grant select, insert, update, delete on public.docs to authenticated, service_role" >/dev/null
for m in 028_kayit_surumu 031_istemci_izleme 037_cihaz_bildirim; do P -f supabase/migrations/$m.sql >/dev/null; done
YON=11111111-1111-4111-8111-111111111111; KAS=33333333-3333-4333-8333-333333333333; USTA=44444444-4444-4444-8444-444444444444
oturum() { echo "set role authenticated; select set_config('request.jwt.claim.sub','$1',false); select set_config('request.jwt.claims','{\"sub\":\"$1\",\"role\":\"authenticated\"}',false);"; }
hata=0; ok() { if [ "$2" = "$3" ]; then echo "OK   $1"; else echo "HATA $1 :: beklenen [$3] gelen [$2]"; hata=1; fi; }
bil() { P -Atc "$(oturum $1) select public.akcan_cihaz_bildir('$2'::jsonb)::text;" 2>&1 | grep -v -e '^CONTEXT' -e '^PL/pgSQL' | tail -1; }
OZ=$(P -Atc "select md5(string_agg(col||id||data::text||surum, ',' order by col,id)) from public.docs")
ok "1. kasiyer bildirir; en düşük sürüm döner (tanımsız = 0)" "$(bil $KAS '{"cihaz":"kasa-cihaz-0001","istemci":2,"ozet":"-123","guncel":true,"ekran":"kasa","etiket":"Windows · Chrome"}')" '{"min": 0}'
P -c "insert into public.docs(col,id,data) values ('ayarlar','istemci','{\"min\":2}')" >/dev/null
ok "   en düşük sürüm 2 iken 2 döner" "$(bil $USTA '{"cihaz":"usta-tel-00001","istemci":2,"ozet":"-123","guncel":false,"ekran":"usta","etiket":"Android · Chrome"}')" '{"min": 2}'
ok "   kimlik JWT'den: gövdedeki 'kim' yok sayılır" "$(bil $KAS '{"cihaz":"kasa-cihaz-0002","istemci":2,"kim":"'$YON'"}' >/dev/null; P -Atc "select string_agg(kim||'/'||cihaz, ',' order by cihaz) from private.akcan_cihaz_iz")" "$KAS/kasa-cihaz-0001,$KAS/kasa-cihaz-0002,$USTA/usta-tel-00001"
ok "2. geçersiz cihaz kimliği reddedilir" "$(bil $KAS '{"cihaz":"x;drop","istemci":2}' | grep -o 'AKCAN_CIHAZ' | head -1)" "AKCAN_CIHAZ"
ok "   geçersiz sürüm reddedilir" "$(bil $KAS '{"cihaz":"kasa-cihaz-0001","istemci":"iki"}' | grep -o 'AKCAN_CIHAZ' | head -1)" "AKCAN_CIHAZ"
ok "   anon bildiremez" "$(P -Atc "set role anon; select public.akcan_cihaz_bildir('{\"cihaz\":\"anon-cihaz-01\",\"istemci\":2}');" 2>&1 | grep -o 'permission denied' | head -1)" "permission denied"
ok "   oturumsuz bildirim reddedilir" "$(P -Atc "set role authenticated; select set_config('request.jwt.claims','{\"role\":\"authenticated\"}',false); select set_config('request.jwt.claim.sub','',false); select public.akcan_cihaz_bildir('{\"cihaz\":\"oturumsuz-01\",\"istemci\":2}');" 2>&1 | grep -o 'AKCAN_YETKI' | head -1)" "AKCAN_YETKI"
bil $KAS '{"cihaz":"kasa-cihaz-0001","istemci":2,"ozet":"-123","guncel":true}' >/dev/null
ok "3. aynı bilgi dakika içinde tekrar yazılmaz" "$(P -Atc "select sayi from private.akcan_cihaz_iz where cihaz='kasa-cihaz-0001'")" "1"
bil $KAS '{"cihaz":"kasa-cihaz-0001","istemci":2,"ozet":"-999","guncel":false}' >/dev/null
ok "   sayfa özeti / güncellik değişince hemen yazılır" "$(P -Atc "select sayi||'/'||ozet||'/'||guncel from private.akcan_cihaz_iz where cihaz='kasa-cihaz-0001'")" "2/-999/false"
P -c "update private.akcan_cihaz_iz set son = now() - interval '2 minutes' where cihaz='kasa-cihaz-0001'" >/dev/null
bil $KAS '{"cihaz":"kasa-cihaz-0001","istemci":2,"ozet":"-999","guncel":false}' >/dev/null
ok "   dakika geçince yeniden yazılır" "$(P -Atc "select sayi from private.akcan_cihaz_iz where cihaz='kasa-cihaz-0001'")" "3"
ok "   uzun alanlar kısaltılır" "$(bil $KAS "{\"cihaz\":\"kasa-cihaz-0003\",\"istemci\":2,\"etiket\":\"$(printf 'x%.0s' $(seq 1 200))\"}" >/dev/null; P -Atc "select length(etiket) from private.akcan_cihaz_iz where cihaz='kasa-cihaz-0003'")" "60"
P -c "insert into private.akcan_cihaz_iz(kim,cihaz,istemci,son) values ('$KAS','cok-eski-cihaz',1,now()-interval '200 days')" >/dev/null
bil $KAS '{"cihaz":"kasa-cihaz-0001","istemci":2}' >/dev/null
ok "   180 günden eski bildirim silinir" "$(P -Atc "select count(*) from private.akcan_cihaz_iz where cihaz='cok-eski-cihaz'")" "0"
D() { P -Atc "$(oturum $1) select public.akcan_istemci_durum()::text;" 2>&1 | grep -v -e '^CONTEXT' -e '^PL/pgSQL' | tail -1; }
J=$(D $YON)
k() { echo "$J" | python3 -c "import json,sys; d=json.load(sys.stdin); print($1)"; }
ok "4. yönetici cihazları görür (e-posta, kısa cihaz kimliği, güncellik)" "$(k "sorted((c['eposta'],c['cihaz'],c['guncel']) for c in d['cihazlar'])")" "[('cashier@example.test', 'z-0001', True), ('cashier@example.test', 'z-0002', True), ('cashier@example.test', 'z-0003', True), ('technician@example.test', '-00001', False)]"
ok "   bütün hesaplar son giriş zamanıyla (bildirimi olmayanlar dahil)" "$(k "len(d['hesaplar'])>=3 and all(h['son_giris'] for h in d['hesaplar']) and any(h['eposta']=='admin1@example.test' for h in d['hesaplar'])")" "True"
ok "   031 alanları korunur" "$(k "sorted(d.keys())")" "['cihazlar', 'hesaplar', 'kullanicilar', 'min', 'simdi']"
ok "   kasiyer göremez" "$(D $KAS | grep -o 'AKCAN_YETKI' | head -1)" "AKCAN_YETKI"
ok "   tabloya doğrudan erişilemez" "$(P -Atc "$(oturum $YON) select count(*) from private.akcan_cihaz_iz;" 2>&1 | grep -o 'permission denied' | head -1)" "permission denied"
ok "5. kayıtlar değişmedi (yalnız eklenen ayar)" "$(P -Atc "select md5(string_agg(col||id||data::text||surum, ',' order by col,id)) from public.docs where not (col='ayarlar' and id='istemci')")" "$OZ"
P -f supabase/geri_donus/037_geri.sql >/dev/null
ok "6. geri dönüş: bildirim ve tablo kalktı; durum 031 hâlinde" "$(P -Atc "select to_regprocedure('public.akcan_cihaz_bildir(jsonb)') is null and to_regclass('private.akcan_cihaz_iz') is null")|$(J=$(D $YON); k "sorted(d.keys())")" "t|['kullanicilar', 'min', 'simdi']"
P -f supabase/migrations/037_cihaz_bildirim.sql >/dev/null
ok "   yeniden ileri" "$(bil $USTA '{"cihaz":"usta-tel-00001","istemci":2}')" '{"min": 2}'
[ $hata = 0 ] && echo "037 cihaz bildirimi testleri TAMAM" || { echo "037 testleri BAŞARISIZ"; exit 1; }
