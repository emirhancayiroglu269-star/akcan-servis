-- BizimHesap gönderimi: atomik kilit, BizimHesap alanlarının korunması.
-- Amaç: aynı belgenin iki kez faturalanmasını ve program/sunucu yazımlarının birbirini ezmesini önlemek.

-- 1) Kilit: kayıt başına tek gönderim. UPDATE ... WHERE satır kilidiyle atomiktir;
--    ikinci çağrı ilkinin işlemi bitince koşulu yeniden değerlendirir ve kilidi alamaz.
--    bhSon de değiştiği için bu yazım bh_push_tetikle'yi yeniden tetiklemez.
create or replace function public.akcan_bh_kilit_al(p_col text, p_id text, p_sahip text, p_sure_sn integer default 150)
returns jsonb language plpgsql security definer set search_path = public as $$
declare simdi bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint; d jsonb;
begin
  update docs
     set data = data || jsonb_build_object('bhKilit', jsonb_build_object('sahip', p_sahip, 'bitis', simdi + p_sure_sn * 1000), 'bhSon', simdi)
   where col = p_col and id = p_id
     and (jsonb_typeof(data->'bhKilit') is distinct from 'object'
          or coalesce((data->'bhKilit'->>'bitis')::bigint, 0) < simdi
          or data->'bhKilit'->>'sahip' = p_sahip)
  returning data into d;
  return d; -- null: kayıt yok ya da başka bir gönderim sürüyor
end $$;

-- 2) Sunucu yazımı: yalnızca verilen alanları birleştirir (programın aynı anda yaptığı
--    değişiklikleri ezmez). Kayıt gönderim başladıktan sonra programda değiştiyse
--    (guncelleme farklıysa) "aktarıldı" işareti ve tahsilat listesi yazılmaz; kayıt bir
--    sonraki turda yeniden değerlendirilir. Kilit sahibiyse kilit bırakılır.
create or replace function public.akcan_bh_yama(p_col text, p_id text, p_sahip text, p_guncelleme text, p_yama jsonb, p_birak boolean default true)
returns jsonb language plpgsql security definer set search_path = public as $$
declare simdi bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint; d jsonb;
begin
  update docs
     set data = data
       || case when (data->>'guncelleme') is not distinct from p_guncelleme then p_yama
               else p_yama - 'bhAktarildi' - 'bhDegisti' - 'tahsilatlar' - 'odemeler' - 'bhBekleyen' end
       || jsonb_build_object('bhSon', simdi)
       || case when p_birak and data->'bhKilit'->>'sahip' = p_sahip then jsonb_build_object('bhKilit', null) else '{}'::jsonb end
   where col = p_col and id = p_id
  returning data into d;
  return d;
end $$;

revoke all on function public.akcan_bh_kilit_al(text, text, text, integer) from public, anon, authenticated;
revoke all on function public.akcan_bh_yama(text, text, text, text, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.akcan_bh_kilit_al(text, text, text, integer) to service_role;
grant execute on function public.akcan_bh_yama(text, text, text, text, jsonb, boolean) to service_role;

-- 3) BizimHesap'ın sahibi olduğu alanlar programdan (giriş yapmış kullanıcı) değiştirilemez.
--    Program eski bir kopyayı kaydetse ya da eski bir yedek geri yüklense bile belge
--    numarası (bhGuid), gönderilen tahsilatlar ve kilit korunur; böylece belge yeniden
--    faturalanmaz. Sunucu (service_role) ve iç işler serbesttir.
create or replace function public.akcan_bh_alan_koru() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  k text;
  rol text := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'role', '');
  alanlar text[] := array['bhGuid', 'bhUrl', 'bhFaturali', 'bhGonderim', 'bhBelgeOzet', 'bhKilit', 'bhYarim',
                          'bhUyari', 'bhGonderilenTahsilat', 'bhGonderilenOdeme', 'bhGonderilenOdemeler'];
begin
  if rol <> 'authenticated' or new.col not in ('satislar', 'isemirleri', 'alislar', 'musteriler', 'tedarikciler') then return new; end if;
  foreach k in array alanlar loop
    if old.data ? k then new.data := jsonb_set(new.data, array[k], old.data->k);
    else new.data := new.data - k; end if;
  end loop;
  return new;
end $$;
revoke all on function public.akcan_bh_alan_koru() from public, anon, authenticated;
drop trigger if exists akcan_bh_alan_koru on public.docs;
create trigger akcan_bh_alan_koru before update on public.docs for each row execute function public.akcan_bh_alan_koru();
