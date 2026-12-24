#!/usr/bin/env bash
# 038 işlem geçmişi senkron gürültüsü: sunucunun rutin başarılı ayarlar/senkron güncellemesi kaydedilmez; hata (entegrasyon/hata),
# hata sürerken, düzelme, ekleme/silme, beklenmeyen alan ve kullanıcı yazımları kaydedilir; diğer ayarlar ve belge/stok
# denetimleri aynen; eski denetim kayıtları değişmez; geri dönüş ve yeniden ileri.
set -euo pipefail
cd "$(dirname "$0")/../.."
DB=akcan038_$$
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
 ('stok','P1','{"kod":"BRX-1","ad":"Fren balatası","tur":"urun","miktar":{"Sultanbeyli":30,"Velibaba":4},"hareketler":[]}'),
 ('stok','P2','{"kod":"OMP 520010","ad":"Fren yağı","tur":"urun","miktar":{"Sultanbeyli":20},"hareketler":[]}'),
 ('stok','P3','{"kod":"YOK-1","ad":"Maliyetsiz","tur":"urun","miktar":{"Sultanbeyli":20},"hareketler":[]}'),
 ('stok','P4','{"kod":"PRG-1","ad":"Program alışı","tur":"urun","miktar":{"Sultanbeyli":20},"hareketler":[]}'),
 ('maliyet','P1','{"alis":100}'),('maliyet','H1','{"alis":50}'),('maliyet','P3','{"alis":0}'),('maliyet','P2','{"alis":55}'),('maliyet','P4','{"alis":999}'),
 ('maliyet','fis:satislar:ESKI-SATIS','{"alis":{"P1":100}}'),
 ('satislar','ESKI-SATIS','{"no":"STS-1","tarih":1765000000000,"depo":"Sultanbeyli","kalemler":[{"tip":"parca","stokId":"P1","adet":1,"fiyat":200}]}'),
 ('alislar','ALS-PRG','{"no":"ALS-1","tarih":1796083200000,"kalemler":[{"stokId":"P4","adet":2,"fiyat":30}]}'),
 ('alislar','ALS-BH','{"no":"ALS-2","bhGuid":"G1","tarih":1796083200000,"kalemler":[{"stokId":"P4","adet":100,"fiyat":1}]}'),
 ('stok','H1','{"ad":"Montaj","tur":"hizmet","miktar":{}}'),
 ('isemirleri','ESKI-IE','{"no":"SRV-261201-01","durum":"Teslim Edildi","depo":"Sultanbeyli","kalemler":[{"tip":"parca","stokId":"P1","adet":1}],"stokEtkisi":{"P1|Sultanbeyli":1},"bhAktarildi":true,"bhGuid":"G-ESKI"}')
on conflict do nothing;
insert into public.docs(col,id,data) values ('ayarlar','genel','{"depolar":"Sultanbeyli, Velibaba"}') on conflict (col,id) do update set data = public.docs.data || excluded.data;
SQL
# BizimHesap alış/satış belgeleri (Akcan Aktaran biçimi)
belge() { P -c "insert into public.bh_veri(kaynak,id,iz,data) values ('retails/getalldocuments','$1','1',jsonb_build_object('istek',jsonb_build_object('salesPurchase','$2'),'kayit',jsonb_build_array('$1','$3','CARİ','','NO-$1','$5 TL','$4'))),('retails/getdocumentdetails/:id','$1','1',jsonb_build_object('kayit',jsonb_build_object('items','$6'::jsonb)))" >/dev/null; }
G() { printf '%032d' "$1" | tr '0123456789' 'ABCDEF0123'; }
P -c "set role postgres" >/dev/null
belge "$(G 1)" 2 "01.06.2026" "Faturalaşmış" 192 '[{"dsProduct":"BRX-1 FREN BALATASI","idProduct":11,"mtQuantity":2,"mtUnitPrice":"80,00","mtTaxRate":"20","mtTotal":192}]'
belge "$(G 2)" 2 "01.11.2026" "Faturalaşmış" 132 '[{"dsProduct":"BRX-1 FREN BALATASI","idProduct":11,"mtQuantity":1,"mtUnitPrice":"110,00","mtTaxRate":"20","mtTotal":132}]'
belge "$(G 3)" 2 "01.01.2025" "Faturalaşmış" 60 '[{"dsProduct":"BRX-1 FREN BALATASI","idProduct":11,"mtQuantity":5,"mtUnitPrice":"10,00","mtTaxRate":"20","mtTotal":60}]'
belge "$(G 4)" 2 "01.12.2026" "İptal" 1 '[{"dsProduct":"BRX-1 FREN BALATASI","idProduct":11,"mtQuantity":9,"mtUnitPrice":"1,00","mtTaxRate":"20","mtTotal":10.8}]'
belge "$(G 5)" 2 "30.12.2026" "Faturalaşmış" 600 '[{"dsProduct":"BRX-1 FREN BALATASI","idProduct":11,"mtQuantity":1,"mtUnitPrice":"500,00","mtTaxRate":"20","mtTotal":600}]'
belge "$(G 6)" 2 "01.10.2026" "Faturalaşmış" 48 '[{"dsProduct":"OMP 520010 HİDROLİK FREN YAĞI","idProduct":22,"mtQuantity":1,"mtUnitPrice":"40,00","mtTaxRate":"20","mtTotal":48}]'
belge "$(G 7)" 1 "20.12.2026 10:00" "Faturalaşmış" 360 '[{"dsProduct":"BRX-1 FREN BALATASI","idProduct":11,"mtQuantity":2,"mtUnitPrice":"150,00","mtTaxRate":"20","mtTotal":360},{"dsProduct":"İŞÇİLİK","idProduct":99,"mtQuantity":1,"mtUnitPrice":"100,00","mtTaxRate":"20","mtTotal":120}]'
belge "$(G 8)" 1 "01.05.2026 10:00" "Faturalaşmış" 240 '[{"dsProduct":"BRX-1 FREN BALATASI","idProduct":11,"mtQuantity":1,"mtUnitPrice":"200,00","mtTaxRate":"20","mtTotal":240}]'
for m in 028_kayit_surumu 029_satis_islem 032_is_emri_islem 033_is_emri_iptal 034_agirlikli_maliyet 035_denetim 035_denetim; do P -f supabase/migrations/$m.sql >/dev/null; done
YON=11111111-1111-4111-8111-111111111111; KAS=33333333-3333-4333-8333-333333333333; USTA=44444444-4444-4444-8444-444444444444; YABANCI=99999999-9999-4999-8999-999999999999
oturum() { echo "set role authenticated; select set_config('request.jwt.claim.sub','$1',false); select set_config('request.jwt.claims','{\"sub\":\"$1\",\"role\":\"authenticated\"}',false);"; }
hata=0; ok() { if [ "$2" = "$3" ]; then echo "OK   $1"; else echo "HATA $1 :: beklenen [$3] gelen [$2]"; hata=1; fi; }
say() { P -Atc "select count(*) from private.akcan_denetim where $1"; }
son() { P -Atc "select $1 from private.akcan_denetim where ${2:-true} order by id desc limit 1"; }
SR="set role service_role; select set_config('request.jwt.claims','{\"role\":\"service_role\"}',false);"
srv() { P -Atc "$SR $1" >/dev/null; }
usr() { P -Atc "$(oturum $1) $2" >/dev/null 2>&1 || true; }
# bh-pull'un yazdığı biçim: tüm kayıt değiştirilir (upsert)
senk() { srv "insert into public.docs(col,id,data) values ('ayarlar','senkron',jsonb_build_object('id','senkron','son',$1,'durum','$2','not','$3'${4:-})) on conflict (col,id) do update set data = excluded.data;"; }
OZ() { P -Atc "select md5(coalesce(string_agg(row(d.*)::text, '|' order by id),'')) from private.akcan_denetim d"; }

# 038 öncesi (035): rutin senkron her çalışmada kaydediliyordu
senk 1 tamam "ilk" ",'urun',10,'musteri',5"
senk 2 tamam "0 ürün güncellendi" ",'urun',10,'musteri',5"
ok "0. 035: rutin senkron güncellemesi kaydediliyordu (gürültü)" "$(say "col='ayarlar' and belge='senkron'")" "2"
usr $KAS "insert into public.docs(col,id,data) values ('musteriler','ESKI-M','{\"ad\":\"Önce\",\"_istemci\":2}');"
ONCE_OZ=$(OZ); ONCE_N=$(say true)

P -f supabase/migrations/038_denetim_senkron.sql >/dev/null
ok "1. 038 uygulanınca eski denetim kayıtları aynı" "$(OZ)" "$ONCE_OZ"
S=$(say "col='ayarlar' and belge='senkron'")
senk 3 tamam "2 ürün güncellendi" ",'urun',11,'musteri',5"
senk 4 tamam "0 ürün güncellendi" ",'urun',11,'musteri',6"
senk 5 tamam "0 ürün güncellendi" ",'urun',11,'musteri',6"
senk 6 tamam "0 ürün güncellendi · not" ",'urun',11,'musteri',6"
senk 7 tamam "0 ürün güncellendi" ",'urun',11,'musteri',6"
ok "2. sunucunun rutin başarılı senkronu (5 kez) kaydedilmedi" "$(say "col='ayarlar' and belge='senkron'")" "$S"
senk 8 hata "BizimHesap 502"
ok "3. tamam → hata: entegrasyon / hata, mesajla" "$(son "tur||'|'||seviye||'|'||rol||'|'||mesaj||'|'||(ayrinti->>'durum_sonra')" "belge='senkron'")" "entegrasyon|hata|sunucu|BizimHesap senkron hatası: BizimHesap 502|hata"
N=$(say "belge='senkron'")
senk 9 hata "BizimHesap 502"
senk 10 hata "Zaman aşımı"
ok "4. hata sürerken her çalışma kaydedilir" "$(say "belge='senkron'")|$(son "mesaj" "belge='senkron'")" "$((N+2))|BizimHesap senkron hatası: Zaman aşımı"
senk 11 tamam "düzeldi" ",'urun',11,'musteri',6"
ok "5. hata → tamam (düzelme) kaydedilir" "$(son "tur||'|'||(ayrinti->>'durum_once')||'→'||(ayrinti->>'durum_sonra')" "belge='senkron'")" "durum|hata→tamam"
N=$(say "belge='senkron'")
senk 12 tamam "düzeldi" ",'urun',11,'musteri',6,'yeniAlan',1"
ok "6. rutin güncellemede beklenmeyen alan: kaydedilir" "$(say "belge='senkron'")|$(son "ayrinti->>'alanlar'" "belge='senkron'")" "$((N+1))|[\"son\", \"yeniAlan\"]"
N=$(say "belge='senkron'")
usr $YON "update public.docs set data = data || jsonb_build_object('son', 99, '_istemci', 2, '_surum', surum) where col='ayarlar' and id='senkron';"
ok "7. kullanıcının senkron kaydı değişikliği kişiyle kaydedilir" "$(say "belge='senkron'")|$(son "coalesce(eposta,'-')||'|'||rol" "belge='senkron'")" "$((N+1))|admin1@example.test|yonetici"
srv "delete from public.docs where col='ayarlar' and id='senkron';"
ok "8. sunucunun senkron kaydını silmesi kaydedilir" "$(son "tur||'|'||islem" "belge='senkron'")" "silme|silme"
senk 13 tamam "yeniden" ",'urun',1,'musteri',1"
ok "9. sunucunun senkron kaydını oluşturması kaydedilir" "$(son "islem" "belge='senkron'")" "ekleme"

# Diğer ayarlar ve belge/stok denetimleri aynen
N=$(say true)
srv "insert into public.docs(col,id,data) values ('ayarlar','bhhareket','{\"son\":1,\"imlec\":0}') on conflict (col,id) do update set data = excluded.data;"
srv "update public.docs set data = '{\"son\":2,\"imlec\":5}' where col='ayarlar' and id='bhhareket';"
srv "insert into public.docs(col,id,data) values ('ayarlar','bh','{\"depolar\":{}}') on conflict (col,id) do update set data = excluded.data;"
srv "update public.docs set data = data || '{\"depolar\":\"Sultanbeyli, Velibaba, Yeni\"}' where col='ayarlar' and id='genel';"
ok "10. sunucunun diğer ayarlar yazımları (bhhareket ×2, bh, genel) eskisi gibi kaydedilir" "$(say true)" "$((N+4))"
N=$(say true)
srv "update public.docs set data = jsonb_set(data,'{miktar,Sultanbeyli}','77') where col='stok' and id='P2';"
ok "11. sunucunun rutin stok eşitlemesi eskisi gibi kaydedilmez" "$(say true)" "$N"
srv "update public.docs set data = data || '{\"bhHata\":\"Cari bulunamadı\"}' where col='satislar' and id='ESKI-SATIS';"
ok "    sunucu BizimHesap aktarım hatası eskisi gibi kaydedilir" "$(son "tur||'|'||seviye||'|'||col" )" "entegrasyon|hata|satislar"
N=$(say true)
usr $YON "update public.docs set data = jsonb_set(data,'{miktar,Sultanbeyli}','25') || jsonb_build_object('_istemci',2,'_surum',surum) where col='stok' and id='P1';"
usr $YON "insert into public.docs(col,id,data) values ('tedarikciler','T1','{\"ad\":\"Tedarikçi\",\"_istemci\":2}');"
usr $YON "insert into public.docs(col,id,data) values ('kasakapanis','K1','{\"tarih\":1,\"nakit\":10,\"_istemci\":2}');"
usr $YON "update public.docs set data = data || jsonb_build_object('not','x','_istemci',2,'_surum',surum) where col='alislar' and id='ALS-PRG';"
usr $YON "update public.docs set data = data || jsonb_build_object('not','x','_istemci',2,'_surum',surum) where col='isemirleri' and id='ESKI-IE';"
usr $YON "update public.docs set data = data || jsonb_build_object('not','x','_istemci',2,'_surum',surum) where col='satislar' and id='ESKI-SATIS';"
ok "12. kullanıcının stok, tedarikçi, kasa, alış, servis, satış yazımları kaydedilir (6)" "$(say true)|$(son "tur||'|'||(ayrinti->'stok_fark'->>'Sultanbeyli')" "col='stok' and belge='P1'")" "$((N+6))|stok|-5"
N=$(say true)
usr $YON "update public.docs set data = data || jsonb_build_object('firma','Akcan','_istemci',2,'_surum',surum) where col='ayarlar' and id='genel';"
ok "13. kullanıcının diğer ayarlar değişikliği kaydedilir" "$(say true)|$(son "col||'/'||belge||'|'||rol" )" "$((N+1))|ayarlar/genel|yonetici"

# Geri dönüş
OZ2=$(OZ)
P -f supabase/geri_donus/038_geri.sql >/dev/null
ok "14. geri dönüş: eski denetim kayıtları aynı" "$(OZ)" "$OZ2"
N=$(say "belge='senkron'")
senk 20 tamam "0 ürün" ",'urun',1,'musteri',1"
ok "    geri dönüşte rutin senkron yeniden kaydedilir (035 davranışı)" "$(say "belge='senkron'")" "$((N+1))"
P -f supabase/migrations/038_denetim_senkron.sql >/dev/null
N=$(say "belge='senkron'")
senk 21 tamam "0 ürün" ",'urun',1,'musteri',1"
ok "    yeniden ileri: rutin senkron kaydedilmez" "$(say "belge='senkron'")" "$N"
ok "15. asıl kayıtlar yazıldı (senkron son değeri)" "$(P -Atc "select data->>'son' from public.docs where col='ayarlar' and id='senkron'")" "21"
[ $hata = 0 ] && echo "038 senkron gürültüsü testleri TAMAM" || { echo "038 testleri BAŞARISIZ"; exit 1; }
