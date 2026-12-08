# 027d-26 — UID tabanlı atomik kullanıcı yönetimi tasarımı

**Tarih:** 9 Aralık 2026  
**Dal:** docs/akcan-guvenlik-durum-027d  
**Durum:** Uygulama öncesi tasarım ve test sözleşmesi. Migration/Edge kodu değildir.

## 1. Amaç ve sınırlar

Bu belge, 027d-25 denetiminde kaynakla doğrulanan kullanıcı yönetimi sorunları için güvenli hedef davranışı tanımlar. Hedef işlemler: kullanıcı ekleme, mevcut hesabı onaylı UID'ye bağlama, rol değiştirme, kullanıcıyı devre dışı bırakma/çıkarma ve acil kurtarma.

**Değişiklik yapılmayan sınırlar:**
- Canlı Supabase'e bağlanılmaz; SQL/migration uygulanmaz.
- Edge Function deploy edilmez; Auth kullanıcı/rol verisi değiştirilmez.
- main dalına merge yapılmaz.
- Mevcut iki yönetici hesabı silinmez, rolü düşürülmez veya UID'si varsayılmaz.
- Önceki notlarda adı geçen e-posta adresleri, mevcut iki yöneticinin tam UID kimliği olarak kabul edilmez. İki hesabın UID'si yalnızca güvenli, onaylı Auth envanterinden doğrulanmalıdır.

## 2. Hedef kimlik modeli

Yetkinin ana anahtarı Auth UID olmalıdır. E-posta iletişim/oturum niteliği taşır; tek başına kullanıcı kimliği veya rol kanıtı sayılmaz.

Önerilen kavramsal kayıt:

| Alan | Amaç | Kural |
|---|---|---|
| auth_uid | Supabase Auth kullanıcısının değişmez kimliği | NOT NULL, UNIQUE |
| email_snapshot | Bağlama anındaki e-posta | Bilgi/denetim; tek başına yetki vermez |
| role | yonetici, usta, kasiyer | CHECK allowlist |
| status | pending, active, disabled, removed | Yalnızca açık geçişler |
| created_at, updated_at | Sunucu zamanları | İstemci belirleyemez |
| created_by_uid, updated_by_uid | İşlemi yapan UID | JWT'den sunucu belirler |
| version | İyimser eşzamanlılık kontrolü | Her değişiklikte artar |

Bu tablo henüz repo şeması değildir. İsimler kavramsal olup mevcut docs JSONB modeli, RLS ve uygulama sorguları incelenmeden migration olarak kullanılmamalıdır.

### Kimlik bağlama akışı

1. Yönetici, davet edilecek e-posta ve rolü seçer; sistem rastgele davet/bağlama kimliği üretir.
2. Davet e-posta adresine gönderilir. Davet token'ı tek kullanımlık, kısa ömürlü, sunucu tarafında hash olarak saklanmış olmalıdır.
3. Davet edilen kişi Supabase Auth üzerinden doğrulanmış oturum açar.
4. Sunucu, token + oturum UID + Auth e-posta doğrulamasını aynı transaction içinde kontrol eder.
5. UID başka hesaba bağlı değilse davet UID'ye bağlanır ve active yapılır.
6. E-posta değişikliği otomatik UID değişikliği oluşturmaz. UID sabit kalır; e-posta snapshot kontrollü olarak güncellenir.
7. Token tekrar kullanılamaz; süre dolması/iptal ve yeniden davet akışları tanımlanır.

**Mevcut Auth hesabı zaten varsa:** createUser hata mesajı üzerinden rol ataması yapılmaz. Auth Admin API ile gerçek UID bulunur; ancak UID'nin davet edilen kişiye ait olduğu kanıtlanmadan yetki verilmez. En güvenli akış, mevcut hesabın kendi oturumuyla tek kullanımlık daveti kabul etmesidir.

## 3. Atomik yönetici işlemleri

Tüm rol yönetimi işlemleri tek bir DB transaction/RPC kapısından geçmelidir. Edge Function yalnızca kimliği doğrular, istek biçimini doğrular ve kontrollü RPC'yi çağırır. Yetki kararı yalnızca Edge Function/UI katmanında kalmamalıdır.

### Ortak işlem kuralları

- Çağıran UID, doğrulanmış JWT sub claim'inden alınır; istemciden gelen actor_uid kabul edilmez.
- Yönetici rolü ve aktif durum DB içinde kontrol edilir.
- Hedef kullanıcı UID ile belirlenir; e-posta üzerinden hedef arama yapılmaz.
- İstemcinin gönderdiği rol allowlist dışında ise reddedilir.
- Beklenen version ile mevcut sürüm eşleşmiyorsa çakışma hatası verilir; sessizce son yazan kazanmaz.
- Son aktif yöneticinin devre dışı bırakılması/rolünün düşürülmesi reddedilir.
- Sahip rolü normal yönetici rol değişikliğiyle devredilemez.
- Tüm değişiklikler denetim kaydına eklenir; denetim kaydı istemci tarafından yazılamaz veya değiştirilemez.
- İstek kimliği/idempotency anahtarı tekrar gönderilen aynı işlemin iki kez uygulanmasını engeller.
- RPC EXECUTE izinleri PUBLIC ve anon için kapalı; yalnızca gerekli çağıran rol için açık olmalıdır. Fonksiyonun kendi içinde UID/rol kontrolü yine zorunludur.
- SECURITY DEFINER kullanılırsa sabit search_path, tam nitelikli tablo/fonksiyon adları, dar owner ve açık EXECUTE grant zorunludur.

### İşlem sözleşmeleri

| İşlem | Girdi | Atomik DB davranışı |
|---|---|---|
| Davet oluştur | E-posta, rol, idempotency key | Yönetici doğrula; bekleyen daveti oluştur; mevcut aktif UID'ye ikinci rol kaydı açma |
| Daveti kabul et | Tek kullanımlık token | Token hash/süre/iptal; JWT UID ve doğrulanmış e-posta; UNIQUE UID; atomik active |
| Rol değiştir | Hedef UID, yeni rol, expected version | Yönetici doğrula; hedef active; son yönetici/sahip kuralları; version CAS; audit |
| Devre dışı bırak | Hedef UID, expected version | Yönetici doğrula; son yönetici/sahip koruması; status disabled; audit |
| Yeniden etkinleştir | Hedef UID, expected version | Yönetici doğrula; davet/kimlik bağlama koşullarını tekrar doğrula; active |
| Sahip kurtarma | Önceden tanımlı kurtarma onayı | Normal yönetici RPC'sinden ayrı, çok adımlı ve denetimli prosedür |

## 4. Auth Admin API ile DB atomikliği

Auth Admin API işlemleri ve Postgres transaction tek bir atomik transaction değildir. Bu nedenle kullanıcı silme işlemi için "önce Auth sil, sonra rol kaydını yaz" veya ters sıralama güvenli atomiklik sağlamaz.

**Önerilen yaklaşım:**
1. DB'de hedefi disabled/pending_removal durumuna al ve işlem kaydı aç.
2. Uygulama erişimini DB'de anında reddet.
3. Auth Admin API işlemini Edge Function üzerinden UID ile yap.
4. Sonucu DB'ye idempotent şekilde kaydet; başarılıysa removed, başarısızsa auth_action_failed gibi görünür ara durum.
5. Yeniden deneme aynı işlem kimliğiyle yapılır; ikinci silme güvenli biçimde "zaten silinmiş" olarak tamamlanır.
6. Periyodik uzlaştırma Auth UID durumu ile uygulama kullanıcı kaydını karşılaştırır; otomatik rol yükseltmez.

Bu modelde erişimi kesmek, Auth kullanıcısını silmekten önce DB durumunu kapatarak sağlanır. Auth silme başarısız olsa bile uygulama rolü devre dışı kalır.

## 5. Mevcut iki yönetici için geçiş ve kilitlenme önleme

Geçişin ilk adımı hiçbir rolü veya Auth hesabını değiştirmeden salt-okunur envanterdir:

- Auth kullanıcılarının UID, e-posta doğrulama durumu ve hesap durumunu güvenli ortamda çıkar.
- Kullanıcı listesi JSONB kaydını ve mevcut rol dağılımını yedekle.
- Mevcut iki yönetici hesabını ayrı ayrı oturum açma testiyle doğrula.
- Her iki hesabın Auth UID'sini Auth kaynağından doğrula; e-posta eşleşmesinden tahmin etme.
- İki yönetici için UID bağlama onayını ayrı ayrı al; ikinci yöneticiyi birinci yöneticinin e-posta alanından türetme.
- İki UID de yeni modele bağlanıp her ikisiyle yönetici erişimi test edilmeden eski akcan_rol() fonksiyonunu kaldırma.
- Geri dönüş planı eski e-posta tabanlı fonksiyona körlemesine dönmek olmamalı; 009'un herkese yönetici veren eski davranışı hiçbir koşulda geri getirilmemeli.
- Acil kurtarma kimliği/işlemi ayrı onay ve kayıt gerektirir; günlük yönetici RPC'siyle aynı yetki yolunu paylaşmamalıdır.

## 6. Edge Function hedef sözleşmesi

kullanici-yonet yeni sürümü için:

- Bearer token yok/geçersiz → 401.
- UID ile DB'de aktif yönetici değil → 403.
- E-posta/rol/işlem biçimi geçersiz → 400.
- UID hedefi bulunamadı → 404.
- expected version çakışması → 409.
- Auth Admin API hatası → işlem kimliği ve güvenli hata koduyla 502/503; secret, token, Auth response gövdesi veya kişisel veri döndürülmez.
- Başarılı yanıt yalnızca gerekli alanları döndürür: işlem kimliği, hedef UID'nin maskelenmiş gösterimi, yeni rol/durum ve version.
- Kullanıcı listesi veya Auth kullanıcı kayıtları topluca endpoint yanıtına eklenmez.
- CORS allowlist, gerçek uygulama origin'leriyle sınırlandırılır; * varsayılan bırakılmaz.
- Hata mesajları doğrudan Supabase/Auth sağlayıcısının iç metnini kullanıcıya yansıtmaz.
- createUser/delete işlemleri e-posta string'iyle değil UID ve tek kullanımlık davet akışıyla yönetilir.

## 7. Gerekli testler ve kabul ölçütleri

### Yetki ve kimlik
- Anonim, kasiyer, usta ve disabled kullanıcı yönetim RPC'sini çağıramaz.
- Aktif yönetici yalnızca izinli işlemleri yapabilir.
- JWT sub başka, body'deki UID başka ise body UID'si actor olarak kullanılmaz.
- E-posta değişimi aynı UID'nin rolünü korur; farklı UID aynı e-postayı kullanarak rol devralamaz.
- Aynı UID'ye ikinci aktif rol kaydı UNIQUE kısıtıyla reddedilir.

### Eşzamanlılık ve bütünlük
- İki yönetici aynı kullanıcıyı aynı version ile değiştirirse yalnızca biri başarılı olur; diğeri 409 alır.
- İki ayrı kullanıcı değişikliği birbirinin verisini ezmez.
- Aynı idempotency key tekrarlanırsa aynı sonuç döner, işlem ikinci kez uygulanmaz.
- Son yönetici devre dışı bırakılamaz/rolü düşürülemez.
- Sahip rolü normal yönetici tarafından değiştirilemez.

### Auth–DB geçişleri
- Auth Admin API timeout/500/başarılı ama DB yanıt kaybı senaryolarında işlem durumu uzlaştırılabilir.
- Auth hesabı silinmiş ama DB kaydı active ise uzlaştırma otomatik rol vermeden disabled durumuna getirir.
- İlk 1000 Auth kullanıcısı dışındaki UID hedefleme sorunsuz çalışır; e-posta ile sayfalı tarama gerekmemelidir.
- Eski kullanıcı yönetimi Edge sürümü yeni DB sözleşmesiyle uyumsuzsa deploy/migration geçişi durur.

### Operasyon
- İki mevcut yönetici de yeni modelle giriş yapabilir.
- Günlük satış, tahsilat, stok, servis emri, kasa ve BizimHesap akışları etkilenmez.
- Rol yönetimi geçici olarak kapalıyken günlük ERP işlemleri devam eder.
- Rollback, kimlik bağlarını kaybetmeden veya eski açık yetki davranışını geri getirmeden yapılabilir.

**Kabul:** Yukarıdaki testler otomatikleştirilip kanıtları saklanmadan uygulama hazır sayılmaz.

## 8. Açık kararlar / kaynak gereksinimleri

Aşağıdakiler mevcut GitHub kaynaklarından tek başına kesinleştirilemediği için SQL tasarımına geçmeden önce doğrulanmalıdır:

1. Uygulamanın Auth kullanıcı listesi ve davet akışı bugün nasıl çalışıyor?
2. docs(ayarlar/kullanicilar) kaydını okuyan tüm UI/Edge/cron fonksiyonları hangileri?
3. akcan_rol() kullanan tüm SQL fonksiyonları, RLS policy'leri ve Edge Function'lar hangileri?
4. Mevcut iki yöneticinin doğrulanmış Auth UID'leri ve kurtarma iletişim yöntemi nedir?
5. Supabase Auth davet/SMTP/redirect URL yapılandırması nedir?
6. 011–013 migration'larının gerçek kaynakları ve geri dönüş dosyaları nerede?
7. docs tablosunun unique constraint, RLS, grants ve trigger sırası nedir?

Bu sorular yanıtlanmadan 025/026 migration veya Edge Function kodu üretilmemelidir.

## 9. Bu aşamada yapılmayanlar

- SQL migration ve Edge Function kodu yazılmadı.
- Test çalıştırılmadı.
- Auth kullanıcıları/rolleri değiştirilmedi.
- Supabase'e bağlanılmadı.
- Deploy veya merge yapılmadı.

**Sonuç: DESIGN READY / IMPLEMENTATION NOT READY.** Bir sonraki aşama 027d-27: uygulamadaki kullanıcı yönetimi çağrı noktalarının ve akcan_rol() bağımlılıklarının kaynak envanteri; bu envanter olmadan geçiş SQL'i yazılmamalı.
