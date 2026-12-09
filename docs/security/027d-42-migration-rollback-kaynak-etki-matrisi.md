# 027d-42 — Migration geri dönüş kaynak ve etki matrisi

**Tarih:** 9 Aralık 2026  
**Dal:** `docs/akcan-guvenlik-durum-027d`  
**Durum:** Geri dönüş SQL dosyalarının ad/yol ve ilgili migration açıklamalarına dayalı statik plan. Hiçbir geri dönüş SQL'i çalıştırılmadı.

## 1. Amaç

Geri dönüş dosyasının varlığını, güvenli rollback kanıtı olarak kabul etmemek. Özellikle BizimHesap belge/tahsilat alanlarında rollback'in veri korumasını gevşetip geçmiş işlemleri veya belge kimliğini etkileyebileceğini görünür kılmak.

## 2. Repo'da görülen dosya eşleşmeleri

| Migration | Kaynak | Geri dönüş dosyası | Statik etki / doğrulanması gereken |
|---|---|---|---|
| 009 | `supabase/migrations/009_guvenlik_yonetici.sql` | `supabase/geri_donus/009_geri.sql` | Rol fonksiyonu ve fail-closed davranış; geri dönüş 003 fail-open kuralını geri getirebilir mi? Kritik inceleme |
| 010 | `010_bh_kilit.sql` | `010_geri.sql` | BizimHesap kilit/yama ve korunan alanlar; mükerrer gönderim ve alan ezilmesi riski |
| 011 | `011_bh_yetki.sql` | `011_geri.sql` | İptal/silme yetkileri; gönderilmiş belgenin silinmesi veya iptal korumasının kalkması riski |
| 012 | `012_tahsilat_yetki.sql` | `012_geri.sql` | Tahsilat/ödeme koruma ve geçmiş; audit/işlem bütünlüğü etkisi |
| 013 | `013_belge_kimlik_koruma.sql` | `013_geri.sql` | col/id ve data.id koruması; belge kimliği değiştirilebilir hale gelebilir |
| 014 | `014_bh_belirsiz.sql` | `014_geri.sql` | Belirsiz gönderim kontrolü; yanlış tekrar gönderim/çift tahsilat riski |
| 015 | `015_bh_ekleme_koruma.sql` | `015_geri.sql` | Yeni kayıtta BizimHesap kimlik ve durum alanı enjeksiyon koruması |

Dosya eşleşmeleri yalnızca repo ağacındaki ad/yol gözlemidir. İçeriklerin semantik olarak tam geri dönüş sağladığı, migration'larla aynı commit'te olduğu veya canlı şemaya uyduğu henüz onaylanmadı.

## 3. Zorunlu rollback inceleme yöntemi

Her eşleşme için:
1. Migration ve geri dönüş SQL'ini birlikte oku; yalnızca dosya adına bakarak karar verme.
2. Oluşturulan/değiştirilen her fonksiyon, trigger, policy, index, constraint ve grant için ters işlemi eşle.
3. Veri dönüşümü veya JSONB alanı temizliği varsa rollback'in veriyi geri getiremeyeceğini açıkça işaretle.
4. Fonksiyon overload'ları ve eski imzalar için yanlış nesnenin drop edilmediğini kontrol et.
5. SECURITY DEFINER owner, search_path ve EXECUTE grant durumunu karşılaştır.
6. BizimHesap gönderilmiş belge/tahsilat kayıtlarının semantiğini bozan her rollback'i engelle.
7. Geri dönüşü yalnızca izole sentetik fixture üzerinde prova et; canlıya komut üretme/çalıştırma bu kapsamın dışındadır.

## 4. Kırmızı çizgiler

- 009 geri dönüşü boş listeyle herkesi yönetici yapan 003 davranışını yeniden etkinleştirecekse kabul edilmez.
- İki mevcut yönetici doğrulanmadan 009/rol fonksiyonu rollback'i tasarlanmaz.
- 010–015 geri dönüşleri BizimHesap gönderim kimliklerini, tahsilat geçmişini veya belge kimliğini kaybettirecekse uygulanmaz.
- Rollback SQL'i migration history'yi elle değiştirmek için kullanılmaz.
- Geri dönüş dosyalarının bulunması canlı migration drift'ini çözmez.
- Üretim verisini yedekten geri yükleme veya Auth kullanıcılarını değiştirme bu planın dışında ve ayrıca onay gerektirir.

## 5. Şu anki karar

**Rollback uygulanabilirliği doğrulanmış değildir.** Bu dosyalar yalnızca repo'da mevcuttur. İçerik bazında ters etki analizi ve izole prova tamamlanmadan geri dönüş talimatı verilemez.

**Sınır:** Bu çalışma rollback dosyalarının içeriğini çalıştırmadı; Supabase bağlantısı, SQL/migration, Auth, Edge deploy veya main işlemi yapılmadı.
