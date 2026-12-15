/*
  AKADEMİK SAĞLAYICI İSTEMCİ TANIMI (Verified Sources, Faz 1B, 15.12.2026).
  Saf; testi tests/unit/pdf-dogrulama-adaylar.test.ts içinde.

  15.12.2026'da doğrulandı: OpenAlex anahtarsız isteklere şunu dönüyor:
  "No API key, so this request shares one free daily budget ($0.10) with
  everyone on your network's IP address." Arama isteği 0,001 $ — anahtarsız
  bir sunucu IP'si (Vercel'de başka müşterilerle paylaşılan) günde ~100
  aramada OpenAlex'ten düşebilir. Anahtar ücretsiz (kendi günlük bütçesi)
  ama bir e-posta ile alınır: kod anahtar ÜRETMEZ, yalnızca tanımlıysa
  okur ve hiçbir yerde yazdırmaz.
    OPENALEX_API_KEY      → OpenAlex isteğine api_key
    ARVOLAB_API_ILETISIM  → OpenAlex mailto ve Crossref User-Agent'taki
                            iletişim adresi (Crossref "polite" havuzu)
  İkisi de yoksa davranış eskisi gibidir.
*/

/** process.env ya da testte düz bir nesne (NODE_ENV zorunlu olmasın). */
type Ortam = Readonly<Record<string, string | undefined>>;

const EPOSTA = /^[^\s@<>()"',;]+@[^\s@<>()"',;]+\.[a-z]{2,}$/i;

export function iletisimAdresi(ortam: Ortam = process.env): string | null {
  const d = ortam.ARVOLAB_API_ILETISIM?.trim();
  return d && EPOSTA.test(d) ? d : null;
}

/** OpenAlex adresine tanımlıysa api_key ve mailto ekler. */
export function openAlexAdresiniTanimla(adres: string, ortam: Ortam = process.env): string {
  const url = new URL(adres);
  const anahtar = ortam.OPENALEX_API_KEY?.trim();
  if (anahtar && /^[A-Za-z0-9_-]{8,200}$/.test(anahtar)) url.searchParams.set("api_key", anahtar);
  const posta = iletisimAdresi(ortam);
  if (posta) url.searchParams.set("mailto", posta);
  return url.toString();
}

/** Crossref'in önerdiği biçim: "Uygulama/sürüm (adres; mailto:posta)". Yalnızca ASCII. */
export function crossrefKullaniciAjani(temel: string, ortam: Ortam = process.env): string {
  const posta = iletisimAdresi(ortam);
  if (!posta || !/^[\x20-\x7e]+$/.test(posta)) return temel;
  return temel.endsWith(")") ? `${temel.slice(0, -1)}; mailto:${posta})` : `${temel} (mailto:${posta})`;
}

/** Günlüğe yazılacak adres: api_key ve mailto maskelenir (anahtar loglara düşmesin). */
export function gunlukAdresi(adres: string): string {
  try {
    const url = new URL(adres);
    for (const k of ["api_key", "mailto"]) if (url.searchParams.has(k)) url.searchParams.set(k, "***");
    return url.toString();
  } catch {
    return "[geçersiz adres]";
  }
}
