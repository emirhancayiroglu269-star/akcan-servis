-- 013 GERİ DÖNÜŞ: yalnızca 013'ün oluşturduğu tetikleyici ve fonksiyon kaldırılır. Tekrar çalıştırılabilir.
-- Veri değiştirmez. 009–012 nesnelerine dokunmaz.
-- Not: kaldırılınca belgenin col/id alanı yeniden değiştirilebilir hale gelir (S-1 yeniden açılır).
-- Sıra: kod → 013 → 012 → 011 → 010 → 009.
drop trigger if exists akcan_belge_kimlik_koru on public.docs;
drop function if exists public.akcan_belge_kimlik_koru();
