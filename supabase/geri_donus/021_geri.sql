-- 021 geri dönüş: eski bh_cagir (ham x-akcan-secret başlığı). YALNIZ fonksiyonlar da 021 öncesi sürüme
-- (bh-pull v9, bh-push v7, bh-hareket v6, bh-rapor v2, yedek v1) döndürüldüyse uygulanır.
create or replace function public.bh_cagir(fn text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare url text; sec text;
begin
  select deger into url from public.akcan_gizli where ad = 'fn_url';
  select deger into sec from public.akcan_gizli where ad = 'fn_secret';
  if url is null then return; end if;
  perform net.http_post(url := url || '/' || fn, body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type','application/json','x-akcan-secret', coalesce(sec,'')),
    timeout_milliseconds := 120000);
end $function$;

drop function if exists private.akcan_imza(text, text);
