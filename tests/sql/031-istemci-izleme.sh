#!/usr/bin/env bash
# 031 istemci izleme: eski/yeni program yazımları kullanıcı bazında sayılır; sunucu ve iç yazımlar sayılmaz;
# izleme kaydı asla engellemez; özet yalnız yönetici; en düşük sürüm 2 iken eski program engellenir, yeni yazar;
# geri dönüş ve yeniden ileri.
set -euo pipefail
cd "$(dirname "$0")/../.."
DB=akcan031_$$
psql -v ON_ERROR_STOP=1 -d postgres -qc "drop database if exists $DB" -c "create database $DB"
trap 'psql -d postgres -qc "drop database if exists $DB" >/dev/null 2>&1 || true' EXIT
P() { psql -v ON_ERROR_STOP=1 -q -d "$DB" "$@" 2> >(grep -v NOTICE >&2); }
for r in anon authenticated; do psql -d postgres -qtAc "select 1 from pg_roles where rolname='$r'" | grep -q 1 || psql -d postgres -qc "create role $r nologin"; done
psql -d postgres -qtAc "select 1 from pg_roles where rolname='service_role'" | grep -q 1 || psql -d postgres -qc "create role service_role nologin bypassrls"
grep -v '^create role' tests/sql/role-security-fixture.sql | P >/dev/null
for m in 016_uid_role_authorization 018_canli_uyum 020_cari_devir_gizlilik 024_kisi_bazli_yetki; do P -f supabase/migrations/$m.sql >/dev/null; done
P -c "grant select, insert, update, delete on public.docs to authenticated, service_role" >/dev/null
P <<'SQL' >/dev/null
insert into public.docs(col,id,data) values
 ('stok','s1','{"ad":"Balata","miktar":{"D":5}}'),('maliyet','s1','{"alis":10}'),
 ('musteriler','m1','{"ad":"Ali"}'),('isemirleri','ie1','{"durum":"İşlemde","kalemler":[]}')
on conflict do nothing;
SQL
P -f supabase/migrations/028_kayit_surumu.sql >/dev/null
YON=11111111-1111-4111-8111-111111111111; KAS=33333333-3333-4333-8333-333333333333
oturum() { echo "set role authenticated; select set_config('request.jwt.claim.sub','$1',false); select set_config('request.jwt.claims','{\"sub\":\"$1\",\"role\":\"authenticated\"}',false);"; }
# 028 öncesi bir "eski" iz bırak (başlangıç aktarımı denenir)
P -Atc "$(oturum 33333333-3333-4333-8333-333333333333) insert into public.docs(col,id,data) values ('musteriler','once','{\"ad\":\"Önce\"}');" >/dev/null
P -f supabase/migrations/031_istemci_izleme.sql >/dev/null
P -f supabase/migrations/031_istemci_izleme.sql >/dev/null
YON=11111111-1111-4111-8111-111111111111; KAS=33333333-3333-4333-8333-333333333333
oturum() { echo "set role authenticated; select set_config('request.jwt.claim.sub','$1',false); select set_config('request.jwt.claims','{\"sub\":\"$1\",\"role\":\"authenticated\"}',false);"; }
yaz() {
  local veri; veri=$(P -Atc "select coalesce((select data from public.docs where col='$2' and id='$3'),'{}'::jsonb) || '$4'::jsonb || case when '${5:-}'='' then '{}'::jsonb else jsonb_build_object('_istemci','${5:-0}'::int) end;")
  P -Atc "$(oturum "$1") insert into public.docs(col,id,data) values ('$2','$3','$veri'::jsonb) on conflict (col,id) do update set data=excluded.data;" 2>&1 | grep -o 'AKCAN_[A-Z_]*' | head -1 || true
}
iz() { P -Atc "select coalesce((select sayi::text from private.akcan_istemci_iz where kim='$1' and surum='$2'),'0')"; }
hata=0; ok() { if [ "$2" = "$3" ]; then echo "OK   $1"; else echo "HATA $1 :: beklenen [$3] gelen [$2]"; hata=1; fi; }

ok "başlangıç: docs.yazan'daki eski iz sayaca aktarıldı" "$(iz $KAS eski)" "1"
ok "kasiyer eski programla yazdı (kayıt engellenmedi)" "$(yaz $KAS musteriler m1 '{"tel":"1"}')" ""
ok "  eski sayacı 2" "$(iz $KAS eski)" "2"
ok "kasiyer yeni programla yazdı" "$(yaz $KAS musteriler m1 '{"tel":"2"}' 2)" ""
ok "  yeni sayacı 1, eski değişmedi" "$(iz $KAS yeni),$(iz $KAS eski)" "1,2"
ok "yönetici yeni programla stok yazdı (iç maliyet yazımı sayılmaz)" "$(yaz $YON stok s1 '{"alis":12}' 2)" ""
ok "  yönetici yeni 1; toplam satır sayısı 3" "$(iz $YON yeni),$(P -Atc "select count(*) from private.akcan_istemci_iz")" "1,3"
P -Atc "set role service_role; select set_config('request.jwt.claims','{\"role\":\"service_role\"}',false); update public.docs set data=data||'{\"x\":1}' where col='musteriler' and id='m1';" >/dev/null
ok "sunucu yazımı sayılmadı" "$(P -Atc "select sum(sayi) from private.akcan_istemci_iz")" "4"
# İzleme hatası kaydı engellemez: sayaç tablosu yokmuş gibi (yetki alınır) davran
P -c "alter table private.akcan_istemci_iz rename to akcan_istemci_iz_x" >/dev/null
ok "izleme tablosu yokken de kayıt yapılıyor" "$(yaz $KAS musteriler m1 '{"tel":"3"}' 2)" ""
ok "  kayıt yazıldı" "$(P -Atc "select data->>'tel' from public.docs where col='musteriler' and id='m1'")" "3"
P -c "alter table private.akcan_istemci_iz_x rename to akcan_istemci_iz" >/dev/null
# Özet: yalnız yönetici
ok "kasiyer özeti göremez" "$(P -Atc "$(oturum $KAS) select public.akcan_istemci_durum();" 2>&1 | grep -o 'AKCAN_YETKI' | head -1)" "AKCAN_YETKI"
ok "anon özeti çağıramaz" "$(P -Atc "set role anon; select public.akcan_istemci_durum();" 2>&1 | grep -o 'permission denied' | head -1)" "permission denied"
ok "yönetici özeti: min tanımsız, 3 satır, kasiyer e-postası" "$(P -Atc "$(oturum $YON) select (r->'min') is null or r->>'min' is null, jsonb_array_length(r->'kullanicilar'), (select count(*) from jsonb_array_elements(r->'kullanicilar') e where e->>'eposta'='cashier@example.test') from (select public.akcan_istemci_durum() r) x;" | tail -1)" "t|3|2"
ok "authenticated sayaç tablosunu doğrudan okuyamaz" "$(P -Atc "$(oturum $YON) select count(*) from private.akcan_istemci_iz;" 2>&1 | grep -o 'permission denied' | head -1)" "permission denied"
# En düşük sürüm 2 (yönetici yeni programla ayarlar)
ok "yönetici ayarlar/istemci min=2 yazdı" "$(yaz $YON ayarlar istemci '{"min":2}' 2)" ""
ok "  eski program artık kayıt yapamıyor" "$(yaz $KAS musteriler m1 '{"tel":"4"}')" "AKCAN_ESKI_SURUM"
ok "  yeni program kayıt yapıyor" "$(yaz $KAS musteriler m1 '{"tel":"5"}' 2)" ""
ok "  sunucu yazımı etkilenmiyor" "$(P -Atc "set role service_role; select set_config('request.jwt.claims','{\"role\":\"service_role\"}',false); update public.docs set data=data||'{\"y\":1}' where col='musteriler' and id='m1' returning 'tamam';" | tail -1)" "tamam"
ok "  özet min=2 gösteriyor" "$(P -Atc "$(oturum $YON) select public.akcan_istemci_durum()->>'min';" | tail -1)" "2"
ok "yönetici min=1 ile geri aldı; eski program yeniden yazabiliyor" "$(yaz $YON ayarlar istemci '{"min":1}' 2)$(yaz $KAS musteriler m1 '{"tel":"6"}')" ""
# Geri dönüş ve yeniden ileri
P -f supabase/geri_donus/031_geri.sql >/dev/null
ok "geri dönüş: tetikleyici ve tablo kaldırıldı" "$(P -Atc "select count(*) from pg_trigger where tgname='akcan_z_istemci_izle'")$(P -Atc "select to_regclass('private.akcan_istemci_iz') is null")" "0t"
ok "  geri dönüşten sonra kayıt yapılıyor" "$(yaz $KAS musteriler m1 '{"tel":"7"}' 2)" ""
P -f supabase/migrations/031_istemci_izleme.sql >/dev/null
ok "yeniden ileri: tetikleyici var" "$(P -Atc "select count(*) from pg_trigger where tgname='akcan_z_istemci_izle'")" "1"
exit $hata
