# 027d-54 – İlk yönetici hesabı seçim kararı

**Tarih:** 2026-12-09  
**Proje:** akcan-servis  
**Dal:** docs/akcan-guvenlik-durum-027d

## Kullanıcı kararı

Kullanıcı, belirli bir kişiye ait hesabın (kişi adı gizlilik nedeniyle bu belgeden çıkarıldı) ilk yönetici olarak seçilmemesini; diğer hesabın ilk yönetici adayı olmasını belirtti.

Önceki salt-okunur envanterde bu diğer hesap:
- Eski rol referansı: `ROLE-002`
- Anonim Auth referansı: `AUTH-ec2f516170`
- Eski rol: `yonetici`
- Envanterde görünen eski kayıt adı: (gizlilik nedeniyle çıkarıldı)

Buna göre `ROLE-002 / AUTH-ec2f516170` ilk yönetici kurulumu için **seçilmiş aday** olarak işaretlenmiştir. `ROLE-001` ilk yönetici adayı değildir.

## Güvenlik ve uygulama durumu

Bu karar, rolün canlı sistemde atandığı anlamına gelmez.

Henüz yapılmadı:
- Hesap sahibinin oturum açarak kimlik/hesap sahipliği doğrulaması
- Sunucu tarafında Auth UID teyidi
- UID rol tablosuna kayıt
- İlk yönetici bootstrap işlemi
- Eski rol listesinin değiştirilmesi veya kaldırılması
- Herhangi bir SQL yazma işlemi, migration, Edge Function veya deploy

## Devam koşulları

1. Seçilmiş aday kendi kontrolündeki mevcut hesapla giriş yaparak hesap sahipliğini doğrular.
2. Sunucu tarafında doğrulanmış oturum UID'sinin envanterdeki `AUTH-ec2f516170` hesabına karşılık geldiği teyit edilir.
3. İlk yönetici bootstrap işlemi test ortamında tek kullanımlı ve atomik biçimde test edilir.
4. Canlı rol ataması için ayrıca açık onay alınır.

**Sonuç:** Kullanıcının seçimi kaydedildi; canlı yetki değişikliği yapılmadı.
