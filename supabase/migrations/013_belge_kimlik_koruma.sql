-- S-1 (02.12.2026 son denetim): belgenin koleksiyonu (col) ve kimliği (id) değiştirilemez.
-- Açık: RLS "yetkili gunceller" politikası UPDATE ile col/id değişimini engellemiyordu. Usta/kasiyer bir
-- satışı/iş emrini/müşteriyi tahsilatlarıyla birlikte başka bir koleksiyon adına taşıyıp programdan
-- gizleyebiliyor; 011 (silme yasağı) ve 012 (tahsilat kuralları) bu yolla aşılıyordu.
--
-- Kural (istisnasız, tüm roller: program kullanıcıları, yönetici, service_role ve sistem işlemleri):
--   1) UPDATE: col ve id değiştirilemez.
--   2) INSERT ve UPDATE: belge içinde "id" alanı varsa satır kimliğiyle (id sütunu) aynı olmalıdır.
--      (Program kayıtları data.id ile tanır; farklı data.id bir belgenin başka belge gibi görünmesine yol açar.)
-- İstisna tanımlanmadı, çünkü 02.12.2026 incelemesinde hiçbir sistem işlemi col/id değiştirmiyor ve tüm
-- yazanlar data.id = id kullanıyor: index.html put, bh-push/bh-pull (_shared/bh.ts putDoc, upsertMany),
-- bh-hareket, randevu, teklif (yalnızca data), akcan_maliyet_ayir, docs_touch, 009; canlı veride
-- data.id ≠ id olan kayıt 0, data.id'si olmayan 0, metin olmayan 0.
-- Bakım için gerçekten gerekirse: veritabanı sahibi tek işlem içinde
--   alter table public.docs disable trigger akcan_belge_kimlik_koru; ... ; enable trigger ...
-- 009, 010, 011 ve 012'nin davranışı değişmez. RLS politikalarına dokunulmaz.
-- Ön koşul yok (bağımsız). Tekrar çalıştırılabilir. Veri değiştirmez. Geri dönüş: geri_donus/013_geri.sql

create or replace function public.akcan_belge_kimlik_koru() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' and (new.col is distinct from old.col or new.id is distinct from old.id) then
    raise exception 'AKCAN_KIMLIK: Belgenin koleksiyonu veya kimliği değiştirilemez (%/% → %/%).', old.col, old.id, new.col, new.id
      using errcode = '42501';
  end if;
  if new.data ? 'id' and (new.data->>'id') is distinct from new.id then
    raise exception 'AKCAN_KIMLIK: Belge içindeki kimlik satır kimliğiyle aynı olmalı (%/%).', new.col, new.id
      using errcode = '42501';
  end if;
  return new;
end $$;

revoke all on function public.akcan_belge_kimlik_koru() from public, anon, authenticated;
drop trigger if exists akcan_belge_kimlik_koru on public.docs;
create trigger akcan_belge_kimlik_koru before insert or update on public.docs
  for each row execute function public.akcan_belge_kimlik_koru();
