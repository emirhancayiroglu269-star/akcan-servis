# ROLE-001 açık oturum kimliği teknik doğrulama kontrolü

**Durum:** Yalnızca bu özellik için main tabanlı dağıtım dalına uygulandı.  
**Dal:** `deploy/role-001-session-check`

## Kapsam

Ana geliştirme dalındaki 52 commit'in tamamı canlıya taşınmadı. Bu dağıtım dalı doğrudan `main` üzerinden açıldı ve yalnızca aşağıdaki değişiklikleri içerir:
- `index.html`: Ayarlar → Kullanıcılar alanına açık Supabase oturumunu Auth sunucusundan sorgulayıp ROLE-001 UID/e-posta eşleşmesini kontrol eden buton.
- `tests/auth-identity.test.js`: Kontrolün arayüzde ve kaynak kodunda bulunduğunu, UID/e-posta karşılaştırmasını ve token'ın ekrana basılmadığını denetleyen statik test.

## Güvenlik davranışı

- `sb.auth.getUser()` mevcut oturumu Supabase Auth sunucusunda yeniden doğrular.
- UID ve e-posta birlikte eşleşirse teknik eşleşme sonucu gösterilir.
- Eşleşme yoksa veya doğrulama başarısızsa hiçbir işlem yapılmaz.
- Şifre, access token veya refresh token gösterilmez.
- Bu ekran yalnızca kimlik eşleştirme kontrolüdür; yetkilendirme mekanizması değildir.
- Auth kullanıcısı, rol kaydı, veritabanı, RLS veya Edge Function değiştirilmez.

## Dağıtım sınırı

- Bu PR yalnızca `index.html` ve `tests/auth-identity.test.js` dosyalarını taşır.
- Supabase migration ve Edge Function değişiklikleri bu PR'ye dahil değildir.
- `main` dalındaki mevcut GitHub Actions iş akışı, yalnızca HTML/test değişikliği olduğu için Supabase fonksiyon deploy adımına herhangi bir fonksiyon adı vermemelidir.
- Test ve yayın sonucu, Actions tamamlanmadan başarılı sayılmaz.
