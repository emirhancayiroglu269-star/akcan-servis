-- 011 GERİ DÖNÜŞ: BizimHesap yetki tetikleyicisi kaldırılır. Tekrar çalıştırılabilir. Veri değiştirmez.
-- Not: kaldırılınca iptal ve yeniden gönderim kısıtları yalnızca programın ekranında kalır (02.12 denetimi Y-2).
-- 010 da geri alınacaksa sıra: kod → 011 → 010 → 009.
drop trigger if exists akcan_bh_yetki_koru on public.docs;
drop function if exists public.akcan_bh_yetki_koru();
