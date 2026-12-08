# 027d-36 — UID kullanıcı yönetimi migration / Edge dağıtım ve geri dönüş runbook'u

**Tarih:** 9 Aralık 2026  
**Dal:** `docs/akcan-guvenlik-durum-027d`  
**Durum:** Ön koşullar ve prosedür taslağı. Canlıya uygulanabilir komut seti değildir.  
**Önemli:** Bu runbook mevcut migration drift'i çözülmeden uygulanamaz.

## 1. Dağıtım kapısı — şu an BLOKLU

027d-31 canlı migration envanterinde 12 migration kaydı, repo'da 001–015 dosyaları bulunuyor. Canlı migration SQL/checksum içeriği ile repo dosyalarının birebir eşleşmesi doğrulanmadı. 009 fail-closed rol davranışı ve 010–015 koruma nesnelerinin canlıya uygulanmış olduğu doğrulanmadı. Bu nedenle:
- `supabase db push` çalıştırılmaz.
- Migration geçmişi elle değiştirilmez.
- Migration dosyaları canlıya topluca uygulanmaz.
- Eksik migration olduğu varsayılarak yeniden çalıştırma yapılmaz.
- Canlı tablo/fonksiyon/trigger drop-recreate edilmez.

**Dağıtım kapısı açılmadan önce:** migration SQL/checksum kaynakları edinilmeli; her canlı migration ile repo dosyası birebir karşılaştırılmalı; eksik ve farklı nesneler için kontrollü uzlaştırma planı hazırlanmalı. Kaynağı bulunamayan migration, yeniden yazılarak “eşdeğer” sayılmaz.

## 2. Ön koşul kontrol listesi

- [ ] 027d-31 drift matrisi güncel kaynaklarla tamamlandı.
- [ ] Canlı proje ref'i ve hedef ortam yazılı olarak teyit edildi.
- [ ] Kopya/test ortamına bağlanma izni ayrıca alındı; izinsiz bağlanılmadı.
- [ ] UID hedef modeli ve geçiş yöntemi onaylandı.
- [ ] İki mevcut yöneticinin Auth UID'si doğrulandı; her ikisiyle ayrı login testi yapıldı.
- [ ] Son aktif yönetici ve sahip koruması için DB constraint/RPC testleri geçti.
- [ ] 027d-35 kritik testleri geçti.
- [ ] UI eski e-posta payload'larını kullanmıyor veya geçişte güvenli şekilde reddediyor.
- [ ] Günlük ERP ve BizimHesap regresyonu geçti.
- [ ] DB yedeği alındı ve geri yükleme provası yapıldı.
- [ ] Auth kullanıcı envanteri ve rol listesi yedeği güvenli saklandı.
- [ ] Edge Function önceki sürümü ve ilgili config geri dönüş için kaydedildi.
- [ ] Bakım penceresi, sorumlu kişi ve durdurma kriterleri belirlendi.

## 3. Hedef dağıtım sırası (yalnızca onay sonrası)

1. **Yedek ve baseline:** tablo sayımları, migration history, fonksiyon imzaları/ACL, trigger/policy listesi, Auth UID sayımı, iki yönetici doğrulaması.
2. **Şema hazırlığı:** yeni UID tabloları, UNIQUE/CHECK/FK kısıtları, audit ve invite yapısı. Eski rol kaynağı ilk aşamada silinmez.
3. **DB fonksiyonları:** UID tabanlı rol okuma ve yönetim RPC'leri. PUBLIC/anon erişimi kapalı, actor UID JWT'den, son yönetici kontrolü transaction kilidi altında.
4. **İlk veri eşleme:** mevcut iki yönetici ve diğer kullanıcılar UID ile eşlenir. UID doğrulanmayan satır pending kalır; e-posta tahmininden active rol üretilmez.
5. **Edge Function:** UID sözleşmesi, davet kabulü, CAS/idempotency ve staged removal. CORS allowlist. Auth Admin API yalnızca UID hedefi.
6. **İstemci:** UID profil okuma, davet formu, UID+version rol/deactivate çağrıları; eski geçici şifre formu ve e-posta payload'ı kaldırılır.
7. **İkili doğrulama:** iki yönetici ayrı oturumlarda giriş ve kullanıcı yönetimi yapar; yetkisiz roller reddedilir.
8. **Regresyon:** satış, tahsilat, iş emri, stok, kasa, maliyet gizliliği, BizimHesap push/pull/hareket ve cron/backup kontrolü.
9. **Eski yolun kapatılması:** JSONB rol listesini yazma kapatılır; yalnızca uyumluluk gerekiyorsa salt-okunur ve zaman sınırlı tutulur.
10. **Gözlem:** hata oranı, 401/403/409, Auth API saga bekleyen kayıtlar, audit bütünlüğü ve yönetici erişimi kontrol edilir.

Sıralama ve migration numaraları drift çözülmeden sabitlenemez. Bu belge canlıya doğrudan çalıştırılacak SQL veya deploy komutu içermez.

## 4. Durdurma ve geri dönüş

Anında durdur:
- İki yönetici UID'sinden biri eşleşmiyor veya login olamıyorsa.
- Aktif yönetici sayısı sıfıra düşme riski taşıyorsa.
- Rol okuma yeni/eskiden farklı sonuç veriyorsa.
- Beklenmeyen Auth kullanıcı silme/oluşturma oluyorsa.
- Audit kaydı eksik, tekrarlı veya actor UID yanlışsa.
- Satış, tahsilat, iş emri, stok, kasa veya BizimHesap akışı bozuluyorsa.
- Migration beklenenden fazla satır/nesne değiştiriyorsa.
- Yedek geri yükleme provası başarısızsa.

Geri dönüş ilkeleri:
- Önce yeni yönetim işlemlerini feature flag/Edge kapısıyla durdur; günlük ERP işlemlerini durdurma.
- Eski e-posta rol yoluna otomatik dönme; 003'teki fail-open davranış asla geri yüklenmez.
- DB rollback, yalnızca ilgili migration için önceden prova edilmiş ters işlem ve veri kaybı analizi varsa uygulanır.
- Auth Admin API silmeleri Postgres rollback ile geri gelmez; Auth kullanıcı geri yükleme prosedürü ayrı olmalıdır.
- UID verisi ve audit kayıtları kaybolmamalı; gerekiyorsa yeni tabloları silmek yerine erişimi kapatıp inceleme için koru.
- İki yönetici erişimi doğrulanmadan dağıtım tamamlandı sayılmaz.

## 5. Gözlem ve tamamlanma ölçütleri

Dağıtım sonrası:
- Her iki yönetici UID'si active/yonetici ve giriş yapabilir.
- Anonim, usta, kasiyer ve disabled kullanıcı yönetim RPC'sinde reddedilir.
- E-posta değişimi rolü değiştirmez.
- Davet token'ı tek kullanımlık ve UID'ye bağlıdır.
- Son yönetici koruması ve CAS eşzamanlılık testi geçer.
- Auth API hatası uygulama erişimini açık bırakmaz.
- Eski e-posta tabanlı yönetim payload'ları reddedilir.
- Günlük ERP ve BizimHesap regresyonları geçer.
- Migration history, fonksiyon ACL, RLS, trigger, Edge sürüm ve cron durumları baseline ile karşılaştırılır.
- İşlem kaydı, commit SHA, migration ID, Edge sürümü, test çıktıları ve geri dönüş sonucu denetim dosyasına eklenir.

## 6. Onay gerektiren ayrı işlemler

Bu runbook hiçbir canlı eyleme izin vermez. Aşağıdakilerin her biri öncesinde ayrı açık onay gerekir:
- Test/kopya Supabase projesine bağlanmak.
- Canlı Supabase'e bağlanmak veya veri okumak (önceki salt-okunur izin kapsamı dışında yeni sorgu).
- SQL, DDL, DML, migration veya policy/trigger/fonksiyon uygulamak.
- Auth kullanıcı oluşturmak, silmek, davet etmek veya rol/status değiştirmek.
- Edge Function deploy etmek veya config/CORS değiştirmek.
- Secrets veya Vault değerlerini okumak/değiştirmek.
- Üretim UI/API kodunu değiştirmek, deploy etmek.
- main dalına merge veya release yapmak.

## 7. Sonraki adım

**027d-37 — Migration drift kanıt paketi ve uzlaştırma karar tablosu:** canlı migration kaynakları/checksum'ları ve repo SQL dosyalarını birebir karşılaştırmak için gerekli kanıtları listele; kaynak bulunmayan maddeleri BLOKLU bırak. Bu aşama da salt-okunur/dokümantasyon kapsamındadır.

**Mevcut karar:** UID yönetimi tasarımı ve test/dağıtım hazırlığı dokümante edildi; uygulama henüz başlamadı. Canlı değişikliklerin tümü kullanıcı onayına bağlıdır.
