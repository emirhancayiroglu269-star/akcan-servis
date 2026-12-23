-- 031 geri dönüş: izleme tetikleyicisi, fonksiyonları ve sayaç tablosu kaldırılır. docs verisine dokunulmaz.
begin;
drop trigger if exists akcan_z_istemci_izle on public.docs;
drop function if exists public.akcan_istemci_durum();
drop function if exists private.akcan_istemci_izle();
drop table if exists private.akcan_istemci_iz;
commit;
