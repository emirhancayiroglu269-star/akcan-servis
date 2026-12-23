-- 030: BizimHesap görünümlerinde fazla yetkilerin kaldırılması.
-- bh_belge, bh_kalem, bh_hesap, bh_hesap_hareket TABLO DEĞİL, bh_veri üzerinde security_invoker görünümdür;
-- görünümlerin kendi RLS'i olmaz, okuyan kullanıcı adına bh_veri'nin RLS'i (yalnız yönetici) uygulanır.
-- Ancak Supabase'in varsayılan yetkileri authenticated rolüne bu görünümlerde INSERT/UPDATE/DELETE/TRUNCATE/
-- TRIGGER/REFERENCES vermişti (026 yalnız anon/public'ten geri almıştı). bh_hesap_hareket basit görünüm olduğundan
-- otomatik güncellenebilir: yazma yetkisi bh_veri'ye görünüm üzerinden yazma yolu açık bırakıyordu.
-- Bu göç görünümlerde yalnızca SELECT bırakır (uygulama ekranları akcan_bh_* raporları üzerinden okur).
-- bh_veri tablosu, RLS'i, Akcan Aktaran'ın yazma yolu ve sunucu (service_role) tarafındaki entegrasyon değişmez.
begin;

revoke all on public.bh_belge, public.bh_kalem, public.bh_hesap, public.bh_hesap_hareket from authenticated, anon, public;
grant select on public.bh_belge, public.bh_kalem, public.bh_hesap, public.bh_hesap_hareket to authenticated;

-- Doğrulama: görünümlerde authenticated için yalnız SELECT, anon için hiçbir yetki; görünümler security_invoker;
-- bh_veri RLS açık ve yalnız yönetici politikaları duruyor. Biri tutmazsa göç geri alınır.
do $$
declare v text;
begin
  foreach v in array array['bh_belge','bh_kalem','bh_hesap','bh_hesap_hareket'] loop
    if has_table_privilege('authenticated', 'public.' || v, 'INSERT') or has_table_privilege('authenticated', 'public.' || v, 'UPDATE')
       or has_table_privilege('authenticated', 'public.' || v, 'DELETE') or has_table_privilege('authenticated', 'public.' || v, 'TRUNCATE')
       or has_table_privilege('authenticated', 'public.' || v, 'TRIGGER') or has_table_privilege('authenticated', 'public.' || v, 'REFERENCES')
       or not has_table_privilege('authenticated', 'public.' || v, 'SELECT')
       or has_table_privilege('anon', 'public.' || v, 'SELECT') then
      raise exception '030: % yetkileri beklenen gibi değil', v;
    end if;
    if not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                   where n.nspname = 'public' and c.relname = v and c.relkind = 'v' and coalesce(c.reloptions::text, '') like '%security_invoker=true%') then
      raise exception '030: % security_invoker görünüm değil', v;
    end if;
  end loop;
  if not (select relrowsecurity from pg_class where oid = 'public.bh_veri'::regclass) then raise exception '030: bh_veri RLS kapalı'; end if;
  if has_table_privilege('authenticated', 'public.bh_veri', 'DELETE') or has_table_privilege('anon', 'public.bh_veri', 'SELECT') then
    raise exception '030: bh_veri yetkileri beklenen gibi değil';
  end if;
end $$;

commit;
