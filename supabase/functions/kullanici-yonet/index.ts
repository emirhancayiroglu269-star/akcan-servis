// Kullanıcı ve rol işlemleri: yalnızca UID tabanlı yetki kaydı, service-role RPC ile atomik güncelleme.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { sb } from "../_shared/bh.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const yanit = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const ROLLER = ["yonetici", "usta", "kasiyer"];

async function authKullaniciBul(eposta: string) {
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await sb.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    const bulunan = data.users.find((u) => String(u.email || "").toLowerCase() === eposta);
    if (bulunan) return bulunan;
    if (data.users.length < 1000) break;
  }
  return null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return yanit({ hata: "Yalnızca POST desteklenir." }, 405);

  try {
    const authorization = req.headers.get("Authorization") || "";
    if (!authorization.startsWith("Bearer ")) return yanit({ hata: "Giriş yapılmamış." }, 401);

    const kendi = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: authData, error: authError } = await kendi.auth.getUser();
    const yapan = authData.user;
    if (authError || !yapan?.id || !yapan.email) return yanit({ hata: "Geçerli oturum doğrulanamadı." }, 401);

    const b = await req.json();

    // Davet bağlantısını doğrulayan kullanıcı, uygulama verilerine erişmeden önce
    // kendi parolasını belirlemelidir. Bu işlem yalnızca doğrulanmış oturumla yapılır.
    if (b.islem === "ilk_sifre") {
      if (!yapan.email_confirmed_at) {
        return yanit({ hata: "Önce davet e-postasındaki doğrulama bağlantısını tamamlayın." }, 403);
      }
      const sifre = String(b.sifre || "");
      if (sifre.length < 12 || !/[a-z]/.test(sifre) || !/[A-Z]/.test(sifre) || !/[0-9]/.test(sifre)) {
        return yanit({ hata: "Şifre en az 12 karakter olmalı; büyük harf, küçük harf ve rakam içermeli." }, 400);
      }
      if (yapan.app_metadata?.akcan_password_setup_required !== true) {
        return yanit({ hata: "Bu hesap için zorunlu ilk şifre adımı bulunmuyor." }, 409);
      }
      const { error: passwordError } = await sb.auth.admin.updateUserById(yapan.id, {
        password: sifre,
        app_metadata: { ...(yapan.app_metadata || {}), akcan_password_setup_required: false },
      });
      if (passwordError) return yanit({ hata: "İlk şifre güvenli biçimde kaydedilemedi." }, 400);
      return yanit({ ok: true });
    }

    const { data: rol, error: rolError } = await kendi.rpc("akcan_rol");
    if (rolError) return yanit({ hata: "Yetki doğrulanamadı." }, 403);
    if (rol !== "yonetici") return yanit({ hata: "Bu işlemi yalnızca yönetici yapabilir." }, 403);
    const eposta = String(b.eposta || "").trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(eposta)) {
      return yanit({ hata: "Geçerli bir e-posta girin." }, 400);
    }

    const { data: mevcut, error: listeError } = await sb
      .from("docs").select("data").eq("col", "ayarlar").eq("id", "kullanicilar").maybeSingle();
    if (listeError) throw listeError;
    const liste = mevcut?.data?.liste;
    if (!Array.isArray(liste) || liste.length === 0 || liste.some((k: any) => !k.uid || !k.rol)) {
      return yanit({ hata: "Rol kayıtları henüz UID tabanlı güvenli yapıya geçirilmemiş. İşlem durduruldu." }, 409);
    }

    if (b.islem === "ekle") {
      if (!ROLLER.includes(b.rol)) return yanit({ hata: "Rol geçersiz." }, 400);
      if (liste.some((k: any) => String(k.eposta || "").toLowerCase() === eposta)) {
        return yanit({ hata: "Bu e-posta zaten listede." }, 400);
      }
      let target = null;
      let yeniOlusturuldu = false;
      const { data: invited, error: inviteError } = await sb.auth.admin.inviteUserByEmail(eposta, {
        data: { full_name: String(b.ad || "").trim() || eposta },
      });
      if (!inviteError) {
        target = invited.user;
        yeniOlusturuldu = true;
      } else if (/already|registered|exists/i.test(inviteError.message)) {
        target = await authKullaniciBul(eposta);
      } else {
        return yanit({ hata: "Davet e-postası gönderilemedi. Auth e-posta/SMTP ayarlarını kontrol edin." }, 400);
      }

      if (!target?.id || String(target.email || "").toLowerCase() !== eposta) {
        return yanit({ hata: "Hedef Auth hesabı tekil olarak doğrulanamadı." }, 409);
      }
      // Yeni davet hesabı, parola kurulumu tamamlanana kadar JWT rol kontrolünde kapalı kalır.
      if (yeniOlusturuldu) {
        const { error: setupFlagError } = await sb.auth.admin.updateUserById(target.id, {
          app_metadata: { ...(target.app_metadata || {}), akcan_password_setup_required: true },
        });
        if (setupFlagError) {
          const { error: cleanupError } = await sb.auth.admin.deleteUser(target.id);
          if (cleanupError) {
            console.error("İlk parola bayrağı yazılamadı ve davet hesabı temizlenemedi:", target.id, cleanupError.message);
            return yanit({ hata: "Davet güvenli biçimde tamamlanamadı; Auth kullanıcılarını kontrol edin." }, 500);
          }
          return yanit({ hata: "Davet hesabı güvenli ilk şifre adımına hazırlanamadı." }, 500);
        }
      }
      // Mevcut Auth hesabında doğrulanmış e-posta aranır; yeni davet hesabı
      // ilk şifresini belirleyene kadar rol kontrolünde kapalı tutulur.
      if (!yeniOlusturuldu && !target.email_confirmed_at) {
        return yanit({ hata: "Mevcut Auth hesabının e-posta adresi henüz doğrulanmamış. Rol atanmadı." }, 409);
      }

      const { data: yeniListe, error: roleError } = await sb.rpc("akcan_yonetici_rol_guncelle", {
        p_user_id: target.id, p_eposta: eposta, p_ad: String(b.ad || "").trim() || eposta,
        p_rol: b.rol, p_islem: "upsert",
      });
      if (roleError) {
        if (yeniOlusturuldu) {
          const { error: cleanupError } = await sb.auth.admin.deleteUser(target.id);
          if (cleanupError) {
            console.error("Davet hesabı otomatik temizlenemedi:", target.id, cleanupError.message);
            return yanit({
              hata: "Rol kaydı oluşturulamadı ve davet hesabı otomatik temizlenemedi. Auth kullanıcılarını kontrol edin.",
            }, 500);
          }
        }
        return yanit({ hata: "Rol kaydı güvenli biçimde oluşturulamadı." }, 400);
      }
      return yanit({ ok: true, liste: yeniListe });
    }

    const hedef = liste.find((k: any) => String(k.eposta || "").toLowerCase() === eposta);
    if (!hedef?.uid) return yanit({ hata: "UID tabanlı kullanıcı kaydı bulunamadı." }, 404);
    if (hedef.uid === yapan.id) {
      if (b.islem === "cikar") return yanit({ hata: "Kendinizi kullanıcı listesinden çıkaramazsınız." }, 400);
      if (b.islem === "rol" && b.rol !== "yonetici") {
        return yanit({ hata: "Kendi yönetici yetkinizi bu ekrandan kaldıramazsınız." }, 400);
      }
    }

    if (b.islem === "rol") {
      if (!ROLLER.includes(b.rol)) return yanit({ hata: "Rol geçersiz." }, 400);
      const { data: yeniListe, error } = await sb.rpc("akcan_yonetici_rol_guncelle", {
        p_user_id: hedef.uid, p_eposta: eposta, p_ad: String(hedef.ad || eposta),
        p_rol: b.rol, p_islem: "upsert",
      });
      if (error) return yanit({ hata: "Rol değişikliği güvenli biçimde kaydedilemedi." }, 400);
      return yanit({ ok: true, liste: yeniListe });
    }

    if (b.islem === "cikar") {
      const { data: yeniListe, error } = await sb.rpc("akcan_yonetici_rol_guncelle", {
        p_user_id: hedef.uid, p_eposta: eposta, p_ad: String(hedef.ad || eposta),
        p_rol: null, p_islem: "cikar",
      });
      if (error) return yanit({ hata: "Kullanıcı yetkisi kaldırılamadı." }, 400);
      // Auth hesabı silinmez. Rol tablosundan çıkarıldığı için sonraki yetki
      // kontrolleri anında 'yok' döner; hesabın ve geçmiş kayıtların korunması sağlanır.
      return yanit({ ok: true, liste: yeniListe });
    }

    return yanit({ hata: "İşlem geçersiz." }, 400);
  } catch {
    return yanit({ hata: "Kullanıcı işlemi tamamlanamadı." }, 500);
  }
});
