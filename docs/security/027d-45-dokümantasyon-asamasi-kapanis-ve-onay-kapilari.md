# 027d-45 — Dokümantasyon aşaması kapanış ve kullanıcı onay kapıları

**Tarih:** 9 Aralık 2026  
**Dal:** `docs/akcan-guvenlik-durum-027d`  
**Baz commit:** `23c5d81c56d18febc7d65780d4199c6b0335a905`  
**Durum:** Dokümantasyon kapanış kontrolü; uygulama veya canlı değişiklik onayı değildir.

## 1. Bu beş çalışmanın çıktısı

| Çalışma | Çıktı | Durum |
|---|---|---|
| 027d-41 | Migration / trigger / policy / RPC statik envanteri | Hazır |
| 027d-42 | Rollback kaynak ve etki matrisi | Hazır; rollback içerikleri henüz tek tek doğrulanmadı |
| 027d-43 | İki mevcut yönetici için ayrı kanıt kontrol listesi | Hazır; hesap doğrulaması yapılmadı |
| 027d-44 | İstemci / Edge sürüm uyumluluk kapısı | Hazır; uygulama/test/deploy yapılmadı |
| 027d-45 | Dokümantasyon kapanış ve onay kapıları | Hazır |

## 2. Doğrulanmış repo kaynakları

- Dal ağacı: 128 yol, recursive tree yanıtı truncated değil.
- Migration kaynak dizini: 001–015.
- Geri dönüş kaynak dizini: 009–015.
- Kullanıcı yönetimi Edge Function: `supabase/functions/kullanici-yonet/index.ts`.
- İlgili istemci/izole test belgeleri: 027d-34–40.
- Dalın bu çalışmadan önceki HEAD'i: `23c5d81c56d18febc7d65780d4199c6b0335a905`.

GitHub API üzerinden commit geçmişi okunmuştur. GitHub uzak deposu, geliştiricinin yerel çalışma ağacının (working tree) temiz olup olmadığını göstermez; bu nedenle yerel uncommitted dosya durumu hakkında iddia yoktur.

## 3. Açık teknik engeller

1. Canlı migration SQL/checksum geçmişi repo ile uzlaştırılmadı.
2. Canlı fonksiyon/trigger/policy/ACL kataloğu bu çalışma sırasında sorgulanmadı.
3. 009–015 geri dönüş SQL dosyalarının içerik bazında eksiksizliği ve veri etkisi henüz tek tek doğrulanmadı.
4. İki mevcut yöneticinin UID ve ayrı oturum testi yapılmadı.
5. UID modeli için SQL/RPC/Edge/UI uygulaması ve testleri yapılmadı.
6. Üretim CORS origin listesi, davet sağlayıcısı/token ömrü ve sahip kurtarma prosedürü açık.
7. BizimHesap sync ve stok RPC rol kapsamı ürün kararı bekliyor.

## 4. Kullanıcı onayı gerektiren sonraki adımlar

| Adım | Neden ayrıca onay gerekir |
|---|---|
| Yerel/izole Supabase test ortamına bağlanma | Ortam erişimi ve veri kapsamı |
| Uygulama kodu değişikliği için ayrı kod dalı | Üretim davranışını değiştiren kod |
| SQL/migration taslağının hazırlanması | Bu aşamada yasaklanan kapsamın dışında ayrı görev |
| Herhangi bir SQL/migration çalıştırma/uygulama | Şema ve veri etkisi |
| Auth hesabı, rol veya ayar değişikliği | İki yöneticinin erişim riski |
| Edge Function deploy | API davranışının canlı değişimi |
| Secrets erişimi | Gizli bilgi güvenliği |
| Main'e merge / release | Üretim davranışının değişmesi |

Herhangi bir onay yalnızca açıkça belirtilen tekil eylemi kapsar; diğer adımlara otomatik izin vermez.

## 5. Değişmez güvenlik koşulları

- İki mevcut yönetici hesabı korunacak; kimlikleri e-posta üzerinden tahmin edilmeyecek.
- 003'teki fail-open boş-liste davranışı geri getirilmeyecek.
- E-posta metni UID/hesap sahipliği kanıtı sayılmayacak.
- Auth Admin API ile DB'nin atomik olduğu varsayılmayacak.
- Migration history elle değiştirilerek drift gizlenmeyecek.
- Canlı veya kopya Supabase'e izinsiz bağlanılmayacak.
- Bu dokümantasyon dalında üretim davranışını değiştiren kod bulunmayacak.

## 6. Sonuç

027d-41–45 dokümantasyon işleri tamamlandığında güvenlik tasarımının kaynak bağımlılıkları, rollback riskleri, iki yönetici koruma kanıtları, istemci/Edge sürüm uyumu ve onay sınırları tek bir izlenebilir pakette toplanmış olacaktır. Bu, AKCAN ERP'nin canlıda güvenli olduğu veya UID geçişinin uygulanmaya hazır olduğu anlamına gelmez.

**Karar:** Dokümantasyon devam edebilir; uygulama, ortam erişimi, Auth/rol, SQL/migration, deploy, secrets ve merge işlemleri kullanıcıdan ayrıca açık onay alınana kadar blokludur.
