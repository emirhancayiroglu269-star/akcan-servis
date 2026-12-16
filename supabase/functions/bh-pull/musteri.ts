// BizimHesap carisini programdaki müşteri kaydıyla birleştirir.
// Ad ve bakiye her zaman BizimHesap'tan gelir (BizimHesap API'sinde cari güncelleme yok; ad iki yerde farklı olmasın).
// Telefon, e-posta, adres ve vergi bilgisi BizimHesap'ta doluysa BizimHesap'tan gelir; BizimHesap'ta boşsa
// programda girilen değer silinmez (önceden her eşitlemede boşla eziliyordu).
type Rec = Record<string, any>;
export function musteriBirlestir(eski: Rec, c: Rec, trNum: (v: unknown) => number): Rec {
  const dolu = (v: unknown) => String(v ?? "").trim();
  const vergiBH = [c.taxoffice, c.taxno].map(dolu).filter(Boolean).join(" ");
  return {
    ...eski,
    ad: dolu(c.title),
    tel: dolu(c.phone) || eski.tel || "",
    eposta: dolu(c.email) || eski.eposta || "",
    adres: dolu(c.address) || eski.adres || "",
    vergi: vergiBH || eski.vergi || "",
    devir: trNum(c.balance), bhId: c.id, bhKod: c.code || "", kaynak: "BizimHesap",
  };
}
