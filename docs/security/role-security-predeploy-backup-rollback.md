# FAZ 1 / GÖREV 2 — Canlıya geçiş öncesi yedekleme ve geri dönüş planı

## Amaç ve sınır

Bu belge, `009_uid_role_authorization.sql` migration'ı için canlıya geçiş öncesi kontrol listesidir.

- Bu belge canlıya geçiş veya yedek alma onayı değildir.
- Migration, Auth değişikliği, GRANT/RLS değişikliği, Edge Function deploy veya canlı restore işlemi ayrıca açık onay gerektirir.
- Ücretsiz Supabase organizasyonunda ücret doğurabilecek staging branch/projesi bu plan kapsamında oluşturulmaz.
- GitHub Actions PostgreSQL 17 testleri sentetik Auth kullanıcılarıyla çalışır; gerçek Auth/PostgREST/Edge Runtime ortamını tam taklit etmez.

## 1. Yedekleme gerçeği

Supabase dokümantasyonuna göre günlük otomatik veritabanı yedekleri Pro, Team ve Enterprise planlarında sunulur. Free projelerde düzenli dışa aktarma ve harici yedek önerilir.

Kaynak: https://supabase.com/docs/guides/platform/backups

Canlıya geçişten önce elle alınmış, dosyaları gerçekten oluşmuş ve ayrı kurtarma ortamına geri yükleme testi yapılmış yedek zorunludur.

## 2. Canlı proje için doğrulanmış başlangıç envanteri

9 Aralık 2026 tarihli salt okunur kontroller:

| Kontrol | Canlı değer |
|---|---:|
| PostgreSQL sürümü | 17.12 |
| Migration geçmişi | 12 kayıt |
| Son migration | `20261118070509` — `akcan_stok_cikis` |
| `public.docs` | 13.878 satır |
| `public.stok_son` | 10.460 satır |
| `public.stok_cikis` | 341 satır |
| `public.bh_ekstre` | 189 satır |
| Auth kullanıcıları | 2 |
| Auth identities | 2 |
| Auth sessions | 2 |
| Storage bucket | 1 |
| Storage objects | 22 |
| UID tabanlı rol tablosu | Henüz yok |

Bu sayılar yedek sonrası doğrulama için referanstır; geçiş gününde yeniden kaydedilmelidir. E-posta, kullanıcı adı, token, parola veya dosya içeriği bu envantere yazılmaz.

## 3. PostgreSQL yedeği — Windows PowerShell

Yedekleri Git deposunun dışında, erişimi kısıtlı ve şifreli bir klasöre alın. Örnek: `D:\AKCAN_BACKUPS\pre-role-migration\`.

Ön koşullar:
- Kurulu global komut yerine doğruladığımız yerel çalıştırma biçimini kullanın: `npx.cmd supabase --version` (bu bilgisayarda `3.5.0` doğrulandı).
- Docker Desktop çalışır durumda olmalı; CLI dump işlemi Docker içinde pg_dump çalıştırır.
- Supabase Dashboard → Connect bölümünden doğru canlı projenin Session pooler bağlantı dizesini alın. Ağınız IPv6 destekliyorsa direct connection da kullanılabilir.
- Veritabanı parolasını sohbet, GitHub, komut satırı argümanı, script dosyası veya loglara yazmayın. Aşağıdaki örnek PowerShell'de gizli girişle geçici ortam değişkeni kullanır.

```powershell
$secure = Read-Host "Supabase DB connection string" -AsSecureString
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try {
  $env:SUPABASE_DB_URL = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
}

New-Item -ItemType Directory -Force -Path "D:\AKCAN_BACKUPS\pre-role-migration" | Out-Null
Set-Location "D:\AKCAN_BACKUPS\pre-role-migration"

npx.cmd supabase db dump --remote="$env:SUPABASE_DB_URL" -f roles.sql --role-only
if ($LASTEXITCODE -ne 0) { throw "roles.sql yedeği başarısız" }

npx.cmd supabase db dump --remote="$env:SUPABASE_DB_URL" -f schema.sql
if ($LASTEXITCODE -ne 0) { throw "schema.sql yedeği başarısız" }

npx.cmd supabase db dump --remote="$env:SUPABASE_DB_URL" -f data.sql --use-copy --data-only
if ($LASTEXITCODE -ne 0) { throw "data.sql yedeği başarısız" }

Get-Item .\roles.sql, .\schema.sql, .\data.sql | Select-Object Name, Length, LastWriteTime
Get-FileHash .\roles.sql, .\schema.sql, .\data.sql -Algorithm SHA256

Remove-Item Env:\SUPABASE_DB_URL
Remove-Variable secure, bstr -ErrorAction SilentlyContinue
```

Komut referansı: https://supabase.com/docs/reference/cli/supabase-db-dump

Not: Windows PowerShell 5.1 ortamında `npm.ps1` çalıştırma ilkesi engeli görüldüğünden `npm.cmd` ve `npx.cmd` kullanılmalıdır. Bu makinede `npx.cmd supabase --version` sonucu `3.5.0`, `docker info --format "{{.ServerVersion}}"` sonucu `29.10.1` ve `wsl --version` sonucu `3.0.5.0` olarak doğrulanmıştır. CLI global kurulu değildir; komutlar `npx.cmd supabase ...` biçiminde çalıştırılmalıdır.

**Kapsam sınırı:** Supabase CLI `db dump`, Supabase tarafından yönetilen `auth` ve `storage` şemalarını ve uzantıların yönettiği şemaları dışarıda bırakır. Varsayılan dump veri kayıtlarını ve özel rolleri de içermez; bu nedenle üç ayrı dump alınır. Bu üç dosya tek başına tam proje yedeği değildir.

## 4. Auth ve Storage için ayrı koruma

### Auth

- Canlıda 2 Auth kullanıcısı ve 2 identity bulunuyor.
- Bu migration `auth.users` kayıtlarını değiştirmiyor; mevcut Auth UID'lerini rol eşleştirmesi için okuyor.
- Geçişte kullanıcı silme, yeniden oluşturma, parola sıfırlama veya Auth şemasını değiştirme yapılmayacak.
- CLI dump'ı Auth kullanıcılarının parola hash'lerini, identity ve session verilerini içermez. Admin API ile kullanıcı listesi dışa aktarmak da parola hash'lerinin tam yedeği değildir.
- Tam felaket kurtarma hedefleniyorsa Auth verisinin desteklenen tam yedek/geri yükleme yöntemi ayrıca doğrulanmadan “Auth yedeği tamam” denmeyecek.

### Storage

- Canlıda 1 bucket ve 22 obje bulunduğu salt okunur sorguyla doğrulandı.
- Dashboard → Storage → Files bölümünden bucket ayarlarını ve tüm 22 dosyayı ayrı, şifreli yedek konumuna indirin.
- İndirilen dosya sayısını ve toplam boyutu kaydedin; örnek dosyaları açarak okunabilirliğini kontrol edin.
- Storage metadata'sı ve gerçek obje dosyaları farklıdır. PostgreSQL dump'ı obje içeriklerini yedeklemez.
- S3 protokolü veya başka aktarım yöntemi kullanılacaksa yeni erişim anahtarı/secret üretmek ya da Storage ayarı değiştirmek ayrıca onay gerektirir.

## 5. Yedek doğrulama ve kayıt

Canlı geçişten önce aşağıdakilerin tamamı sağlanmalı:

1. `roles.sql`, `schema.sql`, `data.sql` dosyaları mevcut ve sıfırdan büyük.
2. CLI her üç işlemde de başarı kodu döndürmüş.
3. SHA-256 özetleri kaydedilmiş.
4. Dosyaların ikinci kopyası farklı, erişimi kısıtlı ve şifreli bir konumda tutuluyor.
5. Yedekler GitHub deposuna veya herkese açık bir yere konmuyor.
6. Yedek ayrı ve izole bir kurtarma veritabanına geri yüklenerek test ediliyor; canlı veritabanının üzerine test restore yapılmıyor.
7. Restore sonrası tablo satır sayıları, migration geçmişi, RLS/policy, fonksiyonlar, trigger'lar ve temel uygulama sorguları doğrulanıyor.
8. Storage dosyaları ayrı kopyadan örneklenerek doğrulanıyor.
9. Yedek kaydına tarih/saat, proje ref'i, PostgreSQL sürümü, son migration sürümü ve SHA-256 değerleri ekleniyor. Parola, token veya connection string eklenmiyor.

## 6. Migration öncesi canlı kontrol

Yalnızca salt okunur kontroller:
- `docs` tablosu satır sayısı ve `ayarlar/kullanicilar` kaydının varlığı.
- Kullanıcı listesindeki yönetici sayısı, boş/tekrarlı e-posta ve geçersiz rol kontrolleri.
- Roster e-postalarının Auth UID ile tekil eşleşmesi.
- Mevcut tablo izinleri, RLS politikaları ve fonksiyon imzaları/ACL'leri.
- `private.akcan_user_roles` tablosu veya migration sürümü önceden var mı?
- Uygulamanın mevcut canlı sürümünün ROLE-001 ve ROLE-002 oturum kontrolünü gösterebildiği.

9 Aralık 2026 tarihli kontrolde roster'daki 2 kullanıcı, 2 Auth kullanıcısıyla tekil eşleşti; eksik veya birden fazla eşleşme yoktu. Bu sonuç geçiş gününde tekrar doğrulanmalıdır. Herhangi bir beklenmeyen sayı veya eşleşme varsa migration durdurulur.

## 7. Uygulama sırası — yalnızca ayrıca onaylandıktan sonra

1. Son PR commit SHA'sı ve o SHA için başarılı CI run'ı sabitlenir.
2. PostgreSQL yedekleri, ikinci kopya ve ayrı kurtarma ortamında restore testi doğrulanır.
3. Storage objelerinin yedeği ve Auth için gerekli kurtarma kapsamı teyit edilir.
4. Migration dosyasının SHA-256 özeti yedek kayıtlarına eklenir.
5. `009_uid_role_authorization.sql` tek transaction olarak uygulanır. Hata olursa sonraki adımlara geçilmez.
6. Salt okunur doğrulama: UID/rol sayıları, en az bir yönetici, RLS/ACL, RPC izinleri, rol tablosuna doğrudan erişim engeli.
7. ROLE-001 ve ROLE-002 ile giriş ve yetki kontrolü; yönetici olmayan test hesabıyla yönetici işlemlerinin reddi.
8. Kullanıcı ekleme, rol değiştirme ve uygulama rolü kaldırma akışları kontrollü biçimde doğrulanır.
9. İlgili Edge Function sürümü ancak ayrıca onayla deploy edilir.
10. Leaked Password Protection Dashboard'da ayrıca açılır ve ayar doğrulanır.

## 8. Geri dönüş yaklaşımı

Migration tek transaction içindedir; migration çalışırken hata alırsa PostgreSQL transaction değişiklikleri geri almalıdır.

Migration commit edildikten sonra eski, e-posta tabanlı yetkilendirme koduna körlemesine dönülmez. Eski kod boş kullanıcı listesinde varsayılan yönetici verebildiğinden, kodu geri almak güvenlik açığını yeniden oluşturabilir.

- İlk tercih DB'yi geri sarmak değil, güvenli UID tabanlı DB modeline uyumlu düzeltme yayımlamaktır.
- Gerekirse son çalışan frontend/Edge Function sürümü geri alınabilir; ancak bu sürüm UID tabanlı rol tablosuyla uyumlu olmalıdır.
- Veritabanı verisi bozulmuşsa yedekten geri yükleme ayrı bir kurtarma kararıdır. Geri yükleme son yedekten sonra oluşan satış/stok/kullanıcı verilerini kaybettirebilir.
- Yedekler önce ayrı kurtarma ortamında doğrulanmadan canlı veritabanının üzerine yazılmaz.

## 9. Durdurma koşulları

Aşağıdakilerden biri varsa canlıya geçiş yapılmaz:
- Yedek dosyaları eksik, boş, okunamaz veya ikinci kopyası yok.
- Ayrı kurtarma ortamında restore testi başarısız.
- Auth e-posta → UID eşleşmesinde eksik/çoklu kayıt var.
- En az bir geçerli yönetici bulunmuyor.
- Storage dosya sayısı veya doğrulama beklenenden farklı.
- Migration SHA/CI commit'i değişmiş veya CI başarısız.
- ROLE-001/ROLE-002 ve normal kullanıcı erişim testleri başarısız.
- Auth için gerekli kurtarma kapsamı net değil.
- Canlıya geçiş, yedek alma ve geri dönüş yöntemi ayrıca onaylanmamış.

## 10. Bu planın mevcut durumu

- PR #3: açık ve taslak; `main` dalına birleştirilmedi.
- Son doğrulanmış PR HEAD: `d0284976692e901007c21c43703ed48760d97b19`.
- Bu HEAD için GitHub Actions CI #71 başarıyla tamamlandı. JavaScript kontrolleri, npm testleri, PostgreSQL 17 migration/rol/RLS/saldırı senaryoları ve Deno tür kontrolü geçti.
- CI, sentetik Auth fixture'larıyla PostgreSQL testidir; canlı Supabase Auth, PostgREST, SMTP/davet e-postası veya gerçek Edge Runtime uçtan uca testi değildir.
- Bu belge güncellemesi yeni bir PR commit'i oluşturur; yeni HEAD için CI tekrar başarılı olmalıdır.
- Canlı migration: uygulanmadı.
- Canlı Auth/rol/RLS/GRANT değişikliği: yapılmadı.
- Edge Function deploy: yapılmadı.
- Canlı yedek dosyaları: bu çalışma kapsamında alınmadı.
