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
  ÜRÜN SAHİBİ KARARI D2 (15.12.2026): NC türleri hukuki değerlendirme
  bitene kadar yeni doğrulanmış kaynak sistemine KABUL EDİLMEZ; other-oa,
  lisanssız ve yayınevine özgü lisans REDDEDİLİR. (Karar değeri
  "hukuki_inceleme" / "dogrulanamadi" olarak kalır; ikisi de "uygun" değil.)

  SÜRÜM (Faz 1B.1): lisans yalnızca uygulandığı yayın sürümünün PDF'ine
  geçerlidir. Kabul edilmiş yazar sürümünün (am) lisansı yayınlanmış
  sürümün (vor) PDF'ine aktarılmaz; PDF'in sürümü ya da lisansın sürümü
  bilinmiyorsa karar "dogrulanamadi"dır.

  ADRES (Faz 1B.1): CC lisansı yalnızca gerçek creativecommons.org alan
  adındaki geçerli lisans yolundan tanınır. Eskiden adresin içinde
  "creativecommons.org/licenses/by/4.0" geçmesi yetiyordu
  (https://ornek.com/creativecommons.org/licenses/by/4.0/ CC BY sayılırdı).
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
  /** Gösterim/ZIP'te korunması gereken bildirim (yalnızca "uygun"da). */
  bildirim: LisansBildirimi | null;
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
  if (/^[a-z][a-z0-9+.-]*:/.test(d)) return adrestenCoz(ham.trim());
  if (d === "cc0" || d === "cc-zero") return { sinif: "cc0", surum: null };
  if (d === "public-domain" || d === "pd") return { sinif: "kamu_mali", surum: null };
  if (d === "other-oa") return { sinif: "diger_oa", surum: null };
  if (d.startsWith("publisher-specific")) return { sinif: "yayinci_ozel", surum: null };
  const kisa = d.match(/^cc-([a-z-]+?)(?:-(\d(?:\.\d)?))?$/);
  if (kisa) return { sinif: ccKodu(kisa[1]), surum: kisa[2] ?? null };
  return { sinif: "bilinmiyor", surum: null };
}

const CC_ALANLARI = new Set(["creativecommons.org", "www.creativecommons.org"]);
const CC_SURUMLERI = new Set(["1.0", "2.0", "2.5", "3.0", "4.0"]);

/*
  Lisans ADRESİ: URL olarak ayrıştırılır; alan adı TAM olarak
  creativecommons.org (ya da www.) olmalı, kullanıcı adı/parola/port
  olmamalı, yol /licenses/<kod>/<sürüm>[/<ülke>]/ ya da
  /publicdomain/zero/1.0/ biçiminde olmalı. Başka her http(s) adresi
  yayınevinin kendi lisans sayfasıdır (yayinci_ozel → doğrulanamadı).
*/
function adrestenCoz(ham: string): { sinif: LisansSinifi; surum: string | null } {
  let url: URL;
  try {
    url = new URL(ham);
  } catch {
    return { sinif: "bilinmiyor", surum: null };
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return { sinif: "bilinmiyor", surum: null };
  const alan = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!CC_ALANLARI.has(alan) || url.username || url.password || url.port) return { sinif: "yayinci_ozel", surum: null };
  const parca = url.pathname.toLowerCase().split("/").filter(Boolean);
  if (parca[0] === "licenses" && parca.length >= 3 && parca.length <= 5 && CC_SURUMLERI.has(parca[2])) {
    // 4. parça ülke uyarlaması (by/3.0/tr), 5. "legalcode" olabilir; başka bir şey kabul edilmez.
    const ek = parca.slice(3);
    const ekGecerli = ek.every((p, i) => (i === ek.length - 1 && (p === "legalcode" || p.startsWith("legalcode."))) || /^[a-z]{2}$/.test(p));
    return ekGecerli ? { sinif: ccKodu(parca[1]), surum: parca[2] } : { sinif: "bilinmiyor", surum: null };
  }
  if (parca[0] === "publicdomain" && parca[1] === "zero" && parca[2] === "1.0" && parca.length <= 4) return { sinif: "cc0", surum: "1.0" };
  if (parca[0] === "publicdomain" && parca[1] === "mark" && parca[2] === "1.0" && parca.length <= 4) return { sinif: "kamu_mali", surum: null };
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

/*
  YAPILANDIRILMIŞ BİLDİRİM YÜKÜMLÜLÜĞÜ: CC BY / BY-SA / BY-ND PDF'i
  gösterilirken ve ZIP'e konurken eser sahibi, kaynak, lisans adı ve
  lisans adresi (BY-ND'de "değiştirilmeden" notu) okura iletilmeli. Bu
  çıktı doğrulama hükmüyle birlikte saklanır; görüntüleyici ve ZIP'in bunu
  okura göstermesi HENÜZ YOK (Faz 1C). Ürün sahibi kararı: bu altyapı
  tamamlanmadan yeni sistem canlıya alınmaz.
*/
export type LisansBildirimi = {
  lisansAdi: string;
  kanonikAdres: string | null;
  atif: boolean;
  lisansBildirimi: boolean;
  degistirmeden: boolean;
  /** SA: uyarlama yapılırsa aynı lisans; değiştirilmemiş kopyada tetiklenmez. */
  ayniLisanslaUyarlama: boolean;
  /** Bildirimin hangi yüzeylerde gösterilmesi gerektiği; hiçbiri bugün uygulanmıyor. */
  gerekliYuzeyler: ("goruntuleyici" | "zip" | "kaynak_karti")[];
};

const LISANS_ADI: Partial<Record<LisansSinifi, string>> = {
  cc0: "CC0", kamu_mali: "Public Domain Mark", cc_by: "CC BY", cc_by_sa: "CC BY-SA", cc_by_nd: "CC BY-ND",
};
const CC_YOLU: Partial<Record<LisansSinifi, string>> = { cc_by: "by", cc_by_sa: "by-sa", cc_by_nd: "by-nd" };

function bildirimKur(sinif: LisansSinifi, surum: string | null, yuk: Yukumluluk[]): LisansBildirimi | null {
  const ad = LISANS_ADI[sinif];
  if (!ad) return null;
  const yol = CC_YOLU[sinif];
  const kanonik = yol && surum ? `https://creativecommons.org/licenses/${yol}/${surum}/` : sinif === "cc0" ? "https://creativecommons.org/publicdomain/zero/1.0/" : null;
  return {
    lisansAdi: `${ad}${surum && yol ? ` ${surum}` : ""}`,
    kanonikAdres: kanonik,
    atif: yuk.includes("atif"),
    lisansBildirimi: yuk.includes("lisans_bildirimi"),
    degistirmeden: yuk.includes("degistirmeden"),
    ayniLisanslaUyarlama: sinif === "cc_by_sa",
    gerekliYuzeyler: yuk.length ? ["goruntuleyici", "zip", "kaynak_karti"] : [],
  };
}

/*
  BİLDİRİM TAM MI (Faz 1C, C32). Lisans "uygun" olsa da yükümlülüğü
  yerine getirecek bilgi yoksa PDF doğrulanmış DAĞITIM sonucu olamaz.
  En sık durum: OpenAlex "cc-by" der ama sürümü söylemez. Sürümü 4.0
  sanmak (ürün sahibi kuralı: hayali sürüm yok) okura yanlış lisans
  metnini göstermek olurdu; sürümsüz bir CC adresi de belirli bir lisans
  metnine bağlanmaz. Bu yüzden lisans bildirimi gerektiren sınıfta lisans
  adı VE sürümlü kanonik adres zorunlu. CC0 ve kamu malında bildirim
  yükümlülüğü yok.
*/
export function bildirimTamMi(hak: KullanimHakki): boolean {
  if (hak.karar !== "uygun" || !hak.bildirim) return false;
  if (!hak.bildirim.lisansAdi.trim()) return false;
  if (hak.bildirim.lisansBildirimi && !hak.bildirim.kanonikAdres) return false;
  return true;
}

/** PDF sürümünün (OpenAlex adı) Crossref sürüm kodu. */
export function surumKodu(surum: string | null | undefined): "vor" | "am" | "submitted" | null {
  return surum === "publishedVersion" || surum === "vor" ? "vor" : surum === "acceptedVersion" || surum === "am" ? "am" : surum === "submittedVersion" || surum === "submitted" ? "submitted" : null;
}

/**
 * Lisans dizesi, lisansın uygulandığı sürüm ve PDF'in sürümünden planlanan
 * kullanım kararı. `lisansSurumu` "unspecified" ise lisans bütün
 * sürümlere uygulanır (Crossref anlamı).
 */
export function kullanimHakki(ham: string | null | undefined, lisansSurumu: string | null = null, pdfSurumu: string | null = null): KullanimHakki {
  const t = tabloKarari(ham, lisansSurumu);
  if (t.karar !== "uygun") return t;
  const pdf = surumKodu(pdfSurumu);
  const lisans = lisansSurumu === "unspecified" ? "unspecified" : surumKodu(lisansSurumu);
  if (!pdf || !lisans) {
    return { ...t, karar: "dogrulanamadi", haklar: HAKSIZ, bildirim: null, gerekce: `${t.gerekce} Ancak ${!pdf ? "PDF'in yayın sürümü" : "lisansın uygulandığı sürüm"} bilinmiyor; lisans bu dosyaya bağlanamadı.` };
  }
  if (lisans !== "unspecified" && lisans !== pdf) {
    return { ...t, karar: "dogrulanamadi", haklar: HAKSIZ, bildirim: null, gerekce: `Lisans ${lisans} sürümüne ait; PDF ${pdf} sürümü. Başka sürümün lisansı aktarılmaz.` };
  }
  return t;
}

function tabloKarari(ham: string | null | undefined, uygulandigiSurum: string | null): KullanimHakki {
  const { sinif, surum } = lisansiCoz(ham);
  const temel = { sinif, surum, uygulandigiSurum, hamDeger: ham?.trim() || null };
  const uygun = (yukumlulukler: Yukumluluk[], gerekce: string): KullanimHakki => ({ ...temel, karar: "uygun", haklar: TAM, yukumlulukler, gerekce, bildirim: bildirimKur(sinif, surum, yukumlulukler) });
  const red = (karar: LisansKarari, yukumlulukler: Yukumluluk[], gerekce: string): KullanimHakki => ({ ...temel, karar, haklar: HAKSIZ, yukumlulukler, gerekce, bildirim: null });
  switch (sinif) {
    case "cc0":
    case "kamu_mali":
      return uygun([], "Kamu malı / CC0: kopyalama ve dağıtım koşulsuz.");
    case "cc_by":
      return uygun(["atif", "lisans_bildirimi"], "CC BY: ticari bağlamda değiştirilmemiş kopya serbest; atıf ve lisans bildirimi gerekli.");
    case "cc_by_sa":
      return uygun(["atif", "lisans_bildirimi"], "CC BY-SA: SA yalnızca uyarlamada tetiklenir; değiştirilmemiş kopya için atıf ve lisans bildirimi yeter.");
    case "cc_by_nd":
      return uygun(["atif", "lisans_bildirimi", "degistirmeden"], "CC BY-ND: türev yasak, değiştirilmemiş kopya serbest; PDF değiştirilmeden sunulmalı.");
    case "cc_by_nc":
    case "cc_by_nc_sa":
    case "cc_by_nc_nd":
      return red("hukuki_inceleme", ["atif", "lisans_bildirimi"], "NC: ürün sahibi kararı D2 — hukuki değerlendirme bitene kadar doğrulanmış kaynak sistemine kabul edilmez.");
    case "diger_oa":
      return red("dogrulanamadi", [], "other-oa: açık erişim bildirilmiş ama lisans koşulları bilinmiyor (D2: reddedilir).");
    case "yayinci_ozel":
      return red("dogrulanamadi", [], "Yayınevine özgü ya da tanınmayan alan adındaki lisans: koşullar makine tarafından doğrulanamaz (D2: reddedilir).");
    default:
      return red("dogrulanamadi", [], "Lisans bilgisi yok ya da tanınmadı (D2: reddedilir).");
  }
}
