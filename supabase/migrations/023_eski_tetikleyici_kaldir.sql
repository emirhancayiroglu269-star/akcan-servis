-- 023 — (16.12.2026) Kullanılmayan eski anlık gönderim tetikleyicisi kaldırılır.
-- bh_push_tetikle, Vault'taki akcan_fn_url / akcan_fn_secret ile bh-push'u ham anahtar başlığıyla
-- (x-akcan-secret) çağırıyordu. Vault kayıtları silindiği için şu an hiçbir şey yapmıyor; bh-push artık
-- yalnız imzalı çağrı (021) kabul ediyor. Biri Vault kaydını yeniden eklerse ham anahtarı pg_net kuyruğuna
-- yazacağı için tamamen kaldırılır. Gönderim, 5 dakikada bir çalışan imzalı akcan-bh-push işiyle sürer;
-- gönderilemeyen kayıt beklemede kalır ve tekrar denenir. Veri değişmez.
-- Geri dönüş: supabase/geri_donus/023_geri.sql
drop trigger if exists bh_push_tetikle on public.docs;
drop function if exists public.bh_push_tetikle();
