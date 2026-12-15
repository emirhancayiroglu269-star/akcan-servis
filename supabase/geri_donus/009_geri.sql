-- 009 GERİ DÖNÜŞ: akcan_rol() 01.12.2026 öncesi canlıdaki tanımına döner.
-- Kullanıcı listesi (ayarlar/kullanicilar) SİLİNMEZ: silinirse eski kural yeniden herkesi yönetici sayar.
-- Liste dururken eski ve yeni kural aynı sonucu verir; fark yalnızca liste boşalınca ortaya çıkar.
-- Tekrar çalıştırılabilir.
CREATE OR REPLACE FUNCTION public.akcan_rol()
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case
    when not exists (select 1 from docs where col='ayarlar' and id='kullanicilar' and jsonb_array_length(coalesce(data->'liste','[]'::jsonb))>0) then 'yonetici'
    else coalesce((select k->>'rol' from docs d, jsonb_array_elements(d.data->'liste') k
                   where d.col='ayarlar' and d.id='kullanicilar' and lower(k->>'eposta')=lower(auth.jwt()->>'email') limit 1), 'yok')
  end
$function$;
-- yetkiler canlıdaki proacl ile birebir (authenticated + service_role)
revoke all on function public.akcan_rol() from public, anon, authenticated, service_role;
grant execute on function public.akcan_rol() to authenticated, service_role;
