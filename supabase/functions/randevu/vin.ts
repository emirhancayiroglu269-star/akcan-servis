// Şase numarası (VIN) FORMAT doğrulaması — randevu edge function'ı bunu kullanır.
// Aynı kurallar randevu.html ve index.html içinde birebir kopyalanmıştır; tests/t70-vin-dogrulama.test.js
// üç kopyayı aynı senaryolarla çalıştırıp sonuçların aynı olduğunu denetler. Birini değiştirirseniz hepsini değiştirin.
//
// Kurallar: boşluklar (her tür beyaz boşluk) atılır, harfler büyütülür; sonuç tam 17 karakter olmalı ve
// yalnızca A-Z (I, O, Q hariç) ile 0-9 içermeli. Türkçe harf, özel karakter ve sembol kabul edilmez.
// Bu yalnızca FORMAT kontrolüdür: aracın gerçek kimliğini doğrulamaz. Kontrol hanesi (9. hane) ve
// üretici/model/yıl çözümlemesi ayrı katmandır (yönetim panelinde uyarı olarak gösterilir, talebi reddetmez).

export const VIN_UZUNLUK = 17;
const TR_HARF = "ÇĞİÖŞÜçğıöşü";

export type VinSonuc = {
  deger: string; gecerli: boolean; kod: string; mesaj: string; uzunluk: number;
  eksik: number; fazla: number; gecersiz: { karakter: string; tur: string }[];
};

// Tek karakteri büyütür; büyütünce uzunluğu değişen karakterlere (ß → SS gibi) dokunmaz.
export function vinBuyut(c: string): string { const u = c.toUpperCase(); return Array.from(u).length === 1 ? u : c; }

export function vinNormalize(ham: unknown): string {
  return Array.from(String(ham ?? "").replace(/\s+/g, "")).map(vinBuyut).join("");
}

export function vinDogrula(ham: unknown): VinSonuc {
  const sonuc = (o: Partial<VinSonuc>): VinSonuc => ({ deger: "", gecerli: false, kod: "", mesaj: "", uzunluk: 0, eksik: 0, fazla: 0, gecersiz: [], ...o });
  if (ham !== null && ham !== undefined && typeof ham !== "string")
    return sonuc({ kod: "tur", mesaj: "Şase numarası metin olarak gönderilmeli." });
  const harfler = Array.from(String(ham ?? "").replace(/\s+/g, ""));
  const deger = harfler.map(vinBuyut).join("");
  const uzunluk = harfler.length;
  if (!uzunluk) return sonuc({ kod: "bos", mesaj: "Şase numarasını yazın (17 karakter).", eksik: VIN_UZUNLUK });
  const gecersiz: { karakter: string; tur: string }[] = [];
  for (const c of harfler) {
    const u = vinBuyut(c);
    const tur = TR_HARF.includes(c) ? "turkce" : /^[IOQ]$/.test(u) ? "ioq" : /^[A-Z0-9]$/.test(u) ? "" : "ozel";
    if (tur && !gecersiz.some((g) => g.karakter === u && g.tur === tur)) gecersiz.push({ karakter: u, tur });
  }
  const eksik = Math.max(0, VIN_UZUNLUK - uzunluk), fazla = Math.max(0, uzunluk - VIN_UZUNLUK);
  const liste = (tur: string) => gecersiz.filter((g) => g.tur === tur).map((g) => g.karakter);
  const parca: string[] = [];
  const tr = liste("turkce"), ioq = liste("ioq"), oz = liste("ozel");
  if (tr.length) parca.push(`Türkçe karakter kullanılamaz: ${tr.join(", ")}`);
  if (ioq.length) parca.push(`${ioq.join(", ")} harfi şase numarasında bulunmaz (${ioq.map((h) => h + " yerine " + (h === "I" ? "1" : "0")).join(", ")} olabilir)`);
  if (oz.length) parca.push(`Özel karakter ve sembol kabul edilmez: ${oz.map((c) => "“" + c + "”").join(" ")}`);
  if (eksik) parca.push(`${eksik} karakter eksik (${uzunluk}/17)`);
  if (fazla) parca.push(`${fazla} karakter fazla (${uzunluk}/17)`);
  if (parca.length) {
    const kod = tr.length ? "turkce" : ioq.length ? "ioq" : oz.length ? "ozel" : eksik ? "eksik" : "fazla";
    return sonuc({ deger, kod, mesaj: parca.join(" · "), uzunluk, eksik, fazla, gecersiz });
  }
  return sonuc({ deger, gecerli: true, kod: "tamam", mesaj: "Şase numarası formatı geçerli (17/17).", uzunluk });
}
