# B planı — imzalı sistem çağrısı (16.12.2026)

## Sorun
`public.bh_cagir` her zamanlanmış çağrıda ham `fn_secret` anahtarını `x-akcan-secret` başlığıyla pg_net kuyruğuna
yazıyordu. `net.http_request_queue` tablosunu Supabase varsayılanı gereği PUBLIC okuyabiliyor (yedek okuma rolü dahil);
anahtar birkaç saniye boyunca bu rollerce okunabiliyordu. Bkz. `pg-net-cron-yetki-plani-2026-12-15.md`.

## Çözüm
- `private.akcan_imza(fn, govde)` (021): `v1.<unix_saniye>.<HMAC-SHA256(fn_secret, "v1|fn|ts|sha256(gövde)")>` üretir.
  Yalnız sahibi (postgres) çalıştırabilir.
- `public.bh_cagir` artık yalnız `x-akcan-imza` gönderir; ham anahtar kuyruğa hiç yazılmaz.
- `supabase/functions/_imza/imza.ts`: imzayı doğrular — 300 sn geçerlilik, fonksiyon adına ve gövdeye bağlı,
  sabit zamanlı karşılaştırma. bh-pull, bh-push, bh-hareket, bh-rapor ve yedek bu modülü kullanır;
  **ham `x-akcan-secret` artık hiçbir fonksiyonda kabul edilmez.**
- `yedek/index.ts`: canlı v1 kaynağı (15.12 yedeği) esas alındı; yalnız sistem yetki kontrolü değişti.
- `_shared/bh.ts` içindeki eski `yetkili()` kullanılmıyor; bu dosya değiştirilirse otomatik iş akışı tüm
  fonksiyonları yeniden dağıtacağı için bu sürümde dokunulmadı.

## Kalan risk
Kuyruğu okuyabilen biri bir imzayı en fazla 300 sn içinde, yalnız aynı fonksiyon ve aynı gövdeyle (`{}`) yeniden
kullanabilir; bu, zaten 5 dakikada bir yapılan olağan eşitlemeyle aynı etkidir. Anahtar elde edilemez.

## Testler
- `tests/t49-imzali-cagri.test.js`: PostgreSQL ile üretilmiş sabit vektör JS'te doğrulanıyor; yanlış fonksiyon,
  gövde değişikliği, süre aşımı, ham anahtar ve yanlış anahtar reddediliyor (22 kontrol).
- `tests/sql/021-imzali-cagri.sh` (CI, PostgreSQL 17): bh_cagir ham anahtar göndermiyor, imza değeri doğru,
  istemci rolleri kapalı; ileri → geri → yeniden ileri.

## Canlıya alma sırası
1. PR birleştirilir → iş akışı 5 fonksiyonu dağıtır (cron'lar kapalıyken; bu arada sistem çağrıları 401 alır).
2. 021 canlıya uygulanır.
3. İmzalı test: yedek `liste` (200) ve bh-push var olmayan kayıt (`"yok"`); ham anahtar, rastgele imza → 401/403.
4. Cron'lar açılır; ilk çalışmalar izlenir.
