# 027d-38 — Güvenli uygulama öncesi karar ve onay paketi

**Tarih:** 9 Aralık 2026  
**Dal:** `docs/akcan-guvenlik-durum-027d`  
**Durum:** Kullanıcı kararına sunulacak onay listesi; herhangi bir uygulama izni değildir.

## 1. Genel durum

027d-33–37 dokümanları tamamlandı. UID tabanlı kullanıcı modeli, istemci bağımlılıkları, test matrisi, rollout/rollback runbook'u ve migration drift kanıt paketi hazırlandı. Henüz uygulama kodu, SQL, Auth, Edge Function, Supabase ayarı veya canlı veri değiştirilmedi.

**Önemli engel:** Canlı migration kaynakları/checksum'ları eksik. 027d-37'deki migration uzlaştırma kanıtları tamamlanmadan canlı migration uygulanamaz.

## 2. Karar/onay tablosu

| No | Karar | Önerilen güvenli varsayılan | Risk/etki | Onay / ön koşul |
|---|---|---|---|---|
| D-01 | Kimlik anahtarı | Auth UID | E-posta değişimi ve aynı e-posta farklı UID riski | UID modeli onayı |
| D-02 | Mevcut iki yönetici | İki UID'yi ayrı ayrı doğrula; hiçbirini düşürme/silme | Yönetici kilitlenmesi | Auth envanteri ve iki ayrı login testi |
| D-03 | Davet akışı | Tek kullanımlık hash token; mevcut hesap kendi oturumuyla kabul eder | Yanlış UID'ye rol verilmesi | Davet kabul senaryosu onayı |
| D-04 | Geçici parola | E-posta daveti; kullanıcıya geçici parola vermeme | Parola paylaşımı/hesap ele geçirme | UI/API sözleşmesi onayı |
| D-05 | Son yönetici | Son active yönetici rolü düşürülemez/devre dışı bırakılamaz | Tam yönetici kilidi | DB transaction testi |
| D-06 | Sahip hesabı | Normal admin RPC ile devredilemez | Yetki kaybı | Sahip tanımı ve kurtarma prosedürü |
| D-07 | Auth silme | Önce DB disabled, sonra Auth UID silme saga'sı | Auth/DB atomik değil | İşletim kararı; öneri önce disabled |
| D-08 | Rol kaynağı | Tek yazılabilir kaynak app_users; JSONB geçişte salt-okunur | Çift kaynakta rol tutarsızlığı | Geçiş ve eski istemci planı |
| D-09 | Sync RPC | `akcan_simdi_esitle()` tüm app rollerine açık mı kararı | Her app rolü BizimHesap sync başlatabiliyor | Ürün/operasyon kararı |
| D-10 | Stok tüketim RPC | `akcan_stok_tuketim(integer)` görünürlük kapsamı | Tüm depo tüketim toplamlarının görünmesi | Ürün/operasyon kararı |
| D-11 | CORS | Gerçek origin allowlist | Cross-origin çağrı yüzeyi | Üretim origin listesinin teyidi |
| D-12 | Migration drift | Eksik SQL/checksum kaynakları bulunana kadar bloklu | Yanlış migration uygulama/veri kaybı | Kanıt paketi tamamlanmalı |
| D-13 | Test ortamı | Önce yerel/izole Supabase; kopya projeye ayrıca izin | Üretim verisinin etkilenmesi | Test ortamı açık onayı |
| D-14 | Canlı uygulama | Ayrı bakım penceresi ve açık eylem onayı | Günlük ERP kesintisi | Ayrı canlı değişiklik onayı |
| D-15 | Main merge | Test ve kabul sonrası ayrı PR/merge onayı | Üretim kodunun değişmesi | Ayrı merge onayı |

## 3. Uygulama sırası ve geçiş kapıları

**Kapı A — Kanıt:** 027d-37 migration kaynakları/checksum eşlemesi. Şu an tamamlanmadı; dağıtım BLOKLU.

**Kapı B — İzole prova:** UID şeması, RPC, Edge, UI ve 027d-35 test matrisi ayrı test ortamında. Test ortamına bağlanma için ayrı onay gerekir.

**Kapı C — Yönetici güvenliği:** İki mevcut yönetici UID'si doğrulanmış ve her iki hesapla ayrı giriş/rol testleri geçmiş olmalı.

**Kapı D — Canlı uygulama:** Kullanıcı, hedef Supabase projesi, bakım penceresi, yedek ve rollback planı açıkça onaylamalı. Bu onay kapsamı yalnızca açıkça belirtilen eylemleri kapsar.

**Kapı E — Kabul/merge:** Günlük ERP regresyonları geçmeli; PR diff ve test kanıtları incelenmeli; main merge ayrıca onaylanmalı.

## 4. Değişmez güvenlik sınırları

- 003'ün boş kullanıcı listesinde herkesi yönetici sayan davranışı geri getirilmez.
- İki mevcut yönetici doğrulanmadan rol modeli değiştirilmez.
- E-posta metni kimlik/rol kanıtı değildir.
- Auth Admin API ve DB transaction atomikmiş gibi davranılmaz.
- Auth kullanıcı silme işlemi e-posta taramasıyla yapılmaz; UID gerekir.
- Migration history elle düzeltilmez.
- Canlıya `supabase db push` yapılmaz.
- Secret değerleri okunmaz veya loglanmaz.
- Kullanıcı onayı olmadan canlı SQL/Auth/Edge/deploy/main işlemi yapılmaz.

## 5. Şu anki hazır/eksik durumu

| Alan | Durum |
|---|---|
| UID veri modeli/API sözleşmesi | Dokümante edildi |
| UI bağımlılık envanteri | Dokümante edildi |
| İzole test matrisi | Hazır; çalıştırılmadı |
| Rollout/rollback runbook | Hazır; uygulanmadı |
| Migration drift kanıtı | Kısmi; kritik kaynaklar eksik |
| İki yönetici UID doğrulaması | Önceki salt-okunur envanterde UID/e-posta eşleşmesi var; ayrı login testi yapılmadı |
| İzole Supabase prova | Yapılmadı |
| Canlı değişiklik | Yapılmadı |
| Main merge | Yapılmadı |

## 6. Sonraki aşama

**027d-39 — Kod değişikliği öncesi statik doğrulama:** yeni tasarımın repo'daki tüm rol bağımlılıkları, RLS/policy/trigger ve Edge çağrılarıyla çelişmediğini salt-okunur kaynak incelemesiyle kontrol et. Test edilebilirlik ve değişiklik kapsamını belirle; canlı veya kopya Supabase'e bağlanma. Herhangi bir gerçek uygulama kodu değişikliği öncesinde kullanıcıdan hedef ortam ve kapsam onayı al.

Bu belge kararları kullanıcı adına vermez ve herhangi bir uygulama yetkisi oluşturmaz.
