# Akcan Aktaran (Chrome eklentisi)

BizimHesap'ta elle girilen ve API ile alınamayan verileri Akcan ERP veritabanına (`bh_veri` tablosu) aktarır:
satış / alış / teklif belgeleri, kasa-banka hesapları, masraflar, krediler, çek ve senet portföyü, projeler,
cari listeleri ve açılan belge ayrıntıları (kalemler).

## Nasıl çalışır (2.0)
- BizimHesap sekmesinde, sayfanın **kendi** yüklediği verileri ve ekran tablolarını okur. BizimHesap'a hiçbir şey yazmaz.
- Okuma için yalnız iki BizimHesap adresini kendisi çağırır: belge listesi (sayfa sayfa) ve belge ayrıntısı (kalemler).
- Kasa/banka/POS hesaplarının hareket ekranlarını ve (tüm geçmiş taramasında) her tedarikçinin ayrıntılı ekstresini açar.
- Mesai saatinde (08:00–21:00) iki saatte bir arka planda bir sekmede tarar: listeler, son 300 belge ve değişen
  belgelerin kalemleri. Günün ilk taraması "tüm geçmiş"tir. "Şimdi tara" ve "Tüm geçmişi çek" düğmeleri hemen başlatır.
- Belge kalemleri yalnız belge değiştiyse yeniden okunur.
- Aynı kayıt ikinci kez gelirse yeni satır açılmaz; içerik değişmediyse veritabanına hiç yazılmaz.

## Güvenlik
- Giriş, kullanıcı, firma, ayar, e-ticaret, entegrasyon ve güvenlik ekranları/adresleri hiç okunmaz.
- Parola, anahtar, kart numarası, IBAN, kimlik numarası gibi alanlar veritabanına gitmeden `[gizli]` yapılır.
- Eklenti yalnız Akcan ERP **yönetici** hesabıyla çalışır. Şifre saklanmaz; yalnız oturum belirteci tutulur.
- Eklentide gizli anahtar yoktur (yalnız sitedeki herkese açık anahtar).

## Güncelleme (1.0 kuruluysa)
Eski klasörün içeriğini yeni dosyalarla değiştirin, `chrome://extensions` sayfasında Akcan Aktaran'ın **yenile** (↻) düğmesine basın. Giriş bilgisi korunur.

## Kurulum (dükkândaki bilgisayar, Chrome 111 veya üstü)
1. `akcan-aktaran` klasörünü bilgisayara çıkarın (silinmeyecek bir yere, ör. `Belgeler\Akcan Aktaran`).
2. Chrome'da `chrome://extensions` adresini açın, sağ üstten **Geliştirici modu**nu açın.
3. **Paketlenmemiş öğe yükle** → `akcan-aktaran` klasörünü seçin.
4. Yapboz simgesinden **Akcan Aktaran**'ı sabitleyin, tıklayıp Akcan ERP yönetici hesabıyla giriş yapın.
5. Aynı Chrome'da BizimHesap'a giriş yapılı kalsın. "Şimdi tara" ile ilk aktarımı başlatın.

## Ön koşul
Veritabanında `025_bh_veri.sql` göçü uygulanmış olmalı (canlı göç onay ister).
