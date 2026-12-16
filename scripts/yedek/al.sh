#!/usr/bin/env bash
# TAM UYGULAMA YEDEĞİ (yalnızca okur)
#   - public, private, supabase_migrations şemaları: şema + veri (pg_dump custom format)
#   - public.akcan_gizli: yedeğe hiç ALINMAZ (yedek rolü okuyamaz; yapısı supabase/baseline içinde)
#   - auth.users: yalnız id, e-posta, doğrulama/silinme zamanı, SSO (akcan_yedek.auth_kullanicilar(); şifre özeti, oturum, token YOK)
#     -> UID tabanlı rol tablosunun geri yüklenebilmesi için gerekir
#   - cron.job: zamanlanmış iş tanımları (akcan_yedek.cron_isler() üzerinden; rolün cron şemasına erişimi yok)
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

# TEK TUTARLI ANLIK GÖRÜNTÜ: pg_dump, manifest ve auth/cron kopyaları aynı veriyi görür.
# Yedek sırasında cron (bh-pull vb.) yazsa bile manifest dump ile birebir tutarlı kalır.
# Bağlantı sayısı en fazla 2 (yedek rolünün sınırı): görüntüyü tutan oturum + o anki iş.
coproc GORUNTU { psql "$KAYNAK_DB_URL" -X -q -At -v ON_ERROR_STOP=1 2>&1; }
goruntu_kapat() { { echo "commit;"; echo "\\q"; } >&"${GORUNTU[1]}" 2>/dev/null || true; wait "$GORUNTU_PID" 2>/dev/null || true; }
trap 'goruntu_kapat; rm -rf "$IS"' EXIT
echo "begin isolation level repeatable read read only; select pg_export_snapshot();" >&"${GORUNTU[1]}"
read -r -t 120 SNAP <&"${GORUNTU[0]}" || { echo "HATA: anlık görüntü alınamadı"; exit 1; }
[[ "$SNAP" =~ ^[0-9A-F]+-[0-9A-F]+-[0-9]+$ ]] || { echo "HATA: anlık görüntü alınamadı: $SNAP"; exit 1; }
echo "anlik_goruntu=alindi"

pg_dump "$KAYNAK_DB_URL" -Fc --no-owner --snapshot="$SNAP" \
  -n public -n private -n supabase_migrations \
  --exclude-table=public.akcan_gizli \
  -f "$D/veritabani.dump"

psql "$KAYNAK_DB_URL" -X -q -At -F $'\t' -v ON_ERROR_STOP=1 > "$D/manifest.tsv" <<SQL
begin isolation level repeatable read read only;
set transaction snapshot '$SNAP';
\\copy (select * from akcan_yedek.auth_kullanicilar()) to '$D/auth_kullanicilar.csv' with (format csv, header true)
\\copy (select jobname, schedule, command, active from akcan_yedek.cron_isler()) to '$D/cron_isler.csv' with (format csv, header true)
\\i $KOK/scripts/yedek/manifest.sql
commit;
SQL
goruntu_kapat; trap 'rm -rf "$IS"' EXIT

{
  echo "zaman=$ZAMAN"
  echo "pg_dump=$(pg_dump --version)"
  echo "kaynak_surum=$(psql "$KAYNAK_DB_URL" -X -At -c 'show server_version')"
  echo "dump_boyut=$(stat -c %s "$D/veritabani.dump")"
  echo "akcan_gizli=yedeğe alınmadı (gizli; yapısı baseline'da)"
  echo "dump_sha256=$(sha256sum "$D/veritabani.dump" | cut -d' ' -f1)"
} > "$D/bilgi.txt"

grep -q '^docs:stok' "$D/manifest.tsv" || { echo "HATA: manifestte stok yok"; exit 1; }
tar -C "$IS" -czf "$IS/yedek.tar.gz" "akcan-yedek-$ZAMAN"
gpg --batch --yes --pinentry-mode loopback --symmetric --cipher-algo AES256 \
    --passphrase-fd 3 -o "$CIKTI/akcan-yedek-$ZAMAN.tar.gz.gpg" "$IS/yedek.tar.gz" 3<<<"$YEDEK_SIFRE"
# Özet dosyasına yalnız DOSYA ADI yazılır (klasör yolu değil): dosya nereye indirilirse indirilsin doğrulanabilir.
( cd "$CIKTI" && sha256sum "akcan-yedek-$ZAMAN.tar.gz.gpg" > "akcan-yedek-$ZAMAN.tar.gz.gpg.sha256" )
echo "Yedek hazır: $CIKTI/akcan-yedek-$ZAMAN.tar.gz.gpg"
cat "$D/manifest.tsv" | cut -f1,2
