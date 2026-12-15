-- 020 CARİ AÇILIŞ BAKİYESİ (devir) GİZLİLİĞİ
-- 15.12.2026 canlı ölçüm: 202 müşteri kaydında "devir" alanı var, 34'ünde sıfırdan farklı.
-- 016/019 sonrası usta ve kasiyer müşteri kayıtlarını okuyabildiği için açılış bakiyeleri görünür kalıyordu
-- (17.11.2026 kararı: usta ve kasiyer müşteri bakiyelerini görmez).
--
-- Çözüm (alış fiyatı/maliyet ile aynı desen):
--   * devir değeri yalnız yöneticinin okuyabildiği "carigizli" koleksiyonunda tutulur
--     (016'daki RLS izin listesinde olmayan her koleksiyon yalnız yöneticiye açıktır).
--   * Müşteri kaydına devir yazılırsa tetikleyici onu ayırır: yönetici veya service_role (bh-pull) yazdıysa
--     değer carigizli'ye kaydedilir; usta/kasiyer yazdıysa değer YOK SAYILIR (açılış bakiyesini değiştiremezler).
--   * Müşteri silinirse carigizli kaydı da silinir.
-- Veri etkisi: devir değerleri birebir carigizli'ye kopyalanır, sonra müşteri kayıtlarından kaldırılır.
-- Başka alan değişmez. Tek transaction. Önkoşul: 016. Geri dönüş: supabase/geri_donus/020_geri.sql

begin;

do $$
begin
  if not exists (select 1 from pg_namespace where nspname = 'private') then
    raise exception '020 durduruldu: önce 016_uid_role_authorization uygulanmalı.';
  end if;
end $$;

create or replace function private.akcan_musteri_devir_ayir()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public, private, auth
as $body$
begin
  if new.col = 'musteriler' and new.data ? 'devir' then
    if coalesce(auth.jwt()->>'role','') = 'service_role' or private.akcan_rol() = 'yonetici' then
      insert into public.docs(col, id, data)
      values ('carigizli', new.id, jsonb_build_object('id', new.id, 'devir', new.data->'devir'))
      on conflict (col, id) do update
        set data = coalesce(public.docs.data, '{}'::jsonb) || excluded.data;
    end if;
    new.data := new.data - 'devir';
  end if;
  return new;
end;
$body$;
revoke all on function private.akcan_musteri_devir_ayir() from public, anon, authenticated, service_role;

create or replace function private.akcan_musteri_devir_temizle()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public, private
as $body$
begin
  if old.col = 'musteriler' then
    delete from public.docs where col = 'carigizli' and id = old.id;
  end if;
  return old;
end;
$body$;
revoke all on function private.akcan_musteri_devir_temizle() from public, anon, authenticated, service_role;

-- Mevcut değerleri taşı (önce kopyala, sonra kaldır)
insert into public.docs(col, id, data)
select 'carigizli', d.id, jsonb_build_object('id', d.id, 'devir', d.data->'devir')
from public.docs d
where d.col = 'musteriler' and d.data ? 'devir'
on conflict (col, id) do update
  set data = coalesce(public.docs.data, '{}'::jsonb) || excluded.data;

do $$
declare kaynak int; hedef int;
begin
  select count(*) into kaynak from public.docs where col = 'musteriler' and data ? 'devir';
  select count(*) into hedef from public.docs m join public.docs g on g.col = 'carigizli' and g.id = m.id
   where m.col = 'musteriler' and m.data ? 'devir' and g.data->'devir' = m.data->'devir';
  if kaynak <> hedef then
    raise exception '020 durduruldu: % müşteri kaydının % tanesi carigizli ile birebir eşleşti', kaynak, hedef;
  end if;
end $$;

update public.docs set data = data - 'devir' where col = 'musteriler' and data ? 'devir';

drop trigger if exists akcan_musteri_devir_ayir on public.docs;
create trigger akcan_musteri_devir_ayir before insert or update on public.docs
for each row execute function private.akcan_musteri_devir_ayir();
drop trigger if exists akcan_musteri_devir_temizle on public.docs;
create trigger akcan_musteri_devir_temizle after delete on public.docs
for each row execute function private.akcan_musteri_devir_temizle();

commit;
