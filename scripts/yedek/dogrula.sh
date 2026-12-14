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

[ -f "$DOSYA.sha256" ] && (cd "$(dirname "$DOSYA")" && sha256sum -c "$(basename "$DOSYA").sha256")
gpg --batch --yes --pinentry-mode loopback --passphrase-fd 3 -d -o "$IS/yedek.tar.gz" "$DOSYA" 3<<<"$YEDEK_SIFRE"
tar -C "$IS" -xzf "$IS/yedek.tar.gz"
D="$(ls -d "$IS"/akcan-yedek-*)"
cat "$D/bilgi.txt"
[ "$(sha256sum "$D/veritabani.dump" | cut -d' ' -f1)" = "$(grep '^dump_sha256=' "$D/bilgi.txt" | cut -d= -f2)" ] \
  || { echo "HATA: dump dosyasının özeti bilgi.txt ile uyuşmuyor"; exit 1; }

"${PSQL[@]}" -d postgres -c "create database $DB"
"${PSQL[@]}" -d "$DB" -f "$KOK/scripts/yedek/supabase_taklit.sql"
"${PSQL[@]}" -d "$DB" -c "\copy auth.users(id,email,email_confirmed_at,deleted_at,is_sso_user) from '$D/auth_kullanicilar.csv' with (format csv, header true)"
# Boş veritabanında zaten bulunan "public" şemasını oluşturma adımı listeden çıkarılır;
# geri kalan her adım hatasız tamamlanmalı (--exit-on-error).
pg_restore -l "$D/veritabani.dump" | grep -v ' SCHEMA - public ' > "$IS/liste.txt"
pg_restore --no-owner --exit-on-error -L "$IS/liste.txt" -d "$DB" "$D/veritabani.dump"

"${PSQL[@]}" -d "$DB" -At -F $'\t' -f "$KOK/scripts/yedek/manifest.sql" > "$IS/manifest_geri.tsv"
if ! diff <(sort "$D/manifest.tsv") <(sort "$IS/manifest_geri.tsv"); then
  echo "HATA: geri yüklenen veri kaynakla birebir aynı değil (yukarıdaki farklar)"; exit 1
fi
echo "GERİ YÜKLEME BAŞARILI: $(wc -l < "$D/manifest.tsv") manifest satırı birebir eşleşti"
cut -f1,2 "$D/manifest.tsv"
