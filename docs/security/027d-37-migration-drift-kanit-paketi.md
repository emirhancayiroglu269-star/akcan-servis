# 027d-37 — Canlı migration drift kanıt paketi ve uzlaştırma karar tablosu

**Tarih:** 9 Aralık 2026  
**Dal:** `docs/akcan-guvenlik-durum-027d`  
**Durum:** Mevcut kanıtların düzenlenmesi; canlı sorgu veya migration uygulaması değildir.

## 1. Kanıtın kapsamı

027d-29 ve 027d-31 salt-okunur denetim kayıtları ile repo migration dosyaları karşılaştırılmıştır. Canlı Supabase migration geçmişinde 12 kayıt bulunduğu; repo dalında 001–015 arasında 15 migration dosyası bulunduğu kaydedilmiştir. Canlı migration SQL içeriği/checksum'ları elde edilmediğinden birebir hash eşlemesi yapılmış değildir.

## 2. Canlı migration envanteri

| Canlı sürüm | Canlı adı | Repo karşılığı | Karar |
|---|---|---|---|
| 20261117142119 | akcan_servis_init | 001_akcan_servis.sql | Güçlü amaç eşleşmesi; checksum yok |
| 20261117142138 | akcan_gizli_ayarlar | Bulunamadı | Kaynak/SQL kanıtı eksik |
| 20261117142352 | akcan_cron | Kesin dosya eşleşmesi yok | Kaynak/SQL kanıtı eksik |
| 20261117180933 | akcan_bh_ekstre | 002_bh_hareket.sql | Güçlü amaç eşleşmesi; checksum yok |
| 20261117193530 | akcan_bh_hareket_cron | 002_bh_hareket.sql | Güçlü amaç eşleşmesi; checksum yok |
| 20261117195321 | akcan_roller | 003_roller.sql | Canlı akcan_rol gövdesi eski davranışla eşleşiyor |
| 20261117201944 | akcan_maliyet_koruma | 004_maliyet_koruma.sql | Güçlü amaç eşleşmesi; checksum yok |
| 20261117202906 | akcan_alislar | 005_alislar.sql | Dosyada executable SQL eksik/yalnız yorum; kaynak bulunmalı |
| 20261117203444 | akcan_fonksiyon_yetkileri | 006_fonksiyon_yetkileri.sql | akcan_simdi_esitle gövdesiyle amaç eşleşmesi |
| 20261118053609 | akcan_yedek | 007_yedek.sql | Cron mevcut; bucket/nesne checksum kanıtı eksik |
| 20261118053903 | akcan_stok_gunluk | 008_stok_cikis.sql | Stok işleviyle olası eşleşme; birebir değil |
| 20261118070509 | akcan_stok_cikis | 008_stok_cikis.sql | Aynı repo dosyasıyla ikinci canlı migration; kaynak ayrımı gerekli |

## 3. Repo'da bulunan fakat canlı migration geçmişinde görünmeyen dosyalar

| Repo dosyası | İçerik / beklenen nesne | Canlı denetimdeki sonuç | Karar |
|---|---|---|---|
| 009_guvenlik_yonetici.sql | Fail-closed akcan_rol | Canlı fonksiyon eski 003 fallback davranışında | Canlıya uygulanmış değil; bloklu |
| 010_bh_kilit.sql | bh kilit/yama ve alan koruma trigger'ı | İlgili nesneler katalogda yok | Uygulanma kanıtı yok; bloklu |
| 011_bh_yetki.sql | BizimHesap belge yetki trigger'ı | İlgili nesne katalogda yok | Uygulanma kanıtı yok; bloklu |
| 012_tahsilat_yetki.sql | Tahsilat koruma | İlgili nesne katalogda yok | Uygulanma kanıtı yok; bloklu |
| 013_belge_kimlik_koruma.sql | Belge kimlik koruması | İlgili nesne katalogda yok | Uygulanma kanıtı yok; bloklu |
| 014_bh_belirsiz.sql | Belirsiz BizimHesap işlem koruması | İlgili nesne katalogda yok | Uygulanma kanıtı yok; bloklu |
| 015_bh_ekleme_koruma.sql | Ekleme koruması | İlgili nesne katalogda yok | Uygulanma kanıtı yok; bloklu |

“Canlı geçmişte yok” tek başına hiçbir zaman dosyanın hiç çalıştırılmadığını kesin kanıtlamaz; katalog nesneleri, canlı history ve migration kaynakları birlikte uzlaştırılmalıdır.

## 4. Eksik kanıt listesi

Dağıtım kapısını açmak için aşağıdakiler gerekir:
1. Her 12 canlı migration için uygulanan SQL kaynağı veya güvenilir release artifact'i.
2. Uygulanan SQL'in checksum/hash'i ve Supabase migration version kaydıyla bağı.
3. 20261117142138 `akcan_gizli_ayarlar` kaynağı; `akcan_gizli` tablosunun oluşturulma/izin SQL'i.
4. 20261117142352 `akcan_cron` kaynağı; cron job tanımları ve secret referansları (secret değerleri değil).
5. 20261117202906 `akcan_alislar` executable SQL kaynağı.
6. 20261118053903 ve 20261118070509 stok migration'larının ayrı ayrı SQL kaynakları.
7. 007 yedek migration'ı için bucket policy/metadata kaynakları.
8. Repo migration dosyalarının hangi commit ve release ile canlıya gönderildiği.
9. Herhangi bir manuel SQL değişikliğinin kayıtları.

Secret değerleri, service-role anahtarları, JWT veya parola bu kanıt paketine alınmamalıdır. Yalnızca secret adları/varlık durumu ve güvenli metadata kullanılabilir.

## 5. Uzlaştırma kararları

- **Eksik kaynak varsa:** migration yeniden oluşturulup canlıya uygulanmaz; BLOKLU.
- **Checksum farklıysa:** fark açıklanıp ayrı migration/repair planı tasarlanmadan devam edilmez.
- **History kaydı eksik ama nesneler varsa:** migration history elle yazılmaz; önce gerçek SQL ve nesne kökeni doğrulanır.
- **History kaydı var ama beklenen nesne yoksa:** drift/manuel silme ihtimali araştırılır; dosya tekrar çalıştırılmaz.
- **İki canlı migration bir repo dosyasına eşleniyorsa:** birebir eşleşme iddiası yapılmaz; iki kaynak SQL ayrı bulunur.
- **Repo migration uygulanacaksa:** önce izole testte temiz kurulum ve mevcut canlı şema simülasyonu üzerinde prova; sonra açık kullanıcı onayı.

## 6. Şu anki karar

**Dağıtım kapısı kapalıdır.** Migration kaynakları/checksum'ları tam değil. 009–015 dosyaları canlıya topluca gönderilemez. 003 fail-open davranışı ayrıca kritik risk olarak kalır; ancak canlı rol fonksiyonu için düzeltme, iki yönetici UID'si ve geri dönüş provası tamamlanmadan yapılmamalıdır.

Bu belge yalnızca mevcut denetim kayıtlarını düzenler. Yeni canlı sorgu, SQL, migration, Auth, Edge, deploy veya main merge yapılmadı.

## 7. Sonraki aşama

**027d-38 — Güvenli uygulama öncesi karar/onarım paketi:** 027d-30, 32, 35 ve 37'deki açık kararları tek bir onay tablosunda birleştir; her karar için risk, etki alanı, doğrulama, geri dönüş ve kullanıcı onayı gereksinimini göster. Teknik olarak güvenli biçimde dokümante edilemeyen adımları bloklu bırak.
