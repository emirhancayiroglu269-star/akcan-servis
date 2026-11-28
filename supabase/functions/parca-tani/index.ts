// Fotoğraftan yedek parça tanıma: programdaki yetkili kullanıcı fotoğraf gönderir,
// yapay zekâ parçanın adını, stokta aranacak kelimeleri ve okunabilen numaraları döndürür.
// Gerekli secret: ANTHROPIC_API_KEY (isteğe bağlı: ANTHROPIC_MODEL)
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const yanit = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const metin = (v: unknown, n = 200) => String(v ?? "").trim().slice(0, n);
const dizi = (v: unknown, n = 6) => (Array.isArray(v) ? v : []).map((x) => metin(x, 60)).filter(Boolean).slice(0, n);

const istem = (arac: string) => `Bu fotoğraftaki otomotiv yedek parçasını tanımla.${arac ? ` Parçanın takılacağı araç: ${arac}.` : ""}
Türkiye'deki yedek parça dükkânlarının stok kartlarında kullanılan Türkçe adları kullan (örnek: "ön fren balatası", "yağ filtresi", "debriyaj seti", "rot başı", "amortisör takozu").
Yalnızca şu JSON'u döndür, başka hiçbir şey yazma:
{"parca":"parçanın kısa Türkçe adı","kategori":"fren, motor, süspansiyon, filtre, elektrik, soğutma vb.","kelimeler":["stokta aranacak 2-5 kısa Türkçe kelime ya da ifade, en ayırt edici olan önce"],"oem":["fotoğrafta gerçekten okunabilen parça / OEM numaraları; okunamıyorsa boş liste, uydurma"],"marka":"parçanın üzerinde görünen üretici markası, yoksa boş","aciklama":"tek cümlelik açıklama","eminlik":"yüksek, orta ya da düşük"}
Fotoğrafta bir araç parçası yoksa "parca" alanına "tanınamadı" yaz.`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const kendi = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: req.headers.get("Authorization") || "" } }, auth: { persistSession: false },
    });
    const { data: rol, error: re } = await kendi.rpc("akcan_rol");
    if (re || !rol || rol === "yok") return yanit({ hata: "Bu işlem için programa giriş yapmış olmalısınız" }, 403);

    const anahtar = Deno.env.get("ANTHROPIC_API_KEY");
    if (!anahtar) return yanit({ hata: "ANTHROPIC_API_KEY tanımlı değil" }, 503);

    const b = await req.json();
    const resim = String(b?.resim || "");
    if (!resim || resim.length > 7_000_000 || !/^[A-Za-z0-9+/=]+$/.test(resim.slice(0, 200))) return yanit({ hata: "Fotoğraf eksik ya da çok büyük" }, 400);
    const arac = [b?.arac?.marka, b?.arac?.model, b?.arac?.yil].map((x) => metin(x, 40)).filter(Boolean).join(" ");

    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": anahtar, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({
        model: Deno.env.get("ANTHROPIC_MODEL") || "claude-sonnet-5-5",
        max_tokens: 700,
        messages: [{ role: "user", content: [
          { type: "image", source: { type: "base64", media_type: "image/jpeg", data: resim } },
          { type: "text", text: istem(arac) },
        ] }],
      }),
    });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok) return yanit({ hata: "Yapay zekâ servisi yanıt vermedi: " + metin(j?.error?.message || r.status, 200) }, 502);
    const t = (j.content || []).filter((c: any) => c.type === "text").map((c: any) => c.text).join("");
    const m = t.match(/\{[\s\S]*\}/);
    let o: any;
    try { o = JSON.parse(m ? m[0] : t); } catch { return yanit({ hata: "Yapay zekâ yanıtı okunamadı, tekrar deneyin" }, 502); }
    return yanit({ ok: true, sonuc: {
      parca: metin(o.parca, 80), kategori: metin(o.kategori, 40), kelimeler: dizi(o.kelimeler), oem: dizi(o.oem),
      marka: metin(o.marka, 40), aciklama: metin(o.aciklama, 240), eminlik: metin(o.eminlik, 12),
    } });
  } catch (e) {
    return yanit({ hata: String((e as Error).message || e).slice(0, 300) }, 500);
  }
});
