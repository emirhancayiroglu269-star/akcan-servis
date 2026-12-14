#!/usr/bin/env bash
# TAM UYGULAMA YEDEĞİ (yalnızca okur)
#   - public, private, supabase_migrations şemaları: şema + veri (pg_dump custom format)
#   - public.akcan_gizli: yalnız YAPI; içerik (fn_url, fn_secret) yedeğe ALINMAZ
#   - auth.users: yalnız id, e-posta, doğrulama/silinme zamanı (şifre özeti, oturum, token YOK)
#     -> UID tabanlı rol tablosunun geri yüklenebilmesi için gerekir
#   - cron.job: zamanlanmış iş tanımları
#   - manifest.tsv: tablo/koleksiyon bazında kayıt sayısı + içerik parmak izi
# Sonuç tek dosyada AES-256 ile şifrelenir: <cikti>/akcan-yedek-<zaman>.tar.gz.gpg
#
# Gerekli ortam değişkenleri:
#   KAYNAK_DB_URL  Bağlantı adresi (GitHub'da secret; koda/loga yazılmaz)
#   YEDEK_SIFRE    Şifreleme parolası (secret)
# Kullanım: bash scripts/yedek/al.sh <cikti-klasoru>
set -euo pipefail
: "${KAYNAK_DB_URL:?KAYNAK_DB_URL tanımlı değil}"
: "${YEDEK_SIFRE:?YEDEK_SIFRE tanımlı değil}"
KOK="$(cd "$(dirname "$0")/../.." && pwd)"
CIKTI="${1:?çıktı klasörü verin}"
ZAMAN="$(TZ=Europe/Istanbul date +%Y-%m-%d_%H-%M)"
IS="$(mktemp -d)"; trap 'rm -rf "$IS"' EXIT
D="$IS/akcan-yedek-$ZAMAN"; mkdir -p "$D" "$CIKTI"

echo "pg_dump: $(pg_dump --version)"
pg_dump "$KAYNAK_DB_URL" -Fc --no-owner \
  -n public -n private -n supabase_migrations \
  --exclude-table-data=public.akcan_gizli \
  -f "$D/veritabani.dump"

psql "$KAYNAK_DB_URL" -X -q -v ON_ERROR_STOP=1 <<SQL
\copy (select id, email, email_confirmed_at, deleted_at, coalesce(is_sso_user,false) from auth.users order by id) to '$D/auth_kullanicilar.csv' with (format csv, header true)
\copy (select jobname, schedule, command, active from cron.job order by jobname) to '$D/cron_isler.csv' with (format csv, header true)
SQL
psql "$KAYNAK_DB_URL" -X -q -At -F $'\t' -v ON_ERROR_STOP=1 -f "$KOK/scripts/yedek/manifest.sql" > "$D/manifest.tsv"

{
  echo "zaman=$ZAMAN"
  echo "pg_dump=$(pg_dump --version)"
  echo "kaynak_surum=$(psql "$KAYNAK_DB_URL" -X -At -c 'show server_version')"
  echo "dump_boyut=$(stat -c %s "$D/veritabani.dump")"
  echo "akcan_gizli_satir=$(psql "$KAYNAK_DB_URL" -X -At -c 'select count(*) from public.akcan_gizli') (içerik yedeğe alınmadı)"
  echo "dump_sha256=$(sha256sum "$D/veritabani.dump" | cut -d' ' -f1)"
} > "$D/bilgi.txt"

grep -q '^docs:stok' "$D/manifest.tsv" || { echo "HATA: manifestte stok yok"; exit 1; }
tar -C "$IS" -czf "$IS/yedek.tar.gz" "akcan-yedek-$ZAMAN"
gpg --batch --yes --pinentry-mode loopback --symmetric --cipher-algo AES256 \
    --passphrase-fd 3 -o "$CIKTI/akcan-yedek-$ZAMAN.tar.gz.gpg" "$IS/yedek.tar.gz" 3<<<"$YEDEK_SIFRE"
sha256sum "$CIKTI/akcan-yedek-$ZAMAN.tar.gz.gpg" > "$CIKTI/akcan-yedek-$ZAMAN.tar.gz.gpg.sha256"
echo "Yedek hazır: $CIKTI/akcan-yedek-$ZAMAN.tar.gz.gpg"
cat "$D/manifest.tsv" | cut -f1,2
