# ROLE-001 ve ROLE-002 açık oturum kimliği teknik doğrulama kontrolü

**Durum:** ROLE-001/ROLE-002 teknik kimlik kontrolü; ayrı geliştirme dalında hazırlanıyor. ROLE-002 UID/e-posta çifti Supabase Auth kayıtlarından okundu; hesabın ROLE-002 iş rolü olduğu ayrıca uygulama sahibi tarafından teyit edilmelidir.  
**Dal:** `deploy/role-001-session-check`

## Kapsam

Ana geliştirme dalındaki 52 commit'in tamamı canlıya taşınmadı. Bu dağıtım dalı doğrudan `main` üzerinden açıldı ve yalnızca aşağıdaki değişiklikleri içerir:
- `index.html`: Ayarlar → Kullanıcılar alanına açık Supabase oturumunu Auth sunucusundan sorgulayıp ROLE-001 veya ROLE-002 UID/e-posta eşleşmesini kontrol eden buton.
- `tests/auth-identity.test.js`: Her iki hesap eşleştirmesini, UID/e-posta karşılaştırmasını ve token'ın ekrana basılmadığını denetleyen statik test.

## Güvenlik davranışı

- `sb.auth.getUser()` mevcut oturumu Supabase Auth sunucusunda yeniden doğrular.
- UID ve e-posta birlikte eşleşirse ROLE-001 veya ROLE-002 kimliği gösterilir. Bu eşleşme yalnızca teknik kimlik doğrulamasıdır; rol ataması veya yetki kararı değildir.
- Eşleşme yoksa veya doğrulama başarısızsa hiçbir işlem yapılmaz.
- Şifre, access token veya refresh token gösterilmez.
- Bu ekran yalnızca kimlik eşleştirme kontrolüdür; yetkilendirme mekanizması değildir.
- Auth kullanıcısı, rol kaydı, veritabanı, RLS veya Edge Function değiştirilmez.

## Dağıtım sınırı

- Bu PR yalnızca `index.html` ve `tests/auth-identity.test.js` dosyalarını taşır.
- Supabase migration ve Edge Function değişiklikleri bu PR'ye dahil değildir.
- `main` dalındaki mevcut GitHub Actions iş akışı, yalnızca HTML/test değişikliği olduğu için Supabase fonksiyon deploy adımına herhangi bir fonksiyon adı vermemelidir.
- Test ve yayın sonucu, Actions tamamlanmadan başarılı sayılmaz.
