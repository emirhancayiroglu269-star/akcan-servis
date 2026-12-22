#!/usr/bin/env bash
# 028 kayıt sürümü, canlıdaki zincirle (016 maliyet/cari ayırma ve maliyet fişi tetikleyicileri, 020, 024) birlikte:
# tetikleyici içinden yapılan yazımlar (maliyet, carigizli, fiş maliyeti) sürüm kontrolüne takılmaz; program yazımları takılır;
# en düşük sürüm zorlaması iç yazımları engellemez; geri dönüş ve yeniden ileri.
set -euo pipefail
cd "$(dirname "$0")/../.."
DB=akcan028_$$
psql -v ON_ERROR_STOP=1 -d postgres -qc "drop database if exists $DB" -c "create database $DB"
trap 'psql -d postgres -qc "drop database if exists $DB" >/dev/null 2>&1 || true' EXIT
P() { psql -v ON_ERROR_STOP=1 -q -d "$DB" "$@" 2> >(grep -v NOTICE >&2); }
for r in anon authenticated; do psql -d postgres -qtAc "select 1 from pg_roles where rolname='$r'" | grep -q 1 || psql -d postgres -qc "create role $r nologin"; done
psql -d postgres -qtAc "select 1 from pg_roles where rolname='service_role'" | grep -q 1 || psql -d postgres -qc "create role service_role nologin bypassrls"
grep -v '^create role' tests/sql/role-security-fixture.sql | P >/dev/null
for m in 016_uid_role_authorization 018_canli_uyum 020_cari_devir_gizlilik 024_kisi_bazli_yetki; do P -f supabase/migrations/$m.sql >/dev/null; done
P -c "grant select, insert, update, delete on public.docs to authenticated" >/dev/null
P <<'SQL' >/dev/null
insert into public.docs(col,id,data) values
 ('stok','s1','{"ad":"Balata","miktar":{"D":5}}'),('maliyet','s1','{"alis":10}'),
 ('musteriler','m1','{"ad":"Ali"}'),('isemirleri','ie1','{"durum":"İşlemde","kalemler":[]}')
on conflict do nothing;
SQL
P -f supabase/migrations/028_kayit_surumu.sql >/dev/null
YON=11111111-1111-4111-8111-111111111111; KAS=33333333-3333-4333-8333-333333333333
oturum() { echo "set role authenticated; select set_config('request.jwt.claim.sub','$1',false); select set_config('request.jwt.claims','{\"sub\":\"$1\",\"role\":\"authenticated\"}',false);"; }
# Program yazımı (upsert): $1 kullanıcı, $2 col, $3 id, $4 jq ile değişiklik (mevcut kopyaya), $5 istemci (2 ya da boş)
yaz() {
  local veri; veri=$(P -Atc "select coalesce((select data from public.docs where col='$2' and id='$3'),'{}'::jsonb) || '$4'::jsonb || case when '${5:-}'='' then '{}'::jsonb else jsonb_build_object('_istemci','${5:-0}'::int) end;")
  P -Atc "$(oturum "$1") insert into public.docs(col,id,data) values ('$2','$3','$veri'::jsonb) on conflict (col,id) do update set data=excluded.data;" 2>&1 | grep -o 'AKCAN_[A-Z_]*' | head -1 || true
}
d() { P -Atc "select $1 from public.docs where col='$2' and id='$3'"; }
hata=0; ok() { if [ "$2" = "$3" ]; then echo "OK   $1"; else echo "HATA $1 :: beklenen [$3] gelen [$2]"; hata=1; fi; }

ESKI_STOK=$(d data stok s1)
ok "yönetici (yeni program) stok kartını alış fiyatıyla kaydetti; fiyat maliyet kaydına ayrıldı (iç yazım takılmadı)" "$(yaz $YON stok s1 '{"alis":12,"kritik":2}' 2)" ""
ok "  stok kartında fiyat yok, sürüm 1" "$(d "(data ? 'alis')::text||','||surum" stok s1)" "false,1"
ok "  maliyet kaydı güncellendi" "$(d "data->>'alis'" maliyet s1)" "12"
ok "eski kopyayla (sürümsüz) ikinci yazım reddedildi" "$(P -Atc "$(oturum $KAS) insert into public.docs(col,id,data) values ('stok','s1','$ESKI_STOK'::jsonb || '{\"kritik\":9}') on conflict (col,id) do update set data=excluded.data;" 2>&1 | grep -o 'AKCAN_[A-Z_]*' | head -1)" "AKCAN_CAKISMA"
ok "  kritik seviye ezilmedi" "$(d "data->>'kritik'" stok s1)" "2"
ok "yönetici müşteri açılış bakiyesini yazdı; carigizli'ye ayrıldı (iç yazım)" "$(yaz $YON musteriler m1 '{"devir":150}' 2)" ""
ok "  carigizli kaydı" "$(d "data->>'devir'" carigizli m1)" "150"
ok "iş emri kalemi stoklu: maliyet fişi (iç yazım, AFTER) oluştu" "$(yaz $YON isemirleri ie1 '{"kalemler":[{"tip":"parca","stokId":"s1","adet":1,"fiyat":20}]}' 2)" ""
ok "  fiş maliyeti" "$(d "data->'alis'->>'s1'" maliyet fis:isemirleri:ie1)" "12"
# En düşük sürüm 2: eski program yazamaz; yeni programın iç yazımları etkilenmez
P -c "insert into public.docs(col,id,data) values ('ayarlar','istemci','{\"min\":2}')" >/dev/null
ok "en düşük sürüm 2: eski program stok yazamıyor" "$(yaz $KAS stok s1 '{"kritik":7}' '')" "AKCAN_ESKI_SURUM"
ok "en düşük sürüm 2: yeni program fiyatla yazıyor (iç maliyet yazımı engellenmiyor)" "$(yaz $YON stok s1 '{"alis":13}' 2)" ""
ok "  maliyet 13" "$(d "data->>'alis'" maliyet s1)" "13"
P -c "delete from public.docs where col='ayarlar' and id='istemci'" >/dev/null
# Geri dönüş + yeniden ileri
P -f supabase/geri_donus/028_geri.sql >/dev/null; P -f supabase/geri_donus/028_geri.sql >/dev/null
ok "geri dönüş: sürümsüz eski kopya yine yazabiliyor (028 öncesi davranış)" "$(P -Atc "$(oturum $KAS) insert into public.docs(col,id,data) values ('stok','s1','$ESKI_STOK'::jsonb || '{\"kritik\":3}') on conflict (col,id) do update set data=excluded.data;" 2>&1 | grep -o 'AKCAN_[A-Z_]*' | head -1)" ""
P -f supabase/migrations/028_kayit_surumu.sql >/dev/null; P -f supabase/migrations/028_kayit_surumu.sql >/dev/null
ok "yeniden ileri (iki kez): koruma geri geldi" "$(P -Atc "$(oturum $KAS) insert into public.docs(col,id,data) values ('stok','s1','$ESKI_STOK'::jsonb || '{\"kritik\":4}') on conflict (col,id) do update set data=excluded.data;" 2>&1 | grep -o 'AKCAN_[A-Z_]*' | head -1)" "AKCAN_CAKISMA"
[ $hata = 0 ] && echo "028 kayıt sürümü testleri TAMAM" || { echo "028 testleri BAŞARISIZ"; exit 1; }
