-- 015 GERİ DÖNÜŞ: yalnızca 015'in tetikleyicisi ve fonksiyonu kaldırılır. Tekrar çalıştırılabilir.
-- Veri değiştirmez. 009–014 nesnelerine dokunmaz. Kod değişikliği olmadığı için kod geri alınmadan da kaldırılabilir;
-- kaldırılırsa C-8 açığı (yeni kayıtla BizimHesap alanı taşıma) yeniden açılır.
-- Tam geri dönüş sırası: kod → 015 → 014 → 013 → 012 → 011 → 010 → 009.
drop trigger if exists akcan_bh_ekleme_koru on public.docs;
drop function if exists public.akcan_bh_ekleme_koru();
