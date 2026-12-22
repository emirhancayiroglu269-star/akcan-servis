-- 028: Kayıt sürümü (iyimser eşzamanlılık). Hiçbir cihaz başka bir cihazın değişikliğini sessizce ezemez.
--
-- Her docs satırının bir sürüm numarası vardır (surum sütunu; ayrıca data._surum olarak programa görünür).
-- Program kaydederken elindeki kopyanın sürümünü (data._surum) geri gönderir; kayıt o arada değişmişse
-- yazım reddedilir (AKCAN_CAKISMA). Bu kural her yazıma uygulanır:
--
--  * Yeni program (data._istemci >= 2): _surum satırın güncel sürümüyle aynı olmalı. Yeni program yazdıktan
--    sonra dönen satırı önbelleğine alır, kendi ardışık yazımlarında çakışmaz.
--  * Eski program (data._istemci yok): eski program da yüklediği kopyadaki _surum'u farkında olmadan geri gönderir.
--    Aynı kural geçerlidir; tek fark, eski program yazdıktan sonra önbelleğini tazelemediği için aynı kullanıcının
--    araya başka kimse girmeden yaptığı ardışık yazımları kabul edilir ("seri": yazan + seri sütunları).
--    _surum hiç yoksa sürüm 0 sayılır: 028'den beri hiç değişmemiş satırlarda yazım geçer, değişmişse reddedilir.
--    En düşük program sürümü ayarlarla yükseltilebilir (ayarlar/istemci.min); o zaman eski program kayıt yapamaz.
--  * Başka bir tetikleyicinin içinden yapılan yazımlar (maliyet/cari gizli alan ayırma ve maliyet fişi) ile
--    "maliyet" ve "carigizli" (tek alan ayarlayan yardımcı kayıtlar) sürüm kontrolüne girmez; yalnız sürümü artar.
--  * Sunucu (BizimHesap bağlantısı, teklif onayı; giriş yapmış kullanıcı değil): _surum gönderdiyse (okuyup
--    değiştirip yazdıysa) aynı kontrol uygulanır; göndermediyse (yalnız sunucuya ait kayıtlar, yama fonksiyonları)
--    kontrol yapılmaz. Yama fonksiyonu (akcan_bh_yama) satırın kendi sürümünü taşıdığı için her zaman geçer.
--
-- Silme ve okuma değişmez. Mevcut veriye dokunulmaz (sütunlar varsayılan değerle eklenir, satırlar yeniden yazılmaz).
begin;

alter table public.docs add column if not exists surum bigint not null default 0;
alter table public.docs add column if not exists yazan text;
alter table public.docs add column if not exists seri bigint not null default 0;

create or replace function private.akcan_surum_koru()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $$
declare
  claims jsonb := coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb;
  rol text := coalesce(claims->>'role', '');
  kim text := coalesce(nullif(claims->>'sub', ''), nullif(claims->>'email', ''), '');
  istemci int;
  gelen bigint;
  enaz int;
  kontrol boolean;
  eski_seri boolean;
begin
  istemci := case when (new.data->>'_istemci') ~ '^\d{1,4}$' then (new.data->>'_istemci')::int else null end;
  gelen := case when (new.data->>'_surum') ~ '^\d{1,18}$' then (new.data->>'_surum')::bigint else 0 end;

  -- Tetikleyici içinden yapılan yazım (ör. maliyetin ayrı kayda alınması) programın değil veritabanının işidir
  if pg_catalog.pg_trigger_depth() > 1 then
    if tg_op = 'INSERT' then
      if exists (select 1 from public.docs d where d.col = new.col and d.id = new.id) then return new; end if;
      new.surum := 1; new.seri := 1; new.yazan := 'sunucu';
    else
      new.surum := old.surum + 1; new.seri := old.surum + 1; new.yazan := 'sunucu';
    end if;
    new.data := (new.data - '_istemci') || jsonb_build_object('_surum', new.surum);
    return new;
  end if;

  -- En düşük program sürümü (ayarlar/istemci.min): giriş yapmış kullanıcının her yazımında (ekleme dahil);
  -- tanımlı değilse herkes yazabilir. Eski program (_istemci yok) sürüm 1 sayılır.
  if rol = 'authenticated' then
    select case when (d.data->>'min') ~ '^\d{1,4}$' then (d.data->>'min')::int else 0 end into enaz
      from public.docs d where d.col = 'ayarlar' and d.id = 'istemci';
    if coalesce(istemci, 1) < coalesce(enaz, 0) then
      raise exception 'AKCAN_ESKI_SURUM: Program güncellendi; bu ekrandaki değişiklik kaydedilmedi. Girdiğiniz bilgileri not alıp sayfayı yenileyin, sonra tekrar kaydedin.'
        using errcode = '40001';
    end if;
  end if;

  if tg_op = 'INSERT' then
    -- upsert: satır zaten varsa bu ekleme UPDATE'e dönüşecek; veriye dokunma, kontrolü UPDATE dalı yapar
    -- (BEFORE INSERT'te yapılan değişiklik EXCLUDED'a, oradan UPDATE'e geçer)
    if exists (select 1 from public.docs d where d.col = new.col and d.id = new.id) then return new; end if;
    new.surum := 1;
    -- eski program yeni kaydı oluşturup önbelleği tazelenmeden yeniden yazabilir (kopyasında _surum yok = 0)
    new.seri := case when rol = 'authenticated' and istemci is null then 0 else 1 end;
    new.yazan := case when rol = 'authenticated' then kim || case when istemci is null then ':eski' else ':yeni' end else 'sunucu' end;
    new.data := (new.data - '_istemci') || jsonb_build_object('_surum', new.surum);
    return new;
  end if;

  if new.col in ('maliyet', 'carigizli') then
    -- Tek alan ayarlayan yardımcı kayıtlar: son yazan geçerli (alış fiyatı, açılış bakiyesi); kontrol yok
    new.seri := old.surum + 1;
    new.yazan := case when rol = 'authenticated' then kim || case when istemci is null then ':eski' else ':yeni' end else 'sunucu' end;
  elsif rol = 'authenticated' then
    eski_seri := istemci is null and old.yazan = kim || ':eski' and gelen >= old.seri;
    if gelen <> old.surum and not eski_seri then
      raise exception 'AKCAN_CAKISMA: Bu kayıt siz düzenlerken başka bir cihazda değiştirildi; değişikliğiniz kaydedilmedi. Sayfayı yenileyip kaydın güncel hâlini kontrol edin ve tekrar kaydedin.'
        using errcode = '40001';
    end if;
    -- Seri: eski programın kopyasının en az hangi sürümü içerdiği. Taze kopyada (gelen = sürüm) seri o sürüm olur;
    -- ardışık yazımda korunur; yeni program ya da sunucu yazınca seri yeni sürüme çekilir (eski kopyalar reddedilir).
    new.seri := case when istemci is null then (case when gelen = old.surum then gelen else old.seri end) else old.surum + 1 end;
    new.yazan := kim || case when istemci is null then ':eski' else ':yeni' end;
  else
    -- Sunucu: okuyup yazan işler (kopyada _surum var) için aynı kontrol; diğerleri serbest
    kontrol := new.data ? '_surum';
    if kontrol and gelen <> old.surum then
      raise exception 'AKCAN_CAKISMA: kayıt (%/%) okunduktan sonra değişti; yazılmadı.', old.col, old.id
        using errcode = '40001';
    end if;
    new.seri := old.surum + 1;
    new.yazan := 'sunucu';
  end if;

  new.surum := old.surum + 1;
  new.data := (new.data - '_istemci') || jsonb_build_object('_surum', new.surum);
  return new;
end;
$$;
revoke all on function private.akcan_surum_koru() from public, anon, authenticated;

-- Ad sırası: tetikleyiciler ad sırasıyla çalışır; bu kontrol diğer koruma tetikleyicilerinden önce çalışır
drop trigger if exists akcan_a_surum_koru on public.docs;
create trigger akcan_a_surum_koru before insert or update on public.docs
  for each row execute function private.akcan_surum_koru();

-- Programın sürüm bilgisini okuyabilmesi için (yalnız yönetici değiştirir; normal docs kuralları geçerli)
comment on column public.docs.surum is '028: kayıt sürümü; her yazımda 1 artar. Program data._surum ile geri gönderir.';
comment on column public.docs.yazan is '028: son yazan (kullanıcı:eski|yeni ya da sunucu); eski programın ardışık yazımları için.';
comment on column public.docs.seri is '028: eski programın ardışık yazım serisinin başladığı sürüm.';

commit;
