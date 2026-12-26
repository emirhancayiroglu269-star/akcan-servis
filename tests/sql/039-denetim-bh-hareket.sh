#!/usr/bin/env bash
# 039 işlem geçmişi: BizimHesap ekstre senkronunun rutin durum güncellemesi (ayarlar/bhhareket) kaydedilmez; hata, istek sınırı,
# okunamayan cari, silme güvenliği uyarısı, bekleme ve düzelme kaydedilir; sunucudan gelen gerçek veri değişiklikleri (ürün/stok,
# cari, tedarikçi, BizimHesap hareketi) kaydedilir, içeriği değişmeyen yeniden yazım kaydedilmez; 038 ve kullanıcı yazımları aynen;
# eski denetim kayıtları değişmez; geri dönüş ve yeniden ileri.
set -euo pipefail
cd "$(dirname "$0")/../.."
DB=akcan039_$$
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
for m in 028_kayit_surumu 029_satis_islem 032_is_emri_islem 033_is_emri_iptal 034_agirlikli_maliyet 035_denetim 038_denetim_senkron; do P -f supabase/migrations/$m.sql >/dev/null; done
YON=11111111-1111-4111-8111-111111111111; KAS=33333333-3333-4333-8333-333333333333; USTA=44444444-4444-4444-8444-444444444444; YABANCI=99999999-9999-4999-8999-999999999999
oturum() { echo "set role authenticated; select set_config('request.jwt.claim.sub','$1',false); select set_config('request.jwt.claims','{\"sub\":\"$1\",\"role\":\"authenticated\"}',false);"; }
hata=0; ok() { if [ "$2" = "$3" ]; then echo "OK   $1"; else echo "HATA $1 :: beklenen [$3] gelen [$2]"; hata=1; fi; }
say() { P -Atc "select count(*) from private.akcan_denetim where $1"; }
son() { P -Atc "select $1 from private.akcan_denetim where ${2:-true} order by id desc limit 1"; }
SR="set role service_role; select set_config('request.jwt.claims','{\"role\":\"service_role\"}',false);"
srv() { P -Atc "$SR $1" >/dev/null; }
usr() { P -Atc "$(oturum $1) $2" >/dev/null 2>&1 || true; }
OZ() { P -Atc "select md5(coalesce(string_agg(row(d.*)::text, '|' order by id),'')) from private.akcan_denetim d"; }
# bh-hareket'in yazdığı durum kaydı (tam değiştirme). $1 son, $2 ek alanlar (jsonb)
hk() { local e="${2:-}"; [ -z "$e" ] && e='{}'; srv "insert into public.docs(col,id,data) values ('ayarlar','bhhareket', jsonb_build_object('id','bhhareket','son',$1,'imlec',$1 % 7,'okunan',1,'yazilan',$1 % 3,'silinen',0,'kalan',0,'sayac',jsonb_build_object('gun','2026-12-26','n',$1),'perakendeSon',$1,'bakiye',jsonb_build_object('C1',$1),'sinirda',false,'bekle',null,'hatalar','[]'::jsonb,'uyarilar','[]'::jsonb,'tekrar','[]'::jsonb,'durum','tamam','hata',null,'calisma',jsonb_build_object('basla',$1,'bitis',$1+1),'sonBasarili',$1) || '$e'::jsonb) on conflict (col,id) do update set data = excluded.data;"; }
B="belge='bhhareket' and col='ayarlar'"

# 038 hâli: rutin bhhareket kaydediliyordu; sunucunun stok değişikliği kaydedilmiyordu
hk 1; hk 2
srv "update public.docs set data = jsonb_set(data,'{miktar,Sultanbeyli}','55') where col='stok' and id='P2';"
ok "0. 038: rutin bhhareket kaydediliyordu, sunucunun stok değişikliği kaydedilmiyordu" "$(say "$B")|$(say "col='stok' and rol='sunucu'")" "2|0"
ONCE=$(OZ)
P -f supabase/migrations/039_denetim_bh_hareket.sql >/dev/null
ok "1. 039 uygulanınca eski denetim kayıtları aynı" "$(OZ)" "$ONCE"

N=$(say "$B")
for i in 3 4 5 6 7; do hk $i; done
ok "2. bh-hareket rutin durum güncellemesi (5 kez: sayaç, imleç, ilerleme, son, bakiye, özet) kaydedilmedi" "$(say "$B")" "$N"
srv "update public.docs set data = data || jsonb_build_object('faturaKontrolSon', 99, 'sayac', jsonb_build_object('gun','2026-12-26','n',50)) where col='ayarlar' and id='bhhareket';"
ok "   bh-pull'un faturalaşma kontrolü sayaç güncellemesi kaydedilmedi" "$(say "$B")" "$N"
srv "update public.docs set data = data || jsonb_build_object('bekle', 9999999999999) where col='ayarlar' and id='bhhareket';"
ok "3. bekleme süresi konması (bh-push/bh-pull istek sınırı) kaydedilir" "$(say "$B")|$(son "ayrinti->>'alanlar'" "$B")" "$((N+1))|[\"bekle\"]"
hk 8
N=$(say "$B")
hk 9 '{"hatalar":["Veli Oto: HTTP 500"],"tekrar":["C3"]}'
ok "4. okunamayan cari: entegrasyon / uyarı, mesajla" "$(son "tur||'|'||seviye||'|'||rol||'|'||mesaj" "$B")" "entegrasyon|uyari|sunucu|BizimHesap ekstresi okunamayan cari: 1 (Veli Oto: HTTP 500)"
hk 10 '{"hatalar":["Veli Oto: HTTP 500"],"tekrar":["C3"]}'
ok "   hata sürerken her çalışma kaydedilir" "$(say "$B")" "$((N+2))"
hk 11
ok "5. hatalar temizlenince: normale döndü" "$(son "tur||'|'||mesaj" "$B")" "durum|BizimHesap ekstre senkronu normale döndü"
hk 12 '{"sinirda":true,"bekle":9999999999999}'
ok "6. istek sınırı (429): entegrasyon / uyarı" "$(son "tur||'|'||seviye||'|'||mesaj" "$B")" "entegrasyon|uyari|BizimHesap ekstre istek sınırına takıldı; okuma bir saat ertelendi"
hk 13
ok "   sınır kalkınca normale döndü" "$(son "mesaj" "$B")" "BizimHesap ekstre senkronu normale döndü"
hk 14 '{"durum":"hata","hata":"müşteri listesi HTTP 502"}'
ok "7. genel hata: entegrasyon / hata, mesajla" "$(son "tur||'|'||seviye||'|'||mesaj" "$B")" "entegrasyon|hata|BizimHesap ekstre senkronu hatası: müşteri listesi HTTP 502"
hk 15
ok "   hata sonrası başarılı çalışma kaydedilir (durum hata → tamam)" "$(son "tur||'|'||(ayrinti->>'durum_once')||'→'||(ayrinti->>'durum_sonra')" "$B")" "durum|hata→tamam"
hk 16 '{"uyarilar":["Veli Oto: 4/5 hareket silinecekti, güvenlik için silinmedi"]}'
ok "8. silme güvenliği uyarısı kaydedilir" "$(son "tur||'|'||seviye||'|'||mesaj" "$B")" "entegrasyon|uyari|BizimHesap ekstre senkronu uyarısı: Veli Oto: 4/5 hareket silinecekti, güvenlik için silinmedi"
hk 17
N=$(say "$B")
hk 18 '{"yeniAlan":1}'
ok "   beklenmeyen alan değişimi kaydedilir" "$(say "$B")" "$((N+1))"
srv "delete from public.docs where col='ayarlar' and id='bhhareket';"
ok "   durum kaydının silinmesi kaydedilir" "$(son "tur||'|'||islem" "$B")" "silme|silme"
hk 19
ok "   durum kaydının oluşturulması kaydedilir" "$(son "islem" "$B")" "ekleme"

# Sunucu kaynaklı gerçek veri değişiklikleri
N=$(say "col='stok'")
srv "insert into public.docs(col,id,data) values ('stok','P9','{\"ad\":\"YENİ BALATA\",\"kod\":\"YB-1\",\"miktar\":{\"Sultanbeyli\":4}}');"
ok "9. BizimHesap'tan yeni ürün: ekleme kaydı, stok farkıyla" "$(son "islem||'|'||tur||'|'||rol||'|'||(ayrinti->'stok_fark'->>'Sultanbeyli')" "col='stok' and belge='P9'")" "ekleme|stok|sunucu|4"
srv "update public.docs set data = data || '{\"guncelleme\":123}' where col='stok' and id='P9';"
srv "update public.docs set data = data where col='stok' and id='P9';"
ok "   değişmeyen ürünün yeniden senkronu kaydedilmez" "$(say "col='stok'")" "$((N+1))"
srv "update public.docs set data = jsonb_set(data,'{miktar,Sultanbeyli}','1') where col='stok' and id='P9';"
ok "   stok miktarı değişimi kaydedilir (−3)" "$(son "tur||'|'||(ayrinti->'stok_fark'->>'Sultanbeyli')||'|'||mesaj" "col='stok' and belge='P9'")" "stok|-3|YENİ BALATA"
srv "update public.docs set data = data || '{\"fiyat\":250}' where col='stok' and id='P9';"
ok "   ürün bilgisi değişimi kaydedilir" "$(son "ayrinti->>'alanlar'||'|'||mesaj" "col='stok' and belge='P9'")" "[\"fiyat\"]|BizimHesap senkronu: güncelleme · YENİ BALATA"
srv "delete from public.docs where col='stok' and id='P9';"
ok "   BizimHesap'tan ürün silme kaydedilir" "$(son "tur||'|'||seviye" "col='stok' and belge='P9'")" "silme|uyari"
srv "insert into public.docs(col,id,data) values ('musteriler','BHM1','{\"ad\":\"Yeni Cari\",\"bhId\":\"C9\"}');"
srv "update public.docs set data = data || '{\"tel\":\"555\"}' where col='musteriler' and id='BHM1';"
srv "insert into public.docs(col,id,data) values ('tedarikciler','BHT1','{\"ad\":\"Yeni Tedarikçi\"}');"
ok "10. cari ekleme/değişiklik ve tedarikçi ekleme kaydedilir" "$(say "rol='sunucu' and col='musteriler' and belge='BHM1'")|$(say "rol='sunucu' and col='tedarikciler' and belge='BHT1'")" "2|1"
srv "insert into public.docs(col,id,data) values ('bhhareket','HR1','{\"musteriAd\":\"Ali Usta\",\"tip\":\"Tahsilat\",\"tutar\":100}');"
srv "update public.docs set data = data || '{\"tutar\":120}' where col='bhhareket' and id='HR1';"
srv "delete from public.docs where col='bhhareket' and id='HR1';"
ok "11. BizimHesap tahsilat hareketi: ekleme, değişiklik, iptal/silme kaydedilir" "$(P -Atc "select string_agg(islem||'/'||tur, ',' order by id) from private.akcan_denetim where col='bhhareket' and belge='HR1'")|$(son "mesaj" "col='bhhareket' and belge='HR1' and islem='ekleme'")" "ekleme/kayit,degistirme/kayit,silme/silme|BizimHesap senkronu: yeni kayıt · Ali Usta"

# Değişmeyenler
N=$(say true)
srv "update public.docs set data = data || '{\"bhAktarildi\":true,\"bhGuid\":\"ABC\"}' where col='satislar' and id='ESKI-SATIS';"
ok "12. sunucunun belge aktarım işaretleri eskisi gibi kaydedilmez" "$(say true)" "$N"
srv "update public.docs set data = data || '{\"bhHata\":\"Cari bulunamadı\"}' where col='satislar' and id='ESKI-SATIS';"
ok "    sunucu BizimHesap aktarım hatası eskisi gibi kaydedilir" "$(son "tur||'|'||seviye||'|'||col")" "entegrasyon|hata|satislar"
N=$(say "belge='senkron'")
srv "insert into public.docs(col,id,data) values ('ayarlar','senkron','{\"son\":1,\"durum\":\"tamam\",\"not\":\"a\"}') on conflict (col,id) do update set data = excluded.data;"
srv "insert into public.docs(col,id,data) values ('ayarlar','senkron','{\"son\":2,\"durum\":\"tamam\",\"not\":\"b\"}') on conflict (col,id) do update set data = excluded.data;"
ok "    038: rutin ayarlar/senkron yine kaydedilmez (yalnız ilk oluşturma)" "$(say "belge='senkron'")" "$((N+1))"
N=$(say true)
usr $YON "update public.docs set data = jsonb_set(data,'{miktar,Sultanbeyli}','25') || jsonb_build_object('_istemci',2,'_surum',surum) where col='stok' and id='P1';"
usr $YON "update public.docs set data = data || jsonb_build_object('firma','Akcan','_istemci',2,'_surum',surum) where col='ayarlar' and id='genel';"
usr $YON "update public.docs set data = data || jsonb_build_object('notlar','x','_istemci',2,'_surum',surum) where col='ayarlar' and id='bhhareket';"
ok "13. kullanıcı yazımları kişiyle kaydedilir (stok, ayarlar/genel, ayarlar/bhhareket)" "$(say true)|$(son "coalesce(eposta,'-')||'|'||rol" "$B")" "$((N+3))|admin1@example.test|yonetici"

OZ2=$(OZ)
P -f supabase/geri_donus/039_geri.sql >/dev/null
ok "14. geri dönüş: eski denetim kayıtları aynı" "$(OZ)" "$OZ2"
N=$(say "$B"); hk 30
ok "    geri dönüşte rutin bhhareket yeniden kaydedilir (038 davranışı)" "$(say "$B")" "$((N+1))"
P -f supabase/migrations/039_denetim_bh_hareket.sql >/dev/null
N=$(say "$B"); hk 31
ok "    yeniden ileri: rutin bhhareket kaydedilmez" "$(say "$B")" "$N"
ok "15. asıl kayıtlar yazıldı (durum son değeri)" "$(P -Atc "select data->>'son' from public.docs where col='ayarlar' and id='bhhareket'")" "31"
[ $hata = 0 ] && echo "039 bhhareket ve sunucu veri denetimi testleri TAMAM" || { echo "039 testleri BAŞARISIZ"; exit 1; }
