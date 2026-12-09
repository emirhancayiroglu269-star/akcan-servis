# 027d-48 — Migration iyileştirme çalışma planı

Tarih: 2026-12-09  
Dal: `docs/akcan-guvenlik-durum-027d`

## Karar ve kaynak kabulü

Bu çalışma için başka bir Claude oturumu, yerel bilgisayar, yedek veya harici yazılımcı ortamında orijinal migration dosyası aranmayacaktır. Depodaki `supabase/migrations/001–015` dosyaları mevcut kaynak seti olarak kabul edilir. Bunlar tarihsel olarak canlıya uygulanmış SQL'in birebir kopyası oldukları kanıtlanmış dosyalar değildir; ancak bundan sonraki kod incelemesi ve düzeltme tasarımı bu dosyalar üzerinden yürütülecektir.

Bu belge yalnızca planlama ve statik kaynak değerlendirmesidir. Hiçbir SQL çalıştırılmamış, Supabase'e bağlanılmamış, canlı veri değiştirilmemiş, Auth/Edge Function/deploy işlemi yapılmamıştır. Ana branch'e yazılmamıştır.

## Migration bazında çalışma listesi

| Dosya | Mevcut değerlendirme | Öncelik | İlerleme kararı |
|---|---|---:|---|
| 001_akcan_servis.sql | Canlı geçmişteki eşleşen kaydın normalize içeriği farklı. | P1 | Şema nesneleri ve bağımlılıkları çıkarılacak; mevcut canlı nesnelerle ayrı ayrı karşılaştırılacak. |
| 002_bh_hareket.sql | İki ayrı canlı hareket kaydı tek repo dosyasına eşlenmiş; ikisiyle de içerik farkı var. | P1 | Tek dosyanın iki tarihsel aşamayı temsil edip etmediği varsayılmayacak. Fonksiyon, tablo ve trigger etkileri ayrıştırılacak. |
| 003_roller.sql | Boş/eksik kullanıcı listesinde yönetici rolüne düşen fail-open davranışı mevcut. | P0 | Önce rol kaynağı, çağıran fonksiyonlar ve RLS politikaları envanteri çıkarılacak. Güvenli hedef fail-closed olmalı. |
| 004_maliyet_koruma.sql | Canlı geçmişte eşleşen kaydın normalize içeriği farklı. | P1 | Korunan maliyet alanları, yetki sınırları ve tetikleyici davranışı incelenecek. |
| 005_alislar.sql | Repo dosyası yorumlardan ibaret; canlı geçmişte alışlarla ilgili migration kaydı mevcut. | P0 | Eksik SQL uydurulmayacak. Mevcut tablo/kolon/constraint/trigger katalog kanıtına göre hedef şema tanımlanacak. |
| 006_fonksiyon_yetkileri.sql | Önceki normalize karşılaştırmada eşleşme var. | P1 | GRANT/REVOKE ve SECURITY DEFINER fonksiyonları çağrı matrisiyle doğrulanacak. |
| 007_yedek.sql | Önceki normalize karşılaştırmada eşleşme var. | P2 | Yedekleme nesneleri ve yetki kapsamı incelenecek; migration bütünlüğü kontrol edilecek. |
| 008_stok_cikis.sql | Bir canlı kayıt eşleşiyor; başka bir stok geçmişi kaydı farklı/önceki aşama olabilir. | P1 | Günlük stok ve stok çıkış akışları ayrı aşamalar olarak modellenip çakışma kontrolü yapılacak. |
| 009_guvenlik_yonetici.sql | Depodaki sonraki güvenlik taslağı; canlıya uygulandığı kabul edilmiyor. E-posta/JSONB tabanlı rol kontrolü ve sabit yönetici e-postası içeriyor. | P0 | UID tabanlı, açıkça yetkilendirilmiş yönetici modeli tasarlanmalı. 009 rollback kullanılmamalı; fail-open davranışı geri getiriyor. |
| 010_bh_kilit.sql | BizimHesap alan kilidi ve servis rolüne özel fonksiyonlar. | P1 | Trigger kapsamı, servis rolü erişimi ve güvenli alan listesi test senaryolarıyla doğrulanacak. |
| 011_bh_yetki.sql | BizimHesap silme/iptal/tekrar deneme yetkilendirmesi; rol fonksiyonuna bağlı. | P1 | 009/rol modeli netleşmeden bağımsız uygulanmayacak. |
| 012_tahsilat_yetki.sql | Tahsilat geçmişi ve yetki trigger'ı; UPDATE ağırlıklı koruma. | P1 | INSERT, UPDATE, UPSERT ve eşleşen satır senaryoları ayrıca test edilecek. |
| 013_belge_kimlik_koruma.sql | Belge kimliği ve data.id tutarlılığı koruması. | P1 | Mevcut uygulama yazma biçimleriyle uyumluluk ve meşru güncelleme akışları test edilecek. |
| 014_bh_belirsiz.sql | Belirsiz BizimHesap hareket durumları ve yönetici kararı koruması. | P1 | 009 rol bağımlılığı ve durum geçişleri test edilecek. |
| 015_bh_ekleme_koruma.sql | BizimHesap alanlarını gerçek INSERT sırasında koruma. | P1 | INSERT/UPSERT/ON CONFLICT davranışı ve 010 ile etkileşim test edilecek. |

## Uygulama sırası

1. **Kaynak envanteri:** 001–015 dosyalarındaki tablo, kolon, index, constraint, function, trigger, policy ve GRANT/REVOKE nesnelerini dosya bazında listele.
2. **Bağımlılık grafiği:** Her nesnenin hangi migration tarafından oluşturulduğunu/değiştirildiğini ve hangi fonksiyon/trigger/policy tarafından kullanıldığını belirle.
3. **Canlı kanıt ayrımı:** Canlı migration geçmişindeki 12 kayıt ile repo dosyaları arasındaki belirsizlikleri açıkça işaretle. Eksik iki kayıt için isim veya içerik tahmini yapma.
4. **Hedef tasarım:** Önce rol/yönetici güvenliği (003/009), sonra BizimHesap korumaları (010–015), ardından alış ve stok şeması (005/008) ele alınmalı.
5. **Yeni ileri migration:** Tarihsel migration dosyalarını sessizce değiştirmek yerine, doğrulanmış hedef düzeltmeler yeni ve ileri yönlü migration dosyaları olarak tasarlanmalı.
6. **Test:** GitHub Actions üzerinde statik kontroller ve mümkünse izole/test veritabanı üzerinde migration testleri hazırlanmalı. Canlı veritabanı test ortamı olarak kullanılmamalı.
7. **Canlıya geçiş kapısı:** Tam migration planı, yedek, geri dönüş yaklaşımı, yetki testleri ve açık kullanıcı onayı olmadan canlı SQL uygulanmamalı.

## Kritik güvenlik notları

- `003_roller.sql` içindeki fail-open rol davranışı P0 bulgusudur.
- `009_geri.sql` fail-open davranışı geri getirebildiği için kullanılmamalıdır.
- `005_alislar.sql` içeriği eksik olduğundan, bu dosyadan canlı alış şeması yeniden oluşturulamaz.
- `002_bh_hareket.sql` ve `008_stok_cikis.sql` için canlı geçmişte birden fazla aşama/kayıt bulunduğu için birebir tek dosya eşlemesi varsayılmamalıdır.
- 010–015 rollback dosyaları trigger/fonksiyon korumalarını kaldırabilir; otomatik rollback olarak kullanılmamalıdır.
- Önceki workflow sorgularında bu dalın dokümantasyon commitleri için çalıştırma kaydı görülmedi. CI başarılı kabul edilmemelidir.

## Bu planın tamamlanma ölçütü

Her migration için (a) kaynak nesne listesi, (b) bağımlılıklar, (c) güvenlik ve veri bütünlüğü etkisi, (d) test senaryoları, (e) düzeltme kararı, (f) canlıya uygulama önkoşulları belgelenmeden migration uzlaştırması tamamlandı sayılmaz.
