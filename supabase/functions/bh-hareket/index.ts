// BizimHesap'ta yapılan satış ve tahsilatları (cari ekstrelerinden) programa getirir.
// Yalnızca bakiyesi değişen carilerin ekstresi okunur; ilk çalışmada hepsi okunur. Mantık: ./calisma.ts
import { allDocs, getDoc, json, putDoc, sb, TOKEN, BH } from "../_shared/bh.ts";
import { sistemYetkili } from "../_imza/imza.ts";
import { calistir } from "./calisma.ts";

Deno.serve(async (req) => {
  if (!(await sistemYetkili(req, sb))) return json({ error: "yetkisiz" }, 401);
  if (!TOKEN) return json({ error: "BH_TOKEN tanımlı değil" }, 500);
  const sinir = Number(new URL(req.url).searchParams.get("max") || 0);
  const sonuc = await calistir({
    bhGet: (yol) => fetch(`${BH}${yol}`, { headers: { Token: TOKEN } }),
    getDoc, putDoc, allDocs,
    upsertDocs: async (satirlar) => { const { error } = await sb.from("docs").upsert(satirlar); if (error) throw new Error(error.message); },
    deleteDocs: async (col, idler) => { const { error } = await sb.from("docs").delete().eq("col", col).in("id", idler); if (error) throw new Error("silme: " + error.message); },
    simdi: () => Date.now(),
    bekle: (ms) => new Promise((r) => setTimeout(r, ms)),
    log: (...a) => console.log(...a),
  }, sinir);
  return json(sonuc, sonuc.ok === false ? 500 : 200);
});
