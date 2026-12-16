-- 022 geri dönüş: yedek rolüne cron şeması erişimini geri verir (yalnız al.sh eski sürüme döndüyse gerekir).
grant usage on schema cron to akcan_yedek_okuyucu;
grant select (jobname, schedule, command, active) on cron.job to akcan_yedek_okuyucu;
drop function if exists akcan_yedek.cron_isler();
