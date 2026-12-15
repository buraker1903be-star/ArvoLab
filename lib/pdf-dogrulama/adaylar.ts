/*
  PDF ADAY KEŞFİ (Verified Sources, Faz 1B, 15.12.2026). Saf modül; testi
  tests/unit/pdf-dogrulama-adaylar.test.ts.

  OpenAlex ve Crossref kayıtlarından PDF adaylarını AYRI alanlarla çıkarır:
  doğrudan PDF adresi, yayıncı açılış sayfası, lisans, yayın sürümü ve
  adayın hangi sağlayıcıdan geldiği. Eskiden (lib/kaynak-pdf.ts →
  pdfAdaylari) tek bir dize listesi vardı ve:
    - `oa_locations` okunuyordu. 15.12.2026'da OpenAlex'in güncel
      yanıtında bu alan YOK (yalnızca `locations`); alternatif arşiv
      PDF'leri bu yüzden hiç denenmiyordu. Doğrulama: /works/doi:… yanıtının
      anahtar listesi (Faz 1B raporu).
    - `open_access.oa_url` PDF adayı sayılıyordu; Faz 1A ölçümünde arama
      ekranının gösterdiği bu adreslerin yalnızca 16/55'i gerçek PDF'ti
      (geri kalanı açılış sayfası, PMC HTML'i, doi.org yönlendirmesi).
    - Lisans ve sürüm hiç tutulmuyordu; kullanım hakkı değerlendirilemiyordu.

  SIRALAMA (güvenilirlik ve erişim ihtimali):
    1. best_oa_location.pdf_url (OpenAlex'in seçtiği doğrudan PDF)
    2. Kurumsal arşiv (source.type = "repository") konumlarının pdf_url'i
    3. Diğer açık erişim konumlarının pdf_url'i (lisansı olan önce)
    4. Crossref link[]: content-type application/pdf ve amacı "unspecified"
       ya da "syndication". "text-mining" ve "similarity-checking"
       bağlantıları BİLEREK alınmaz: o bağlantılar metin madenciliği ve
       intihal denetimi anlaşmaları içindir, okuyucuya PDF sunmak için değil.
    5. open_access.oa_url — yalnızca hiçbir konum pdf_url bildirmiyorsa ve
       bir açılış sayfasıyla aynı değilse; "doğrudan PDF" sayılmaz, indirme
       sonrasında %PDF imzası ve doğrulama motoru karar verir.
  Aday sınırı eskisi gibi 5: her aday bir dış indirme demek (kontrolsüz
  artırmak yayıncı engellemesini ve süreyi büyütür).
*/

export type AdaySaglayici = "openalex" | "crossref";
export type KonumTuru = "best_oa" | "arsiv" | "konum" | "crossref_link" | "oa_url";
export type YayinSurumu = "publishedVersion" | "acceptedVersion" | "submittedVersion";

export type PdfAdayi = {
  url: string;
  saglayici: AdaySaglayici;
  konumTuru: KonumTuru;
  /** Sağlayıcının bildirdiği doğrudan PDF adresi mi (pdf_url / link pdf)? oa_url için false. */
  dogrudanPdf: boolean;
  /** Konumun KENDİ lisansı (eserin değil; sürüme özgü). OpenAlex kısaltması ya da Crossref lisans adresi. */
  lisans: string | null;
  /** Crossref lisansının hangi sürüme uygulandığı ("vor", "am"); OpenAlex'te konumun sürümünden. */
  lisansSurumu: string | null;
  surum: YayinSurumu | null;
  /** Konumun açılış (yayıncı / arşiv) sayfası, PDF'ten AYRI. */
  acilisSayfasi: string | null;
  kaynakAdi: string | null;
  /** Lisans eşlemesindeki çelişki ya da belirsizlik notu (kanıt için). */
  lisansNotu?: string | null;
};

export const EN_FAZLA_ADAY = 5;

const adres = (deger: unknown): string | null =>
  typeof deger === "string" && /^https?:\/\//i.test(deger.trim()) ? deger.trim() : null;

const metin = (deger: unknown): string | null => (typeof deger === "string" && deger.trim() ? deger.trim() : null);

const surumCoz = (deger: unknown): YayinSurumu | null =>
  deger === "publishedVersion" || deger === "acceptedVersion" || deger === "submittedVersion" ? deger : null;

/** OpenAlex konum sürümünün Crossref karşılığı: lisansın hangi sürüme uygulandığını aynı dille söylemek için. */
const surumdenLisansSurumu = (surum: YayinSurumu | null): string | null =>
  surum === "publishedVersion" ? "vor" : surum === "acceptedVersion" ? "am" : surum === "submittedVersion" ? "submitted" : null;

type OpenAlexKonumu = {
  pdf_url?: unknown;
  landing_page_url?: unknown;
  license?: unknown;
  version?: unknown;
  is_oa?: unknown;
  source?: { type?: unknown; display_name?: unknown } | null;
};

function konumAdayi(k: OpenAlexKonumu | null | undefined, tur: KonumTuru): PdfAdayi | null {
  const url = adres(k?.pdf_url);
  if (!url) return null;
  const surum = surumCoz(k?.version);
  return {
    url,
    saglayici: "openalex",
    konumTuru: tur,
    dogrudanPdf: true,
    lisans: metin(k?.license),
    lisansSurumu: surumdenLisansSurumu(surum),
    surum,
    acilisSayfasi: adres(k?.landing_page_url),
    kaynakAdi: metin(k?.source?.display_name),
  };
}

/** OpenAlex eser kaydından (arama sonucu ya da /works/doi:…) sıralı PDF adayları. */
export function openAlexPdfAdaylari(kayit: unknown): PdfAdayi[] {
  const w = (kayit ?? {}) as Record<string, unknown>;
  const konumlar = (Array.isArray(w.locations) ? w.locations : []) as OpenAlexKonumu[];
  const enIyi = konumAdayi(w.best_oa_location as OpenAlexKonumu, "best_oa");
  const acik = konumlar.filter((k) => k && k.is_oa !== false);
  const arsiv = acik.filter((k) => k.source?.type === "repository").map((k) => konumAdayi(k, "arsiv"));
  const diger = acik
    .filter((k) => k.source?.type !== "repository")
    .map((k) => konumAdayi(k, "konum"))
    // Lisansı bildirilmiş konum önce: kullanım hakkı değerlendirilebilecek aday daha değerli.
    .sort((a, b) => Number(Boolean(b?.lisans)) - Number(Boolean(a?.lisans)));
  const adaylar = [enIyi, ...arsiv, ...diger].filter((a): a is PdfAdayi => Boolean(a));
  if (!adaylar.length) {
    const oa = adres((w.open_access as { oa_url?: unknown } | null)?.oa_url);
    const acilislar = new Set(konumlar.map((k) => adres(k?.landing_page_url)).filter(Boolean));
    if (oa && !acilislar.has(oa) && !/^https?:\/\/(dx\.)?doi\.org\//i.test(oa)) {
      adaylar.push({ url: oa, saglayici: "openalex", konumTuru: "oa_url", dogrudanPdf: false, lisans: null, lisansSurumu: null, surum: null, acilisSayfasi: null, kaynakAdi: null });
    }
  }
  return tekillestir(adaylar);
}

type CrossrefLisansi = { URL?: unknown; "content-version"?: unknown; "delay-in-days"?: unknown; start?: { "date-time"?: unknown } };
type CrossrefBaglantisi = { URL?: unknown; "content-type"?: unknown; "content-version"?: unknown; "intended-application"?: unknown };

const OKUYUCU_AMACLARI = new Set(["unspecified", "syndication"]);

/*
  Crossref kaydından PDF adayları. Lisans, bağlantının content-version'ına
  (vor = yayınlanmış, am = kabul edilmiş yazar sürümü) göre eşlenir: bir
  "am" lisansı yayınlanmış sürümün PDF'ine uygulanamaz. "tdm" lisansı
  okuyucuya sunma hakkı vermez, eşlenmez. Başlangıç tarihi gelecekte olan
  (ambargolu) lisans da yok sayılır.

  Faz 1B.1 düzeltmeleri:
    - Sürümü BELİRSİZ bağlantıya (content-version yok/unspecified) yalnızca
      "unspecified" lisans uygulanır; eskiden ilk uygun lisans (vor ya da am)
      aktarılıyordu.
    - Aynı sürüme uygulanan birden çok FARKLI lisans çelişkidir: lisans yok
      sayılır (karar "doğrulanamadı"), çelişki `lisansNotu`na yazılır.
    - `lisansSurumu` artık bağlantının değil, eşlenen LİSANS kaydının sürümü.
*/
export function crossrefPdfAdaylari(kayit: unknown, simdi: Date = new Date()): PdfAdayi[] {
  const m = (kayit ?? {}) as Record<string, unknown>;
  const lisanslar = (Array.isArray(m.license) ? m.license : []) as CrossrefLisansi[];
  const gecerliLisans = (baglantiSurumu: string | null): { url: string | null; surum: string | null; not: string | null } => {
    const uygun = lisanslar.filter((l) => {
      const ls = metin(l["content-version"]) ?? "unspecified";
      if (ls === "tdm") return false;
      const bas = Date.parse(String(l.start?.["date-time"] ?? ""));
      if (Number.isFinite(bas) && bas > simdi.getTime()) return false;
      if (ls === "unspecified") return true;
      return baglantiSurumu !== null && ls === baglantiSurumu;
    });
    const adresler = [...new Set(uygun.map((l) => adres(l.URL)).filter((u): u is string => Boolean(u)))];
    if (!adresler.length) return { url: null, surum: null, not: null };
    if (adresler.length > 1) return { url: null, surum: null, not: `celiskili_lisans: ${adresler.slice(0, 3).join(" | ")}` };
    const secilen = uygun.find((l) => adres(l.URL) === adresler[0])!;
    return { url: adresler[0], surum: metin(secilen["content-version"]) ?? "unspecified", not: null };
  };
  const baglantilar = (Array.isArray(m.link) ? m.link : []) as CrossrefBaglantisi[];
  const adaylar = baglantilar.flatMap((b): PdfAdayi[] => {
    const url = adres(b.URL);
    const tur = metin(b["content-type"])?.toLowerCase();
    const amac = metin(b["intended-application"])?.toLowerCase() ?? "unspecified";
    if (!url || tur !== "application/pdf" || !OKUYUCU_AMACLARI.has(amac)) return [];
    const bs = metin(b["content-version"]);
    const baglantiSurumu = bs === "vor" || bs === "am" ? bs : null;
    const surum: YayinSurumu | null = baglantiSurumu === "vor" ? "publishedVersion" : baglantiSurumu === "am" ? "acceptedVersion" : null;
    const l = gecerliLisans(baglantiSurumu);
    return [{ url, saglayici: "crossref", konumTuru: "crossref_link", dogrudanPdf: true, lisans: l.url, lisansSurumu: l.surum, surum, acilisSayfasi: null, kaynakAdi: null, lisansNotu: l.not }];
  });
  return tekillestir(adaylar);
}

/** İki sağlayıcının adaylarını öncelik sırasıyla birleştirir (Crossref bağlantıları OpenAlex konumlarından sonra). */
export function adaylariBirlestir(openAlex: PdfAdayi[], crossref: PdfAdayi[]): PdfAdayi[] {
  const oaUrl = openAlex.filter((a) => a.konumTuru === "oa_url");
  const dogrudan = openAlex.filter((a) => a.konumTuru !== "oa_url");
  // oa_url yalnızca hiçbir doğrudan PDF yokken denenir.
  const sira = [...dogrudan, ...crossref];
  return tekillestir(sira.length ? sira : oaUrl);
}

/** Aynı adresi iki kez denemez (http/https ve sondaki eğik çizgi farkı aynı adres sayılır). */
function tekillestir(adaylar: PdfAdayi[]): PdfAdayi[] {
  const gorulen = new Set<string>();
  const sonuc: PdfAdayi[] = [];
  for (const a of adaylar) {
    const anahtar = a.url.replace(/^https?:\/\//i, "").replace(/\/+$/, "").toLowerCase();
    if (gorulen.has(anahtar)) continue;
    gorulen.add(anahtar);
    sonuc.push(a);
  }
  return sonuc.slice(0, EN_FAZLA_ADAY);
}

/*
  BEKLENEN YAYIN KİMLİĞİ: doğrulama motorunun PDF'le karşılaştıracağı
  künye. OpenAlex kaydından alınır (DOI ile çağrıldığında dizinin kaydı
  öğrencinin yazdığı künyeden daha güvenilir: yazım hatası yok, yazarlar
  yapılandırılmış).
*/
export type BeklenenYayin = {
  baslik: string;
  /** Soyadları (ya da yalnızca ad bilinen kurumsal yazar). İlk yazar başta. */
  yazarSoyadlari: string[];
  yil: number | null;
  doi: string | null;
  openAlexId: string | null;
};

const doiDuzelt = (deger: unknown): string | null =>
  typeof deger === "string" && deger.trim()
    ? deger.trim().replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "").replace(/^doi:\s*/i, "").toLowerCase() || null
    : null;

/** "Ayşe Nur Yılmaz" → "Yılmaz"; "Yılmaz, Ayşe" → "Yılmaz". Kurumsal adlar (WHO) olduğu gibi. */
export function soyadi(adSoyad: string): string {
  const temiz = adSoyad.trim().replace(/\s+/g, " ");
  if (temiz.includes(",")) return temiz.split(",")[0].trim();
  const parcalar = temiz.split(" ").filter((p) => !/^(jr\.?|sr\.?|ii|iii|iv)$/i.test(p));
  return parcalar[parcalar.length - 1] ?? temiz;
}

export function openAlexBeklenenYayin(kayit: unknown): BeklenenYayin | null {
  const w = (kayit ?? {}) as Record<string, unknown>;
  const baslik = metin(w.title) ?? metin(w.display_name);
  if (!baslik) return null;
  const yazarlar = Array.isArray(w.authorships)
    ? w.authorships.flatMap((k) => {
        const ad = metin((k as { author?: { display_name?: unknown } })?.author?.display_name) ?? metin((k as { raw_author_name?: unknown })?.raw_author_name);
        return ad ? [soyadi(ad)] : [];
      })
    : [];
  const yil = typeof w.publication_year === "number" && Number.isInteger(w.publication_year) ? w.publication_year : null;
  return { baslik, yazarSoyadlari: yazarlar, yil, doi: doiDuzelt(w.doi), openAlexId: metin(w.id) };
}
