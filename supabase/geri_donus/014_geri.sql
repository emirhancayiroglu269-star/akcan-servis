-- 014 GERİ DÖNÜŞ: yalnızca 014'ün oluşturduğu tetikleyici ve fonksiyon kaldırılır. Tekrar çalıştırılabilir.
-- Veri değiştirmez (bhBelirsiz, bhBelirsizKarar, bhBelirsizGecmis, bhFaturaKontrol alanları kayıtlarda kalır,
-- etkisizdir). 009–013 nesnelerine dokunmaz.
-- Sıra: ÖNCE kod (bh-push ve index.html S-3b/S-3c öncesine), SONRA 014. Kod yeni sürümde kalıp yalnızca 014
-- kaldırılırsa belirsiz işlem listesi ve yönetici kararı programdan değiştirilebilir hale gelir.
-- Tam geri dönüş sırası: kod → 014 → 013 → 012 → 011 → 010 → 009.
drop trigger if exists akcan_bh_belirsiz_koru on public.docs;
drop function if exists public.akcan_bh_belirsiz_koru();
