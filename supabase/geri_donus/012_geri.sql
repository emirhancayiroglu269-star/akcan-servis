-- 012 GERİ DÖNÜŞ: tahsilat yetki tetikleyicisi ve yardımcı fonksiyonlar kaldırılır. Tekrar çalıştırılabilir.
-- Veri değiştirmez: kayıtlardaki tahsilatGecmisi ve bh-push'un iptal kayıtları olduğu gibi kalır (zararsızdır).
-- Not: kaldırılınca tahsilat silme kısıtı yalnızca programın ekranında kalır (K-1 yeniden açılır).
-- Sıra: kod → 012 → 011 → 010 → 009.
drop trigger if exists akcan_tahsilat_koru on public.docs;
drop function if exists public.akcan_tahsilat_koru();
drop function if exists public.akcan_sayi(jsonb);
