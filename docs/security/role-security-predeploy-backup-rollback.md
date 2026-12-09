# FAZ 1 / GÖREV 2 — Canlıya geçiş öncesi yedekleme ve geri dönüş planı

## Amaç ve sınır

Bu belge, `009_uid_role_authorization.sql` migration'ı için canlıya geçiş öncesi kontrol listesidir.

- Bu belge bir canlıya geçiş onayı değildir.
- Migration, Auth değişikliği, GRANT/RLS değişikliği veya Edge Function deploy işlemi bu belgeyle otomatik yapılmaz.
- Ücretsiz Supabase organizasyonunda ayrı staging branch/projesi oluşturulmayacaktır.
- GitHub Actions PostgreSQL 17 testleri sentetik Auth kullanıcılarıyla çalışır; gerçek Auth/PostgREST/Edge Runtime ortamını tam taklit etmez.

## 1. Yedekleme gerçeği

Organizasyon planı Free'dir. Supabase dokümantasyonuna göre günlük otomatik veritabanı yedekleri Pro, Team ve Enterprise planlarında sunulur; Free projelerde düzenli dışa aktarma ve harici yedek önerilir.

Kaynak: https://supabase.com/docs/guides/platform/backups

Bu nedenle canlıya geçiş günü başlamadan önce elle alınmış, dosyaları gerçekten oluşmuş ve açılabilirliği kontrol edilmiş yedek zorunludur.

## 2. Canlı veritabanı yedeği

Windows PowerShell üzerinde, güvenli ve özel bir klasörde:

1. Supabase Dashboard → Connect bölümünden veritabanı bağlantı dizesini alın. Parolayı sohbet, GitHub, komut geçmişi veya loglara yazmayın.
2. Supabase CLI ve Docker Desktop hazır olmalı. CLI komutu Docker içinde pg_dump çalıştırır.
3. Proje kökünde veya özel yedek klasöründe aşağıdaki üç dump'ı alın:

```powershell
supabase db dump --db-url "<CONNECTION_STRING>" -f roles.sql --role-only
supabase db dump --db-url "<CONNECTION_STRING>" -f schema.sql
supabase db dump --db-url "<CONNECTION_STRING>" -f data.sql --use-copy --data-only
```

4. Üç dosyanın da oluştuğunu, boyutlarının sıfırdan büyük olduğunu ve CLI'nin hata kodu vermediğini kontrol edin.
5. Dosyaları Git deposu dışında, erişimi kısıtlı ve şifreli bir konumda saklayın. İkinci bir bağımsız kopya oluşturun.
6. Yedek zamanı, proje ref'i, mevcut migration sürümü ve dosya SHA-256 özetlerini ayrı bir kayıt dosyasına yazın.

Supabase CLI dump varsayılan olarak `auth`, `storage` ve uzantıların yönettiği şemaları dışarıda bırakır. Bu migration `auth.users` tablosunu değiştirmez; yalnızca mevcut Auth UID'lerini okur. Dolayısıyla bu veritabanı dump'ı Auth kullanıcılarının tam yedeği olarak değerlendirilmemelidir. Storage dosyaları da bu dump'ın kapsamında değildir.

CLI referansı: https://supabase.com/docs/reference/cli/supabase-db-dump

## 3. Migration öncesi canlı kontrol

Aşağıdaki kontroller yalnızca salt okunur olmalıdır:

- `docs` tablosu toplam satır sayısı ve `ayarlar/kullanicilar` kaydının varlığı.
- Kullanıcı listesindeki yönetici sayısı, boş/tekrarlı e-posta ve geçersiz rol kontrolleri.
- Roster e-postalarının Auth UID ile tekil eşleşmesi.
- Mevcut tablo izinleri, RLS politikaları ve fonksiyon imzaları/ACL'leri.
- `private.akcan_user_roles` tablosu veya migration sürümü önceden var mı?
- Uygulamanın mevcut canlı sürümünün ROLE-001 ve ROLE-002 oturum kontrolünü gösterebildiği.

Herhangi bir sayı veya eşleşme beklenenden farklıysa migration durdurulur.

## 4. Uygulama sırası — yalnızca ayrıca onaylandıktan sonra

1. Son PR commit SHA'sı ve o SHA için başarılı CI run'ı sabitlenir.
2. Yedeklerin varlığı ve iki kopyası doğrulanır.
3. Migration dosyasının SHA-256 özeti yedek kayıtlarına eklenir.
4. `009_uid_role_authorization.sql` tek transaction olarak uygulanır. Hata olursa transaction başarısız kabul edilir; sonraki adımlara geçilmez.
5. Salt okunur doğrulama: UID/rol sayıları, en az bir yönetici, RLS/ACL, RPC izinleri, rol tablosuna doğrudan erişim engeli.
6. ROLE-001 ve ROLE-002 ile giriş ve yetki kontrolü; yönetici olmayan test hesabıyla yönetici işlemlerinin reddi.
7. Kullanıcı ekleme, rol değiştirme ve uygulama rolü kaldırma akışları kontrollü biçimde doğrulanır.
8. Ancak bunlar başarılı olduktan sonra ilgili Edge Function sürümü ayrıca onayla deploy edilir.
9. Leaked Password Protection Dashboard'da ayrıca açılır ve ayar doğrulanır.

## 5. Geri dönüş yaklaşımı

Migration tek transaction içindedir; migration çalışırken hata alırsa PostgreSQL transaction değişiklikleri geri almalıdır.

Migration başarıyla commit edildikten sonra eski, e-posta tabanlı yetkilendirme koduna körlemesine dönülmez. Eski kod boş kullanıcı listesinde varsayılan yönetici verebildiğinden, kodu geri almak güvenlik açığını yeniden oluşturabilir.

Uygulama/Edge Function sorunu çıkarsa:
- İlk tercih DB'yi geri sarmak değil, güvenli UID tabanlı DB modeline uyumlu düzeltme yayımlamaktır.
- Gerekirse son çalışan frontend/Edge Function sürümü geri alınabilir; ancak bu sürüm UID tabanlı rol tablosuyla uyumlu olmalıdır.
- Veritabanı verisi bozulmuşsa, yedekten geri yükleme ayrı bir kurtarma kararıdır. Geri yükleme son yedekten sonra oluşan satış/stok/kullanıcı verilerini kaybettirebilir; canlı veritabanına doğrudan restore ancak açık onay, etki analizi ve kurtarma planıyla yapılır.
- Yedekler önce ayrı bir kurtarma ortamına geri yüklenip doğrulanmadan canlı veritabanının üzerine yazılmaz.

## 6. Durdurma koşulları

Aşağıdakilerden biri varsa canlıya geçiş yapılmaz:

- Yedek dosyaları eksik, boş, okunamaz veya ikinci kopyası yok.
- Auth e-posta → UID eşleşmesinde eksik/çoklu kayıt var.
- En az bir geçerli yönetici bulunmuyor.
- Migration SHA/CI commit'i değişmiş veya CI başarısız.
- Uygulamanın ROLE-001/ROLE-002 ve normal kullanıcı erişim testleri başarısız.
- Supabase Dashboard'da yedek/geri yükleme yöntemi teyit edilemiyor.

## 7. Bu planın mevcut durumu

- PR #3: açık ve taslak; `main` dalına birleştirilmedi.
- 9 Aralık 2026 tarihinde commit `4517bd759a8f778f6e93b817976048160b410f33` için GitHub Actions CI #69 başarıyla tamamlandı. JavaScript kontrolleri, npm testleri, PostgreSQL 17 migration/rol/RLS/saldırı senaryoları ve Deno tür kontrolü geçti.
- CI, sentetik Auth fixture'larıyla PostgreSQL testidir; canlı Supabase Auth, PostgREST, SMTP/davet e-postası veya gerçek Edge Runtime uçtan uca testi değildir.
- Bu belgedeki güncelleme yeni bir PR commit'i oluşturur; dolayısıyla canlıya geçiş öncesi yeni HEAD için CI'ın yeniden başarılı olması gerekir.
- Canlı migration: uygulanmadı.
- Canlı Auth/rol/RLS/GRANT değişikliği: yapılmadı.
- Edge Function deploy: yapılmadı.
