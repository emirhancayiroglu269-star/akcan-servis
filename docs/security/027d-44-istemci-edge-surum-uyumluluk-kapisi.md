# 027d-44 — İstemci / Edge Function sürüm uyumluluk kapısı

**Tarih:** 9 Aralık 2026  
**Dal:** `docs/akcan-guvenlik-durum-027d`  
**Durum:** Statik uyumluluk planı; kod veya deploy değişikliği değildir.

## 1. Bugünkü kaynak sözleşmesi

027d-34 istemci envanteri ve 027d-39 kaynak denetimine göre mevcut istemci:
- `islem: ekle`, `islem: rol`, `islem: cikar` payload'ları gönderiyor.
- Hedef kullanıcıyı e-posta ile belirliyor.
- Eklemede geçici parola taşıyor.
- Başarılı yanıtta `data.liste` bekleyip JSONB kullanıcı listesini cache'liyor.

Mevcut `supabase/functions/kullanici-yonet/index.ts` aynı e-posta tabanlı payload'ları kabul ediyor; `createUser already exists` hatasını rol ekleme gerekçesi olarak özel işliyor; kaldırmada ilk 1000 Auth hesabını e-posta ile tarıyor; CORS wildcard ve liste yanıtı kullanıyor.

Hedef 027d-33 sözleşmesi `operation` allowlist, request_id, UID hedefi, expected_version, davet token'ı ve minimum yanıt gerektirir. Bu iki sözleşme birbiriyle uyumlu değildir.

## 2. Eski/yeni kombinasyon matrisi

| İstemci | Edge | Beklenen davranış | Geçiş kararı |
|---|---|---|---|
| Eski | Eski | Bugünkü e-posta tabanlı davranış | Güvenli hedef değil; canlı durum ayrıca doğrulanmalı |
| Eski | Yeni UID | Eski payload 400 ile reddedilir; UI işlem yapamaz | Uyumluluk kesintisi; önceden duyurulmalı |
| Yeni UID | Eski | Eski Edge yeni operation'ı tanımaz veya eski modele düşebilir | Kabul edilmez; sessiz fallback yasak |
| Yeni UID | Yeni UID | Sözleşme alanları ve yanıt sürümü eşleşir | Yalnızca test/kanıt sonrası aday |

## 3. Sürümleme önerisi

- İstek zarfında sabit `api_version` alanı veya URL sürümü belirlenmeli.
- Edge eski payload'ı sessizce dönüştürmemeli; açık `UNSUPPORTED_API_VERSION` / `INVALID_REQUEST` kodu üretmeli.
- Yeni istemci yalnızca desteklenen API sürümü doğrulandıktan sonra kullanıcı yönetimi ekranını etkinleştirmeli.
- Yanıt zarfı `request_id`, `operation_id`, sabit `code` ve minimum `result` alanları taşımalı.
- E-posta, token, Auth provider hata metni ve tüm kullanıcı listesi yanıta konmamalı.
- Eski JSONB cache bir ikinci yazılabilir rol kaynağı olarak tutulmamalı.

## 4. Güvenli geçiş taslağı

1. Mevcut istemci çağrılarını ve tüm Edge invoke noktalarını kaynak üzerinden tam listele.
2. Yeni UID API için statik sözleşme testi yaz; bu aşamada uygulama kodu değiştirme.
3. Sentetik test ortamında eski/yeni kombinasyonların her birini doğrula.
4. Eski istemci kullanımının kalmadığı kanıtlanmadan eski payload desteğini kapatma kararı verme.
5. Rollout sırasını bakım penceresi, geri dönüş ve iki yönetici erişim kanıtına bağla.
6. Geri dönüş eski fail-open rol davranışını veya e-posta ile rol atamayı geri getirmemeli.
7. Her uygulama/deploy adımı için ayrı kullanıcı onayı al.

## 5. Açık riskler

- Eski Edge ile yeni istemci arasında API sözleşmesi uyuşmazlığı.
- Yeni Edge ile eski istemci arasında işlem kesintisi.
- Eski JSONB cache ve Realtime tetiklerinin eski rol kaynağına bağlı kalması.
- Deploy sırası hatasıyla yönetici ekranının kilitlenmesi.
- Üretim origin allowlist'inin henüz teyit edilmemiş olması.

**Sonuç:** UID istemci ve Edge değişikliği tek sürümlü bir atomik rollout planına bağlanmalı; eski/yeni kombinasyonlar test edilmeden canlı dağıtım yapılamaz.
