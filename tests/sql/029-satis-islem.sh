#!/usr/bin/env bash
# 029 akcan_satis_kaydet: satış + stok düşümü + hareket tek işlemde; hata olursa tamamı geri alınır; negatif stok yok;
# tekrar gönderim mükerrer kayıt/düşüm yapmaz; iki kasa eşzamanlı (iki ayrı oturum, satır kilidi); yetki; numara;
# 028 sürüm kontrolüyle birlikte; eski satış kayıtlarına dokunulmaz; geri dönüş. Canlı zincir: 016/018/020/024/025/026/028.
set -euo pipefail
cd "$(dirname "$0")/../.."
DB=akcan029_$$
psql -v ON_ERROR_STOP=1 -d postgres -qc "drop database if exists $DB" -c "create database $DB" 2>/dev/null
trap 'psql -d postgres -qc "drop database if exists $DB" >/dev/null 2>&1 || true' EXIT
P() { psql -v ON_ERROR_STOP=1 -q -d "$DB" "$@" 2> >(grep -v NOTICE >&2); }
for r in anon authenticated; do psql -d postgres -qtAc "select 1 from pg_roles where rolname='$r'" | grep -q 1 || psql -d postgres -qc "create role $r nologin"; done
psql -d postgres -qtAc "select 1 from pg_roles where rolname='service_role'" | grep -q 1 || psql -d postgres -qc "create role service_role nologin bypassrls"
grep -v '^create role' tests/sql/role-security-fixture.sql | P >/dev/null
for m in 010_bh_kilit 011_bh_yetki 012_tahsilat_yetki 013_belge_kimlik_koruma 014_bh_belirsiz 015_bh_ekleme_koruma 016_uid_role_authorization 018_canli_uyum 020_cari_devir_gizlilik 024_kisi_bazli_yetki 025_bh_veri 026_bh_gorunumler; do P -f supabase/migrations/$m.sql >/dev/null; done
P -c "grant select, insert, update, delete on public.docs to authenticated" >/dev/null
P -c "do \$\$ begin if not exists (select 1 from pg_publication where pubname='supabase_realtime') then create publication supabase_realtime; end if; end \$\$;" >/dev/null 2>&1 || true
P <<'SQL' >/dev/null
insert into public.docs(col,id,data) values
 ('stok','P1','{"ad":"Fren balatası","tur":"urun","miktar":{"Sultanbeyli":3,"Velibaba":0},"hareketler":[],"kritik":1}'),
 ('stok','P2','{"ad":"Yağ filtresi","tur":"urun","miktar":{"Sultanbeyli":1},"hareketler":[]}'),
 ('stok','H1','{"ad":"Montaj","tur":"hizmet","miktar":{}}'),
 ('satislar','ESKI1','{"no":"STS-261201-01","tarih":1,"depo":"Sultanbeyli","kalemler":[],"iptal":false,"stokEtkisi":{},"bhAktarildi":true,"bhGuid":"G-ESKI"}')
on conflict do nothing;
SQL
P -f supabase/migrations/028_kayit_surumu.sql >/dev/null
P -f supabase/migrations/029_satis_islem.sql >/dev/null
P -f supabase/migrations/029_satis_islem.sql >/dev/null
# Numara öneki sunucunun bugünkü tarihi (Europe/Istanbul); gece yarısında da doğru çalışsın diye sabit yazılmaz
GUN=$(P -Atc "select to_char(now() at time zone 'Europe/Istanbul','YYMMDD')")
YON=11111111-1111-4111-8111-111111111111; KAS=33333333-3333-4333-8333-333333333333; USTA=44444444-4444-4444-8444-444444444444
oturum() { echo "set role authenticated; select set_config('request.jwt.claim.sub','$1',false); select set_config('request.jwt.claims','{\"sub\":\"$1\",\"role\":\"authenticated\"}',false);"; }
satis() { # $1 kullanıcı, $2 id, $3 no, $4 kalemler json, $5 depo
  P -Atc "$(oturum "$1") select public.akcan_satis_kaydet('{\"id\":\"$2\",\"no\":\"$3\",\"tarih\":1797900000000,\"depo\":\"${5:-Sultanbeyli}\",\"kalemler\":$4,\"tahsilatlar\":[{\"t\":1,\"tutar\":100,\"yontem\":\"Nakit\"}],\"iptal\":false,\"stokEtkisi\":{\"SAHTE|X\":99},\"bhAktarildi\":false}'::jsonb)::text;" 2>&1 | grep -v -e '^CONTEXT' -e '^LINE' -e '^ *\^' | tail -1 || true
}
d() { P -Atc "select $1 from public.docs where col='$2' and id='$3'"; }
hata=0; ok() { if [ "$2" = "$3" ]; then echo "OK   $1"; else echo "HATA $1 :: beklenen [$3] gelen [$2]"; hata=1; fi; }
has() { if echo "$2" | grep -q -- "$3"; then echo "OK   $1"; else echo "HATA $1 :: [$2]"; hata=1; fi; }
ESKI_ONCE=$(d "data::text||surum||updated_at" satislar ESKI1)

R=$(satis $KAS SATIS-A01 STS-${GUN}-01 '[{"tip":"parca","stokId":"P1","ad":"Fren balatası","adet":2,"fiyat":50},{"tip":"parca","stokId":"H1","ad":"Montaj","adet":1,"fiyat":10},{"tip":"iscilik","ad":"İşçilik","adet":1,"fiyat":5}]')
has "1. kasiyer satış kaydetti (tek işlem)" "$R" '"tekrar": false'
ok "   stok düştü 3 → 1 (hizmet ve işçilik düşmez)" "$(d "data->'miktar'->>'Sultanbeyli'" stok P1)" "1"
ok "   stok hareketi eklendi" "$(d "data->'hareketler'->0->>'aciklama'" stok P1)" "Satış STS-${GUN}-01"
ok "   satış belgesi: stok etkisi sunucuda hesaplandı (programın gönderdiği sahte etki yok sayıldı)" "$(d "data->'stokEtkisi'::text" satislar SATIS-A01)" '{"P1|Sultanbeyli": 2}'
ok "   BizimHesap'a gönderilecek (bhAktarildi false), alanları temiz" "$(d "(data->>'bhAktarildi')||coalesce(data->>'bhGuid','-')" satislar SATIS-A01)" "false-"
ok "   sürüm kontrolüyle: stok kartı sürümü arttı, satış sürüm 1" "$(d "surum" stok P1),$(d "surum" satislar SATIS-A01)" "1,1"

R=$(satis $KAS SATIS-A01 STS-${GUN}-01 '[{"tip":"parca","stokId":"P1","ad":"Fren balatası","adet":2,"fiyat":50}]')
has "2. aynı satış tekrar gönderildi: kayıtlı satış döndü" "$R" '"tekrar": true'
ok "   ikinci düşüm yok (1), tek satış" "$(d "data->'miktar'->>'Sultanbeyli'" stok P1),$(P -Atc "select count(*) from docs where col='satislar' and id='SATIS-A01'")" "1,1"

R=$(satis $KAS SATIS-B01 STS-${GUN}-02 '[{"tip":"parca","stokId":"P2","ad":"Yağ filtresi","adet":1,"fiyat":5},{"tip":"parca","stokId":"P1","ad":"Fren balatası","adet":5,"fiyat":5}]')
has "3. yetersiz stok: satış reddedildi (negatif stok yok)" "$R" "AKCAN_STOK_YETERSIZ"
has "   mesaj ürünü ve miktarı söylüyor" "$R" "Fren balatası: Sultanbeyli deposunda 1, istenen 5"
ok "   tamamı geri alındı: P2 düşmedi, satış yok" "$(d "data->'miktar'->>'Sultanbeyli'" stok P2),$(P -Atc "select count(*) from docs where col='satislar' and id='SATIS-B01'")" "1,0"
R=$(satis $KAS SATIS-B02 STS-${GUN}-02 '[{"tip":"parca","stokId":"P1","ad":"Fren balatası","adet":1,"fiyat":5}]' Velibaba)
has "   başka depoda (Velibaba 0) satılamaz" "$R" "Velibaba deposunda 0"

R=$(satis $KAS SATIS-C01 STS-${GUN}-03 '[{"tip":"parca","stokId":"P2","ad":"Yağ filtresi","adet":1,"fiyat":5},{"tip":"parca","stokId":"YOK","ad":"Silinmiş","adet":1,"fiyat":5}]')
has "4. kartı olmayan ürün: reddedildi" "$R" "stok kartı bulunamadı"
ok "   P2 düşmedi" "$(d "data->'miktar'->>'Sultanbeyli'" stok P2)" "1"
R=$(P -Atc "$(oturum $KAS) select (public.akcan_satis_kaydet('{\"id\":\"SATIS-D01\",\"depo\":\"Sultanbeyli\",\"kalemler\":[{\"tip\":\"parca\",\"stokId\":\"P2\",\"adet\":1}],\"bhGuid\":\"SAHTE\",\"bhFaturali\":true,\"bhAktarildi\":true}'::jsonb))->'satis'->>'bhAktarildi';" 2>&1 | tail -1 || true)
ok "5. programdan gelen BizimHesap alanları yazılmadı (yeni satış 'gönderilecek' başlar)" "$R,$(d "coalesce(data->>'bhGuid','-')||coalesce(data->>'bhFaturali','-')" satislar SATIS-D01)" "false,--"
P -c "update public.docs set data = jsonb_set(data,'{miktar,Sultanbeyli}','1') where col='stok' and id='P2'" >/dev/null
# Satış belgesi eklenirken bir tetikleyici hata verirse (stok düşümü yapılmışken): tamamı geri alınmalı
P -c "create function public.test_hata() returns trigger language plpgsql as \$\$ begin if new.col='satislar' and new.data->>'not'='HATA-TESTI' then raise exception 'TEST_HATASI'; end if; return new; end \$\$; create trigger zz_test_hata before insert on public.docs for each row execute function public.test_hata();" >/dev/null
R=$(P -Atc "$(oturum $KAS) select public.akcan_satis_kaydet('{\"id\":\"SATIS-D02\",\"depo\":\"Sultanbeyli\",\"not\":\"HATA-TESTI\",\"kalemler\":[{\"tip\":\"parca\",\"stokId\":\"P2\",\"adet\":1}]}'::jsonb);" 2>&1 | grep -o 'TEST_HATASI' | head -1 || true)
has "   son adımda (belge eklenirken) hata: işlem hata verdi" "$R" "TEST_HATASI"
ok "   stok düşümü ve hareket geri alındı, satış yok" "$(d "data->'miktar'->>'Sultanbeyli'" stok P2),$(d "jsonb_array_length(data->'hareketler')" stok P2),$(P -Atc "select count(*) from docs where col='satislar' and id='SATIS-D02'")" "1,1,0"
P -c "drop trigger zz_test_hata on public.docs; drop function public.test_hata();" >/dev/null

R=$(satis $USTA SATIS-E01 STS-${GUN}-04 '[{"tip":"parca","stokId":"P2","adet":1}]')
has "6. satış izni olmayan usta: AKCAN_YETKI" "$R" "AKCAN_YETKI"
R=$(P -Atc "set role anon; select public.akcan_satis_kaydet('{}'::jsonb);" 2>&1 | grep -v -e '^CONTEXT' -e '^LINE' -e '^ *\^' | tail -1 || true)
has "   giriş yapmamış kullanıcı çağıramaz" "$R" "permission denied"

R=$(satis $YON SATIS-F01 STS-${GUN}-01 '[{"tip":"parca","stokId":"P2","ad":"Yağ filtresi","adet":1,"fiyat":5}]')
ok "7. aynı numara başka satışta (01, 02 dolu): sıradaki numara verildi" "$(d "data->>'no'" satislar SATIS-F01)" "STS-${GUN}-03"
ok "   P2 1 → 0" "$(d "data->'miktar'->>'Sultanbeyli'" stok P2)" "0"

# 8) İki kasa eşzamanlı son ürünü satar (iki ayrı oturum): biri kazanır, diğeri bekleyip güncel miktarı görür
P -c "update public.docs set data = jsonb_set(data,'{miktar,Sultanbeyli}','1') where col='stok' and id='P2'" >/dev/null
( P -Atc "$(oturum $KAS) begin; select (public.akcan_satis_kaydet('{\"id\":\"SATIS-K1\",\"no\":\"STS-${GUN}-09\",\"depo\":\"Sultanbeyli\",\"kalemler\":[{\"tip\":\"parca\",\"stokId\":\"P2\",\"ad\":\"Yağ filtresi\",\"adet\":1}]}'::jsonb))->>'tekrar'; select pg_sleep(1.5); commit;" > /tmp/k1_$$ 2>&1 ) &
sleep 0.4
K2=$(P -Atc "$(oturum $YON) select (public.akcan_satis_kaydet('{\"id\":\"SATIS-K2\",\"no\":\"STS-${GUN}-10\",\"depo\":\"Sultanbeyli\",\"kalemler\":[{\"tip\":\"parca\",\"stokId\":\"P2\",\"ad\":\"Yağ filtresi\",\"adet\":1}]}'::jsonb))->>'tekrar';" 2>&1 | grep -v -e '^CONTEXT' -e '^LINE' -e '^ *\^' | tail -1 || true)
wait
has "8. eşzamanlı: ilk kasa sattı" "$(cat /tmp/k1_$$)" "false"
has "   ikinci kasa bekledi, sonra yetersiz stok aldı" "$K2" "AKCAN_STOK_YETERSIZ"
ok "   stok 0 (negatif değil), tek satış" "$(d "data->'miktar'->>'Sultanbeyli'" stok P2),$(P -Atc "select count(*) from docs where col='satislar' and id in ('SATIS-K1','SATIS-K2')")" "0,1"
rm -f /tmp/k1_$$

# 9) Sürüm kontrolüyle birlikte: satıştan önce yüklenmiş stok kopyası satışın düşümünü ezemez
ESKI_KOPYA=$(d "data::text" stok P1)
R=$(satis $KAS SATIS-G01 STS-${GUN}-11 '[{"tip":"parca","stokId":"P1","ad":"Fren balatası","adet":1,"fiyat":50}]')
has "9. satış geçti" "$R" '"tekrar": false'
R=$(P -Atc "$(oturum $YON) insert into public.docs(col,id,data) values ('stok','P1','$ESKI_KOPYA'::jsonb || '{\"kritik\":5,\"_istemci\":2}') on conflict (col,id) do update set data=excluded.data;" 2>&1 | grep -o 'AKCAN_[A-Z_]*' | head -1 || true)
ok "   eski stok kopyasıyla yazım reddedildi (AKCAN_CAKISMA)" "$R" "AKCAN_CAKISMA"
ok "   satışın düşümü korunuyor (0)" "$(d "data->'miktar'->>'Sultanbeyli'" stok P1)" "0"
P -c "insert into public.docs(col,id,data) values ('ayarlar','istemci','{\"min\":2}')" >/dev/null
P -c "update public.docs set data = jsonb_set(data,'{miktar,Sultanbeyli}','5') where col='stok' and id='P1'" >/dev/null
R=$(satis $KAS SATIS-G02 STS-${GUN}-12 '[{"tip":"parca","stokId":"P1","ad":"Fren balatası","adet":1,"fiyat":50}]')
has "   en düşük sürüm 2 iken satış fonksiyonu çalışıyor" "$R" '"tekrar": false'
P -c "delete from public.docs where col='ayarlar' and id='istemci'" >/dev/null

ok "10. eski satış kaydına dokunulmadı" "$(d "data::text||surum||updated_at" satislar ESKI1)" "$ESKI_ONCE"
R=$(P -Atc "$(oturum $KAS) insert into public.docs(col,id,data) values ('satislar','ESKI-YOL','{\"no\":\"STS-${GUN}-50\",\"depo\":\"Sultanbeyli\",\"kalemler\":[],\"iptal\":false,\"_istemci\":2}') on conflict (col,id) do update set data=excluded.data;" 2>&1 | grep -o 'AKCAN_[A-Z_]*' | head -1 || true)
ok "   eski programın doğrudan satış yazımı da çalışmaya devam ediyor" "$R" ""

# 11) Geri dönüş ve yeniden ileri
P -f supabase/geri_donus/029_geri.sql >/dev/null; P -f supabase/geri_donus/029_geri.sql >/dev/null
R=$(satis $KAS SATIS-H01 STS-${GUN}-13 '[{"tip":"parca","stokId":"P1","adet":1}]' 2>&1; P -Atc "select count(*) from pg_proc where proname='akcan_satis_kaydet'")
has "11. geri dönüş: fonksiyon kalktı (program eski yola döner)" "$(echo "$R" | tail -1)" "^0$"
P -f supabase/migrations/029_satis_islem.sql >/dev/null
R=$(satis $KAS SATIS-H01 STS-${GUN}-13 '[{"tip":"parca","stokId":"P1","ad":"Fren balatası","adet":1}]')
has "    yeniden ileri: çalışıyor" "$R" '"tekrar": false'
[ $hata = 0 ] && echo "029 satış işlemi testleri TAMAM" || { echo "029 testleri BAŞARISIZ"; exit 1; }
