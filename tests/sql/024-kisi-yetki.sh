#!/usr/bin/env bash
# 024 kişi bazlı yetki: varsayılanlar 019 ile aynı; ek/çıkar izinleri RLS ve iptal tetikleyicisinde uygulanır;
# yalnız yönetici izin değiştirir; geri dönüş 019'u birebir geri getirir; yeniden ileri çalışır.
set -euo pipefail
cd "$(dirname "$0")/../.."
DB=akcan024_$$
psql -v ON_ERROR_STOP=1 -d postgres -qc "drop database if exists $DB" -c "create database $DB"
trap 'psql -d postgres -qc "drop database if exists $DB" >/dev/null 2>&1 || true' EXIT
P() { psql -v ON_ERROR_STOP=1 -q -d "$DB" "$@"; }
# Fixture (rol tanımları kümede zaten varsa atlanır)
for r in anon authenticated; do psql -d postgres -qtAc "select 1 from pg_roles where rolname='$r'" | grep -q 1 || psql -d postgres -qc "create role $r nologin"; done
psql -d postgres -qtAc "select 1 from pg_roles where rolname='service_role'" | grep -q 1 || psql -d postgres -qc "create role service_role nologin bypassrls"
grep -v '^create role' tests/sql/role-security-fixture.sql | P >/dev/null
P -f supabase/migrations/016_uid_role_authorization.sql >/dev/null
P -f supabase/migrations/019_rol_gizlilik_ek.sql >/dev/null
P -c "grant select, insert, update, delete on public.docs to authenticated"
POL019=$(P -Atc "select string_agg(policyname||'|'||cmd||'|'||coalesce(qual,'')||'|'||coalesce(with_check,''), E'\n' order by policyname) from pg_policies where tablename='docs' and policyname<>'yonetici siler'")
P <<'SQL'
insert into public.docs(col,id,data) values
 ('isemirleri','ie1','{"durum":"İşlemde"}'),('isemirleri','ie2','{"durum":"İşlemde"}'),('satislar','sa1','{"iptal":false}'),
 ('kasakapanis','k1','{}'),('personel','p1','{"maas":1}'),('stok','s1','{}'),('giderler','g1','{}'),('bhhareket','h1','{}'),
 ('ayarlar','bhhareket','{"bakiye":{}}'),('ayarlar','genel','{}')
on conflict do nothing;
SQL
oturum() { echo "set role authenticated; select set_config('request.jwt.claim.sub','$1',false); select set_config('request.jwt.claims','{\"sub\":\"$1\",\"role\":\"authenticated\"}',false);"; }
USTA=44444444-4444-4444-8444-444444444444; KAS=33333333-3333-4333-8333-333333333333; YON=11111111-1111-4111-8111-111111111111
gor() { P -Atc "$(oturum "$1") select string_agg(col,',' order by col) from (select distinct col from public.docs) x;" | tail -1; }
GOR019_USTA=$(gor $USTA); GOR019_KAS=$(gor $KAS)
P -f supabase/migrations/024_kisi_bazli_yetki.sql >/dev/null
P -c "create trigger akcan_bh_yetki_koru before update or delete on public.docs for each row execute function public.akcan_bh_yetki_koru()"
hata=0; ok() { if [ "$2" = "$3" ]; then echo "OK   $1"; else echo "HATA $1 :: beklenen [$3] gelen [$2]"; hata=1; fi; }
ok "usta varsayılan görür (019 ile aynı)" "$(gor $USTA)" "$GOR019_USTA"
ok "kasiyer varsayılan görür (019 ile aynı)" "$(gor $KAS)" "$GOR019_KAS"
ok "usta bakiye belgesini görmez" "$(P -Atc "$(oturum $USTA) select count(*) from public.docs where col='ayarlar' and id='bhhareket';" | tail -1)" "0"
ok "usta varsayılan izinleri" "$(P -Atc "$(oturum $USTA) select array_to_string(public.akcan_izinlerim(),',');" | tail -1)" "araclar,isemirleri,musteriler,randevular,stok"
ok "yönetici tüm izinler" "$(P -Atc "$(oturum $YON) select cardinality(public.akcan_izinlerim());" | tail -1)" "15"
ok "usta izin değiştiremez" "$(P -Atc "$(oturum $USTA) select public.akcan_izin_ayarla('$USTA',array['kasa'],null);" 2>&1 | grep -c AKCAN_YETKI)" "1"
ok "usta izin listesini göremez" "$(P -Atc "$(oturum $USTA) select * from public.akcan_izin_liste();" 2>&1 | grep -c AKCAN_YETKI)" "1"
ok "geçersiz izin reddedilir" "$(P -Atc "$(oturum $YON) select public.akcan_izin_ayarla('$USTA',array['ayarlar'],null);" 2>&1 | grep -c 'Geçersiz izin')" "1"
ok "yöneticiye izin ayarlanmaz" "$(P -Atc "$(oturum $YON) select public.akcan_izin_ayarla('$YON',array['kasa'],null);" 2>&1 | grep -c 'izin ayarlanmaz')" "1"
ok "usta iptal edemez (varsayılan)" "$(P -Atc "$(oturum $USTA) update public.docs set data='{\"durum\":\"İptal\"}' where col='isemirleri' and id='ie1';" 2>&1 | grep -c AKCAN_YETKI)" "1"
ok "usta silemez (varsayılan)" "$(P -Atc "$(oturum $USTA) with d as (delete from public.docs where col='isemirleri' and id='ie2' returning 1) select count(*) from d;" | tail -1)" "0"
# Yönetici: ustaya kasa + iptal + sil ekle, stok çıkar
P -Atc "$(oturum $YON) select public.akcan_izin_ayarla('$USTA',array['kasa','iptal','sil','isemirleri'],array['stok']);" >/dev/null
ok "yönetici izin listesinde ek/çıkar görünür" "$(P -Atc "$(oturum $YON) select array_to_string(izin_ekle,',')||'/'||array_to_string(izin_cikar,',') from public.akcan_izin_liste() where user_id='$USTA';" | tail -1)" "iptal,kasa,sil/stok"
ok "usta artık kasa verisini ve kasa için satış/gider/alışı görür, stoğu ve paketi görmez" "$(gor $USTA)" "alislar,araclar,ayarlar,giderler,isemirleri,kasakapanis,musteriler,randevular,satislar,tedarikciler"
ok "kasa izni satışı yazdırmaz (yalnız okuma)" "$(P -Atc "$(oturum $USTA) with u as (update public.docs set data='{\"iptal\":false,\"x\":1}' where col='satislar' and id='sa1' returning 1) select count(*) from u;" | tail -1)" "0"
ok "kasa kapanışı yazabilir" "$(P -Atc "$(oturum $USTA) with u as (insert into public.docs(col,id,data) values ('kasakapanis','k2','{}') returning 1) select count(*) from u;" | tail -1)" "1"
ok "iptal izniyle iş emri iptal edilir" "$(P -Atc "$(oturum $USTA) with u as (update public.docs set data='{\"durum\":\"İptal\"}' where col='isemirleri' and id='ie1' returning 1) select count(*) from u;" | tail -1)" "1"
ok "sil izniyle iş emri silinir" "$(P -Atc "$(oturum $USTA) with d as (delete from public.docs where col='isemirleri' and id='ie2' returning 1) select count(*) from d;" | tail -1)" "1"
ok "personel ve maliyet hâlâ kapalı" "$(P -Atc "$(oturum $USTA) select count(*) from public.docs where col in ('personel','maliyet');" | tail -1)" "0"
ok "kasiyer etkilenmedi" "$(gor $KAS)" "$GOR019_KAS"
# Geri dönüş: 019 ile birebir
P -f supabase/geri_donus/024_geri.sql >/dev/null
POLG=$(P -Atc "select string_agg(policyname||'|'||cmd||'|'||coalesce(qual,'')||'|'||coalesce(with_check,''), E'\n' order by policyname) from pg_policies where tablename='docs' and policyname<>'yonetici siler'")
ok "geri dönüş sonrası politikalar 019 ile aynı" "$([ "$POL019" = "$POLG" ] && echo ayni || echo farkli)" "ayni"
ok "geri dönüş sonrası izin fonksiyonları yok" "$(P -Atc "select count(*) from pg_proc where proname like 'akcan_izin%' or proname like 'akcan_kol_%';")" "0"
ok "geri dönüş sonrası usta yine iptal edemez" "$(P -Atc "$(oturum $USTA) update public.docs set data='{\"durum\":\"İşlemde\"}' where col='isemirleri' and id='ie1';" 2>&1 | grep -c AKCAN_YETKI)" "1"
P -f supabase/migrations/024_kisi_bazli_yetki.sql >/dev/null
ok "yeniden ileri: usta ek/çıkar korunmuş değil, varsayılan" "$(gor $USTA)" "$GOR019_USTA"
[ $hata = 0 ] && echo "✓ 024 kişi bazlı yetki: ileri + izinler + geri + yeniden ileri" || { echo "FAIL"; exit 1; }
