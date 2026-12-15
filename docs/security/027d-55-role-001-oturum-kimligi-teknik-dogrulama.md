# 027d-55 – ROLE-001 açık oturum kimliği teknik doğrulama kontrolü

> **15.12.2026 güncellemesi:** Bu belgede anlatılan ilk sürüm, iki hesabın e-postasını ve tam UID'sini `index.html` içinde sabit olarak tutuyordu. Site herkese açık olduğu için bu liste kaldırıldı. Kontrol artık (1) `sb.auth.getUser()` ile oturumu sunucuda doğrular, (2) rolü sunucudaki UID → rol kaydından (`akcan_rol`, `private.akcan_user_roles`) okur, (3) sonucu kullanıcı listesindeki UID kaydıyla karşılaştırır ve UID'nin yalnız ilk 8 karakterini gösterir. Yetkilendirme zaten sunucuda UID ile yapılır; bu kontrol yalnız tanılama aracıdır. Testler: `tests/auth-identity.test.js`, `tests/t48-oturum-kimlik.test.js`.

**Tarih:** 2026-12-09  
**Durum:** Kod geliştirme dalına uygulandı; canlı uygulama doğrulaması ve deploy bekliyor.  
**Dal:** `docs/akcan-guvenlik-durum-027d`

## 1. Amaç

ROLE-001 hesabının sahibi, AKCAN uygulamasında kendi hesabıyla giriş yaptığını ve profil e-postasının kendisine ait olduğunu beyan etti. Ekran görüntüsünde uygulamanın kullanıcılar listesi ve sol alt köşedeki aktif kullanıcı adı da ROLE-001 ile tutarlı görünüyordu. Bunlar kullanıcı beyanı ve görsel destek sağlar; tek başına Auth UID kanıtı değildir.

## 2. Salt-okunur Auth envanteri

Canlı Supabase Auth envanterinde ROLE-001 ile eşleştirilmiş hesap için:
- E-posta: şirket e-posta hesabı (adres bu belgeden çıkarıldı)
- Auth UID: `feabf446…` (kısaltıldı; tam değer yalnız Supabase Auth ve `private.akcan_user_roles` içinde)
- E-posta doğrulaması mevcut.
- Son giriş kaydı 2026-12-09.
- Ban/silme kaydı yok.

Bu UID yalnızca Auth envanterindeki kayıt referansıdır; tarayıcı oturumu ile henüz karşılaştırılmış değildir.

## 3. Kod değişikliği

`index.html` içinde Ayarlar → Kullanıcılar bölümüne **Açık oturumu teknik olarak doğrula** kontrolü eklendi.

Kontrol:
1. Uygulamanın mevcut Supabase istemcisinde `sb.auth.getUser()` çağrısı yapar. Bu çağrı mevcut oturum JWT'sini Auth sunucusuna göndererek kullanıcıyı sunucu tarafında yeniden doğrular.
2. Dönen kullanıcı kimliğini ROLE-001 için envanterden alınan UID ile karşılaştırır.
3. E-posta ve UID ikisi birden eşleşirse başarılı; aksi durumda eşleşme yok sonucu verir.
4. Access token, refresh token veya şifre ekrana yazdırılmaz.
5. Hiçbir Auth kaydı, rol, tablo veya yetki değiştirilmez.

## 4. Test

`tests/auth-identity.test.js` eklendi. Test, uygulama içi scriptin sözdizimini ve doğrulama kontrolünün kritik koşullarını statik olarak denetler. GitHub Actions workflow'u bu dalda push olduğunda `npm test` çalıştıracak şekilde zaten yapılandırılmıştır. Workflow sonucu görülmeden testlerin geçtiği iddia edilmez.

## 5. Güvenlik sınırı ve sonraki adım

- Bu kontrol yalnızca hesap sahipliği eşleştirmesi için tanılama aracıdır; yönetici yetkilendirmesinin kaynağı olarak kullanılmaz.
- Rol yetkisi hâlâ mevcut uygulama/RLS mimarisine bağlıdır.
- Kod yalnızca `docs/akcan-guvenlik-durum-027d` dalına yazıldı.
- Ana branch'e merge, GitHub Pages yayını, Supabase Edge Function deploy, migration, SQL yazımı, Auth/rol değişikliği yapılmadı.
- Uygulamanın bu kontrolü içeren sürümü yayınlandıktan sonra ROLE-001 hesabı açıkken Ayarlar → Kullanıcılar bölümünden kontrol çalıştırılmalıdır.
- ROLE-002 için ayrıca kendi hesabıyla giriş ve aynı teknik doğrulama yapılmalıdır.
