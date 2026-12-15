# 027d-28 — UID geçişi için salt-okunur katalog ve kullanıcı envanteri denetim planı

**Tarih:** 9 Aralık 2026  
**Dal:** `docs/akcan-guvenlik-durum-027d`  
**Önceki aşama:** 027d-27 — Kullanıcı yönetimi ve rol bağımlılıkları kaynak envanteri  
**Durum:** DENETİM PLANI HAZIR / CANLI VERİ TOPLANMADI

## 1. Amaç

027d-26'da tanımlanan UID tabanlı kullanıcı yönetimi modeline geçmeden önce, mevcut Supabase/Postgres kurulumunun gerçek durumunu ve iki mevcut yönetici hesabının kimliğini hiçbir şeyi değiştirmeden doğrulamak.

Bu belge bir çalıştırma planıdır. Canlı katalog, Auth kullanıcıları, migration history, Edge Function deploy sürümleri veya ayarlar hakkında yeni bir canlı bulgu iddia etmez.

## 2. Güvenlik ve yürütme sınırları

### Bu aşamada izin verilenler
- GitHub dalındaki kaynak kodu ve migration dosyalarını okumak.
- Canlı bağlantı öncesi denetim kapsamını, operatör adımlarını ve kanıt formatını hazırlamak.
- Daha sonra ayrıca yetkilendirilmiş salt-okunur oturumda yalnızca metadata ve gerekli kimlik eşleştirme alanlarını incelemek.
- Çıktıları kişisel veri ve sır içermeyecek şekilde maskelemek.

### Bu aşamada yapılmayacaklar
- Supabase canlı veya kopya projesine bağlanmak.
- SQL sorgusu çalıştırmak veya SQL Editor/CLI oturumu açmak.
- Migration, DDL, DML, RPC, Auth Admin API, Edge Function veya Storage işlemi yapmak.
- Secret, API key, JWT, parola, davet token'ı veya tam Auth kullanıcı listesini dışa aktarmak.
- Yönetici rolü/UID eşleştirmesi yapmak, mevcut kullanıcıları değiştirmek.
- Deploy, branch merge veya main değişikliği yapmak.

**Önemli:** Kullanıcının bu aşama için verdiği onay, GitHub'da plan ve dokümantasyon hazırlamayı kapsar. Önceden belirtilmiş “kopya Supabase projesine henüz bağlanma” sınırı yürürlüktedir. Bu nedenle bu commit canlı denetimin yapıldığı anlamına gelmez.

## 3. Denetim ön koşulları

Canlı veya kopya proje üzerinde salt-okunur denetim başlamadan önce ayrı bir yürütme onayı alınmalıdır. Onaydan sonra operatör şu bilgileri doğrular:

- [ ] Hedef proje açıkça tanımlandı: yalnızca kopya mı, canlı mı?
- [ ] Proje referansı doğru; benzer isimli başka proje değil.
- [ ] Denetimi yapan hesap salt-okunur erişime sahip.
- [ ] Mümkünse ayrı, geçici denetim rolü kullanılıyor.
- [ ] Oturumun yazma yetkisi olmadığı doğrulandı; yalnızca “yanlışlıkla yazmama” beyanı yeterli değildir.
- [ ] SQL çalıştırma yöntemi ve loglama biçimi onaylandı.
- [ ] Denetim zamanı, operatör ve hedef proje kaydedildi.
- [ ] Ekran görüntüsü/log paylaşımında e-posta ve UID'lerin maskeleneceği kabul edildi.
- [ ] İşletme operasyonları için kesinti veya bakım modu gerekmiyor.

Salt-okunur rol teknik olarak sağlanamıyorsa denetim durdurulur. Yönetici/service_role anahtarıyla “sadece SELECT çalıştırma” yöntemi tercih edilmez.

## 4. Denetim paketi

Her bölümde yalnızca gereken alanlar toplanır. Tam satır dump'ı veya müşteri/işlem verisi istenmez.

### A. Migration ve şema sürümü

Amaç: Repodaki migration dosyalarıyla hedef veritabanında kayıtlı migration geçmişinin farklı olup olmadığını anlamak.

Kontrol edilecekler:
- [ ] Supabase migration history tablosunun varlığı ve kolon yapısı.
- [ ] Kayıtlı migration sürümleri; yalnızca sürüm kimliği ve zaman.
- [ ] Repoda bulunan 001–015 migration dosyalarıyla fark listesi.
- [ ] Aynı mantıksal migration'ın farklı dosya adıyla uygulanmış olma ihtimali.
- [ ] Migration history'de görünmeyen, fakat veritabanında bulunan ilgili nesneler.

Güvenli çıktı: migration version, applied timestamp ve repo dosya adı. Migration içeriği veya kullanıcı verisi değil.

Durdurma koşulu: History eksik, çelişkili veya manuel SQL uygulanmış olabileceğini gösteriyorsa hiçbir migration önerilmez; önce drift raporu hazırlanır. `db push` veya otomatik migration senkronizasyonu yapılmaz.

### B. `akcan_rol()` ve SQL bağımlılıkları

027d-27 kaynak taramasında rol fonksiyonuna bağlı görülen nesneler:
- `akcan_simdi_esitle()`
- `akcan_maliyet_yetkili()`
- `akcan_maliyet_ayir` trigger yolu
- `akcan_bh_yetki_koru`
- `akcan_tahsilat_koru`
- `akcan_bh_belirsiz_koru`
- Migration 003/009 ve 004/006/011/012/014 içindeki RLS/fonksiyon kuralları.

Kontrol edilecekler:
- [ ] Gerçekte mevcut `akcan_rol` overload'ları: schema, imza, owner, SECURITY DEFINER, search_path.
- [ ] `akcan_rol` fonksiyonunu kullanan fonksiyon ve prosedürler.
- [ ] `akcan_rol` kullanan RLS policy ifadeleri.
- [ ] Trigger adları, bağlı oldukları tablo ve tetikledikleri fonksiyon.
- [ ] EXECUTE izinleri: PUBLIC, anon, authenticated ve servis rolleri.
- [ ] Fonksiyon owner ve ACL'leri; gereğinden geniş yetkiler.
- [ ] Kaynakta var olup katalogda olmayan ve katalogda olup kaynakta bulunmayan nesneler.

Güvenli çıktı: schema, nesne adı, imza, policy adı, trigger adı, owner rol adı ve ACL özeti. Fonksiyon gövdesinde secret veya kişisel veri varsa rapora kopyalanmaz.

Durdurma koşulu: Beklenmeyen overload, bilinmeyen owner, dinamik SQL bağımlılığı veya kaynak/katalog farkı görülürse UID migration tasarımı ilerletilmez.

### C. `docs` tablosu, RLS, grants ve trigger'lar

027d-27'de uygulamanın `docs` tablosunu koleksiyon bazlı kullandığı; `ayarlar/kullanicilar` kaydının bu modelde yer aldığı görülmüştür.

Kontrol edilecekler:
- [ ] `docs` tablosunun schema, kolon ve veri türleri.
- [ ] Primary key, unique constraint ve index listesi.
- [ ] RLS etkin mi; tüm policy'lerin komut, rol ve koşul özeti.
- [ ] Tablo/schema grants ve sequence grants.
- [ ] `docs` üzerindeki trigger'lar ve tetik sırası.
- [ ] `ayarlar/kullanicilar` kaydının gerçek saklama biçimi; yalnızca gerekli metadata.
- [ ] Kullanıcı listesi kaydını değiştiren DB fonksiyonu veya trigger bulunup bulunmadığı.
- [ ] Maliyet ve BizimHesap koruma nesneleriyle etkileşim.

Güvenli çıktı: tablo tanımı, constraint/index adları, policy ifadelerinin hassas veri içermeyen özeti, grants ve trigger envanteri. Kullanıcı listesi JSON içeriği veya ticari kayıtlar bu bölümde çekilmez.

Durdurma koşulu: RLS kapalı, beklenmeyen anon/authenticated yazma izni veya kaynakta görünmeyen trigger varsa bulgu açılır; değişiklik yapılmaz.

### D. Auth UID envanteri ve iki yönetici koruması

Amaç: E-posta benzerliğinden kimlik tahmini yapmadan, mevcut Auth hesaplarının UID bağlarını doğrulamak.

Kontrol edilecekler:
- [ ] Auth kullanıcı sayısı (yalnızca toplam sayı).
- [ ] Gerekli hesaplar için UID ve e-posta doğrulama durumu.
- [ ] E-posta yalnızca maskelemiş biçimde raporlanır.
- [ ] Disabled/deleted/confirmed durumları, varsa.
- [ ] Uygulama kullanıcı listesinde bulunan yönetici kayıtlarının sayısı.
- [ ] İki mevcut yönetici hesabı ayrı ayrı doğrulanır; birinin bilgisi diğerinden türetilmez.
- [ ] Her yöneticinin Auth UID'si, ilgili kişinin onayı ve güvenli oturum testiyle eşleştirilir.
- [ ] UID başka bir kullanıcı kaydına bağlı mı kontrol edilir.
- [ ] UID doğrulanana kadar rol atama, kaldırma, bağlama veya e-posta değiştirme yapılmaz.

Güvenli çıktı: `admin-A`, `admin-B` gibi takma kimlik; maskeli e-posta; UID'nin raporda gösterilmesi gerekiyorsa kısmi maskeleme; doğrulama sonucu. Tam Auth dump'ı, telefon, IP, metadata veya kullanıcı token'ı yok.

Durdurma koşulu: İki yöneticiden biri doğrulanamazsa veya aynı UID/e-posta çakışması varsa geçiş durur. İkinci yönetici kaldırılmaz ve rolü değiştirilmez.

### E. Edge Function sürüm ve erişim yüzeyi

Kaynak envanterinde özellikle `kullanici-yonet`, `parca-tani`, `yedek`, `bh-push`, `bh-pull`, `teklif` ve `randevu` incelenmiştir.

Kontrol edilecekler:
- [ ] Hedef projede deploy edilmiş function isimleri ve son güncelleme zamanları.
- [ ] `kullanici-yonet` canlı sürümünün repo kaynak commit'iyle eşleşip eşleşmediği.
- [ ] JWT doğrulama ayarları; yalnızca metadata.
- [ ] Function secrets isimleri mevcut mu; değerleri kesinlikle okunmaz.
- [ ] Kullanıcı/rol endpoint'ine erişim kontrolleri.
- [ ] `teklif` ve `randevu` gibi token tabanlı dış endpoint'ler ayrı güvenlik yüzeyi olarak listelenir.

Güvenli çıktı: function adı, deploy timestamp/version varsa, verify-JWT ayarı ve secret isimleri (değer yok). Request/response gövdeleri veya Authorization header'ları alınmaz.

Durdurma koşulu: Canlı function kaynakla eşleşmiyorsa veya doğrulama ayarı beklenenden farklıysa UID geçişi uygulanmaz.

### F. Auth yapılandırma ve hesap kurtarma

Kontrol edilecekler:
- [ ] E-posta doğrulama zorunluluğu.
- [ ] Davet ve parola sıfırlama akışlarının açık/kapalı durumu.
- [ ] Redirect URL allowlist özeti.
- [ ] SMTP yapılandırmasının mevcut olup olmadığı; host/secret/parola raporlanmaz.
- [ ] MFA politika durumu ve yönetici erişim testi için gereklilikler.
- [ ] Hesap kurtarma yönteminin iki yönetici için ayrı ayrı çalıştığının teyidi.

Durdurma koşulu: Davet/SMTP/redirect yapılandırması güvenli UID bağlamayı desteklemiyorsa uygulama planı buna göre revize edilir; mevcut oturumlar riske atılmaz.

## 5. Denetim sonucu kayıt şablonu

Her kontrol şu statülerden biriyle işaretlenir:

- **PASS:** Kaynak/katalog bulgusu beklenenle uyumlu ve kanıtı var.
- **GAP:** Eksik veya repo ile hedef proje arasında fark var.
- **BLOCKER:** Yanlış yetki, kimlik belirsizliği, beklenmeyen bağımlılık veya operasyon riski.
- **NOT CHECKED:** Yetki/erişim yok veya denetim henüz yapılmadı.

Her bulgu kaydı:
1. Bulgu ID
2. İlgili kontrol bölümü
3. Statü
4. Kanıtın kaynağı ve zamanı
5. Maskelenmiş teknik ayrıntı
6. Etki ve risk
7. Önerilen sonraki inceleme
8. Değişiklik gerektirip gerektirmediği (bu aşamada uygulanmaz)

## 6. UID geçişine geçiş kapıları

Aşağıdaki maddelerin tamamı PASS olmadan migration/Edge Function uygulamasına başlanmaz:

- [ ] Migration history ile gerçek şema farkları açıklanmış.
- [ ] `akcan_rol()` tüm canlı bağımlılıkları envantere alınmış.
- [ ] `docs` RLS/grants/trigger durumu doğrulanmış.
- [ ] İki mevcut yönetici UID'si bağımsız şekilde doğrulanmış.
- [ ] Auth UID ile mevcut uygulama kullanıcı kaydı arasında çakışma yok.
- [ ] Canlı `kullanici-yonet` sürümü ve repo kaynak farkı açıklanmış.
- [ ] Davet/SMTP/redirect ve hesap kurtarma akışı test edilebilir.
- [ ] Geri dönüş ve iki yöneticiyle oturum doğrulama planı hazır.
- [ ] Günlük satış, tahsilat, stok, servis emri, kasa ve BizimHesap süreçlerinin etkilenmeyeceği test planı hazır.

Herhangi bir BLOCKER varsa sıradaki aşama uygulama değil, ilgili engeli çözmeye yönelik salt-okunur inceleme veya test tasarımıdır.

## 7. 027d-29 için karar ağacı

Denetim verileri henüz alınmadığından 027d-29'un içeriği koşullu tutulur:

- **Katalog ve kaynak uyumluysa:** 027d-29 — UID geçişi için mevcut şema uyumluluk matrisi ve kontrollü uygulama sıralaması.
- **Migration drift varsa:** 027d-29 — Migration geçmişi/şema drift analizi; hiçbir migration uygulanmaz.
- **İki yönetici UID'si belirsizse:** 027d-29 — Yönetici kimlik doğrulama ve hesap kurtarma prosedürü; rol değişikliği yapılmaz.
- **Edge Function sürümü farklıysa:** 027d-29 — Function kaynak/deploy fark analizi; deploy yapılmaz.
- **RLS/grant/trigger farkı varsa:** 027d-29 — Yetki politikası ve trigger farklarının etki analizi.

Birden fazla engel varsa tek bir birleşik risk raporu oluşturulur; aşama numaraları yapay olarak çoğaltılmaz.

## 8. 027d-28 tamamlanma ölçütü

- [x] Kaynak envanterine dayalı denetim kapsamı tanımlandı.
- [x] Salt-okunur kontroller ve asgari veri ilkesi belirlendi.
- [x] İki yöneticiyi koruyan ayrı kimlik doğrulama kapısı tanımlandı.
- [x] Durdurma koşulları ve geçiş kapıları yazıldı.
- [x] Sonraki aşama için koşullu karar ağacı tanımlandı.
- [x] Canlı/kopya Supabase bağlantısı yapılmadı; SQL veya Auth sorgusu çalıştırılmadı.

**Sonuç: RUNBOOK READY / LIVE AUDIT NOT EXECUTED.**

**Sonraki aşama:** Salt-okunur denetim için hedef Supabase projesine özel yürütme yetkisi verilene kadar bekle. Bu onay gelmeden bağlantı veya sorgu çalıştırma.
