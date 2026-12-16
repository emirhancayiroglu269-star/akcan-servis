# Supabase destek talebi taslağı — pg_net / pg_cron PUBLIC yetkileri (gönderilmedi)

**Nereden gönderilir:** Supabase Dashboard → sağ üst "?" → Support → "Database" kategorisi, proje: `amtgrdyongsmkrfdmhgq`.

**Türkçe özet:** pg_net ve pg_cron eklentilerinin bazı tablo ve fonksiyonlarına `supabase_admin` tarafından PUBLIC'e
geniş yetki verilmiş. `postgres` rolü bu yetkileri geri alamıyor. Destekten bunların PUBLIC'ten alınıp yalnız
`postgres` ve `service_role`'e verilmesini istiyoruz. Bizim tarafta yapılabilenler tamamlandı (B planı: kuyrukta ham
anahtar yok; A planı: yedek rolünün cron şeması erişimi kapalı).

---

Subject: Request to revoke PUBLIC privileges on pg_net / pg_cron objects (project amtgrdyongsmkrfdmhgq)

Hello Supabase team,

In project `amtgrdyongsmkrfdmhgq` the following objects carry privileges granted to PUBLIC by `supabase_admin`, which
the `postgres` role cannot revoke (REVOKE only warns, as postgres is not the grantor):

- `net.http_request_queue`, `net._http_response`: SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN
- `net.http_request_queue_id_seq`: SELECT, UPDATE, USAGE
- `net.http_get`, `net.http_post`, `net.http_delete`, `net.worker_restart`, `net.wake` and related functions: EXECUTE
- schema `net`: USAGE (PUBLIC, anon, authenticated)
- `cron.schedule(...)`, `cron.unschedule(...)`, `cron.job_cache_invalidate()`: EXECUTE
- `cron.job_run_details`: SELECT, DELETE

Any database login role (for example a read-only backup role) therefore inherits the ability to read queued pg_net
request headers, enqueue outbound HTTP requests, and delete pg_net / cron history.

Could you please:
1. Revoke the PUBLIC (and anon/authenticated) privileges listed above, and
2. Grant the equivalent privileges explicitly to `postgres` and `service_role` only,

so that our existing cron jobs (owned by `postgres`) and SECURITY DEFINER functions that call `net.http_post` keep
working. We have not changed any of these grants ourselves.

Thank you.
