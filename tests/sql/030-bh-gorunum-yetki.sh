#!/usr/bin/env bash
# 030 bh görünüm yetkileri (yalnız SELECT, yönetici okur, yazma yolu kapalı, geri dönüş)
# Canlıdaki fazla yetkiler canlandırılır, 030 uygulanır, roller (yönetici/kasiyer/usta/anon) ile okuma-yazma denenir.
set -euo pipefail
cd "$(dirname "$0")/../.."
DB=akcan030_$$
psql -v ON_ERROR_STOP=1 -d postgres -qc "drop database if exists $DB" -c "create database $DB"
trap 'psql -d postgres -qc "drop database if exists $DB" >/dev/null 2>&1 || true' EXIT
P() { psql -v ON_ERROR_STOP=1 -q -d "$DB" "$@"; }
for r in anon authenticated; do psql -d postgres -qtAc "select 1 from pg_roles where rolname='$r'" | grep -q 1 || psql -d postgres -qc "create role $r nologin"; done
psql -d postgres -qtAc "select 1 from pg_roles where rolname='service_role'" | grep -q 1 || psql -d postgres -qc "create role service_role nologin bypassrls"
grep -v '^create role' tests/sql/role-security-fixture.sql | P >/dev/null
P -f supabase/migrations/016_uid_role_authorization.sql >/dev/null
P -c "do \$\$ begin if not exists (select 1 from pg_publication where pubname='supabase_realtime') then create publication supabase_realtime; end if; end \$\$;" >/dev/null
P -f tests/sql/030-bh-gorunum-yetki.sql
