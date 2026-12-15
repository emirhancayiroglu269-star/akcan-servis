# Canlı Edge Function kod yedeği (15.12.2026, dağıtım öncesi)

Bu klasör, 009–020 geçişinde yeni sürümleri dağıtılacak üç fonksiyonun **canlıda çalışan** kodunun
birebir kopyasıdır (Supabase `get_edge_function`, salt okunur, 15.12.2026 ~09:15).
Supabase eski fonksiyon sürümlerine geri dönmeyi sağlamadığı için geri dönüş bu dosyalarla yapılır.

| Fonksiyon | Canlı sürüm | verify_jwt | Giriş dosyası | ezbr_sha256 |
|---|---|---|---|---|
| bh-push | v6 (17.11.2026) | false | `bh-push/index.ts` (tek dosya, paketlenmiş) | 73cd6203d2b71fd6aebeb81df1f58de5d540161119e075550c521bbfffc0d2f3 |
| bh-pull | v8 (18.11.2026) | false | `bh-pull/functions/bh-pull/index.ts` + `bh-pull/functions/_shared/bh.ts` | 25ac864e541cea8cc9d502463e4576475bdefa30ca4ebab5c69315e9ae53f026 |
| kullanici-yonet | v1 (17.11.2026) | true | `kullanici-yonet/index.ts` (tek dosya) | ce4a739c2c6360f974a81f050a5c4f8a9dd01ad99f76812d95b595080bff989d |

Geri dönüşte dikkat:
* `verify_jwt` değerleri yukarıdaki gibi korunmalıdır (bh-push ve bh-pull cron'dan ortak sırla çağrılır).
* Eski bh-push 010'daki kilit fonksiyonlarını kullanmaz; 009–020 uygulanmış şemayla çalışır (geçiş uyum testi (d)).
* Eski kullanici-yonet 016 sonrası rol değiştiremez (e-posta listesine yazar; UID rol tablosuna yazmaz).
  Bu nedenle kullanici-yonet geri alınırsa 016 da geri alınmalıdır (geri_donus/016_geri.sql).
* Dosyalarda gizli bilgi yoktur; anahtarlar çalışma anında ortam değişkenlerinden ve `akcan_gizli` tablosundan okunur.
