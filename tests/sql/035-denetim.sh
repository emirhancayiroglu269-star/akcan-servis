#!/usr/bin/env bash
# 035 işlem geçmişi: kullanıcı yazımları (ekleme/değişiklik/durum/iptal/silme/stok farkı), sunucunun yalnız önemli yazımları,
# programın bildirdiği olaylar (kimlik JWT'den, sel koruması), yalnız yönetici okur, değiştirilemez, temizlik, kaydı engellemez, geri dönüş.
set -euo pipefail
cd "$(dirname "$0")/../.."
DB=akcan035_$$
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



say() { P -Atc "select count(*) from private.akcan_denetim where $1"; }
son() { P -Atc "select $1 from private.akcan_denetim where ${2:-true} order by id desc limit 1"; }
yaz() { P -Atc "$(oturum $1) $2" 2>&1 | grep -o 'AKCAN_[A-Z_]*\|permission denied' | head -1 || true; }
B0=$(say true)

yaz $KAS "insert into public.docs(col,id,data) values ('musteriler','M1','{\"ad\":\"Ali\",\"tel\":\"1\",\"_istemci\":2}');" >/dev/null
ok "1. kasiyer müşteri ekledi: kayıt/ekleme, kişi ve rol JWT'den" "$(son "tur||'|'||islem||'|'||eposta||'|'||rol||'|'||kaynak" "col='musteriler'")" "kayit|ekleme|cashier@example.test|kasiyer|veritabani"
S1=$(say true)
yaz $KAS "update public.docs set data = data || jsonb_build_object('guncelleme', 5, '_istemci', 2, '_surum', surum) where col='musteriler' and id='M1';" >/dev/null
ok "2. içerik değişmeyen yazım kaydedilmedi" "$(say true)" "$S1"
yaz $KAS "update public.docs set data = data || jsonb_build_object('tel','2','not','x','_istemci', 2, '_surum', surum) where col='musteriler' and id='M1';" >/dev/null
ok "3. değişen alanlar yazıldı" "$(son "ayrinti->>'alanlar'" "col='musteriler'")" '["not", "tel"]'

R=$(P -Atc "$(oturum $YON) select (public.akcan_satis_kaydet('{\"id\":\"SATIS0001\",\"depo\":\"Sultanbeyli\",\"kalemler\":[{\"tip\":\"parca\",\"stokId\":\"P1\",\"adet\":2,\"fiyat\":10}]}'::jsonb))->>'tekrar';" | tail -1)
ok "4. satış sunucu fonksiyonuyla: satış eklemesi ve stok farkı (−2) kişiyle kaydedildi" "$(son "tur||'|'||islem" "col='satislar' and belge='SATIS0001'")|$(son "tur||'|'||(ayrinti->'stok_fark'->>'Sultanbeyli')||'|'||rol" "col='stok' and belge='P1'")" "kayit|ekleme|stok|-2|yonetici"
ok "   maliyet fişi (tetikleyici içi yazım) kaydedilmedi" "$(say "col='maliyet'")" "0"

R=$(ie $USTA IE0001 "Beklemede" '[{"tip":"parca","stokId":"P2","adet":1}]' "" a1)
R=$(ie $USTA IE0001 "İşlemde" '[{"tip":"parca","stokId":"P2","adet":1}]' 1 a2)
ok "5. iş emri durum değişimi" "$(son "tur||'|'||mesaj||'|'||belge_no" "col='isemirleri' and belge='IE0001'")" "durum|Beklemede → İşlemde|SRV-IE0001"
R=$(ie $YON IE0001 "İptal" '[{"tip":"parca","stokId":"P2","adet":1}]' 2 a3 "" "Müşteri vazgeçti")
ok "6. iptal ve gerekçesi" "$(son "tur||'|'||seviye||'|'||mesaj" "col='isemirleri' and belge='IE0001'")" "iptal|uyari|İptal edildi: Müşteri vazgeçti"
P -c "insert into public.docs(col,id,data) values ('randevular','R1','{\"durum\":\"Bekleniyor\"}')" >/dev/null
yaz $YON "delete from public.docs where col='randevular' and id='R1';" >/dev/null
ok "7. silme uyarı olarak kaydedildi" "$(son "tur||'|'||seviye||'|'||islem" "col='randevular'")" "silme|uyari|silme"
S2=$(say true)
ok "8. engellenen silme (iş emri) geri alındı; veritabanında iz yok" "$(yaz $YON "delete from public.docs where col='isemirleri' and id='IE0001';")|$(say true)" "AKCAN_SILME|$S2"

SR="set role service_role; select set_config('request.jwt.claims','{\"role\":\"service_role\"}',false);"
P -Atc "$SR update public.docs set data = jsonb_set(data,'{miktar,Sultanbeyli}','99') where col='stok' and id='P2';" >/dev/null
ok "9. sunucunun rutin stok eşitlemesi kaydedilmedi" "$(say true)" "$S2"
P -Atc "$SR update public.docs set data = data || '{\"bhHata\":\"Cari bulunamadı\"}' where col='satislar' and id='SATIS0001';" >/dev/null
ok "   sunucu BizimHesap aktarım hatası kaydedildi" "$(son "tur||'|'||seviye||'|'||rol||'|'||coalesce(kim,'-')||'|'||mesaj" "col='satislar'")" "entegrasyon|hata|sunucu|-|BizimHesap aktarım hatası: Cari bulunamadı"

R=$(P -Atc "$(oturum $KAS) select public.akcan_denetim_ekle('{\"tur\":\"stok\",\"seviye\":\"uyari\",\"col\":\"satislar\",\"belge\":\"X1\",\"mesaj\":\"Yetersiz stok\",\"kim\":\"sahte\",\"eposta\":\"sahte@x\",\"rol\":\"yonetici\"}'::jsonb);" 2>&1 | tail -1)
ok "10. programdan bildirilen olay: kimlik JWT'den (sahte alanlar yok sayıldı)" "$(son "kaynak||'|'||tur||'|'||eposta||'|'||rol||'|'||mesaj" "kaynak='program'")" "program|stok|cashier@example.test|kasiyer|Yetersiz stok"
ok "    geçersiz tür reddedildi" "$(P -Atc "$(oturum $KAS) select public.akcan_denetim_ekle('{\"tur\":\"kayit\"}'::jsonb);" 2>&1 | grep -o 'AKCAN_DENETIM' | head -1)" "AKCAN_DENETIM"
ok "    giriş yapmamış kullanıcı bildiremez" "$(P -Atc "set role anon; select public.akcan_denetim_ekle('{\"tur\":\"hata\"}'::jsonb);" 2>&1 | grep -o 'permission denied' | head -1)" "permission denied"
P -Atc "$(oturum $KAS) select count(public.akcan_denetim_ekle(jsonb_build_object('tur','hata','mesaj','sel '||g))) from generate_series(1,80) g;" >/dev/null
ok "    sel koruması: 10 dakikada kişi başı en çok 60" "$(say "kaynak='program' and kim='33333333-3333-4333-8333-333333333333'")" "60"

ok "11. kasiyer geçmişi okuyamaz" "$(P -Atc "$(oturum $KAS) select count(*) from public.akcan_denetim_liste();" 2>&1 | grep -o 'AKCAN_YETKI' | head -1)" "AKCAN_YETKI"
ok "    kasiyer tabloyu doğrudan okuyamaz" "$(P -Atc "$(oturum $KAS) select count(*) from private.akcan_denetim;" 2>&1 | grep -o 'permission denied' | head -1)" "permission denied"
ok "    yönetici belge geçmişini okur (iş emri: ekleme, durum, iptal)" "$(P -Atc "$(oturum $YON) select string_agg(tur, ',' order by id) from public.akcan_denetim_liste(p_col => 'isemirleri', p_belge => 'IE0001');" | tail -1)" "kayit,durum,iptal"
ok "    tür süzgeci" "$(P -Atc "$(oturum $YON) select count(*) from public.akcan_denetim_liste(p_tur => 'entegrasyon');" | tail -1)" "1"

ok "12. değiştirilemez: güncelleme" "$(P -Atc "update private.akcan_denetim set mesaj='x'" 2>&1 | grep -o 'AKCAN_DENETIM' | head -1)" "AKCAN_DENETIM"
ok "    silinemez" "$(P -Atc "delete from private.akcan_denetim" 2>&1 | grep -o 'AKCAN_DENETIM' | head -1)" "AKCAN_DENETIM"
ok "    boşaltılamaz" "$(P -Atc "truncate private.akcan_denetim" 2>&1 | grep -o 'AKCAN_DENETIM' | head -1)" "AKCAN_DENETIM"
P -c "insert into private.akcan_denetim(zaman,kaynak,tur) values (now() - interval '25 months','program','hata')" >/dev/null
N=$(say true)
ok "    temizlik yalnız 24 aydan eskiyi siler" "$(P -Atc "select private.akcan_denetim_temizle()")|$(say true)" "1|$((N-1))"

P -c "alter table private.akcan_denetim rename to akcan_denetim_x" >/dev/null
ok "13. işlem geçmişi bozuk olsa da kayıt yapılıyor" "$(yaz $KAS "update public.docs set data = data || jsonb_build_object('tel','3','_istemci', 2, '_surum', surum) where col='musteriler' and id='M1';")$(P -Atc "select data->>'tel' from docs where col='musteriler' and id='M1'")" "3"
P -c "alter table private.akcan_denetim_x rename to akcan_denetim" >/dev/null

N=$(say true)
P -f supabase/geri_donus/035_geri.sql >/dev/null
yaz $KAS "update public.docs set data = data || jsonb_build_object('tel','4','_istemci', 2, '_surum', surum) where col='musteriler' and id='M1';" >/dev/null
ok "14. geri dönüş: kayıt tetikleyicisi kalktı, geçmiş korundu" "$(P -Atc "select count(*) from pg_trigger where tgname='akcan_z_denetim'")|$(say true)" "0|$N"
P -f supabase/migrations/035_denetim.sql >/dev/null
ok "    yeniden ileri" "$(P -Atc "select count(*) from pg_trigger where tgname='akcan_z_denetim'")" "1"
[ $hata = 0 ] && echo "035 işlem geçmişi testleri TAMAM" || { echo "035 testleri BAŞARISIZ"; exit 1; }
