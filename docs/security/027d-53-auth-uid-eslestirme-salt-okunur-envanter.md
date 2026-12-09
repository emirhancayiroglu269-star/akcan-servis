# 027d-53 – Auth UID eşleştirme envanteri (salt okunur)

**Proje:** `akcan-servis`  
**Proje ref:** `amtgrdyongsmkrfdmhgq`  
**Tarih:** 2026-12-09  
**Durum:** Salt okunur envanter; hiçbir rol veya Auth kaydı değiştirilmedi.

## 1. Kapsam ve yöntem

Canlı veritabanında yalnızca SELECT sorguları kullanılarak:

- `public.docs` tablosundaki `col='ayarlar', id='kullanicilar'` rol listesi okundu.
- `auth.users` tablosundaki kullanıcılar sayıldı.
- Normalize edilmiş e-posta ile eski rol kayıtları ve Auth hesapları karşılaştırıldı.
- Rapor çıktısında e-posta ve gerçek UID yerine anonim referanslar kullanıldı.

Bu kontrol, hesap sahipliğini kanıtlamaz. E-posta eşleşmesi yalnızca aday eşleşme üretir.

## 2. Özet sonuç

| Ölçüm | Sonuç |
|---|---:|
| Eski rol kaydı | 2 |
| Auth kullanıcısı | 2 |
| E-postası doğrulanmış Auth kullanıcısı | 2 |
| Tekil e-posta eşleşmesi | 2 |
| Auth karşılığı bulunmayan rol kaydı | 0 |
| Birden fazla Auth hesabıyla eşleşen rol kaydı | 0 |
| E-posta alanı boş rol kaydı | 0 |

İki eski rol kaydının rolü de `yonetici`. İki Auth hesabı da e-posta doğrulamasına sahip, sorgu anında banlı veya silinmiş görünmüyor. Her iki hesabın da `last_sign_in_at` alanı dolu. Bu göstergeler hesabın sahibi olan kişiyi doğrulamaz ve canlı oturum testi yerine geçmez.

## 3. Anonim eşleştirme adayları

| Eski rol referansı | Auth referansı | Eski rol | E-posta doğrulandı | Son giriş kaydı | Durum |
|---|---|---|---|---|---|
| ROLE-001 | AUTH-ea5f152a61 | yonetici | Evet | Var | MATCH_CANDIDATE_REQUIRES_OWNER_VERIFICATION |
| ROLE-002 | AUTH-ec2f516170 | yonetici | Evet | Var | MATCH_CANDIDATE_REQUIRES_OWNER_VERIFICATION |

Anonim Auth referansları rapor içi karşılaştırma etiketleridir; gerçek UID değildir ve veritabanına yazılmamıştır.

## 4. İlk yönetici kararı

Bu envanter iki yönetici adayı olduğunu gösterir. İlk yönetici hesabını teknik sorgu tek başına seçemez. İşletme sahibi/atanmış yetkili, hangi gerçek kişinin hangi mevcut Auth hesabını kontrol ettiğini bağımsız olarak teyit etmelidir.

- ROLE-001 / AUTH-ea5f152a61: hesap sahibi henüz doğrulanmadı.
- ROLE-002 / AUTH-ec2f516170: hesap sahibi henüz doğrulanmadı.
- İki hesabın da e-posta doğrulaması ve geçmiş giriş kaydı var; bunlar tek başına sahiplik onayı değildir.

## 5. Sonraki güvenli adım

1. Yetkili kişi ilk yönetici olacak hesabı açıkça seçer.
2. Seçilen kişi kendi mevcut hesabıyla giriş yaparak hesabın kendisine ait olduğunu doğrular.
3. Sunucu tarafında oturumun Auth UID'si teyit edilir.
4. Diğer yönetici adayı ve diğer personel hesapları için aynı doğrulama yapılır.
5. Onaylı UID listesi hazırlanır; bu aşamada dahi rol yazımı yapılmaz.
6. Bootstrap ve UID rol geçişi ayrı test ve canlı değişiklik onayından sonra ele alınır.

## 6. Yapılmayan işlemler

- Auth kullanıcısı oluşturma/silme/değiştirme yapılmadı.
- E-posta, parola, rol veya UID güncellenmedi.
- Rol tablosu oluşturulmadı ve rol ataması yapılmadı.
- SQL DDL, migration, Edge Function veya deploy çalıştırılmadı.
- RLS/policy değişikliği yapılmadı.

**Sonuç:** Veri eşleşmesi sayısal olarak temiz görünüyor (2/2 tekil aday), ancak hesap sahipliği doğrulanmadığı için hiçbir aday `VERIFIED` statüsüne geçirilmedi.
