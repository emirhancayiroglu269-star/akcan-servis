#!/usr/bin/env bash
# 032 akcan_is_emri_kaydet: iş emri + stok düşümü + hareket tek işlemde; stok bir kez düşer (etki satırdan); durum geri
# alınınca geri eklenir; tekrar gönderim; 028 çakışmasında ve stok adımında hata olursa tamamı geri alınır; yetki;
# en düşük sürüm 2 ile çalışır; geri dönüş. Canlı zincir: 010–016/018/020/024/025/026/028/029.
set -euo pipefail
cd "$(dirname "$0")/../.."
DB=akcan032_$$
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
 ('stok','P1','{"ad":"Fren balatası","tur":"urun","miktar":{"Sultanbeyli":3,"Velibaba":4},"hareketler":[]}'),
 ('stok','P2','{"ad":"Yağ filtresi","tur":"urun","miktar":{"Sultanbeyli":2},"hareketler":[]}'),
 ('stok','H1','{"ad":"Montaj","tur":"hizmet","miktar":{}}'),
 ('isemirleri','ESKI-IE','{"no":"SRV-261201-01","durum":"Teslim Edildi","depo":"Sultanbeyli","kalemler":[{"tip":"parca","stokId":"P1","adet":1}],"stokEtkisi":{"P1|Sultanbeyli":1},"bhAktarildi":true,"bhGuid":"G-ESKI"}')
on conflict do nothing;
insert into public.docs(col,id,data) values ('ayarlar','genel','{"depolar":"Sultanbeyli, Velibaba"}') on conflict (col,id) do update set data = public.docs.data || excluded.data;
SQL
for m in 028_kayit_surumu 029_satis_islem 032_is_emri_islem 032_is_emri_islem; do P -f supabase/migrations/$m.sql >/dev/null; done
YON=11111111-1111-4111-8111-111111111111; KAS=33333333-3333-4333-8333-333333333333; USTA=44444444-4444-4444-8444-444444444444; YABANCI=99999999-9999-4999-8999-999999999999
oturum() { echo "set role authenticated; select set_config('request.jwt.claim.sub','$1',false); select set_config('request.jwt.claims','{\"sub\":\"$1\",\"role\":\"authenticated\"}',false);"; }
# is_kaydet kullanıcı id durum kalemler surum(boş=yok) islem(boş=yok) depo
ie() {
  P -Atc "$(oturum "$1") select public.akcan_is_emri_kaydet(jsonb_build_object('id','$2','no','SRV-$2','durum','$3','depo','${7:-Sultanbeyli}','kalemler','$4'::jsonb,'stokEtkisi','{\"SAHTE|X\":9}'::jsonb,'bhAktarildi',false)
    || case when '${5:-}'='' then '{}'::jsonb else jsonb_build_object('_surum',('${5:-0}')::int) end
    || case when '${6:-}'='' then '{}'::jsonb else jsonb_build_object('_islem','${6:-}') end)::text;" 2>&1 | grep -v -e '^CONTEXT' -e '^LINE' -e '^ *\^' -e '^PL/pgSQL' -e '^SQL statement' | tr '\n' ' ' || true
}
d() { P -Atc "select $1 from public.docs where col='$2' and id='$3'"; }
m1() { d "data->'miktar'->>'Sultanbeyli'" stok P1; }
hata=0; ok() { if [ "$2" = "$3" ]; then echo "OK   $1"; else echo "HATA $1 :: beklenen [$3] gelen [$2]"; hata=1; fi; }
has() { if echo "$2" | grep -q -- "$3"; then echo "OK   $1"; else echo "HATA $1 :: [$2]"; hata=1; fi; }
ESKI_ONCE=$(d "data::text||surum||updated_at" isemirleri ESKI-IE)
K='[{"tip":"parca","stokId":"P1","ad":"Fren balatası","adet":2,"fiyat":50},{"tip":"parca","stokId":"H1","adet":1},{"tip":"iscilik","ad":"İşçilik","adet":1,"fiyat":5}]'

R=$(ie $USTA IE0001 "İşlemde" "$K" "" a1)
has "1. usta açık iş emri kaydetti" "$R" '"tekrar": false'
ok "   açık iş emrinde stok düşmez, etki boş (programın sahte etkisi yok sayıldı)" "$(m1),$(d "data->'stokEtkisi'::text" isemirleri IE0001)" "3,{}"
R=$(ie $USTA IE0001 "Tamamlandı" "$K" 1 a2)
has "2. tamamlandı" "$R" '"tekrar": false'
ok "   stok bir kez düştü 3 → 1 (hizmet ve işçilik düşmez)" "$(m1),$(d "data->'stokEtkisi'::text" isemirleri IE0001)" '1,{"P1|Sultanbeyli": 2}'
ok "   hareket yazıldı" "$(d "data->'hareketler'->0->>'aciklama'" stok P1)|$(d "data->'hareketler'->0->>'degisim'" stok P1)" "İş emri SRV-IE0001|-2"
ok "   tek işlemde: iş emri sürüm 2, stok kartı sürüm 1" "$(d surum isemirleri IE0001),$(d surum stok P1)" "2,1"
R=$(ie $USTA IE0001 "Tamamlandı" "$K" 2 a3)
ok "3. tamamlanmış iş emri yeniden kaydedildi: ikinci düşüm yok" "$(m1),$(d "jsonb_array_length(data->'hareketler')" stok P1)" "1,1"
R=$(ie $KAS IE0001 "Teslim Edildi" '[{"tip":"parca","stokId":"P1","adet":3}]' 3 a4)
ok "4. teslimde adet 2 → 3: yalnız fark düştü (1 → 0)" "$(m1)" "0"
R=$(ie $YON IE0001 "İşlemde" '[{"tip":"parca","stokId":"P1","adet":3}]' 4 a5)
ok "5. iş yeniden açıldı: düşülen 3 geri eklendi (0 → 3), etki boş" "$(m1),$(d "data->'stokEtkisi'::text" isemirleri IE0001)" "3,{}"
R=$(ie $YON IE0001 "Tamamlandı" '[{"tip":"parca","stokId":"P1","adet":5}]' 5 a6)
has "6. stoktan fazla parça: iş emri engellenmez" "$R" '"tekrar": false'
has "   eksiye düşen kart bildiriliyor" "$R" '"eksi": \[{'
ok "   stok -2" "$(m1)" "-2"
R=$(ie $YON IE0001 "Tamamlandı" '[{"tip":"parca","stokId":"P1","adet":5}]' 5 a6)
has "7. aynı istek yeniden geldi (bağlantı koptu): kayıtlı hâl döndü" "$R" '"tekrar": true'
ok "   hiçbir şey yazılmadı" "$(m1),$(d surum isemirleri IE0001)" "-2,6"
R=$(ie $YON IE0001 "İşlemde" '[{"tip":"parca","stokId":"P1","adet":5}]' 3 a7)
has "8. eski kopyayla (sürüm 3) kayıt: AKCAN_CAKISMA" "$R" "AKCAN_CAKISMA"
ok "   stok geri eklenmedi, iş emri değişmedi" "$(m1),$(d "data->>'durum'" isemirleri IE0001),$(d surum isemirleri IE0001)" "-2,Tamamlandı,6"

# 9) Stok adımında hata: iş emri de yazılmamalı
P -c "create function public.test_hata() returns trigger language plpgsql as \$\$ begin if new.col='stok' and new.id='P2' and old.data->>'kilit'='HATA' then raise exception 'TEST_HATASI'; end if; return new; end \$\$; create trigger zz_test_hata before update on public.docs for each row execute function public.test_hata();" >/dev/null
P -c "update public.docs set data=data||'{\"kilit\":\"HATA\"}' where col='stok' and id='P2'" >/dev/null
P2_ONCE=$(d "data->'miktar'->>'Sultanbeyli'||'/'||surum" stok P2); P1_ONCE=$(m1)
R=$(ie $USTA IE0002 "Tamamlandı" '[{"tip":"parca","stokId":"P1","adet":1},{"tip":"parca","stokId":"P2","adet":1}]' "" b1)
has "9. stok kartı yazılırken hata: işlem hata verdi" "$R" "TEST_HATASI"
ok "   iş emri yok, P1 ve P2 değişmedi (tamamı geri alındı)" "$(P -Atc "select count(*) from docs where col='isemirleri' and id='IE0002'"),$(m1),$(d "data->'miktar'->>'Sultanbeyli'||'/'||surum" stok P2)" "0,$P1_ONCE,$P2_ONCE"
P -c "drop trigger zz_test_hata on public.docs; drop function public.test_hata();" >/dev/null

R=$(ie $USTA IE0003 "Tamamlandı" '[{"tip":"parca","stokId":"P1","adet":1}]' "" c1 Velibaba)
ok "10. iş emrinin deposundan düşer (Velibaba 4 → 3, Sultanbeyli aynı)" "$(d "data->'miktar'->>'Velibaba'" stok P1),$(m1)" "3,-2"
R=$(P -Atc "$(oturum $USTA) select (public.akcan_is_emri_kaydet('{\"id\":\"IE0004X\",\"no\":\"SRV-4\",\"durum\":\"Tamamlandı\",\"kalemler\":[{\"tip\":\"parca\",\"stokId\":\"P2\",\"adet\":1}]}'::jsonb))->'is'->'stokEtkisi'::text;" 2>&1 | tail -1)
ok "    depo boşsa ayarlardaki ilk depo" "$R" '{"P2|Sultanbeyli": 1}'
R=$(ie $USTA IE0005 "Tamamlandı" '[{"tip":"parca","stokId":"YOK","adet":1}]' "" e1)
has "    kartı olmayan parça iş emrini engellemez" "$R" '"tekrar": false'

R=$(ie $YABANCI IE0006 "Tamamlandı" "$K" "" f1)
has "11. yetkisiz kullanıcı: AKCAN_YETKI" "$R" "AKCAN_YETKI"
R=$(P -Atc "set role anon; select public.akcan_is_emri_kaydet('{}'::jsonb);" 2>&1 | grep -o "permission denied" | head -1 || true)
ok "    giriş yapmamış kullanıcı çağıramaz" "$R" "permission denied"
R=$(P -Atc "$(oturum $USTA) select public.akcan_is_emri_kaydet('{\"id\":\"x\"}'::jsonb);" 2>&1 | grep -o "AKCAN_IS" | head -1 || true)
ok "    geçersiz kimlik reddedilir" "$R" "AKCAN_IS"

P -c "insert into public.docs(col,id,data) values ('ayarlar','istemci','{\"min\":2}')" >/dev/null
R=$(ie $USTA IE0007 "Tamamlandı" '[{"tip":"parca","stokId":"P2","adet":1}]' "" g1)
has "12. en düşük sürüm 2 iken çalışıyor" "$R" '"tekrar": false'
P -c "delete from public.docs where col='ayarlar' and id='istemci'" >/dev/null
ok "13. eski iş emri kaydına dokunulmadı" "$(d "data::text||surum||updated_at" isemirleri ESKI-IE)" "$ESKI_ONCE"

P -f supabase/geri_donus/032_geri.sql >/dev/null; P -f supabase/geri_donus/032_geri.sql >/dev/null
ok "14. geri dönüş: fonksiyon kalktı (program eski yola döner)" "$(P -Atc "select count(*) from pg_proc where proname='akcan_is_emri_kaydet'")" "0"
P -f supabase/migrations/032_is_emri_islem.sql >/dev/null
R=$(ie $USTA IE0008 "İşlemde" "$K" "" h1)
has "    yeniden ileri: çalışıyor" "$R" '"tekrar": false'
[ $hata = 0 ] && echo "032 iş emri işlemi testleri TAMAM" || { echo "032 testleri BAŞARISIZ"; exit 1; }
