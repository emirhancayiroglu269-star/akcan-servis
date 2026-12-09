# FAZ 1 / GÖREV 2 — Canlıya geçiş öncesi yedekleme ve geri dönüş planı

## 1. Amaç ve güvenli sınır

Bu belge `009_uid_role_authorization.sql` migration'ı için kontrol listesidir.

- PR #3 açık ve taslaktır; `main` dalına birleştirilmemiştir.
- Bu belgeyi güncellemek canlı Supabase'e, Auth'a, RLS/GRANT ayarlarına veya Edge Function'a dokunmaz.
- Migration, deploy, restore veya canlı ayar değişikliği ayrıca açık onay gerektirir.
- Projede Supabase Free kullanıldığı için ücretli staging/PITR etkinleştirilmez.
- GitHub Actions PostgreSQL 17 testleri sentetik Auth fixture'larıyla çalışır; gerçek Supabase Auth, PostgREST, SMTP/davet akışı ve canlı Edge Runtime'ın tam karşılığı değildir.

## 2. Yedekleme kapsamı ve doğrulanmış durum

Yedek kökü: `C:\\AKCAN_BACKUPS\\pre-role-migration`

| Bileşen | Durum | Doğrulama / sınır |
|---|---|---|
| `roles.sql` | Alındı | 297 bayt; yalnızca pg_dump role-only çıktısı. Tam proje/rol geri yükleme kanıtı değildir. |
| `schema.sql` | Alındı | 17.275 bayt; şema dump'ı. |
| `data.sql` | Alındı | 7.515.067 bayt; COPY formatında veri dump'ı. |
| SHA-256 | Doğrulandı | Üç SQL dosyasının hash'leri yeniden hesaplandı ve kayıtlı değerlerle eşleşti. |
| Storage obje dosyaları | Alındı | `storage-yedekler` içinde 22 adet `.json.gz`; canlı Storage metadata'sındaki 22 nesne adı/boyutuyla eşleşti. |
| GZIP bütünlüğü | Doğrulandı | 22 arşivin tamamı akış sonuna kadar açılarak test edildi. |
| Storage SHA-256 | Doğrulandı | `storage-SHA256.csv` içinde 22 kayıt oluşturuldu. |
| JSON içerik kontrolü | Beklemede | GZIP açılabilirliği JSON içeriğinin geçerli olduğunu tek başına kanıtlamaz; ayrı JSON parse kontrolü tamamlanmalı. |
| İkinci, bağımsız kopya | Beklemede | Harici sürücü veya başka şifreli/off-site konumda ikinci kopya henüz doğrulanmadı. |
| İzole ortama restore testi | Beklemede | Ayrı kurtarma veritabanında restore ve uygulama kontrolleri yapılmadı. |
| Auth tam kurtarma | Sınırlı | `data.sql` içinde bazı Auth/Storage şema verileri bulunur; ancak Supabase tarafından yönetilen Auth hizmetinin eksiksiz ve desteklenen biçimde geri yüklenebildiği kanıtlanmış değildir. |

**Önemli:** `data.sql` hassas Auth oturum/refresh-token kayıtları içerebilir. Bu dosyayı GitHub'a, herkese açık buluta veya şifresiz harici diske koymayın. Erişimi sınırlı ve şifreli tutun. Gizli değerleri rapora veya sohbete kopyalamayın.

## 3. Doğrulanan veri envanteri

9 Aralık 2026 tarihli salt okunur kontroller ve yedek karşılaştırmaları:

| Tablo | Canlı satır | Dump COPY satırı |
|---|---:|---:|
| `public.akcan_gizli` | 2 | 2 |
| `public.bh_ekstre` | 180 | 180 |
| `public.docs` | 13.881 | 13.881 |
| `public.stok_cikis` | 341 | 341 |
| `public.stok_son` | 10.460 | 10.460 |
| **Toplam** | **24.864** | **24.864** |

- `schema.sql` içinde beş public tablo, 10 fonksiyon ve 4 RLS politikası tespit edildi.
- Beş public tabloda RLS etkin.
- Storage tarafında bir özel bucket ve 22 obje doğrulandı.
- Auth envanterinde 2 kullanıcı, 2 identity, 2 session ve 5 refresh-token kaydı vardı; diğer sayımlar ayrıca incelendi.
- Dump satır sayılarının canlıyla eşleşmesi içeriklerin semantik doğruluğunu veya restore edilebilirliği tek başına kanıtlamaz.

## 4. Supabase Free ve dump kapsamı

Supabase Free planında otomatik günlük yedek ve PITR bulunmadığından düzenli manuel dump ve ayrı yedek kopyaları gerekir.

Kaynak: https://supabase.com/docs/guides/platform/backups

Supabase CLI `db dump`, yönetilen Auth/Storage hizmetinin tam felaket kurtarma yedeği değildir. Storage obje içerikleri ayrıca indirilmelidir. SQL dump'ında görünen Auth tabloları, Auth kullanıcılarının giriş/kimlik doğrulama hizmetinin eksiksiz geri yüklenebileceği anlamına gelmez.

Kaynak: https://supabase.com/docs/reference/cli/supabase-db-dump

## 5. Dosya güvenliği

- Yedekler Git çalışma ağacının dışında, `C:\\AKCAN_BACKUPS\\pre-role-migration` altında tutulur.
- Klasör ACL'i SYSTEM, Administrators ve mevcut Windows hesabıyla sınırlandırılmıştır; genel Users/Authenticated Users erişimi kaldırılmıştır.
- CLI'nin `.temp` bağlantı bilgisi klasörü temizlenmiş ve mevcut olmadığı doğrulanmıştır.
- Bu ACL yerel erişimi sınırlar; disk arızası, cihaz kaybı veya fidye yazılımına karşı ikinci kopyanın yerini tutmaz.
- İkinci kopya şifreli olmalı; `data.sql` hassas kabul edilmelidir.
- Yedekler GitHub'a veya herkese açık depolara yüklenmemelidir.

## 6. Yedekleme komutları ve ortam

Bu bilgisayarda Windows PowerShell 5.1, `npx.cmd supabase` CLI 3.5.0 ve Docker Engine 29.10.1 kullanıldı. Global Supabase CLI kurulu değildir. PowerShell'de `npm.ps1` engeli nedeniyle `npm.cmd`/`npx.cmd` biçimi kullanılır.

Yedekler şu komutlarla üretildi:
- `npx.cmd supabase db dump --remote --role-only --file ...\roles.sql`
- `npx.cmd supabase db dump --remote --file ...\schema.sql`
- `npx.cmd supabase db dump --remote --data-only --use-copy --file ...\data.sql`

Bu komutlar geçmişte başarıyla tamamlandı. Bağlantı parolası, CLI geçici parolası veya bağlantı dizesi bu belgeye yazılmaz.

## 7. Migration öncesi ek doğrulamalar

Canlıya geçmeden önce, yalnızca salt okunur şekilde yeniden kontrol edilecekler:
- `ayarlar/kullanicilar` kaydı, yönetici sayısı, yinelenen/boş e-posta ve geçersiz rol.
- Her roster e-postasının tam olarak bir doğrulanmış Auth UID ile eşleşmesi.
- Migration geçmişi ve `private.akcan_user_roles` tablosunun mevcut olup olmadığı.
- RLS politikaları, fonksiyon imzaları ve ACL/GRANT'ler.
- ROLE-001 ve ROLE-002 oturum kimliği kontrolü.
- Güncel yedeklerin sayım ve hash kontrolü.

9 Aralık 2026 tarihli önceki salt okunur kontrolde roster'daki iki kullanıcı, iki Auth kullanıcısıyla tekil eşleşmişti. Geçiş tarihinde yeniden doğrulanmalıdır.

## 8. Uygulama sırası — ayrıca onay gerektirir

1. PR head SHA ve o SHA için başarılı CI run'ı sabitle.
2. JSON parse kontrolünü tamamla.
3. İkinci şifreli/off-site kopyayı oluştur ve dosya sayısı/hash'leri karşılaştır.
4. İzole, ayrı kurtarma veritabanında restore testi yap; asla canlı veritabanının üzerine test restore yapma.
5. Auth kurtarma kapsamı ve Storage obje geri yükleme yaklaşımını ayrıca netleştir.
6. Migration dosyasının SHA-256 değerini kaydet.
7. Ancak açık onaydan sonra `009_uid_role_authorization.sql` migration'ını uygula.
8. UID/rol sayıları, en az bir yönetici, RLS/ACL, RPC izinleri ve doğrudan rol tablosu erişimini salt okunur kontrollerle doğrula.
9. ROLE-001, ROLE-002 ve normal kullanıcı yetkilerini test et.
10. Edge Function deploy ve Leaked Password Protection ayarı ayrı onay ve işlem gerektirir.

## 9. Geri dönüş yaklaşımı

Migration tek transaction içindedir; migration çalışırken hata alırsa transaction değişiklikleri geri alınmalıdır. Commit sonrasında eski e-posta tabanlı yetkilendirmeye körlemesine dönülmez; eski kod boş kullanıcı listesinde varsayılan yönetici verebilen riskli davranışı geri getirebilir.

- İlk tercih, UID tabanlı güvenli modele uyumlu düzeltme yayımlamaktır.
- Frontend/Edge Function geri alınacaksa UID tabanlı rol tablosuyla uyumlu sürüm seçilmelidir.
- Veritabanı yedeğinden geri yükleme ayrı kurtarma kararıdır; yedek sonrası satış/stok/kullanıcı verilerini kaybettirebilir.
- Canlı restore öncesinde ayrı ortamda restore kanıtı zorunludur.

## 10. Durdurma koşulları

Aşağıdakilerden biri varsa canlıya geçiş yapılmaz:
- JSON parse, dosya sayısı veya hash doğrulaması başarısız.
- İkinci şifreli kopya yok.
- İzole restore testi başarısız veya henüz yapılmamış.
- Auth UID eşleşmesinde eksik/çoklu kayıt var.
- Geçerli yönetici yok.
- Storage dosyaları doğrulanmamış.
- CI başarısız veya test edilen commit SHA değişmiş.
- Auth kurtarma kapsamı net değil.
- Canlı değişiklik için açık onay yok.

## 11. Güncel durum — 9 Aralık 2026

- PR #3: açık ve taslak; `main` dalına birleştirilmedi.
- Güncel doğrulanmış PR HEAD (belge güncellemesi öncesi): `f26fdbee46b4311182d587b9160ea7760c5c9aa9`.
- Bu HEAD için GitHub Actions CI #73 başarılı tamamlandı.
- CI sentetik Auth fixture'larıyla PostgreSQL 17 testidir; canlı Supabase Auth, PostgREST, SMTP/davet akışı veya gerçek Edge Runtime uçtan uca testi değildir.
- PostgreSQL dump dosyaları ve 22 Storage obje arşivi alındı; SQL hash'leri, Storage hash listesi, GZIP bütünlüğü ve public tablo COPY satır sayıları doğrulandı.
- JSON parse kontrolü, ikinci şifreli kopya ve izole restore testi henüz tamamlanmış sayılmaz.
- Canlı migration: uygulanmadı.
- Canlı Auth/rol/RLS/GRANT değişikliği: yapılmadı.
- Edge Function deploy: yapılmadı.
