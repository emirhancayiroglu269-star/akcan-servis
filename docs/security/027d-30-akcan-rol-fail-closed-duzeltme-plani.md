# 027d-30 — Canlı akcan_rol() güvenli düzeltme planı ve doğrulama sözleşmesi

**Tarih:** 9 Aralık 2026  
**Hedef:** `akcan-servis` / `amtgrdyongsmkrfdmhgq`  
**Önceki aşama:** 027d-29 — Canlı Supabase salt-okunur denetim bulguları  
**Durum:** DÜZELTME PLANI HAZIR / CANLI DEĞİŞİKLİK YOK

## 1. Amaç

Canlı `public.akcan_rol()` fonksiyonunda doğrulanan boş/eksik kullanıcı listesi → `yonetici` fallback davranışını güvenli biçimde kaldırmak. Aynı zamanda iki mevcut yöneticinin yetkisini ve günlük ERP operasyonlarını korumak.

Bu aşama yalnızca değişiklik öncesi plan ve doğrulama sözleşmesidir. SQL uygulanmaz, Edge Function deploy edilmez, Auth veya rol kaydı değiştirilmez.

## 2. Doğrulanmış başlangıç durumu

027d-29 canlı salt-okunur denetiminden:
- `public.akcan_rol()` SECURITY DEFINER, owner postgres, search_path public.
- Fonksiyon `ayarlar/kullanicilar` satırı yoksa veya liste boşsa `yonetici` döndürüyor.
- Liste doluysa JWT e-postasıyla rol eşleştiriyor; eşleşme yoksa `yok`.
- Canlı kullanıcı listesinde iki yönetici kaydı var.
- Auth tarafında iki doğrulanmış kullanıcı var ve her uygulama yönetici kaydı ayrı Auth UID ile bire bir eşleşiyor.
- `kullanici-yonet` Edge Function sürüm 1, verify_jwt=true; e-posta tabanlı.
- Canlı migration history 12 kayıt; GitHub dalında 15 migration dosyası var; bire bir migration eşlemesi henüz yapılmadı.

## 3. Değişmez güvenlik kuralları

1. Boş liste, eksik kayıt, bozuk JSON veya eşleşmeyen kullanıcı hiçbir koşulda yönetici yetkisi vermez.
2. Bilinmeyen/bağlanmamış kullanıcı `yok` rolü alır.
3. İki mevcut yönetici kaydı ve Auth hesapları korunur; hiçbir hesap silinmez, rolü düşürülmez veya e-posta değiştirilmez.
4. Geçişte kimlik kanıtı e-posta benzerliği değil Auth UID olmalıdır. UID bağlama ancak doğrulanmış oturum ve onaylı davet/bağlama akışıyla yapılır.
5. Frontend veya Edge Function rol kontrolü DB/RLS yetkisinin yerine geçmez.
6. Uygulama başarısız/bozuk veri durumunda fail-closed davranır; fail-open yoktur.
7. Günlük satış, tahsilat, stok, servis emri, kasa ve BizimHesap süreçleri korunur.
8. Düzeltme sonrası geri dönüş hiçbir zaman herkese yönetici veren davranışı geri getiremez.

## 4. Önerilen güvenli geçiş sırası

### Aşama A — Ön kontrol ve koruma
- [ ] İki yönetici için ayrı Auth UID eşleşme kanıtını denetim kaydında sakla; tam UID'ler yalnızca güvenli operatör kayıtlarında tutulur.
- [ ] Her iki yönetici hesabıyla mevcut uygulamaya ayrı ayrı giriş/işlem testi planla.
- [ ] Mevcut `ayarlar/kullanicilar` kaydının güvenli yedeğini alacak, ancak erişimi kısıtlı ve geri yüklenebilir yöntem belirle.
- [ ] `akcan_rol()` kullanan bütün RLS policy, trigger ve RPC bağımlılıklarını yeniden doğrula.
- [ ] Migration drift eşlemesi tamamlanmadan migration dosyası çalıştırma.

**Durdur:** İki yönetici hesabından biri erişilemiyorsa veya kullanıcı listesi/Auth eşleşmesi değişmişse.

### Aşama B — Yeni rol fonksiyonu tasarımı
Hedef mantık:
- Kullanıcı listesi satırı yok → `yok`.
- `data` null/bozuk veya `liste` array değil → `yok`.
- Liste boş → `yok`.
- Kullanıcı eşleşmesi yok → `yok`.
- E-posta tabanlı geçici modelde doğrulanmış JWT e-postasıyla eşleşme varsa kayıt rolü döner; UID geçişi tamamlandığında yalnızca `auth.uid()` / UID kaydı kullanılır.
- Rol değeri allowlist dışında ise `yok`.
- JSON işleme hatası veya beklenmeyen veri tipi yetki vermez.

UID modeline geçiş öncesinde geçici e-posta eşleştirmesi kullanılacaksa, bu yalnızca geçiş dönemi için ve açık sonlandırma kriteriyle tutulmalıdır. Yeni UID tablosu/kolonu şeması, mevcut docs JSONB tüketicileri ve migration eşlemesi doğrulanmadan burada kesinleştirilmez.

### Aşama C — Uygulama öncesi SQL incelemesi
- [ ] Değişiklik SQL'i ayrı dosyada hazırlanır; canlıya gönderilmez.
- [ ] SQL diff mevcut fonksiyon imzasını koruyup korumadığı açısından incelenir.
- [ ] SECURITY DEFINER gerekliliği, owner, sabit search_path ve EXECUTE ACL açıkça belirtilir.
- [ ] RLS policy'lerinin fonksiyonun yeni dönüş değerleriyle uyumlu olduğu kanıtlanır.
- [ ] Rollback SQL'i fail-open davranışı içermediği için ayrı incelenir.
- [ ] Önce kopya/test ortamında iki yönetici ve günlük iş akışı testleri çalıştırılır.

### Aşama D — Canlıya geçiş (ayrı açık onay gerektirir)
Canlı değişiklik ancak şu koşullarla yapılabilir:
- İki yönetici erişimi doğrulanmış.
- Yedek ve geri dönüş adımları denenmiş.
- Migration drift açıklanmış.
- Test ortamında testler geçmiş.
- Kesinti ve etki planı hazır.
- Kullanıcı canlı SQL değişikliğine ayrıca açık onay vermiş.

Canlıya geçiş sırası:
1. Önce iki yöneticinin kayıtlarının ve erişiminin korunduğu doğrulanır.
2. Yeni fail-closed rol fonksiyonu kontrollü şekilde uygulanır.
3. Hemen ardından iki yönetici ayrı oturumlarda doğrulanır.
4. Bilinmeyen kullanıcı ve boş liste senaryolarında `yok` sonucu doğrulanır.
5. RLS ve temel ERP akışları smoke test edilir.
6. Hata varsa fail-open rollback yapılmaz; yalnızca güvenli önceki/ara sürüme dönülür.

## 5. Test matrisi ve kabul kriterleri

| Senaryo | Beklenen sonuç |
|---|---|
| Kullanıcı listesi satırı yok | `yok` |
| `liste` boş array | `yok` |
| `liste` null | `yok` |
| `liste` array değil | `yok` |
| Kullanıcı listede yok | `yok` |
| Rol allowlist dışı | `yok` |
| İlk mevcut yönetici | Kendi kayıtlı rolü |
| İkinci mevcut yönetici | Kendi kayıtlı rolü |
| İki yönetici farklı oturumlarda | İkisi de yönetici erişimini korur |
| JWT e-postası değişmiş, UID aynı (UID modelinde) | UID rolü korunur |
| Farklı UID aynı e-postayı kullanıyor | Rol devralamaz |
| Yetkisiz kullanıcı | RLS ve RPC erişimi reddedilir |
| Rol kaydı bozuk | Fail-closed |

### Operasyon smoke testleri
- [ ] Satış oluşturma/okuma
- [ ] Tahsilat oluşturma/okuma
- [ ] Stok giriş/çıkış ve stok görüntüleme
- [ ] Servis emri açma/görüntüleme
- [ ] Kasa işlemleri
- [ ] BizimHesap push/pull ve hareket akışları
- [ ] Yedek alma/erişim kontrolü
- [ ] Kullanıcı listesi realtime güncelleme

Testler gerçek müşteri/finans verisi değiştirmeyen test kayıtlarıyla yapılmalıdır. Canlıda yazma testi ancak ayrı plan ve açık onayla yapılır.

## 6. SECURITY DEFINER RPC izin incelemesi

027d-29'da authenticated EXECUTE erişimi görülen dört fonksiyon:
- `akcan_rol()`
- `akcan_simdi_esitle()`
- `akcan_stok_izleme_baslangic()`
- `akcan_stok_tuketim(gun_sayisi integer)`

Bu fonksiyonların hepsini topluca revoke etmek doğru değildir; uygulama işlevlerini bozabilir. Her biri için:
- Kim çağırmalı?
- Fonksiyon hangi tablo/veriye erişiyor?
- Parametre kullanıcı tarafından kötüye kullanılabilir mi?
- Fonksiyon çağıran UID/rol kontrolü yapıyor mu?
- Dönen veriler yetki sınırını aşıyor mu?
- PUBLIC/anon/authenticated/service_role EXECUTE matrisi ne olmalı?

soruları cevaplanmalıdır. Bu izin matrisi 027d-31 için ayrı görev olarak planlanır; 027d-30 kapsamında grant değişikliği yoktur.

## 7. Açık engeller

- Migration history 12 kayıt ↔ repo 15 migration dosyası eşlemesi tamamlanmadı.
- Canlıda iki yönetici UID eşleşmesi doğrulandı; iki ayrı gerçek kullanıcı oturum testi henüz yapılmadı.
- Yeni UID tablosu veya mevcut docs JSONB modelinde UID alanı için nihai veri modeli seçilmedi.
- Canlı CORS wildcard ve duplicate-email rol ekleme davranışı mevcut Edge Function'da duruyor.
- Leaked password protection ayarı kapalı; bu ayrı Auth yapılandırma değişikliğidir.
- Dört SECURITY DEFINER fonksiyonunun amaç/izin matrisi tamamlanmadı.

## 8. Sonraki aşamalar

- **027d-31:** 12 canlı migration kaydı ile 15 repo dosyası arasında bire bir migration/şema drift eşlemesi.
- **027d-32:** Dört SECURITY DEFINER RPC için kullanım, veri kapsamı ve EXECUTE izin matrisi.
- **027d-33:** UID tabanlı kullanıcı yönetimi için geçiş veri modeli ve Edge Function API sözleşmesi.
- **027d-34:** Kopya/test ortamında otomatik test ve operasyon smoke-test planı.
- Canlı değişiklik aşaması, test ve açık canlı değişiklik onayı olmadan başlatılmaz.

**Sonuç: SAFE FIX PLAN READY / LIVE DATABASE UNCHANGED.**
