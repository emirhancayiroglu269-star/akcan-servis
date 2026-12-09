# 027d-51 — UID tabanlı rol ve RLS hedef mimarisi

Dal: `docs/akcan-guvenlik-durum-027d`

## Amaç ve sınır

Bu belge, AKCAN ERP'nin e-posta tabanlı rol modelinden Supabase Auth UID tabanlı role geçişi için hedef mimariyi tanımlar.

Bu aşamada:
- Yeni migration yazılmadı.
- SQL çalıştırılmadı.
- Supabase canlı projesine bağlanılmadı.
- Auth kullanıcıları, Edge Function veya secrets değiştirilmedi.
- Uygulama kodu değiştirilmedi.
- Main dalına merge veya deploy yapılmadı.

Ayrı bir veri koleksiyonu/alan envanteri çalışması bu adımda yapılmıyor. Bununla birlikte, mevcut tek `docs` tablosunun rol bazlı veri gizliliği sağlamaya elverişli olmadığı mimari kısıt olarak kabul ediliyor.

## 1. Mevcut yapıdan kaynaklanan zorunlu değişiklik

Şu anda uygulama kayıtları `docs(col, id, data)` yapısında tutuluyor. Uygulama `COLS` listesinde farklı kayıt grupları tanımlasa da veritabanında bunlar tek tabloya yazılıyor.

Mevcut 003 politikaları, `akcan_rol()` sonucu `yok` olmayan kullanıcıya:
- `docs` içindeki bütün satırları okuma,
- `ayarlar` dışındaki bütün satırları ekleme,
- `ayarlar` dışındaki bütün satırları güncelleme

izni veriyor.

Dolayısıyla yalnızca `akcan_rol()` fonksiyonunu UID ile değiştirmek yeterli değildir. Bir kullanıcı rolü doğru tanımlansa bile tek tablo üzerindeki geniş RLS politikası, hassas kayıtları ayırmaz.

## 2. Hedef kimlik ve rol modeli

Önerilen ayrı tablo: `public.akcan_kullanici_rolleri`

Hedef alanlar:
- `user_id uuid primary key references auth.users(id)`
- `rol text not null check (rol in ('yonetici','usta','kasiyer'))`
- `aktif boolean not null default true`
- `ad text`
- `created_at timestamptz not null default now()`
- `updated_at timestamptz not null default now()`
- `created_by uuid references auth.users(id)`

Kurallar:
1. Tek ve değişmez kimlik anahtarı Auth UID'dir.
2. E-posta rol anahtarı değildir; sadece iletişim/görüntüleme bilgisidir.
3. Kullanıcının yetkisi `auth.uid()` ile eşleşen aktif rol kaydından okunur.
4. Bilinmeyen rol, eksik kayıt, pasif kullanıcı veya Auth UID yokluğu daima yetkisiz sonuç verir.
5. İstemci `user_metadata` veya kendi gönderdiği JSON üzerinden rol belirleyemez.
6. Rol tablosuna normal kullanıcı doğrudan INSERT/UPDATE/DELETE yapamaz.
7. Rol okuma fonksiyonu yalnızca gerekli bilgiyi döndürür; tabloya genel erişim açılmaz.

## 3. İlk yönetici (bootstrap) süreci

İlk yönetici kurulumu normal kayıt/giriş akışından ayrılmalıdır.

- Sabit e-posta adresiyle her kurulumda otomatik yönetici ataması yapılmaz.
- İlk yönetici UID'si, doğrulanmış Auth hesabından ve ayrı, kontrollü kurulum adımıyla belirlenir.
- Bootstrap işlemi yalnızca bir kez çalışabilir ve tekrar çağrıldığında mevcut yöneticiyi değiştirmemelidir.
- İşlem öncesi Auth UID'nin doğru hesaba ait olduğu insan tarafından doğrulanmalıdır.
- Bootstrap tamamlandıktan sonra normal kullanıcı kayıt akışı kendiliğinden rol vermez.
- En az bir aktif yönetici kalması veritabanı tarafında yarış koşullarına dayanıklı şekilde korunmalıdır.

Bu adım için canlı ortamda herhangi bir UID veya e-posta varsayılmayacaktır.

## 4. Yetkilendirme fonksiyonları

Hedefte tek bir merkezi rol okuma fonksiyonu kullanılabilir:
- `akcan_rol()`: çağıranın UID'si için aktif rolü döndürür; aksi halde `yok`.
- Gerekirse `akcan_yonetici_mi()` gibi dar kapsamlı yardımcı fonksiyonlar.
- Fonksiyonlar `SECURITY DEFINER` olacaksa sabit `search_path`, en düşük sahiplik/yetki, açık EXECUTE izinleri ve RLS ile etkileşim ayrıca incelenir.
- Rol fonksiyonu kendi rol tablosuna erişirken RLS recursion oluşturmamalıdır. Bu davranış izole testle kanıtlanmadan migration kabul edilmez.

## 5. Veri erişim mimarisi kararı

**Önerilen tercih: hassas veri alanlarını ayrı tablolara taşımak.**

- Operasyonel kayıtlar ve finansal/hassas kayıtlar aynı geniş erişimli tabloda tutulmamalı.
- Usta ve kasiyerin ihtiyaç duyduğu servis/satış görünümü, gerekli alanları döndüren kontrollü view veya RPC ile sağlanmalı.
- Alış maliyeti, kâr, finansal raporlar, müşteri bakiyeleri ve yönetim ayarları ayrı erişim sınırlarında tutulmalı.
- View'ların güvenlik davranışı ve fonksiyonların çağıran yetkisi açıkça belirlenmeli; view/RPC RLS'yi dolanma aracı olmamalı.
- Genel `docs` tablosu için eski geniş politikalar, veriler güvenli hedef yapıya taşınmadan kaldırılıp yerine dar kapsamlı politikalar konulmadan geçiş tamamlanmış sayılmaz.

Mevcut uygulamanın `docs` tablosunu kullanmaya devam etmesi gerekiyorsa, alternatif olarak her koleksiyon için ayrı yetki kontrolü yapan dar kapsamlı sunucu RPC katmanı değerlendirilebilir. Ancak bu seçenek, tabloya doğrudan erişimi kapatmadan güvenli kabul edilemez.

## 6. Rol matrisi — hedef davranış

| İşlem/veri alanı | Yönetici | Usta | Kasiyer |
|---|---|---|---|
| İş emirleri | Tam yetki | İş için gerekli erişim | İş için gerekli erişim |
| Araç ve servis bilgileri | Tam yetki | Gerekli erişim | Gerekli erişim |
| Stok miktarı ve ürün bilgisi | Tam yetki | Gerekli erişim | Gerekli erişim |
| Hızlı satış ve tahsilat | Tam yetki | İzin yok/iş gereğine göre sınırlı | Gerekli erişim |
| Kasa | Tam yetki | İzin yok | Sınırlı erişim |
| Alış maliyetleri ve kâr | Tam yetki | İzin yok | İzin yok |
| Müşteri bakiyesi ve finansal rapor | Tam yetki | İzin yok | İzin yok |
| Kullanıcı/rol yönetimi | Tam yetki | İzin yok | İzin yok |
| Sistem ve entegrasyon ayarları | Tam yetki | İzin yok | İzin yok |

Bu tablo hedef politika taslağıdır. Özellikle usta/kasiyerin tahsilat ve müşteri ekranlarında hangi alanlara ihtiyaç duyduğu, uygulama iş kurallarıyla ayrıca netleştirilmeden SQL'e dönüştürülmemelidir.

## 7. Geçiş sırası ve geri dönüş güvenliği

1. Hedef rol tablosu ve fonksiyonları izole test ortamında hazırlanır.
2. Auth UID ↔ mevcut e-posta rol kaydı eşleştirmesi salt okunur raporla çıkarılır; belirsiz eşleşme otomatik taşınmaz.
3. UID rol tablosu geçici olarak oluşturulur; eski rol fonksiyonu henüz kaldırılmaz.
4. İlk yönetici UID'si kontrollü bootstrap ile atanır.
5. Yeni UID rol fonksiyonu ve RLS testleri anon, yetkisiz authenticated, usta, kasiyer ve yönetici kullanıcılarıyla çalıştırılır.
6. Hassas verilerin ayrı erişim sınırlarına taşınması ve eski `docs` erişimlerinin kapatılması tamamlanır.
7. Frontend ve Edge Function UID sözleşmesine geçirilir.
8. Tüm testler geçtikten sonra eski e-posta rol modeli kaldırılır.
9. Canlı geçiş ayrı bakım penceresi, yedek, doğrulama ve açık kullanıcı onayıyla yapılır.

Rollback planı, eski geniş `docs` politikalarını tekrar açarak güvenlik açığı oluşturmamalıdır. Eski role dönmek gerekirse güvenli ve kısıtlı erişim davranışı korunmalıdır.

## 8. Kabul testleri

- Oturum yok: rol `yok`, tüm özel veri sorguları reddedilir.
- Authenticated ama rol kaydı yok: rol `yok`.
- Pasif UID: rol `yok`.
- Usta: maliyet, kâr, bakiye ve finansal raporları doğrudan API ile okuyamaz/değiştiremez.
- Kasiyer: maliyet, kâr, bakiye ve finansal raporları doğrudan API ile okuyamaz/değiştiremez; yalnızca tanımlanmış kasa/satış işlemlerini yapabilir.
- Yönetici: tanımlı yönetim işlemlerini yapabilir.
- İstemci payload'ına `rol: yonetici` eklemek yetki kazandırmaz.
- Kullanıcı kendi rolünü veya başka kullanıcının rolünü değiştiremez.
- Son aktif yönetici devre dışı bırakılamaz.
- Kullanıcı rolü kaldırılınca sonraki isteklerde erişim anında kesilir.
- Doğrudan tablo erişimi, RPC, Edge Function ve frontend davranışı aynı yetki matrisine uyar.
- E-posta değişse bile UID rolü korunur; aynı e-posta ile başka UID yetki devralamaz.

## Bu aşamanın sonucu

Bu belge migration değildir; uygulamaya alınacak SQL içermez. UID tabanlı rol modeli ve RLS için hedef mimariyi ve kabul kriterlerini sabitler.

**Migration yazımına geçiş kapısı:** Önce mevcut Auth kullanıcılarının UID eşleşmesi doğrulanmalı, ilk yönetici bootstrap yöntemi kesinleştirilmeli ve `docs` tablosundaki hassas verilerin güvenli erişim sınırı kararlaştırılmalıdır. Bu kapılar tamamlanmadan canlı migration uygulanmamalıdır.
