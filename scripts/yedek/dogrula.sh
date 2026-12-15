#!/usr/bin/env bash
# GERİ YÜKLEME PROVASI: şifreli yedeği açar, BOŞ bir PostgreSQL veritabanına geri yükler
# ve kaynağın manifestosuyla birebir karşılaştırır. Canlıya bağlanmaz.
#
# Gerekli: YEDEK_SIFRE ; PGHOST/PGPORT/PGUSER(/PGPASSWORD) -> prova sunucusu (ör. CI'daki postgres:17)
# Kullanım: bash scripts/yedek/dogrula.sh <akcan-yedek-*.tar.gz.gpg>
set -euo pipefail
: "${YEDEK_SIFRE:?YEDEK_SIFRE tanımlı değil}"
KOK="$(cd "$(dirname "$0")/../.." && pwd)"
DOSYA="${1:?yedek dosyası verin}"
IS="$(mktemp -d)"; DB="geri_yukleme_$(date +%s)"
PSQL=(psql -X -q -v ON_ERROR_STOP=1)
temizle() { rm -rf "$IS"; "${PSQL[@]}" -d postgres -c "drop database if exists $DB" >/dev/null 2>&1 || true; }
trap temizle EXIT

[ -f "$DOSYA" ] || { echo "HATA: yedek dosyası bulunamadı: $DOSYA"; ls -la "$(dirname "$DOSYA")" || true; exit 1; }

# 1) Şifreli dosyanın SHA-256 özeti (zorunlu). Özet dosyasındaki yol bilgisi kullanılmaz; yalnız özet karşılaştırılır.
[ -f "$DOSYA.sha256" ] || { echo "HATA: özet dosyası yok: $DOSYA.sha256"; exit 1; }
BEKLENEN_OZET="$(awk 'NR==1{print $1}' "$DOSYA.sha256")"
GERCEK_OZET="$(sha256sum "$DOSYA" | cut -d' ' -f1)"
[[ "$BEKLENEN_OZET" =~ ^[0-9a-f]{64}$ ]] || { echo "HATA: özet dosyası geçersiz"; exit 1; }
[ "$BEKLENEN_OZET" = "$GERCEK_OZET" ] || { echo "HATA: şifreli dosyanın SHA-256 özeti uyuşmuyor"; exit 1; }
echo "sifreli_dosya_sha256=OK ($GERCEK_OZET)"

# 2) Şifreleme türü AES-256 olmalı (OpenPGP simetrik anahtar paketi, algoritma 9)
gpg --batch --pinentry-mode loopback --passphrase-fd 3 --list-packets "$DOSYA" 3<<<"$YEDEK_SIFRE" 2>/dev/null > "$IS/paketler.txt" || true
grep -Eq 'symkey enc packet: version [0-9]+, cipher 9' "$IS/paketler.txt" \
  || { echo "HATA: yedek AES-256 ile şifrelenmemiş"; exit 1; }
echo "sifreleme=AES-256 OK"

# 3) Şifre çözme
gpg --batch --yes --pinentry-mode loopback --passphrase-fd 3 -d -o "$IS/yedek.tar.gz" "$DOSYA" 3<<<"$YEDEK_SIFRE"
echo "sifre_cozme=OK"
tar -C "$IS" -xzf "$IS/yedek.tar.gz"
D="$(ls -d "$IS"/akcan-yedek-*)"
cat "$D/bilgi.txt"
[ "$(sha256sum "$D/veritabani.dump" | cut -d' ' -f1)" = "$(grep '^dump_sha256=' "$D/bilgi.txt" | cut -d= -f2)" ] \
  || { echo "HATA: dump dosyasının özeti bilgi.txt ile uyuşmuyor"; exit 1; }
echo "dump_sha256=OK"

# 4) İçerik güvenliği: gizli tablo yok, auth eşlemesi yalnız 5 izinli alan
if pg_restore -l "$D/veritabani.dump" | grep -q 'akcan_gizli'; then echo "HATA: yedekte akcan_gizli var"; exit 1; fi
[ "$(head -1 "$D/auth_kullanicilar.csv" | tr -d '\r')" = "id,email,email_confirmed_at,deleted_at,is_sso_user" ] \
  || { echo "HATA: auth eşlemesinde izin verilmeyen alan var"; exit 1; }
echo "icerik_guvenligi=OK (akcan_gizli yok; auth: 5 alan)"
# 4b) UID rol tablosu (016) yedekte olmalı: tablo tanımı ve verisi
pg_restore -l "$D/veritabani.dump" | grep -Eq 'TABLE private akcan_user_roles' || { echo "HATA: yedekte private.akcan_user_roles tablosu yok"; exit 1; }
pg_restore -l "$D/veritabani.dump" | grep -Eq 'TABLE DATA private akcan_user_roles' || { echo "HATA: yedekte private.akcan_user_roles verisi yok"; exit 1; }
grep -q '^tablo:private.akcan_user_roles' "$D/manifest.tsv" || { echo "HATA: manifestte private.akcan_user_roles yok"; exit 1; }
echo "rol_tablosu=OK (private.akcan_user_roles tanım + veri yedekte; kaynak kayıt: $(grep '^tablo:private.akcan_user_roles' "$D/manifest.tsv" | cut -f2))"

# 5) Sürümler: yedek pg_dump 17 ile alınmış olmalı; hedef sunucu PostgreSQL 17 olmalı (CI'da zorunlu)
SUNUCU_SURUM="$("${PSQL[@]}" -d postgres -At -c 'show server_version_num')"
echo "hedef_sunucu=$("${PSQL[@]}" -d postgres -At -c 'show server_version')"
if [ "${SURUM_17_ZORUNLU:-0}" = "1" ]; then
  grep -Eq '^pg_dump=pg_dump \(PostgreSQL\) 17\.' "$D/bilgi.txt" || { echo "HATA: yedek pg_dump 17 ile alınmamış"; exit 1; }
  [ "${SUNUCU_SURUM:0:2}" = "17" ] || { echo "HATA: hedef sunucu PostgreSQL 17 değil"; exit 1; }
  echo "surum_kontrolu=OK (pg_dump 17 -> PostgreSQL 17)"
fi

"${PSQL[@]}" -d postgres -c "create database $DB"
"${PSQL[@]}" -d "$DB" -f "$KOK/scripts/yedek/supabase_taklit.sql"
"${PSQL[@]}" -d "$DB" -c "\copy auth.users(id,email,email_confirmed_at,deleted_at,is_sso_user) from '$D/auth_kullanicilar.csv' with (format csv, header true)"
# Boş veritabanında zaten bulunan "public" şemasını oluşturma adımı listeden çıkarılır;
# geri kalan her adım hatasız tamamlanmalı (--exit-on-error).
pg_restore -l "$D/veritabani.dump" | grep -v ' SCHEMA - public ' > "$IS/liste.txt"
# Yedekteki yetki satırlarında adı geçen ama boş sunucuda olmayan roller (Supabase'e özgü vb.) giriş yetkisiz oluşturulur.
# Yalnız prova veritabanının sunucusunda rol adı açılır; hiçbir role parola veya giriş yetkisi verilmez.
pg_restore -f - --no-owner -L "$IS/liste.txt" "$D/veritabani.dump" \
  | grep -E '^(GRANT|REVOKE|ALTER DEFAULT PRIVILEGES)' \
  | grep -oE '(FOR ROLE|TO|FROM) +"?[A-Za-z_][A-Za-z0-9_]*"?' | awk '{print $NF}' | tr -d '"' \
  | grep -vxE 'PUBLIC|public' | sort -u > "$IS/roller.txt" || true
while read -r rol; do
  [ -n "$rol" ] || continue
  "${PSQL[@]}" -d postgres -c "do \$\$ begin if not exists (select 1 from pg_roles where rolname = '$rol') then create role \"$rol\" nologin; end if; end \$\$;" >/dev/null
done < "$IS/roller.txt"
echo "yedekte_atif_yapilan_roller=$(paste -sd, "$IS/roller.txt")"
pg_restore --no-owner --exit-on-error -L "$IS/liste.txt" -d "$DB" "$D/veritabani.dump"

"${PSQL[@]}" -d "$DB" -At -F $'\t' -f "$KOK/scripts/yedek/manifest.sql" > "$IS/manifest_geri.tsv"
if ! diff <(sort "$D/manifest.tsv") <(sort "$IS/manifest_geri.tsv"); then
  echo "HATA: geri yüklenen veri kaynakla birebir aynı değil (yukarıdaki farklar)"; exit 1
fi
echo "GERİ YÜKLEME BAŞARILI: $(wc -l < "$D/manifest.tsv") manifest satırı birebir eşleşti"
cut -f1,2 "$D/manifest.tsv"
