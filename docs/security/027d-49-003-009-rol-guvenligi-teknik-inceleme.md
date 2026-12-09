# 027d-49 — 003/009 rol güvenliği teknik inceleme ve hedef tasarım

Dal: `docs/akcan-guvenlik-durum-027d`  
İncelenen kaynak: `001_akcan_servis.sql`, `003_roller.sql`, `009_guvenlik_yonetici.sql`, `009_geri.sql`

## Kapsam

Bu belge mevcut repo dosyalarını esas alarak statik inceleme ve hedef tasarım yapar. Canlı Supabase'e bağlanılmamış; SQL çalıştırılmamış; Auth kullanıcıları, rol kayıtları, RLS politikaları veya veriler değiştirilmemiştir.

## Kaynakta doğrulanan davranış

### 001 — başlangıç RLS politikaları

`public.docs` tablosunda RLS etkinleştiriliyor. Başlangıçta authenticated kullanıcılar için genel okuma ve yazma politikaları oluşturuluyor. 003 bu iki isimli politikayı kaldırıp daha kısıtlı politikalar kurmayı amaçlıyor.

### 003 — mevcut rol fonksiyonu

`public.akcan_rol()`:
- `ayarlar/kullanicilar` kaydı yoksa veya `liste` boşsa `yonetici` döndürüyor.
- Aksi halde JWT e-postasıyla JSONB kullanıcı listesindeki e-postayı karşılaştırıyor.
- Kayıt bulunamazsa `yok` döndürüyor.
- SECURITY DEFINER olarak çalışıyor; `search_path = public`.
- EXECUTE izni authenticated rolüne veriliyor; public ve anon'dan kaldırılıyor.

**P0:** Liste yokluğu/boşluğu yönetici yetkisine dönüşüyor. Varsayılan davranış reddetmek olmalı.

### 003 — docs RLS politikaları

- Okuma: rol `yok` değilse izin.
- Ekleme: rol `yok` değilse izin; `ayarlar` koleksiyonu için ayrıca yönetici rolü gerekir.
- Güncelleme: benzer koşul.
- Silme: yalnızca yönetici.

Politikalar yalnızca `docs` tablosundaki bu dört işlem için değerlendirilmelidir. Başka tabloların politikaları veya uygulama/API katmanındaki yetkiler bu dosyalardan çıkarılamaz.

### 009 — fail-closed fakat e-posta tabanlı

009 boş kullanıcı listesi halinde `yok` döndürerek 003'teki fail-open açığını kapatıyor. Ancak:
- Yönetici hesabını migration içine sabit bir e-posta ile yazıyor.
- Yetkilendirme kimliği JWT e-postası üzerinden yapılıyor.
- E-posta değişikliği/yeniden atama ve hesap sahipliği için kalıcı Auth UID bağını kurmuyor.
- `jsonb_array_length` çağrısı `liste` alanının gerçekten JSON array olduğu varsayımına dayanıyor. Bozuk veri tipinde fonksiyon hata verebilir; güvenli ve kontrollü veri doğrulaması gerekir.

### 009 rollback

`009_geri.sql` eski 003 fonksiyon davranışını geri yükler. Liste boşaldığında veya kayıt silindiğinde herkesi yönetici sayabilir. Bu nedenle güvenlik geri dönüşü olarak kabul edilmemeli; kullanılmamalı.

## Hedef mimari

1. Yetki kimliği olarak `auth.uid()` kullanılmalı; e-posta tek başına yetki anahtarı olmamalı.
2. Rol kaydı Auth UID ile birebir eşleşmeli. Mevcut `docs/ayarlar/kullanicilar` JSONB yapısı korunacaksa kullanıcı nesnelerinde sabit `uid` alanı zorunlu hale getirilmeli; mümkünse ileride ayrı ve kısıtlı bir üyelik tablosuna geçiş ayrıca değerlendirilmelidir.
3. UID eşleşmesi yoksa, rol alanı yoksa, rol izin verilen değerlerden biri değilse veya kullanıcı listesi yok/boş/bozuksa sonuç `yok` olmalı.
4. Rol değerleri allowlist ile sınırlandırılmalı: mevcut uygulamanın gerçekten kullandığı roller doğrulandıktan sonra `yonetici`, `usta`, `kasiyer` gibi değerler kabul edilmeli.
5. Yönetici hesabı migration dosyasına e-posta yazarak oluşturulmamalı. İlk yönetici UID'si güvenilir bir kurulum/operasyon adımıyla, doğrulanmış Auth hesabına bağlanmalı. Bu işlem service-role veya eşdeğer güvenilir yönetim kanalı gerektiriyorsa istemci tarafına hiçbir zaman service-role anahtarı konulmamalı.
6. Kullanıcı kendi rolünü veya UID'sini istemci üzerinden yükseltememeli. Kullanıcı listesi ve rol alanları yalnızca yönetici tarafından değiştirilebilmeli; RLS ve gerekirse trigger ile alan bazında koruma yapılmalı.
7. SECURITY DEFINER fonksiyonları minimum yetkiyle çalışmalı; sabit `search_path`, şema nitelikli tablo/fonksiyon adları, açık EXECUTE izinleri ve sahibi/çalışma rolü doğrulanmalı.
8. RLS politikalarının tamamı birlikte değerlendirilmelidir. PostgreSQL'de permissive politikalar OR ile birleşebildiğinden eski/genel bir politika kalırsa yeni dar politika tek başına koruma sağlamaz.

## Uygulamadan önce çözülmesi gereken veri geçişi

UID tabanlı fonksiyona geçildiğinde mevcut e-posta kayıtlarının UID alanı yoksa kullanıcılar eşleşmeyebilir. Bu nedenle geçiş sırası:
1. Auth kullanıcılarının gerçek UID'lerini güvenilir kaynaktan doğrula.
2. Mevcut JSONB kullanıcı kayıtlarıyla birebir eşleştir; yalnızca e-posta benzerliğine dayanarak otomatik UID atama yapma.
3. Yönetici UID'sini hesap sahibinin açık doğrulamasıyla belirle.
4. UID eşleşme raporunu hazırla; çakışan, eksik veya birden fazla eşleşen kayıtları karantinaya al.
5. Test ortamında UID alanlarını doldur ve rol fonksiyonunu doğrula.
6. RLS politika setini birlikte test et.
7. Yalnızca testler ve yedek/geri dönüş planı onaylandıktan sonra canlı geçişi ayrı bir onayla ele al.

**Şu anda UID'ler bilinmediğinden migration içine bir UID yazılmayacak ve otomatik yönetici seçilmeyecek.**

## Zorunlu test matrisi

| Senaryo | Beklenen rol/sonuç |
|---|---|
| Auth yok / anon | `akcan_rol` çalıştırma izni yok; docs erişimi yok |
| Auth UID listede yok | `yok` |
| Kullanıcı listesi kaydı yok | `yok` |
| Liste boş | `yok` |
| Liste alanı JSON array değil | Kontrollü güvenli ret; beklenmeyen SQL hatası olmamalı |
| UID eşleşiyor, rol `usta` | `usta` |
| UID eşleşiyor, rol `kasiyer` | `kasiyer` |
| UID eşleşiyor, rol geçersiz | `yok` |
| Kullanıcı kendi rolünü yönetici yapmaya çalışır | RLS/trigger tarafından reddedilir |
| Yönetici başka kullanıcıya izin verilen rol atar | İzin verilir ve denetlenebilir |
| E-posta değişir, UID aynı kalır | Rol değişmeden devam eder |
| Aynı e-posta başka UID ile kullanılır | Yetki devralınmaz |
| Eski genel `FOR ALL` politikası kalır | Test başarısız; geçiş durdurulur |
| Yönetici kaydı kaldırılır | Yönetici yetkisi anında sona erer; kilitlenme senaryosu kontrollü yönetilir |

## Sonuç ve sonraki adım

003/009 için güvenlik yönü nettir: fail-closed + UID tabanlı yetkilendirme + doğrulanmış ilk yönetici kurulumu. Henüz çalıştırılabilir SQL üretilmemiştir. Bir sonraki teknik iş, uygulamanın kullanıcı listesini nasıl okuduğunu/yazdığını ve hangi rol değerlerini kullandığını repo genelinde taramak; ardından UID geçişinin frontend/backend uyumluluğunu belirlemektir.
