#!/usr/bin/env bash
# günlük toplamlar, maliyet 034 kuralıyla); ürün kârı 034 ile aynı; yalnız yönetici; geri dönüş 034'e döner.
# Veri değiştirmez: önce/sonra docs ve bh_veri özetleri aynı.
# göre; program alışı (BizimHesap'a gitmemiş) dahil, gitmiş olan çift sayılmaz; yetki; geri dönüş.
set -euo pipefail
cd "$(dirname "$0")/../.."
DB=akcan036_$$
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
YON=11111111-1111-4111-8111-111111111111; KAS=33333333-3333-4333-8333-333333333333; USTA=44444444-4444-4444-8444-444444444444; YABANCI=99999999-9999-4999-8999-999999999999
# Ek satışlar: kalemleri okunmamış belge, iptal satış, dönem dışı; programdan gönderilmiş satış (bhGuid = G7)
P -c "insert into public.bh_veri(kaynak,id,iz,data) values ('retails/getalldocuments','$(G 10)','1','{\"istek\":{\"salesPurchase\":\"1\"},\"kayit\":[\"$(G 10)\",\"21.12.2026 09:00\",\"C\",\"\",\"N10\",\"1.000,00 TL\",\"Faturalaşmış\"]}'),('retails/getalldocuments','$(G 11)','1','{\"istek\":{\"salesPurchase\":\"1\"},\"kayit\":[\"$(G 11)\",\"21.12.2026 10:00\",\"C\",\"\",\"N11\",\"777 TL\",\"İptal\"]}')" >/dev/null
P -c "insert into public.docs(col,id,data) values ('satislar','PRG-GONDERILEN','{\"no\":\"STS-9\",\"tarih\":1797760800000,\"bhGuid\":\"$(G 7 | tr 'A-F' 'a-f')\",\"kalemler\":[]}'),('satislar','PRG-YEREL','{\"no\":\"STS-10\",\"tarih\":1797760800000,\"kalemler\":[]}')" >/dev/null
for m in 028_kayit_surumu 029_satis_islem 032_is_emri_islem 033_is_emri_iptal 034_agirlikli_maliyet; do P -f supabase/migrations/$m.sql >/dev/null; done
YON=11111111-1111-4111-8111-111111111111; KAS=33333333-3333-4333-8333-333333333333
oturum() { echo "set role authenticated; select set_config('request.jwt.claim.sub','$1',false); select set_config('request.jwt.claims','{\"sub\":\"$1\",\"role\":\"authenticated\"}',false);"; }
hata=0; ok() { if [ "$2" = "$3" ]; then echo "OK   $1"; else echo "HATA $1 :: beklenen [$3] gelen [$2]"; hata=1; fi; }
UK() { P -Atc "$(oturum $YON) select coalesce(string_agg(urun||':'||coalesce(ort_alis::text,'-')||':'||coalesce(tahmini_kar::text,'-')||':'||coalesce(bilinen_net::text,'-')||':'||coalesce(ortalama_miktar::text,'-')||':'||coalesce(alis_fiyati_miktar::text,'-')||':'||satis_belge||':'||miktar, ' | ' order by urun),'(boş)') from public.akcan_bh_urun_kar($1,$2);" | tail -1; }
OZ() { P -Atc "select md5(string_agg(col||id||data::text||surum, ',' order by col,id)) from public.docs" ; P -Atc "select md5(string_agg(kaynak||id||data::text, ',' order by kaynak,id)) from public.bh_veri"; }
ONCE034_A=$(UK "'2026-12-01'" "'2027-01-01'"); ONCE034_B=$(UK null null)
P -f supabase/migrations/036_rapor_kaynak.sql >/dev/null
ok "1. ürün kârı 036 ortak satırlarıyla 034 ile aynı (aralık ve tüm zamanlar)" "$(UK "'2026-12-01'" "'2027-01-01'")|$(UK null null)" "$ONCE034_A|$ONCE034_B"
ONCE=$(OZ)
RB() { P -Atc "$(oturum $1) select public.akcan_rapor_bh($2,$3)::text;" 2>&1 | grep -v '^CONTEXT' | tail -1; }
J=$(RB $YON "'2026-12-01'" "'2027-01-01'")
k() { echo "$J" | python3 -c "import json,sys; d=json.load(sys.stdin); print(d$1)"; }
ok "2. Aralık: iptal hariç 2 satış belgesi; toplam KDV dahil tüm belgeler (360 + kalemsiz 1000)" "$(k "['belge']")|$(k "['toplam']")" "2|1360.0"
ok "   kalemli belgelerden: KDV hariç 400, KDV 80, kalem toplamı 480" "$(k "['net']")|$(k "['kdv']")|$(k "['kalemli_toplam']")" "400.0|80.0|480.0"
ok "   kâr yalnız maliyeti bilinen kalemden (balata 300 − 2×90 = 120); işçilik maliyetsiz 100" "$(k "['kar']")|$(k "['bilinen_net']")|$(k "['maliyetsiz_net']")" "120.0|300.0|100.0"
ok "   kalemleri okunmamış belge ayrı gösterilir" "$(k "['detaysiz_belge']")|$(k "['detaysiz_toplam']")" "1|1000.0"
ok "   iptal satış sayısı" "$(k "['iptal_belge']")" "1"
ok "   programdan gönderilen satışın BizimHesap kimliği (büyük harf), yerel belge yok" "$(k "['programdan']")" "['$(G 7)']"
ok "   günlük toplamlar" "$(k "['gunluk']")" "[{'gun': '2026-12-20', 'toplam': 360.0}, {'gun': '2026-12-21', 'toplam': 1000.0}]"
ok "   son okuma zamanı dolu" "$(k "['son_okuma'] is not None")" "True"
J=$(RB $YON "'2026-05-01'" "'2026-05-02'")
ok "3. Mayıs: 1 belge 240, alış fiyatıyla kâr 100, programdan yok" "$(k "['belge']")|$(k "['toplam']")|$(k "['kar']")|$(k "['programdan']")" "1|240.0|100.0|[]"
J=$(RB $YON "'2030-01-01'" "'2030-02-01'")
ok "   boş dönem: sıfırlar" "$(k "['belge']")|$(k "['toplam']")|$(k "['kar']")|$(k "['gunluk']")" "0|0.0|0.0|[]"
J=$(RB $YON null null)
ok "   tüm zamanlar: 3 satış belgesi" "$(k "['belge']")" "3"
ok "4. kasiyer çağıramaz" "$(RB $KAS null null | grep -o 'AKCAN_YETKI' | head -1)" "AKCAN_YETKI"
ok "   anon çağıramaz" "$(P -Atc "set role anon; select public.akcan_rapor_bh(null,null);" 2>&1 | grep -o 'permission denied' | head -1)" "permission denied"
ok "   satır fonksiyonu doğrudan çağrılamaz" "$(P -Atc "$(oturum $YON) select count(*) from private.akcan_bh_satis_satir(null,null);" 2>&1 | grep -o 'permission denied' | head -1)" "permission denied"
ok "5. rapor veri değiştirmedi (docs ve bh_veri aynı)" "$(OZ)" "$ONCE"
P -f supabase/geri_donus/036_geri.sql >/dev/null
ok "6. geri dönüş: rapor ve satır fonksiyonu kalktı, ürün kârı 034 hâliyle aynı" "$(P -Atc "select to_regprocedure('public.akcan_rapor_bh(date,date)') is null and to_regprocedure('private.akcan_bh_satis_satir(date,date)') is null")|$(UK null null)" "t|$ONCE034_B"
P -f supabase/migrations/036_rapor_kaynak.sql >/dev/null
ok "   yeniden ileri" "$(RB $YON "'2026-05-01'" "'2026-05-02'" | python3 -c "import json,sys; print(json.load(sys.stdin)['belge'])")" "1"

# 7. Hızlı eşleştirme = eski "ya da" eşleştirmesi (uç durumlar: ad ve ilk kelime farklı kartlara uyar, alış hem ürün numarası
#    hem stok kartıyla tutar, iki kelimelik kod, hiç eşleşmeyen ürün, büyük/küçük harf ve boşluk)
P <<'SQL' >/dev/null
insert into public.docs(col,id,data) values
 ('stok','P5','{"kod":"brx-1 fren balatasi ","ad":"Aynı ad","tur":"urun","miktar":{}}'),
 ('maliyet','P5','{"alis":70}'),
 ('stok','P6','{"kod":"İŞÇİLİK","ad":"İşçilik","tur":"hizmet","miktar":{}}');
create or replace function private.akcan_bh_satis_satir_eski(p_bas date, p_bit date)
returns table (guid text, sira int, tarih date, urun text, urun_id text, anahtar text, miktar numeric, net numeric, tutar numeric,
               ort numeric, alis_fiyati numeric, maliyet numeric)
language sql stable set search_path = pg_catalog, public, private
as $$
  with kod as (
    select distinct on (upper(btrim(d.data->>'kod'))) upper(btrim(d.data->>'kod')) kod, d.id, d.data->>'tur' as tur
      from public.docs d where d.col = 'stok' and coalesce(btrim(d.data->>'kod'), '') <> '' order by upper(btrim(d.data->>'kod')), d.id
  ), s as (
    select k.guid, k.sira, k.tarih, k.urun, k.urun_id, k.miktar, k.net, k.tutar,
           coalesce(k.urun_id, 'ad:' || upper(btrim(k.urun))) as anahtar,
           coalesce(k1.id, k2.id) as stok_id, coalesce(k1.tur, k2.tur) as stok_tur
      from public.bh_kalem k
      left join kod k1 on k1.kod = upper(btrim(k.urun)) or k1.kod = upper(split_part(btrim(k.urun), ' ', 1))
      left join kod k2 on k1.id is null and k2.kod = upper(split_part(btrim(k.urun), ' ', 1) || ' ' || split_part(btrim(k.urun), ' ', 2))
     where k.tur = 'satis' and coalesce(k.durum, '') <> 'İptal'
       and k.tarih >= coalesce(p_bas, '-infinity'::date) and k.tarih < coalesce(p_bit, 'infinity'::date)
  ), o as (
    select s.guid, s.sira, sum(a.net) / nullif(sum(a.miktar), 0) as ort
      from s join private.akcan_alis_iz a
        on (a.urun_id = s.urun_id or (a.stok_id is not null and a.stok_id = s.stok_id))
       and a.tarih <= s.tarih and a.tarih > (s.tarih - interval '12 months')::date
     group by s.guid, s.sira
  )
  select s.guid, s.sira, s.tarih, s.urun, s.urun_id, s.anahtar, s.miktar, s.net, s.tutar, o.ort, af.alis_fiyati, coalesce(o.ort, af.alis_fiyati)
    from s left join o on o.guid = s.guid and o.sira = s.sira
    left join public.docs md on md.col = 'maliyet' and md.id = s.stok_id
    cross join lateral (select case when coalesce(s.stok_tur, '') <> 'hizmet' then nullif(public.akcan_bh_sayi(md.data->'alis'), 0) end as alis_fiyati) af
$$;
SQL
belge "$(G 12)" 1 "22.12.2026 10:00" "Faturalaşmış" 60 '[{"dsProduct":"OMP 520010 FREN YAĞI","idProduct":22,"mtQuantity":1,"mtUnitPrice":"50,00","mtTaxRate":"20","mtTotal":60},{"dsProduct":"TANIMSIZ PARÇA","idProduct":77,"mtQuantity":3,"mtUnitPrice":"10,00","mtTaxRate":"20","mtTotal":36},{"dsProduct":"  brx-1   ","mtQuantity":1,"mtUnitPrice":"10,00","mtTaxRate":"20","mtTotal":12}]'
P -Atc "select private.akcan_alis_iz_yenile()" >/dev/null
fark() { P -Atc "select count(*) from ((select * from private.akcan_bh_satis_satir($1,$2) except all select * from private.akcan_bh_satis_satir_eski($1,$2)) union all (select * from private.akcan_bh_satis_satir_eski($1,$2) except all select * from private.akcan_bh_satis_satir($1,$2))) x"; }
ok "7. hızlı eşleştirme eskisiyle birebir aynı satırlar (tüm zamanlar, Aralık, Mayıs)" "$(fark null null)|$(fark "'2026-12-01'" "'2027-01-01'")|$(fark "'2026-05-01'" "'2026-05-02'")" "0|0|0"
ok "   uç durum gerçekten var: aynı satır iki karta bağlanıyor (iki balata satışı)" "$(P -Atc "select count(*) from (select guid,sira from private.akcan_bh_satis_satir(null,null) group by 1,2 having count(*)>1) x")" "2"
ok "   satır sayısı" "$(P -Atc "select count(*) from private.akcan_bh_satis_satir(null,null)")" "$(P -Atc "select count(*) from private.akcan_bh_satis_satir_eski(null,null)")"

# 8. KDV hariç tutar satır toplamından: KDV dahil fiyatla girilmiş satış ve indirimli alış
belge "$(G 13)" 2 "23.12.2026" "Faturalaşmış" 84 '[{"dsProduct":"BRX-1 FREN BALATASI","idProduct":11,"mtQuantity":1,"mtUnitPrice":"100,00","mtTaxRate":"20","mtTotal":84}]'
belge "$(G 14)" 1 "23.12.2026 11:00" "Faturalaşmış" 120 '[{"dsProduct":"OMP 520010 FREN YAĞI","idProduct":22,"mtQuantity":1,"mtUnitPrice":"120,00","mtTaxRate":"20","mtTotal":120},{"dsProduct":"KDVSİZ","mtQuantity":2,"mtUnitPrice":"5,00","mtTaxRate":"0","mtTotal":10}]'
kn() { P -Atc "select string_agg(net::text, ',' order by sira) from public.bh_kalem where guid='$1'"; }
ok "8. KDV dahil fiyatlı satış: KDV hariç 100 (eskiden 120); KDV'siz satır 10" "$(kn "$(G 14)")" "100.00,10.00"
ok "   %30 indirimli alış: KDV hariç 70 (eskiden indirimsiz 100)" "$(kn "$(G 13)")" "70.00"
ok "   normal satırlar değişmedi (2×80, KDV 20 → 160)" "$(kn "$(G 1)")" "160.00"
P -Atc "select private.akcan_alis_iz_yenile()" >/dev/null
ok "   alış maliyet önbelleği indirimli tutarla" "$(P -Atc "select net from private.akcan_alis_iz where kaynak='bh' and belge='$(G 13)'")" "70.00"
J=$(RB $YON "'2026-12-23'" "'2026-12-24'")
ok "   23.12 raporu: KDV dahil 120, KDV hariç 110, KDV 20" "$(k "['toplam']")|$(k "['net']")|$(k "['kdv']")" "120.0|110.0|20.0"
P -c "update public.bh_veri set iz='2', data = jsonb_set(data,'{kayit,items,0}', (data->'kayit'->'items'->0) - 'mtTotal') where kaynak='retails/getdocumentdetails/:id' and id='$(G 13)'" >/dev/null
ok "   satır toplamı yoksa eski hesap (miktar × birim fiyat)" "$(kn "$(G 13)")" "100.00"
[ $hata = 0 ] && echo "036 rapor kaynağı testleri TAMAM" || { echo "036 testleri BAŞARISIZ"; exit 1; }
