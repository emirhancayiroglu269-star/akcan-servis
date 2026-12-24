#!/usr/bin/env bash
# 034 ağırlıklı ortalama maliyet: satıştan önceki 12 ayın alışları (miktar ağırlıklı, iptal ve sonraki alışlar hariç), yoksa
# BizimHesap alış fiyatı; fiş anlık görüntüsü yeni kuralla ve kaynağıyla; eski fişler değişmez; BizimHesap ürün kârı satır tarihine
# göre; program alışı (BizimHesap'a gitmemiş) dahil, gitmiş olan çift sayılmaz; yetki; geri dönüş.
set -euo pipefail
cd "$(dirname "$0")/../.."
DB=akcan034_$$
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
for m in 028_kayit_surumu 029_satis_islem 032_is_emri_islem 033_is_emri_iptal 034_agirlikli_maliyet 034_agirlikli_maliyet; do P -f supabase/migrations/$m.sql >/dev/null; done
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


fis() { P -Atc "select coalesce(data->'alis'->>'$3','-')||'/'||coalesce(data->'kaynak'->>'$3','-') from public.docs where col='maliyet' and id='fis:$1:$2'"; }
ms() { date -d "$1 12:00 +0300" +%s000; }
satis() { P -Atc "$(oturum $YON) select (public.akcan_satis_kaydet(jsonb_build_object('id','$1','depo','Sultanbeyli','tarih',$2::bigint,'kalemler','$3'::jsonb)))->>'tekrar';" 2>&1 | tail -1; }

ok "1. önbellek: iptal ve sıfır tutarlılar hariç BizimHesap alışları + BizimHesap'a gitmemiş program alışı (gitmiş olan çift sayılmadı)" \
  "$(P -Atc "select count(*) filter (where kaynak='bh')||'/'||count(*) filter (where kaynak='program')||'/'||coalesce(sum(miktar) filter (where stok_id='P4'),0) from private.akcan_alis_iz")" "5/1/2"
ok "   ürün koduyla stok kartına bağlandı (iki kelimelik kod 'OMP 520010' dahil)" "$(P -Atc "select count(*) filter (where stok_id='P1')||'/'||count(*) filter (where stok_id='P2') from private.akcan_alis_iz where kaynak='bh'")" "4/1"
ok "2. 20.12.2026: son 12 ayın alışları (2×80 + 1×110)/3 = 90; 2025 alışı, iptal ve 30.12 alışı yok" "$(P -Atc "select maliyet||'/'||kaynak from private.akcan_ort_maliyet('P1','2026-12-20')")" "90.0000/ortalama"
ok "   15.06.2026: yalnız 01.06 alışı → 80" "$(P -Atc "select maliyet from private.akcan_ort_maliyet('P1','2026-06-15')")" "80.0000"
ok "   01.05.2026: pencerede alış yok → BizimHesap alış fiyatı 100" "$(P -Atc "select maliyet||'/'||kaynak from private.akcan_ort_maliyet('P1','2026-05-01')")" "100/alis_fiyati"
ok "   hiç maliyeti olmayan kart" "$(P -Atc "select coalesce(maliyet::text,'null')||'/'||kaynak from private.akcan_ort_maliyet('P3','2026-12-20')")" "null/yok"
ok "   alış fiyatı 0 ve hizmet kartı: maliyet bilinmiyor (kârı şişirmez)" "$(P -Atc "select coalesce(maliyet::text,'null')||'/'||kaynak from private.akcan_ort_maliyet('P3','2026-12-20')")|$(P -Atc "select coalesce(maliyet::text,'null')||'/'||kaynak from private.akcan_ort_maliyet('H1','2026-12-20')")" "null/yok|null/yok"
ok "   program alışı: 30 (BizimHesap'a gitmiş 1 TL'lik alış sayılmadı)" "$(P -Atc "select maliyet||'/'||kaynak from private.akcan_ort_maliyet('P4','2026-12-20')")" "30.0000/ortalama"

R=$(satis SATIS0001 "$(ms 2026-12-20)" '[{"tip":"parca","stokId":"P1","adet":1,"fiyat":200},{"tip":"parca","stokId":"P2","adet":1,"fiyat":80},{"tip":"parca","stokId":"P3","adet":1,"fiyat":10}]')
ok "3. yeni satış (20.12): fişe ağırlıklı ortalama ve kaynağı yazıldı" "$(fis satislar SATIS0001 P1)|$(fis satislar SATIS0001 P2)|$(fis satislar SATIS0001 P3)" "90.0000/ortalama|40.0000/ortalama|-/yok"
ok "   fiş yöntemi ort12" "$(P -Atc "select data->>'yontem' from docs where col='maliyet' and id='fis:satislar:SATIS0001'")" "ort12"
P -c "insert into public.bh_veri(kaynak,id,iz,data) values ('retails/getalldocuments','$(G 9)','1','{\"istek\":{\"salesPurchase\":\"2\"},\"kayit\":[\"$(G 9)\",\"19.12.2026\",\"C\",\"\",\"N9\",\"1200 TL\",\"Faturalaşmış\"]}'),('retails/getdocumentdetails/:id','$(G 9)','1','{\"kayit\":{\"items\":[{\"dsProduct\":\"BRX-1 X\",\"idProduct\":11,\"mtQuantity\":1,\"mtUnitPrice\":\"1000,00\",\"mtTaxRate\":\"20\",\"mtTotal\":1200}]}}')" >/dev/null
P -Atc "select private.akcan_alis_iz_yenile()" >/dev/null
R=$(P -Atc "$(oturum $YON) update public.docs set data = data || '{\"not\":\"x\",\"_istemci\":2}' || jsonb_build_object('_surum', surum) where col='satislar' and id='SATIS0001' returning 1;" 2>&1 | tail -1)
ok "4. sonradan gelen alış ve yeniden kaydetme: sabitlenmiş fiş maliyeti değişmedi" "$(fis satislar SATIS0001 P1)" "90.0000/ortalama"
ok "   yeni alış bundan sonraki satışı etkiler: (160+110+1000)/4 = 317.5" "$(P -Atc "select maliyet from private.akcan_ort_maliyet('P1','2026-12-20')")" "317.5000"
P -Atc "$(oturum $YON) update public.docs set data = jsonb_set(data,'{kalemler}', data->'kalemler' || '[{\"tip\":\"parca\",\"stokId\":\"P1\",\"adet\":1}]') || '{\"_istemci\":2}' || jsonb_build_object('_surum', surum) where col='satislar' and id='ESKI-SATIS';" >/dev/null 2>&1 || true
ok "5. 034 öncesi fiş (eski satış) değişmedi" "$(P -Atc "select data::text from docs where col='maliyet' and id='fis:satislar:ESKI-SATIS'")" '{"alis": {"P1": 100}}'

# BizimHesap ürün kârı (yönetici): satış satırı kendi tarihiyle
UK() { P -Atc "$(oturum $1) select coalesce(string_agg(urun||':'||coalesce(ort_alis::text,'-')||':'||coalesce(tahmini_kar::text,'-')||':'||coalesce(bilinen_net::text,'-')||':'||coalesce(ortalama_miktar::text,'-')||':'||coalesce(alis_fiyati_miktar::text,'-'), ' | ' order by urun),'(boş)') from public.akcan_bh_urun_kar($2,$3);" | tail -1; }
ok "6. 20.12 satışı: 19.12 alışı dahil son 12 ay ortalaması 317.5 → kâr 300 − 635 = −335; işçiliğin maliyeti yok" "$(UK $YON "'2026-12-01'" "'2027-01-01'")" "BRX-1 FREN BALATASI:317.50:-335.00:300.00:2:- | İŞÇİLİK:-:-:-:-:-"
ok "   01.05 satışı: pencerede alış yok → BizimHesap alış fiyatı 100 → kâr 100" "$(UK $YON "'2026-05-01'" "'2026-05-02'")" "BRX-1 FREN BALATASI:100.00:100.00:200.00:-:1"
ok "   iki satış birlikte: ağırlıklı maliyet (317.5×2+100)/3" "$(P -Atc "$(oturum $YON) select ort_alis||'/'||tahmini_kar||'/'||ortalama_miktar||'/'||alis_fiyati_miktar from public.akcan_bh_urun_kar(null,null) where urun_id='11'" | tail -1)" "245.00/-235.00/2/1"
ok "7. kasiyer ürün kârını göremez" "$(UK $KAS null null)" "(boş)"
ok "   önbellek ve maliyet fonksiyonu doğrudan çağrılamaz" "$(P -Atc "$(oturum $YON) select private.akcan_ort_maliyet('P1','2026-12-20');" 2>&1 | grep -o 'permission denied' | head -1)" "permission denied"
ok "   anon ürün kârını çağıramaz" "$(P -Atc "set role anon; select * from public.akcan_bh_urun_kar(null,null);" 2>&1 | grep -o 'permission denied' | head -1)" "permission denied"

P -f supabase/geri_donus/034_geri.sql >/dev/null
R=$(satis SATIS0002 "$(ms 2026-12-20)" '[{"tip":"parca","stokId":"P1","adet":1,"fiyat":200}]')
ok "8. geri dönüş: yeni fiş yeniden güncel alış fiyatıyla (100); önbellek kalktı; 034 ile sabitlenen fiş korundu" "$(fis satislar SATIS0002 P1)|$(P -Atc "select to_regclass('private.akcan_alis_iz') is null")|$(fis satislar SATIS0001 P1)" "100/-|t|90.0000/ortalama"
ok "   eski ürün kârı (tüm alışların ortalaması) geri geldi" "$(P -Atc "$(oturum $YON) select count(*) from public.akcan_bh_urun_kar(null,null)" | tail -1)" "2"
P -f supabase/migrations/034_agirlikli_maliyet.sql >/dev/null
ok "   yeniden ileri" "$(P -Atc "select maliyet from private.akcan_ort_maliyet('P1','2026-06-15')")" "80.0000"
[ $hata = 0 ] && echo "034 ağırlıklı maliyet testleri TAMAM" || { echo "034 testleri BAŞARISIZ"; exit 1; }
