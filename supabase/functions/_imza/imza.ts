// İmzalı sistem çağrısı (B planı, 16.12.2026).
// Zamanlanmış işler (pg_cron → public.bh_cagir → pg_net) artık ham fn_secret anahtarını göndermez.
// Bunun yerine kısa ömürlü, tek fonksiyona ve tek gövdeye bağlı bir HMAC imzası gönderilir:
//   x-akcan-imza: v1.<unix_saniye>.<hex HMAC-SHA256(fn_secret, "v1|<fonksiyon>|<unix_saniye>|<sha256hex(gövde)>")>
// pg_net kuyruğunu okuyabilen biri imzayı görse bile en fazla IMZA_SURE_SN saniye içinde, yalnız aynı
// fonksiyonu aynı gövdeyle çağırabilir; anahtarın kendisini elde edemez.
// İmzayı üreten SQL tarafı: private.akcan_imza(fn, govde) — supabase/migrations/021_imzali_cagri.sql

export const IMZA_SURE_SN = 300;
const enc = new TextEncoder();
const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");

export async function sha256Hex(s: string): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", enc.encode(s)));
}

export async function hmacHex(anahtar: string, mesaj: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", enc.encode(anahtar), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", k, enc.encode(mesaj)));
}

function sabitZamanliEsit(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let f = 0;
  for (let i = 0; i < a.length; i++) f |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return f === 0;
}

/** İstek adresinden fonksiyon adı: ".../functions/v1/<ad>/..." ya da "/<ad>/..." */
export function fonksiyonAdi(url: string): string {
  const p = new URL(url).pathname.split("/").filter(Boolean);
  const i = p.indexOf("v1");
  return (i >= 0 ? p[i + 1] : p[0]) || "";
}

export async function imzaDogrula(
  anahtar: string, baslik: string | null, fn: string, govde: string, simdiMs: number = Date.now(),
): Promise<boolean> {
  if (!anahtar || !baslik || !fn) return false;
  const m = /^v1\.(\d{9,12})\.([0-9a-f]{64})$/.exec(baslik.trim());
  if (!m) return false;
  if (Math.abs(simdiMs / 1000 - Number(m[1])) > IMZA_SURE_SN) return false;
  const beklenen = await hmacHex(anahtar, `v1|${fn}|${m[1]}|${await sha256Hex(govde)}`);
  return sabitZamanliEsit(beklenen, m[2]);
}

// deno-lint-ignore no-explicit-any
type Okuyucu = { from: (t: string) => any };
let _anahtar: string | null = null;

/** Sistem (cron) çağrısı mı? Gövde okunmadan önce çağrılmalıdır; isteğin kopyasını okur. */
export async function sistemYetkili(req: Request, sb: Okuyucu): Promise<boolean> {
  const baslik = req.headers.get("x-akcan-imza");
  if (!baslik) return false;
  if (_anahtar === null) {
    const { data } = await sb.from("akcan_gizli").select("deger").eq("ad", "fn_secret").maybeSingle();
    _anahtar = data?.deger ?? "";
  }
  const govde = await req.clone().text();
  return imzaDogrula(_anahtar ?? "", baslik, fonksiyonAdi(req.url), govde);
}
