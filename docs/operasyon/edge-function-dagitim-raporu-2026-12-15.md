# Edge Function dağıtım raporu — 15.12.2026 (bakım penceresi)

Proje: amtgrdyongsmkrfdmhgq · Kaynak: `entegrasyon/tek-hat` (fonksiyon kodu CI'da test edilen aab4153 ile aynı)
Şema izi dağıtımlar boyunca: 41d7d539df49cc8c7e835973aec91f0a (009–020 uygulanmış) · Cron: 5/5 kapalı

| Fonksiyon | Eski sürüm (yedek) | Yeni sürüm | Dağıtım (TR) | verify_jwt | ezbr_sha256 | Kod karşılaştırması | Kimliksiz test (kullanıcı, tarayıcı) |
|---|---|---|---|---|---|---|---|
| bh-pull | v8 · 25ac864e… | **v9** ACTIVE | 10:13 | false (korundu) | 24559d9a… | geri okunan index.ts + _shared/bh.ts = depo | 10:20 · 401 `{"error":"yetkisiz"}` ✅ |
| bh-push | v6 · 73cd6203… | **v7** ACTIVE | 10:24 | false (korundu) | 70bfeac6… | geri okunan index.ts + _shared/bh.ts = depo | 10:27 · 401 `{"error":"yetkisiz"}` ✅ |
| kullanici-yonet | v1 · ce4a739c… | **v2** ACTIVE | 10:39 | true (korundu) | 1b5c53f2… | geri okunan index.ts + _shared/bh.ts = depo | 10:40 · 401 `UNAUTHORIZED_NO_AUTH_HEADER` ✅ |

Karşılaştırma yöntemi: `get_edge_function` ile canlıdan geri okunan dosyalar depodaki dosyalarla içerik olarak karşılaştırıldı (ezbr paket özeti depodan hesaplanamaz).

## Dağıtımlar sırasında doğrulananlar
- Her dağıtımdan önce: canlı sürüm beklenen eski sürüm, şema izi 41d7d539…, UID/rol 2/2 (feabf446 yönetici, cd49cd84 kasiyer).
- Veri değişmedi: docs 14186, son yazma 10:06:49 (020); kullanıcı listesi ve rol tablosu 09:49:16; Auth hesabı 2 (davet gönderilmedi).
- BizimHesap'a istek gitmedi (cron kapalı, fonksiyonlar çağrılmadı); net kuyruğu 0; bhKilit 0.
- Diğer fonksiyonlar değişmedi (bh-hareket v6, bh-rapor v2, randevu v2, teklif v2, yedek v1, parca-tani v1, bh-test v2).
- Cron açıldığında bh-push ilk taramada işleyecek kayıt: 0 (bekleyen gönderim, yarım niyet, belirsiz işlem yok).

## Yeni sürümlerin özü
- bh-pull v9: müşteri karşılaştırmasında carigizli.devir geri birleştirilir (değişmeyen müşteri yazılmaz); faturalı işareti akcan_bh_yama ile.
- bh-push v7: akcan_bh_kilit_al (atomik kilit) + akcan_bh_yama (yalnız BH alanları, sürüm denetimli); niyet kaydı, belirsiz işlem mutabakatı, iptal öncesi faturalaşma kontrolü.
- kullanici-yonet v2: UID tabanlı rol yönetimi (akcan_yonetici_rol_guncelle, service_role); davet + zorunlu ilk şifre; son yönetici koruması; çıkarmada Auth hesabı silinmez.

## Geri dönüş
- bh-pull / bh-push: `docs/operasyon/canli-fonksiyon-yedek/` içindeki v8 / v6 kodu aynı verify_jwt ile yeniden dağıtılır.
- kullanici-yonet: v1'e tek başına dönülmez (UID'siz kayıt yazıp yeni yapıyı kilitleyebilir); 016 geri dönüşüyle birlikte ya da kullanıcı yönetimi kullanılmadan.

## Açık konular
- Yeni kullanıcı daveti: site yayınlanana kadar kullanılmamalı; özel SMTP yoksa davet e-postası gitmeyebilir.
- Takip: silinen mükerrer müşteri F853E65C55DB4A43ABD128B0D7BAB09D ve ona işaret eden 3 bhhareket kaydı (13.500 / 13.000 / 500) — karar kullanıcıda.
- Sıradaki aşamalar (ayrı onay): main'e merge / site yayını, cron'ların açılması ve izleme.
