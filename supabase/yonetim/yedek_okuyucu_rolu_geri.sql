-- YEDEK ROLÜNÜ TAMAMEN KALDIRIR (uygulama verisine dokunmaz).
begin;
drop function if exists akcan_yedek.auth_kullanicilar();
drop schema if exists akcan_yedek;
drop owned by akcan_yedek_okuyucu;
drop role if exists akcan_yedek_okuyucu;
commit;
