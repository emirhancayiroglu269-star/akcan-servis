-- 023 geri dönüş: eski anlık gönderim tetikleyicisini birebir geri kurar.
-- UYARI: Bu fonksiyon Vault'ta akcan_fn_secret varsa ham anahtarı x-akcan-secret başlığıyla pg_net kuyruğuna
-- yazar ve bh-push (021 sonrası) bu çağrıyı reddeder. Yalnız 023'ün kendisi soruna yol açarsa kullanın.
CREATE OR REPLACE FUNCTION public.bh_push_tetikle()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare d jsonb := new.data; gerek boolean := false; url text; sec text;
begin
  if tg_op = 'UPDATE' and (new.data->>'bhSon') is distinct from (old.data->>'bhSon') then return new; end if;
  if new.col in ('isemirleri','satislar','alislar') and coalesce(d->>'bhAktarildi','') = 'false' then gerek := true; end if;
  if new.col = 'musteriler' and (coalesce(d->>'bhAktarildi','') = 'false' or coalesce(d->>'bhBekleyen','') = 'true') then gerek := true; end if;
  if new.col = 'tedarikciler' and coalesce(d->>'bhBekleyen','') = 'true' then gerek := true; end if;
  if new.col = 'stok' and coalesce(d->>'kaynak','') <> 'BizimHesap' then gerek := true; end if;
  if gerek then
    select decrypted_secret into url from vault.decrypted_secrets where name = 'akcan_fn_url';
    select decrypted_secret into sec from vault.decrypted_secrets where name = 'akcan_fn_secret';
    if url is not null then
      perform net.http_post(url := url || '/bh-push', body := jsonb_build_object('col', new.col, 'id', new.id),
        headers := jsonb_build_object('Content-Type','application/json','x-akcan-secret', coalesce(sec,'')));
    end if;
  end if;
  return new;
end $function$;
revoke all on function public.bh_push_tetikle() from public, anon, authenticated;
drop trigger if exists bh_push_tetikle on public.docs;
create trigger bh_push_tetikle after insert or update on public.docs for each row execute function public.bh_push_tetikle();
