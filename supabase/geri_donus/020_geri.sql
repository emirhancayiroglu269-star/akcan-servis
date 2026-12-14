-- 020 GERİ DÖNÜŞ: devir değerlerini müşteri kayıtlarına geri yazar, tetikleyicileri kaldırır.
-- carigizli kayıtları SİLİNMEZ (veri kaybı olmasın); istenirse elle temizlenir. Tek transaction.
begin;
drop trigger if exists akcan_musteri_devir_ayir on public.docs;
drop trigger if exists akcan_musteri_devir_temizle on public.docs;
update public.docs m set data = m.data || jsonb_build_object('devir', g.data->'devir')
from public.docs g
where m.col = 'musteriler' and g.col = 'carigizli' and g.id = m.id and g.data ? 'devir';
drop function if exists private.akcan_musteri_devir_ayir();
drop function if exists private.akcan_musteri_devir_temizle();
commit;
