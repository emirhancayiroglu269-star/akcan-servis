# Akcan Oto Servis

Akcan Group Otomotiv için oto servis + perakende satış programı.

- Site: GitHub Pages (`index.html`)
- Veri: Supabase projesi `akcan-servis` (tablo `docs`, giriş zorunlu)
- BizimHesap: `supabase/functions/bh-push` (programdaki satış/iş emri/tahsilatı anında gönderir), `bh-pull` (5 dakikada bir ürün, depo stoğu, müşteri ve bakiye çeker)
- BizimHesap token'ı yalnızca Supabase Edge Function secret `BH_TOKEN` olarak saklanır; bu depoda yoktur.
- Fotoğrafla parça bulma: `supabase/functions/parca-tani` (Supabase secret `ANTHROPIC_API_KEY` gerekir; isteğe bağlı `ANTHROPIC_MODEL`)
- Bakım paketleri `docs` tablosunda `paketler` koleksiyonunda tutulur.
