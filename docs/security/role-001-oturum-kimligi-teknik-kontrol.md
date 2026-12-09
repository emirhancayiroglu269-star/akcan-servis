# ROLE-001 ve ROLE-002 açık oturum kimliği teknik doğrulama kontrolü

**Durum:** ROLE-001 ve ROLE-002 için teknik oturum kimliği kontrolü PR #2 kapsamında hazırlanmıştır. ROLE-002 hesabının kullanıcı tarafından ROLE-002 olduğu teyit edilmiştir. Bu teknik eşleşme, uygulama içindeki rol kaydının veya yetkilerin doğrulandığı anlamına gelmez.
**Dal:** `feature/role-002-session-check`
**PR:** https://github.com/emirhancayiroglu269-star/akcan-servis/pull/2

## Kapsam

Değişiklikler `main` tabanlı ayrı geliştirme dalında tutulur. PR kapsamındaki dosyalar:
- `.github/workflows/pr-test.yml`: PR üzerinde sözdizimi ve otomatik testleri çalıştıran, dağıtım adımı içermeyen iş akışı.
- `index.html`: Ayarlar → Kullanıcılar alanında açık Supabase oturumunu Auth sunucusundan sorgulayıp ROLE-001 veya ROLE-002 UID/e-posta eşleşmesini kontrol eden buton.
- `tests/auth-identity.test.js`: Her iki hesap eşleştirmesini, UID/e-posta karşılaştırmasını ve token'ın ekrana basılmadığını denetleyen statik test.
- Bu belge: Kontrolün kapsamı ve güvenlik sınırları.

## Güvenlik davranışı

- `sb.auth.getUser()` mevcut oturumu Supabase Auth sunucusunda yeniden doğrular.
- UID ve normalize edilmiş e-posta birlikte eşleşirse ROLE-001 veya ROLE-002 teknik kimliği gösterilir.
- Bu eşleşme yalnızca oturum kimliği kontrolüdür; rol ataması, rol kaydı doğrulaması veya yetki kararı değildir.
- Eşleşme yoksa veya doğrulama başarısızsa hiçbir işlem yapılmaz.
- Şifre, access token veya refresh token gösterilmez.
- Auth kullanıcısı, rol kaydı, veritabanı, RLS veya Edge Function değiştirilmez.

## Test ve dağıtım sınırı

- PR'a özel iş akışı Node.js sözdizimi kontrollerini ve `npm test` komutunu çalıştırır.
- Bu iş akışında Supabase CLI, sırlar, migration, veritabanı/Auth değişikliği veya deploy adımı yoktur.
- Testlerin başarılı olması canlı ortamda dağıtım yapıldığı anlamına gelmez.
- PR'ın birleştirilmesi ve canlıya dağıtım ayrı onay ve işlemlerdir.
