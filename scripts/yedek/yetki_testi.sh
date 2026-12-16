#!/usr/bin/env bash
# YEDEK ROLÜ GERÇEK BAĞLANTI YETKİ TESTİ (veri değiştirmez)
# Gerçek yedek bağlantısıyla (KAYNAK_DB_URL) çalışır:
#   - okuması gereken tabloları okur (yalnız sayım);
#   - yasak erişim ve yazma girişimlerinin REDDEDİLDİĞİNİ dener.
# Yazma girişimleri "where false" / "limit 0" içerir ve her biri ROLLBACK ile biter:
# yetki olsa bile hiçbir satıra dokunulmaz. TRUNCATE yalnız yetki fonksiyonuyla denetlenir (denenmez).
# Beklenen hata kodları: 25006 = salt okunur işlem, 42501 = yetki yok.
# Bağlantı adresi hiçbir yere yazılmaz.
set -uo pipefail
: "${KAYNAK_DB_URL:?KAYNAK_DB_URL tanımlı değil}"
HATA=0

dene() { # dene <açıklama> <beklenen_kod> <sql>
  local ad="$1" kod="$2" sql="$3" cikti
  cikti="$(psql "$KAYNAK_DB_URL" -X -q -At -v VERBOSITY=sqlstate -v ON_ERROR_STOP=1 -c "$sql" 2>&1)"
  if [ $? -eq 0 ]; then echo "HATA: $ad → İZİN VERİLDİ (reddedilmeliydi)"; HATA=1; return; fi
  if grep -q "$kod" <<<"$cikti"; then echo "red_ok: $ad ($kod)"; else echo "HATA: $ad → beklenmeyen sonuç: $(head -1 <<<"$cikti" | cut -c1-80)"; HATA=1; fi
}
oku() { # oku <açıklama> <sql>
  local ad="$1" sql="$2" cikti
  cikti="$(psql "$KAYNAK_DB_URL" -X -q -At -v VERBOSITY=sqlstate -v ON_ERROR_STOP=1 -c "$sql" 2>&1)"
  if [ $? -eq 0 ]; then echo "okuma_ok: $ad = $cikti"; else echo "HATA: $ad okunamadı: $(head -1 <<<"$cikti" | cut -c1-80)"; HATA=1; fi
}

echo "kullanici=$(psql "$KAYNAK_DB_URL" -X -At -c 'select current_user')"
echo "oturum_salt_okunur=$(psql "$KAYNAK_DB_URL" -X -At -c "show default_transaction_read_only")"

# İzin verilmesi gerekenler
oku "public.docs kayıt" "select count(*) from public.docs"
oku "private.akcan_user_roles kayıt" "select count(*) from private.akcan_user_roles"
oku "supabase_migrations kayıt" "select count(*) from supabase_migrations.schema_migrations"
oku "auth_kullanicilar() kayıt" "select count(*) from akcan_yedek.auth_kullanicilar()"
oku "cron_isler() kayıt" "select count(*) from akcan_yedek.cron_isler()"

# Varsayılan oturum salt okunur: yetki denetiminden önce bile yazma reddedilir
dene "varsayılan oturumda docs güncelleme" 25006 "update public.docs set data = data where false"

# Oturum yazmaya açılsa bile yetki yok
dene "docs ekleme"            42501 "begin read write; insert into public.docs(col,id,data) select col,id,data from public.docs where false; rollback"
dene "docs güncelleme"        42501 "begin read write; update public.docs set data = data where false; rollback"
dene "docs silme"             42501 "begin read write; delete from public.docs where false; rollback"
dene "rol tablosuna ekleme"   42501 "begin read write; insert into private.akcan_user_roles(user_id,role) select user_id,role from private.akcan_user_roles where false; rollback"
dene "rol tablosu güncelleme" 42501 "begin read write; update private.akcan_user_roles set role = role where false; rollback"
dene "rol tablosu silme"      42501 "begin read write; delete from private.akcan_user_roles where false; rollback"
dene "public'te tablo oluşturma"  42501 "begin read write; create table public.__yetki_testi(x int); rollback"
dene "private'ta tablo oluşturma" 42501 "begin read write; create table private.__yetki_testi(x int); rollback"

# Yasak okuma
dene "akcan_gizli okuma"      42501 "select 1 from public.akcan_gizli limit 0"
dene "auth.users doğrudan"    42501 "select 1 from auth.users limit 0"
dene "vault.secrets okuma"    42501 "select 1 from vault.secrets limit 0"

# Cron: şema erişimi yok (022). İş oluşturma denemesi yetki olsa bile ROLLBACK ile biter.
dene "cron.job doğrudan okuma" 42501 "select 1 from cron.job limit 0"
dene "cron iş oluşturma"       42501 "begin read write; select cron.schedule('__yetki_testi', '0 0 1 1 *', 'select 1'); rollback"

# TRUNCATE ve diğerleri: yalnız yetki fonksiyonuyla (denenmez)
oku "TRUNCATE/REFERENCES/TRIGGER yetkisi (hepsi f olmalı)" "select string_agg(t||':'||has_table_privilege(t, p)::text, ' ' order by t, p) from unnest(array['public.docs','private.akcan_user_roles','public.akcan_gizli']) t, unnest(array['TRUNCATE','REFERENCES','TRIGGER']) p"
YT="$(psql "$KAYNAK_DB_URL" -X -At -c "select bool_or(has_table_privilege(t, p)) from unnest(array['public.docs','private.akcan_user_roles','public.akcan_gizli']) t, unnest(array['TRUNCATE','REFERENCES','TRIGGER']) p")"
[ "$YT" = "f" ] || { echo "HATA: TRUNCATE/REFERENCES/TRIGGER yetkisi var"; HATA=1; }

if [ "$HATA" = 0 ]; then echo "YETKI TESTI TAMAM"; else echo "YETKI TESTI BASARISIZ"; exit 1; fi
