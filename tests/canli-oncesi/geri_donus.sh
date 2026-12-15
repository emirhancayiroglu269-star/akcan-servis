#!/usr/bin/env bash
# TAM GERİ DÖNÜŞ PROVASI (canlıya bağlanmaz; sentetik veri)
# baseline (= canlı) -> 009…020 -> geri: 020, 019, 018, 016, 015 … 009 -> şema parmak izi baseline ile AYNI olmalı.
# Ardından veri korunumu ve eski site davranışı kontrol edilir; sonra zincir yeniden ileri uygulanır.
# Kullanım: PGHOST=... PGPORT=... PGUSER=postgres bash tests/canli-oncesi/geri_donus.sh
set -euo pipefail
KOK="$(cd "$(dirname "$0")/../.." && pwd)"
DB="geri_$(date +%s)"
PSQL=(psql -X -q -v ON_ERROR_STOP=1)
"${PSQL[@]}" -d postgres -c "create database $DB" >/dev/null
trap '"${PSQL[@]}" -d postgres -c "drop database if exists $DB" >/dev/null 2>&1 || true' EXIT
q() { "${PSQL[@]}" -d "$DB" "$@"; }
iz() { q -At <<'SQL'
with f as (select 'fn|'||n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||')|'||md5(pg_get_functiondef(p.oid))||'|secdef='||p.prosecdef||'|acl='||coalesce(array_to_string(p.proacl,','),'') x from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private') and p.prokind='f'),
t as (select 'tg|'||c.relname||'.'||tg.tgname||'|'||md5(pg_get_triggerdef(tg.oid)) x from pg_trigger tg join pg_class c on c.oid=tg.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and not tg.tgisinternal),
po as (select 'pol|'||tablename||'.'||policyname||'|'||md5(coalesce(qual,'')||'#'||coalesce(with_check,'')||'#'||cmd||'#'||array_to_string(roles,',')) x from pg_policies where schemaname='public'),
co as (select 'col|'||table_name||'.'||column_name||'|'||data_type||'|'||is_nullable||'|'||coalesce(column_default,'') x from information_schema.columns where table_schema='public'),
g as (select 'grant|'||table_name||'|'||grantee||'|'||string_agg(privilege_type,',' order by privilege_type) x from information_schema.role_table_grants where table_schema='public' and grantee in ('anon','authenticated','service_role') group by table_name,grantee)
select md5(string_agg(x, E'\n' order by x collate "C")) from (select x from f union all select x from t union all select x from po union all select x from co union all select x from g) a;
SQL
}
q -f "$KOK/scripts/yedek/supabase_taklit.sql" >/dev/null
q -f "$KOK/supabase/baseline/2026-12-15_canli_sema.sql" >/dev/null
q <<'SQL'
set session_replication_role = replica;
insert into auth.users(id,email,email_confirmed_at) values ('aaaaaaaa-0000-4000-8000-000000000001','yonetici@ornek.test',now()),('bbbbbbbb-0000-4000-8000-000000000002','kasiyer@ornek.test',now());
insert into docs(col,id,data) values ('ayarlar','kullanicilar','{"id":"kullanicilar","liste":[{"eposta":"yonetici@ornek.test","rol":"yonetici"},{"eposta":"kasiyer@ornek.test","rol":"kasiyer"}]}') on conflict (col,id) do update set data=excluded.data;
insert into docs(col,id,data) select 'stok','S'||g, jsonb_build_object('id','S'||g,'satis',g)||case when g<=176 then jsonb_build_object('alis',g*1.5) else '{}' end from generate_series(1,300) g;
insert into docs(col,id,data) select 'maliyet','S'||g, jsonb_build_object('id','S'||g,'alis',case when g<=154 then g*1.5 else 0 end) from generate_series(1,160) g;
insert into docs(col,id,data) select 'musteriler','M'||g, jsonb_build_object('id','M'||g,'devir',case when g<=34 then g*10.5 else 0 end) from generate_series(1,202) g;
SQL
F0="$(iz)"; echo "baseline parmak izi: $F0"
q -At -c "select string_agg(id||'='||coalesce(data->>'devir','YOK'),'|' order by id) from docs where col='musteriler'" > /tmp/gd_devir0
q -At -c "with s as (select id, data->'alis' a from docs where col='stok' and data ? 'alis') select string_agg(id||'='||a::text,'|' order by id) from s" > /tmp/gd_alis0

for f in $(ls "$KOK"/supabase/migrations/0{09,1[0-9],20}_*.sql | sort); do q -f "$f" >/dev/null 2>&1 || { echo "HATA ileri: $f"; exit 1; }; done
echo "ileri 009→020: tamam ($(iz))"

for n in 020 019 018 016 015 014 013 012 011 010 009; do
  q -f "$KOK/supabase/geri_donus/${n}_geri.sql" >/dev/null 2>/tmp/gd_err || { echo "HATA geri: $n"; cat /tmp/gd_err; exit 1; }
done
F1="$(iz)"
if [ "$F0" = "$F1" ]; then echo "OK geri dönüş 020→009: şema parmak izi baseline (= canlı) ile birebir ($F1)"; else echo "HATA: geri dönüş sonrası iz $F1, baseline $F0"; exit 1; fi

# veri korunumu
q -At -c "select string_agg(id||'='||coalesce(data->>'devir','YOK'),'|' order by id) from docs where col='musteriler'" > /tmp/gd_devir1
diff -q /tmp/gd_devir0 /tmp/gd_devir1 >/dev/null && echo "OK devir değerleri müşteri kayıtlarına birebir döndü" || { echo "HATA devir"; exit 1; }
q -At -c "select string_agg(s.id||'='||(m.data->>'alis'),'|' order by s.id) from (select id from docs where col='stok' and id in (select 'S'||g from generate_series(1,176) g)) s join docs m on m.col='maliyet' and m.id=s.id" > /tmp/gd_alis1
diff -q <(tr '|' '\n' < /tmp/gd_alis0 | sed 's/=\(.*\)/=\1/' | awk -F= '{printf "%s=%s\n",$1,$2+0}') <(tr '|' '\n' < /tmp/gd_alis1 | awk -F= '{printf "%s=%s\n",$1,$2+0}') >/dev/null \
  && echo "OK 176 kartın alış fiyatı maliyet kayıtlarında korunuyor (eski site/bh-pull buradan birleştirir)" || { echo "HATA alış"; exit 1; }
q -At -c "select 'private.akcan_user_roles korunan rol kaydı: '||count(*) from private.akcan_user_roles"

# eski davranış
q <<'SQL'
set role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","email":"yonetici@ornek.test"}',false) \g /dev/null
do $$ begin if public.akcan_rol() <> 'yonetici' then raise exception 'HATA: geri dönüş sonrası yönetici rolü'; end if; raise notice 'OK geri dönüş sonrası yönetici rolü çalışıyor (eski e-posta kuralı)'; end $$;
reset role;
SQL

# yeniden ileri uygulama
for f in $(ls "$KOK"/supabase/migrations/0{09,1[0-9],20}_*.sql | sort); do q -f "$f" >/dev/null 2>&1 || { echo "HATA yeniden ileri: $f"; exit 1; }; done
echo "OK geri dönüşten sonra 009→020 yeniden uygulanabildi"
echo "GERİ DÖNÜŞ PROVASI BAŞARILI"
