/*
  LİSANS VE KULLANIM HAKKI SINIFLANDIRMASI (Verified Sources, Faz 1B,
  15.12.2026). Saf modül; testi tests/unit/pdf-dogrulama-lisans.test.ts.

  ÜRÜN KARARI K6: lisansı ve PLANLANAN KULLANIM hakkı doğrulanamayan PDF
  doğrulanmış kaynak sayılmaz. Açık erişim ≠ kullanım hakkı: `is_oa=true`,
  `other-oa`, bir pdf_url ya da tek başına bir "cc-" öneki yetmez.

  PLANLANAN KULLANIM (ArvoLab, ücretli bir hizmet = ticari bağlam):
    - depolama: PDF'in DEĞİŞTİRİLMEMİŞ kopyası kullanıcının özel alanında
      saklanır;
    - görüntüleme: yalnızca o kullanıcıya (ve çalışmayı görme yetkisi
      olanlara) uygulama içinde gösterilir;
    - ZIP: kullanıcının teslim paketine değiştirilmeden eklenir (kopya
      dağıtımı).
  Hiçbirinde PDF'in içeriği değiştirilmez, uyarlanmaz, yeniden düzenlenmez.

  KARAR TABLOSU (Creative Commons lisans metinleri, 1.0–4.0; hepsi
  değiştirilmemiş kopyanın çoğaltılmasına ve dağıtılmasına izin verir,
  koşullar aşağıda):
    CC0 / kamu malı → uygun; yükümlülük yok (atıf yine de iyi uygulama).
    CC BY           → uygun; atıf + lisans bildirimi.
    CC BY-SA        → uygun; SA yalnızca UYARLAMADA (türev eser) tetiklenir,
                      değiştirilmemiş kopyada atıf + lisans bildirimi yeter.
    CC BY-ND        → uygun; ND yalnızca türev eseri yasaklar, değiştirilmemiş
                      kopya serbest; atıf + lisans bildirimi + "değiştirmeden".
                      ND ve SA otomatik "ticari yasak" sayılmaz (Faz 1B §11).
    CC BY-NC, BY-NC-SA, BY-NC-ND → HUKUKİ İNCELEME: "ticari olmayan" koşulu
                      ücretli bir hizmetin sunucusunda saklama ve sunmanın
                      kapsamına girip girmediği yoruma açık. Ürün sahibinin
                      onayı olmadan izin kapsamı GENİŞLETİLMEZ → doğrulanmış
                      sayılmaz.
    other-oa, publisher-specific-oa, lisans yok, tanınmayan dize →
                      doğrulanamadı (hak belirsiz).
  Bu tablonun değişmesi bir üründe hukuk kararıdır; değiştirecek kişi
  gerekçesini bu paragrafın yerine yazmalı.
*/

export type LisansSinifi =
  | "cc0"
  | "kamu_mali"
  | "cc_by"
  | "cc_by_sa"
  | "cc_by_nd"
  | "cc_by_nc"
  | "cc_by_nc_sa"
  | "cc_by_nc_nd"
  | "diger_oa"
  | "yayinci_ozel"
  | "bilinmiyor";

export type LisansKarari = "uygun" | "hukuki_inceleme" | "dogrulanamadi";

export type Yukumluluk = "atif" | "lisans_bildirimi" | "degistirmeden";

export type KullanimHakki = {
  sinif: LisansSinifi;
  /** "4.0", "3.0"… bilinmiyorsa null. */
  surum: string | null;
  karar: LisansKarari;
  haklar: { goruntuleme: boolean; depolama: boolean; zip: boolean; ticariBaglam: boolean };
  yukumlulukler: Yukumluluk[];
  /** Lisansın uygulandığı yayın sürümü (vor/am) — adaydan gelir. */
  uygulandigiSurum: string | null;
  gerekce: string;
  hamDeger: string | null;
};

const HAKSIZ = { goruntuleme: false, depolama: false, zip: false, ticariBaglam: false };
const TAM = { goruntuleme: true, depolama: true, zip: true, ticariBaglam: true };

/*
  OpenAlex kısaltmaları ("cc-by", "cc-by-nc-nd", "cc0", "public-domain",
  "other-oa", "publisher-specific-oa") ve Crossref lisans adresleri
  ("https://creativecommons.org/licenses/by-nc/4.0/",
  ".../publicdomain/zero/1.0/"). Adres önce çözülür; yayınevinin kendi
  sayfası (elsevier.com/tdm/userlicense…) "yayinci_ozel" olur.
*/
export function lisansiCoz(ham: string | null | undefined): { sinif: LisansSinifi; surum: string | null } {
  if (!ham || !ham.trim()) return { sinif: "bilinmiyor", surum: null };
  const d = ham.trim().toLowerCase();
  const ccAdres = d.match(/creativecommons\.org\/licenses\/([a-z-]+)\/(\d(?:\.\d)?)/);
  if (ccAdres) return { sinif: ccKodu(ccAdres[1]), surum: ccAdres[2] };
  if (/creativecommons\.org\/publicdomain\/zero\/(\d\.\d)/.test(d)) return { sinif: "cc0", surum: d.match(/zero\/(\d\.\d)/)![1] };
  if (/creativecommons\.org\/publicdomain\/mark\//.test(d)) return { sinif: "kamu_mali", surum: null };
  if (/^https?:\/\//.test(d)) return { sinif: "yayinci_ozel", surum: null };
  if (d === "cc0" || d === "cc-zero") return { sinif: "cc0", surum: null };
  if (d === "public-domain" || d === "pd") return { sinif: "kamu_mali", surum: null };
  if (d === "other-oa") return { sinif: "diger_oa", surum: null };
  if (d === "publisher-specific-oa" || d === "publisher-specific, author manuscript" || d.startsWith("publisher-specific")) return { sinif: "yayinci_ozel", surum: null };
  const kisa = d.match(/^cc-([a-z-]+?)(?:-(\d(?:\.\d)?))?$/);
  if (kisa) return { sinif: ccKodu(kisa[1]), surum: kisa[2] ?? null };
  return { sinif: "bilinmiyor", surum: null };
}

function ccKodu(kod: string): LisansSinifi {
  switch (kod) {
    case "by": return "cc_by";
    case "by-sa": return "cc_by_sa";
    case "by-nd": return "cc_by_nd";
    case "by-nc": return "cc_by_nc";
    case "by-nc-sa": return "cc_by_nc_sa";
    case "by-nc-nd": return "cc_by_nc_nd";
    default: return "bilinmiyor";
  }
}

/** Lisans dizesi ve uygulandığı sürümden planlanan kullanım kararı. */
export function kullanimHakki(ham: string | null | undefined, uygulandigiSurum: string | null = null): KullanimHakki {
  const { sinif, surum } = lisansiCoz(ham);
  const temel = { sinif, surum, uygulandigiSurum, hamDeger: ham?.trim() || null };
  switch (sinif) {
    case "cc0":
    case "kamu_mali":
      return { ...temel, karar: "uygun", haklar: TAM, yukumlulukler: [], gerekce: "Kamu malı / CC0: kopyalama ve dağıtım koşulsuz." };
    case "cc_by":
      return { ...temel, karar: "uygun", haklar: TAM, yukumlulukler: ["atif", "lisans_bildirimi"], gerekce: "CC BY: ticari bağlamda değiştirilmemiş kopya serbest; atıf ve lisans bildirimi gerekli." };
    case "cc_by_sa":
      return { ...temel, karar: "uygun", haklar: TAM, yukumlulukler: ["atif", "lisans_bildirimi"], gerekce: "CC BY-SA: SA yalnızca uyarlamada tetiklenir; değiştirilmemiş kopya için atıf ve lisans bildirimi yeter." };
    case "cc_by_nd":
      return { ...temel, karar: "uygun", haklar: TAM, yukumlulukler: ["atif", "lisans_bildirimi", "degistirmeden"], gerekce: "CC BY-ND: türev yasak, değiştirilmemiş kopya serbest; PDF değiştirilmeden sunulmalı." };
    case "cc_by_nc":
    case "cc_by_nc_sa":
    case "cc_by_nc_nd":
      return { ...temel, karar: "hukuki_inceleme", haklar: { goruntuleme: false, depolama: false, zip: false, ticariBaglam: false }, yukumlulukler: ["atif", "lisans_bildirimi"], gerekce: "NC: ücretli hizmette saklama/sunma 'ticari olmayan' koşulunun kapsamında mı yoruma açık; ürün sahibi/hukuk onayı olmadan doğrulanmış sayılmaz." };
    case "diger_oa":
      return { ...temel, karar: "dogrulanamadi", haklar: HAKSIZ, yukumlulukler: [], gerekce: "other-oa: açık erişim bildirilmiş ama lisans koşulları bilinmiyor." };
    case "yayinci_ozel":
      return { ...temel, karar: "dogrulanamadi", haklar: HAKSIZ, yukumlulukler: [], gerekce: "Yayınevine özgü lisans: koşullar makine tarafından doğrulanamaz." };
    default:
      return { ...temel, karar: "dogrulanamadi", haklar: HAKSIZ, yukumlulukler: [], gerekce: "Lisans bilgisi yok ya da tanınmadı." };
  }
}
