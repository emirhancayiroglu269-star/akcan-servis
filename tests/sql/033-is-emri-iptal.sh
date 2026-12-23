#!/usr/bin/env bash
# 033 iş emri iptali: gerekçe zorunlu (sunucu fonksiyonu ve doğrudan kayıt), iptal eden/zaman sunucuda, ters stok hareketi
# aynı işlemde, iptal geri alınınca geçmiş, iptal yetkisi ve faturalı belge kuralı, kritik belgeler silinemez, geri dönüş.
set -euo pipefail
cd "$(dirname "$0")/../.."
DB=akcan033_$$
psql -v ON_ERROR_STOP=1 -d postgres -qc "drop database if exists $DB" -c "create database $DB" 2>/dev/null
trap 'psql -d postgres -qc "drop database if exists $DB" >/dev/null 2>&1 || true' EXIT
P() { psql -v ON_ERROR_STOP=1 -q -d "$DB" "$@" 2> >(grep -v NOTICE >&2); }
for r in anon authenticated; do psql -d postgres -qtAc "select 1 from pg_roles where rolname='$r'" | grep -q 1 || psql -d postgres -qc "create role $r nologin"; done
psql -d postgres -qtAc "select 1 from pg_roles where rolname='service_role'" | grep -q 1 || psql -d postgres -qc "create role service_role nologin bypassrls"
grep -v '^create role' tests/sql/role-security-fixture.sql | P >/dev/null
for m in 010_bh_kilit 011_bh_yetki 012_tahsilat_yetki 013_belge_kimlik_koruma 014_bh_belirsiz 015_bh_ekleme_koruma 016_uid_role_authorization 018_canli_uyum 020_cari_devir_gizlilik 024_kisi_bazli_yetki 025_bh_veri 026_bh_gorunumler; do P -f supabase/migrations/$m.sql >/dev/null; done
P -c "grant select, insert, update, delete on public.docs to authenticated, service_role" >/dev/null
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
for m in 028_kayit_surumu 029_satis_islem 032_is_emri_islem 033_is_emri_iptal 033_is_emri_iptal; do P -f supabase/migrations/$m.sql >/dev/null; done
YON=11111111-1111-4111-8111-111111111111; KAS=33333333-3333-4333-8333-333333333333; USTA=44444444-4444-4444-8444-444444444444; YABANCI=99999999-9999-4999-8999-999999999999
oturum() { echo "set role authenticated; select set_config('request.jwt.claim.sub','$1',false); select set_config('request.jwt.claims','{\"sub\":\"$1\",\"role\":\"authenticated\"}',false);"; }
# is_kaydet kullanıcı id durum kalemler surum(boş=yok) islem(boş=yok) depo
ie() {
  P -Atc "$(oturum "$1") select public.akcan_is_emri_kaydet(jsonb_build_object('id','$2','no','SRV-$2','durum','$3','depo','${7:-Sultanbeyli}','kalemler','$4'::jsonb,'stokEtkisi','{\"SAHTE|X\":9}'::jsonb,'bhAktarildi',false,'iptalEden','sahte@x','iptalTarih',1)
    || case when '${8:-}'='' then '{}'::jsonb else jsonb_build_object('iptalGerekce','${8:-}') end
    || case when '${5:-}'='' then '{}'::jsonb else jsonb_build_object('_surum',('${5:-0}')::int) end
    || case when '${6:-}'='' then '{}'::jsonb else jsonb_build_object('_islem','${6:-}') end)::text;" 2>&1 | grep -v -e '^CONTEXT' -e '^LINE' -e '^ *\^' -e '^PL/pgSQL' -e '^SQL statement' | tr '\n' ' ' || true
}
d() { P -Atc "select $1 from public.docs where col='$2' and id='$3'"; }
m1() { d "data->'miktar'->>'Sultanbeyli'" stok P1; }
hata=0; ok() { if [ "$2" = "$3" ]; then echo "OK   $1"; else echo "HATA $1 :: beklenen [$3] gelen [$2]"; hata=1; fi; }
has() { if echo "$2" | grep -q -- "$3"; then echo "OK   $1"; else echo "HATA $1 :: [$2]"; hata=1; fi; }

K='[{"tip":"parca","stokId":"P1","ad":"Fren balatası","adet":2,"fiyat":50}]'
sil() { P -Atc "$(oturum "$1") delete from public.docs where col='$2' and id='$3';" 2>&1 | grep -o 'AKCAN_[A-Z_]*' | head -1 || true; }
P -c "insert into public.docs(col,id,data) values ('satislar','SAT-X','{\"no\":\"STS-1\",\"iptal\":false}'),('alislar','ALS-X','{\"no\":\"ALS-1\",\"iptal\":false}'),('randevular','RND-X','{\"durum\":\"Bekleniyor\"}')" >/dev/null

R=$(ie $USTA IE0001 "Tamamlandı" "$K" "" a1)
ok "1. iş emri tamamlandı, stok 3 → 1" "$(m1)" "1"
R=$(ie $YON IE0001 "İptal" "$K" 1 a2)
has "2. gerekçesiz iptal reddedildi" "$R" "AKCAN_IPTAL_GEREKCE"
ok "   hiçbir şey değişmedi" "$(m1),$(d "data->>'durum'" isemirleri IE0001),$(d surum isemirleri IE0001)" "1,Tamamlandı,1"
R=$(ie $YON IE0001 "İptal" "$K" 1 a3 "" "  x ")
has "   2 karakterlik gerekçe de reddedildi" "$R" "AKCAN_IPTAL_GEREKCE"
R=$(ie $USTA IE0001 "İptal" "$K" 1 a4 "" "Müşteri vazgeçti")
has "3. iptal izni olmayan usta iptal edemez" "$R" "AKCAN_YETKI"
ok "   stok geri eklenmedi" "$(m1)" "1"
R=$(ie $YON IE0001 "İptal" "$K" 1 a5 "" "Müşteri vazgeçti")
has "4. yönetici gerekçeyle iptal etti" "$R" '"tekrar": false'
ok "   ters stok hareketi aynı işlemde: stok 1 → 3, etki boş" "$(m1),$(d "data->'stokEtkisi'::text" isemirleri IE0001)" "3,{}"
ok "   stok kartında 'İş emri iptali' hareketi (+2)" "$(d "data->'hareketler'->0->>'aciklama'" stok P1)|$(d "data->'hareketler'->0->>'degisim'" stok P1)" "İş emri iptali SRV-IE0001|2"
ok "   gerekçe, iptal eden (sunucudan; programın gönderdiği sahte değer yok sayıldı) ve zaman yazıldı" "$(d "data->>'iptalGerekce'" isemirleri IE0001)|$(d "data->>'iptalEden'" isemirleri IE0001)|$(d "(data->>'iptalTarih')::bigint > 1000" isemirleri IE0001)" "Müşteri vazgeçti|admin1@example.test|t"
ok "   kayıt silinmedi, iptal olarak duruyor" "$(P -Atc "select count(*) from docs where col='isemirleri' and id='IE0001'"),$(d "data->>'durum'" isemirleri IE0001)" "1,İptal"
R=$(ie $YON IE0001 "İptal" "$K" 2 a6 "" "Başka gerekçe")
ok "5. iptal kaydı yeniden kaydedilince gerekçe/iptal eden değişmez, stok aynı" "$(d "data->>'iptalGerekce'" isemirleri IE0001),$(m1)" "Müşteri vazgeçti,3"
R=$(ie $YON IE0001 "İşlemde" "$K" 3 a7)
ok "6. iptal geri alındı: bilgi iptalGecmisi'ne taşındı, iptal alanları kalktı" "$(d "jsonb_array_length(data->'iptalGecmisi')" isemirleri IE0001)|$(d "data->'iptalGecmisi'->0->>'gerekce'" isemirleri IE0001)|$(d "data->'iptalGecmisi'->0->>'geriAlan'" isemirleri IE0001)|$(d "coalesce(data->>'iptalGerekce','-')" isemirleri IE0001)" "1|Müşteri vazgeçti|admin1@example.test|-"
R=$(ie $YON IE0001 "Tamamlandı" "$K" 4 a8)
ok "   yeniden tamamlanınca stok yeniden düştü (3 → 1)" "$(m1)" "1"
R=$(ie $YON IE0001 "İptal" "$K" 5 a9 "" "Mükerrer kayıt")
ok "   ikinci iptal: geçmiş korunuyor, stok 1 → 3" "$(d "jsonb_array_length(data->'iptalGecmisi')" isemirleri IE0001),$(d "data->>'iptalGerekce'" isemirleri IE0001),$(m1)" "1,Mükerrer kayıt,3"

P -c "update public.docs set data = jsonb_set(data,'{durum}','\"İşlemde\"') - 'iptalGerekce' where col='isemirleri' and id='IE0001'" >/dev/null
R=$(P -Atc "$(oturum $YON) update public.docs set data = data || '{\"durum\":\"İptal\",\"_istemci\":2}' || jsonb_build_object('_surum', surum) where col='isemirleri' and id='IE0001';" 2>&1 | grep -o 'AKCAN_[A-Z_]*' | head -1 || true)
ok "7. doğrudan kayıtla (fonksiyonu atlayarak) gerekçesiz iptal de reddedildi" "$R" "AKCAN_IPTAL_GEREKCE"

P -c "insert into public.docs(col,id,data) values ('isemirleri','IE-ESKI-IPTAL','{\"no\":\"SRV-E\",\"durum\":\"İptal\",\"kalemler\":[]}')" >/dev/null
R=$(P -Atc "$(oturum $YON) insert into public.docs(col,id,data) select col, id, data || '{\"musteriAd\":\"Yeni ad\",\"_istemci\":2}' from public.docs where col='isemirleri' and id='IE-ESKI-IPTAL' on conflict (col,id) do update set data=excluded.data;" 2>&1 | grep -o 'AKCAN_[A-Z_]*' | head -1 || true)
ok "   gerekçesi olmayan eski iptal kaydı (iptal geçişi yok) programdan yeniden kaydedilebiliyor" "$R|$(d "data->>'musteriAd'" isemirleri IE-ESKI-IPTAL)" "|Yeni ad"
R=$(P -Atc "$(oturum $YON) insert into public.docs(col,id,data) values ('isemirleri','IE-YENI-IPTAL','{\"no\":\"SRV-Y\",\"durum\":\"İptal\",\"kalemler\":[],\"_istemci\":2}');" 2>&1 | grep -o 'AKCAN_[A-Z_]*' | head -1 || true)
ok "   doğrudan İptal durumunda yeni kayıt gerekçesiz eklenemez" "$R" "AKCAN_IPTAL_GEREKCE"

ok "8. yönetici iş emrini silemez" "$(sil $YON isemirleri IE0001)" "AKCAN_SILME"
ok "   satış silinemez" "$(sil $YON satislar SAT-X)" "AKCAN_SILME"
ok "   alış silinemez" "$(sil $YON alislar ALS-X)" "AKCAN_SILME"
ok "   belgeler yerinde" "$(P -Atc "select count(*) from docs where (col,id) in (('isemirleri','IE0001'),('satislar','SAT-X'),('alislar','ALS-X'))")" "3"
ok "   randevu gibi diğer kayıtların silinmesi etkilenmedi" "$(sil $YON randevular RND-X)$(P -Atc "select count(*) from docs where col='randevular' and id='RND-X'")" "0"
P -c "insert into public.docs(col,id,data) values ('isemirleri','IE-BAKIM','{\"durum\":\"Beklemede\"}')" >/dev/null
P -Atc "set role service_role; select set_config('request.jwt.claims','{\"role\":\"service_role\"}',false); delete from public.docs where col='isemirleri' and id='IE-BAKIM';" >/dev/null 2>&1 || true
ok "   sunucu (bakım) silmesi etkilenmedi" "$(P -Atc "select count(*) from docs where col='isemirleri' and id='IE-BAKIM'")" "0"

R=$(ie $YON IE0002 "Tamamlandı" "$K" "" b1)
P -c "update public.docs set data = data || '{\"bhFaturali\":true}' where col='isemirleri' and id='IE0002'" >/dev/null
S=$(d surum isemirleri IE0002); M1=$(m1)
R=$(ie $YON IE0002 "İptal" "$K" "$S" b2 "" "Müşteri vazgeçti")
has "9. faturalaşmış iş emri iptal edilemez" "$R" "AKCAN_FATURALI_IPTAL"
ok "   stok geri eklenmedi" "$(m1)" "$M1"

P -f supabase/geri_donus/033_geri.sql >/dev/null 2>&1
ok "10. geri dönüş: silme engeli kalktı, fonksiyon 032 hâlinde" "$(P -Atc "select count(*) from pg_trigger where tgname in ('akcan_belge_silme_koru','akcan_is_iptal_gerekce')"),$(P -Atc "select obj_description('public.akcan_is_emri_kaydet(jsonb)'::regprocedure) like '032%'")" "0,t"
P -f supabase/migrations/033_is_emri_iptal.sql >/dev/null
ok "    yeniden ileri: silme yine engelli" "$(sil $YON isemirleri IE0001)" "AKCAN_SILME"
[ $hata = 0 ] && echo "033 iş emri iptali testleri TAMAM" || { echo "033 testleri BAŞARISIZ"; exit 1; }
