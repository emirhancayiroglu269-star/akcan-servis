# 027d-54 – İlk yönetici adayının seçimi ve mevcut yönetici hesabının korunması

**Tarih:** 2026-12-09  
**Durum:** Kullanıcı kararı kaydedildi; canlı sistemde değişiklik yok.  
**Dal:** `docs/akcan-guvenlik-durum-027d`

## 1. Kullanıcı tarafından verilen karar

Kullanıcı, ROLE-002 hesabının (kişi adı gizlilik nedeniyle bu belgeden çıkarıldı) ilk yönetici olarak seçilmesini istemedi. Diğer hesap ROLE-001 ilk yönetici adayı olarak belirlendi.

## 2. Adayların hedef durumu

| Eski rol referansı | Auth referansı | Kullanıcı kararı | Uygulama öncesi koşul |
|---|---|---|---|
| ROLE-001 | AUTH-ea5f152a61 | İlk yönetici adayı | Hesap sahibi/UID doğrulaması ve yetkili onayı |
| ROLE-002 | AUTH-ec2f516170 | Ayrı yönetici hesabı olarak kalacak | Hesap sahibi/UID doğrulaması; mevcut yönetici yetkisini koruyan geçiş |

Anonim Auth referansları yalnızca önceki salt-okunur envanterdeki etiketlerdir; gerçek UID değildir.

## 3. Güvenlik notları

- Bu karar, ROLE-001'in gerçek hesap sahibinin doğrulandığı anlamına gelmez.
- ROLE-002'nin yönetici olarak kalması istenmektedir; bu nedenle geçişte rol kaybı yaşanmaması için her iki hesabın da doğrulanmış UID eşleştirmesi gerekir.
- İlk yönetici bootstrap işlemi yalnızca ROLE-001'in doğrulanmış Auth UID'si ile ve tek seferlik prosedürle yapılmalıdır.
- ROLE-002 için ayrı yönetici rol kaydı, UID eşleştirme onayı ve testlerden sonra planlanmalıdır.
- E-posta eşleşmesi tek başına kimlik kanıtı değildir.
- İlk yönetici seçimi normal kayıt akışına yetki eklemez.

## 4. Yapılmayan işlemler

- Canlı Auth hesabı, rol kaydı veya UID değiştirilmedi.
- Yönetici rolü atanmadı veya kaldırılmadı.
- SQL/migration, RLS, Edge Function veya deploy çalıştırılmadı.
- Ana branch'e yazılmadı.

## 5. Sonraki adım

ROLE-001 hesabının sahibi, kendi mevcut hesabıyla giriş yaparak hesabı kontrol ettiğini doğrulamalıdır. ROLE-002 için de aynı doğrulama yapılmalıdır. Doğrulamalar tamamlanmadan UID rol tablosuna kayıt veya bootstrap yapılmaz.
