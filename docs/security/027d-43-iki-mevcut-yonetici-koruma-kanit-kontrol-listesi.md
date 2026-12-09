# 027d-43 — İki mevcut yönetici hesabı koruma ve kanıt kontrol listesi

**Tarih:** 9 Aralık 2026  
**Dal:** `docs/akcan-guvenlik-durum-027d`  
**Durum:** Kanıt toplama şablonu; kullanıcı hesabı sorgusu veya giriş testi değildir.

## 1. Değişmez gereksinim

AKCAN ERP'deki iki mevcut yönetici hesabı korunacaktır. Bu belge hesapların e-posta/UID değerlerini içermez; kimlikleri tahmin etmez ve hesaplara dokunmaz. Her yönetici ayrı ayrı doğrulanmadan rol kaynağı geçişi veya eski rol yolunun kaldırılması önerilemez.

## 2. Ayrı ayrı kanıtlanması gerekenler

| Kanıt ID | Yönetici A | Yönetici B | Kabul koşulu |
|---|---|---|---|
| ADM-E01 — Auth UID kaynağı | Bekliyor | Bekliyor | UID, yetkili Auth envanterinden alınmış; e-postadan türetilmemiş |
| ADM-E02 — E-posta doğrulama durumu | Bekliyor | Bekliyor | Auth kaydındaki doğrulama durumu kanıtlı |
| ADM-E03 — Uygulama rol eşlemesi | Bekliyor | Bekliyor | Tam olarak ilgili UID'ye active/yonetici atanmış |
| ADM-E04 — Ayrı oturum testi | Bekliyor | Bekliyor | Her hesapla bağımsız oturum açılmış |
| ADM-E05 — Yönetici işlem testi | Bekliyor | Bekliyor | Salt-okunur güvenli ekran/izin kontrolü ve test ortamında izinli yönetim senaryosu |
| ADM-E06 — Son yönetici koruması | Bekliyor | Bekliyor | Tek aktif yönetici kaldığında düşürme/devre dışı bırakma reddediliyor |
| ADM-E07 — Geri dönüş | Bekliyor | Bekliyor | Hata halinde iki hesabın da erişimi korunuyor; fail-open yok |

Bu sohbet oturumunda ve 027d-41–43 çalışmasında bu kanıtların hiçbiri yeniden sorgulanmadı. Önceki dokümanlardaki UID/e-posta envanteri raporları canlıya ait güncel kanıt yerine geçmez.

## 3. Geçiş öncesi işlem sırası

1. Kullanıcı tarafından ayrıca izin verilen ortam ve veri kapsamını yazılı olarak belirle.
2. Auth UID'leri yalnızca yetkili kaynakta oku; sırları, token'ları veya parola bilgilerini kopyalama.
3. Her iki hesabı ayrı ayrı eşleştir; bir hesabın başarılı testi diğerinin kanıtı sayılmaz.
4. UID → app_users rol/status eşlemesini dry-run raporunda göster; hiçbir satırı yazma.
5. İki hesap için ayrı giriş ve gerekli yönetici erişim testlerini yap.
6. Son yönetici ve eşzamanlı değişiklik senaryolarını sentetik test kullanıcılarıyla test et.
7. Herhangi bir UID belirsiz, e-posta çakışmalı veya rol kaynağı çelişkili ise dur.
8. Kullanıcıdan ayrıca onay almadan Auth, rol, migration, deploy veya canlı ayar değişikliği yapma.

## 4. Güvenlik

- E-posta eşleşmesi UID sahipliğini kanıtlamaz.
- İki yönetici UID'si dokümana, istemciye veya public konfigürasyona sabit yazılmaz.
- Yönetici hesapları test fixture'ı olarak kopyalanmaz; izole testlerde sentetik A1/A2 hesapları kullanılır.
- Geçici parola paylaşımı veya e-posta doğrulamasını atlama kabul edilmez.
- Kurtarma/sahip hesabı sıradan kullanıcı yönetimi endpoint'inden devredilmez.

## 5. Kabul / durdurma

**Kabul:** Her iki hesap için E01–E07 ayrı ayrı kanıtlı, test kayıtları redakte edilmiş, erişim devamlılığı kanıtlanmış olmalı.

**Durdur:** UID belirsizliği, aynı e-postaya bağlı birden çok UID, eksik doğrulama, iki hesaptan birinin erişim kaybı, migration drift veya rollback belirsizliği.

**Mevcut sonuç:** İki mevcut yöneticinin korunması tasarım koşulu olarak tanımlıdır; gerçek UID ve giriş doğrulaması yapılmamıştır.
