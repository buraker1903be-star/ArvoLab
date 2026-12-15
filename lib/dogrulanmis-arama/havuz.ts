/*
  DOĞRULANMIŞ AKADEMİK ARAMANIN ADAY HAVUZU (Verified Sources, Faz 1C,
  15.12.2026). Saf modül (ağ yok); testi tests/unit/dogrulanmis-arama.test.ts.

  NEDEN AYRI HAVUZ: Faz 1B.1 ölçümünde 120 adaydan yalnızca 5'i bütün
  şartları geçti. Eski arama ilk 20 kaydı gösteriyordu; PDF şartı
  konunca bu, çoğu aramada SIFIR sonuç demekti. Bu yüzden:

  1. Dizinlerde daha geniş havuz, SAYFALAYARAK (OpenAlex page, Crossref
     offset), ama her sayfa ancak önceki tükenince istenir.
  2. Sorgu dizinin kendi süzgeciyle daraltılır: OpenAlex'te açık erişim +
     PDF adresi + motorun KABUL EDEBİLECEĞİ lisanslar (CC BY, BY-SA,
     BY-ND, CC0, kamu malı); Crossref'te lisanslı ve tam metin bağlantılı
     kayıtlar. Bu bir gevşetme değil, tersine bir ön eleme: süzgeçten
     geçmeyen kayıt motorda zaten reddedilirdi. Kazanç, boşa indirme ve
     boşa geçen süre.
  3. Aday düzeyinde AYNI kural (kullanimHakki + bildirimTamMi) indirmeden
     ÖNCE uygulanır: lisansı uygun olmadığı ya da bildirimi kurulamadığı
     BİLİNEN aday hiç indirilmez. Kimlik ve bütünlük yine motorda.
  4. Sıra: dizinin ilgililik sırası korunur (iki dizin harmanlanır,
     lib/literatur-arama.ts → kayitlariBirlestir). Kullanıcının bu yayın
     için zaten doğrulanmış geçici PDF'i varsa o önce (indirme yok).
  5. Aynı yayın iki kez gösterilmez (C21): yayın kimliği (DOI ya da
     OpenAlex) sayfalar arasında da tekildir.
*/

import type { AramaFiltresi, AramaKaydi } from "../literatur-arama";
import { lisansSurumunuTamamla, type BeklenenYayin, type CrossrefLisansKaydi, type PdfAdayi } from "../pdf-dogrulama/adaylar";
import { yayinKimligi } from "../pdf-dogrulama/hukum";
import { bildirimTamMi, kullanimHakki, lisansiCoz } from "../pdf-dogrulama/lisans";

/** OpenAlex'te motorun kabul edebileceği lisanslar (lisans.ts → tabloKarari "uygun"). */
export const KABUL_EDILEBILIR_LISANSLAR = ["cc-by", "cc-by-sa", "cc-by-nd", "cc0", "public-domain"] as const;

export const OPENALEX_SAYFA_BOYU = 50;
export const CROSSREF_SAYFA_BOYU = 40;
/** Bir aramada istenebilecek en çok sayfa (her dizinde). Havuz üst sınırı ~ 3×(50+40). */
export const EN_FAZLA_SAYFA = 3;

/* Yalnızca kullanılan alanlar: Faz 1B ölçümünde 132 dizin cevabı 3,2 MB JSON'du. */
const OPENALEX_ALANLARI = [
  "id", "doi", "title", "display_name", "publication_year", "type", "cited_by_count", "authorships",
  "primary_location", "best_oa_location", "locations", "open_access",
].join(",");

const yilSinirla = (deger: number | null | undefined): number | null => {
  if (typeof deger !== "number" || !Number.isFinite(deger)) return null;
  const yil = Math.trunc(deger);
  return yil >= 1800 && yil <= new Date().getFullYear() + 2 ? yil : null;
};

export function openAlexSayfaAdresi(filtre: AramaFiltresi, sayfa: number): string {
  const url = new URL("https://api.openalex.org/works");
  url.searchParams.set("search", filtre.sorgu);
  url.searchParams.set("per-page", String(OPENALEX_SAYFA_BOYU));
  url.searchParams.set("page", String(Math.max(1, Math.trunc(sayfa))));
  url.searchParams.set("select", OPENALEX_ALANLARI);
  const suzgecler = ["is_oa:true", "has_pdf_url:true", `best_oa_location.license:${KABUL_EDILEBILIR_LISANSLAR.join("|")}`];
  const dan = yilSinirla(filtre.yilDan);
  const kadar = yilSinirla(filtre.yilaKadar);
  if (dan) suzgecler.push(`from_publication_date:${dan}-01-01`);
  if (kadar) suzgecler.push(`to_publication_date:${kadar}-12-31`);
  url.searchParams.set("filter", suzgecler.join(","));
  return url.toString();
}

export function crossrefSayfaAdresi(filtre: AramaFiltresi, sayfa: number): string {
  const url = new URL("https://api.crossref.org/works");
  url.searchParams.set("query.bibliographic", filtre.sorgu);
  url.searchParams.set("rows", String(CROSSREF_SAYFA_BOYU));
  url.searchParams.set("offset", String((Math.max(1, Math.trunc(sayfa)) - 1) * CROSSREF_SAYFA_BOYU));
  url.searchParams.set("select", "DOI,title,author,issued,published-print,published-online,container-title,URL,type,is-referenced-by-count,license,link");
  const suzgecler = ["has-license:true", "has-full-text:true"];
  const dan = yilSinirla(filtre.yilDan);
  const kadar = yilSinirla(filtre.yilaKadar);
  if (dan) suzgecler.push(`from-pub-date:${dan}-01-01`);
  if (kadar) suzgecler.push(`until-pub-date:${kadar}-12-31`);
  url.searchParams.set("filter", suzgecler.join(","));
  return url.toString();
}

/** Motorun PDF'te arayacağı künye. Başlık, en az bir soyadı ve yayın kimliği olmadan kurulmaz. */
export function beklenenKur(k: AramaKaydi): BeklenenYayin | null {
  const baslik = k.baslik?.trim();
  const soyadlar = (k.soyadlar ?? []).map((s) => s.trim()).filter(Boolean);
  if (!baslik || !soyadlar.length) return null;
  const openAlexId = k.openAlexId ?? null;
  const b: BeklenenYayin = { baslik, yazarSoyadlari: soyadlar.slice(0, 20), yil: k.yil ?? null, doi: k.doi ?? null, openAlexId };
  return yayinKimligi(b) ? b : null;
}

/*
  Crossref lisansıyla sürüm tamamlama YALNIZCA iki dizin aynı DOI'yi
  verdiyse: başlık+yıl ile birleşmiş (biri DOI'siz) kayıtta Crossref'in
  lisansı başka bir yayına ait olabilir.
*/
export function surumTamamlanmisAdaylar(k: AramaKaydi): PdfAdayi[] {
  const oaDoi = k.ham?.openalex?.doi?.toLowerCase() ?? null;
  const crDoi = k.ham?.crossref?.doi?.toLowerCase() ?? null;
  // Crossref lisansı ya aynı sayfadaki aynı DOI'li kayıttan ya da DOI ile ayrıca sorulmuş kayıttan (crossrefLisansDoi).
  const sorulan = k.crossrefLisansDoi?.toLowerCase() ?? null;
  const ayniDoi = Boolean(oaDoi && ((crDoi && oaDoi === crDoi) || (!crDoi && sorulan === oaDoi)));
  /*
    İKİ AYRI DOI (Faz 1C §7). kayitlariBirlestir aynı başlıklı iki sürümü
    (bildiri ve dergi, farklı DOI) künye uyarısı için tek kayıtta topluyor.
    Doğrulanmış aramada bunlar iki ayrı yayındır: yalnızca kaydın KENDİ
    DOI'sini taşıyan sağlayıcının adayları kullanılır; öbür sürümün PDF'i
    bu künyeye bağlanmaz (motorun kimlik denetimi de yakalardı, burada
    boşa indirme de olmaz).
  */
  const kendi = k.doi?.toLowerCase() ?? null;
  const ayriDoi = Boolean(oaDoi && crDoi && oaDoi !== crDoi);
  const kendiSaglayici = ayriDoi ? (oaDoi === kendi ? "openalex" : crDoi === kendi ? "crossref" : null) : null;
  return (k.pdfAdaylari ?? [])
    .filter((a) => !ayriDoi || a.saglayici === kendiSaglayici)
    .filter((a) => kamuMaliTeyitli(a, ayniDoi ? k.crossrefLisanslari ?? [] : []))
    .map((a) => (ayniDoi ? lisansSurumunuTamamla(a, k.crossrefLisanslari ?? []) : a));
}

/*
  YALNIZCA OPENALEX'İN SÖYLEDİĞİ KAMU MALI / CC0 KABUL EDİLMEZ (Faz 1C,
  ölçüm sonrası sıkılaştırma). İlk gerçek ölçümde gösterilen 6 yayının
  3'ü Türk üniversitesi deposundaki yüksek lisans tezleriydi; OpenAlex
  onları "public-domain" diye işaretliyordu ama PDF'lerin hiçbirinde
  böyle bir beyan yok ve yaşayan yazarın yeni tezinin kamu malı olması
  çok düşük olasılık. Kimlik doğruydu, KULLANIM HAKKI muhtemelen yanlıştı.
  Kural: OpenAlex konumunun kamu malı/CC0 lisansı ancak aynı DOI'nin
  Crossref kaydı AYNI sınıfı veriyorsa geçer. DOI'siz kayıtta teyit
  kaynağı yok: geçmez. CC BY ailesi bu kuraldan etkilenmez (sürüm
  tamamlama zaten Crossref teyidi istiyor ya da adres sürümlü geliyor).
*/
function kamuMaliTeyitli(a: PdfAdayi, crossref: CrossrefLisansKaydi[]): boolean {
  if (a.saglayici !== "openalex") return true;
  const sinif = lisansiCoz(a.lisans).sinif;
  if (sinif !== "kamu_mali" && sinif !== "cc0") return true;
  return crossref.some((l) => lisansiCoz(l.url).sinif === sinif);
}

/*
  CROSSREF LİSANS SORGUSU (Faz 1C, ölçüm sonrası). İlk gerçek ölçümde her
  aramada ~270 kaydın ~250'si indirmeden ÖNCE düştü: OpenAlex lisansı
  çoğunlukla sürümsüz ("cc-by") ve sürüm, yalnızca Crossref'in KENDİ arama
  sayfası aynı DOI'yi de döndürdüğünde tamamlanabiliyordu (nadir). Kural
  gevşetilmedi: aynı DOI'nin Crossref kaydı burada DOĞRUDAN, toplu sorulur
  (sayfa başına tek istek, filter=doi:…,doi:…). Tamamlama kuralı aynı
  (lisansSurumunuTamamla: tek uygulanan adres, aynı sınıf, sürümlü).
  Yalnızca sürümü eksik olduğu için düşecek adayı olan DOI'ler sorulur.
*/
export const CROSSREF_LISANS_TOPLU = 40;
const SURUMLU = new Set(["cc_by", "cc_by_sa", "cc_by_nd"]);

export function lisansSorusuGerekenler(kayitlar: AramaKaydi[]): string[] {
  const dois: string[] = [];
  for (const k of kayitlar) {
    if (!k.doi || k.ham?.crossref || k.crossrefLisansDoi) continue;
    if (uygunAdaylar(surumTamamlanmisAdaylar(k)).length) continue;
    // Sürümsüz CC lisansı ya da teyit isteyen kamu malı/CC0 (kamuMaliTeyitli).
    const surumsuz = (k.pdfAdaylari ?? []).some((a) => {
      if (a.saglayici !== "openalex" || !a.dogrudanPdf || !a.surum) return false;
      const c = lisansiCoz(a.lisans);
      return (SURUMLU.has(c.sinif) && !c.surum) || c.sinif === "kamu_mali" || c.sinif === "cc0";
    });
    if (surumsuz && /^10\.\d{4,9}\/[^\s,]+$/.test(k.doi)) dois.push(k.doi.toLowerCase());
  }
  return [...new Set(dois)].slice(0, CROSSREF_LISANS_TOPLU);
}

export function crossrefLisansAdresi(dois: string[]): string {
  const u = new URL("https://api.crossref.org/works");
  u.searchParams.set("filter", dois.map((d) => `doi:${d}`).join(","));
  u.searchParams.set("rows", String(dois.length));
  u.searchParams.set("select", "DOI,license");
  return u.toString();
}

/** Toplu yanıtı kayıtlara uygular; yanıtta OLMAYAN DOI'ye dokunulmaz. */
export function crossrefLisanslariniUygula(kayitlar: AramaKaydi[], lisanslar: ReadonlyMap<string, CrossrefLisansKaydi[]>): void {
  for (const k of kayitlar) {
    const l = k.doi ? lisanslar.get(k.doi.toLowerCase()) : undefined;
    if (!l || k.ham?.crossref) continue;
    k.crossrefLisanslari = l;
    k.crossrefLisansDoi = k.doi!.toLowerCase();
  }
}

/**
 * İndirmeden önce eleme: yalnızca doğrudan PDF adresi olan ve lisansı
 * ile bildirimi ŞİMDİDEN tam olan adaylar. Motor aynı kararı yeniden
 * verir; burada yalnızca boşa indirme önlenir.
 */
export function uygunAdaylar(adaylar: PdfAdayi[] | undefined): PdfAdayi[] {
  return (adaylar ?? []).filter((a) => {
    if (!a.dogrudanPdf) return false;
    const hak = kullanimHakki(a.lisans, a.lisansSurumu, a.surum);
    return hak.karar === "uygun" && bildirimTamMi(hak);
  });
}

export type HavuzAdayi = {
  kayit: AramaKaydi;
  beklenen: BeklenenYayin;
  adaylar: PdfAdayi[];
  /** "doi:…" ya da "openalex:W…" (hükmün ve geçici PDF'in yayın kimliği). */
  yayinKimligi: string;
};

/**
 * Bir sayfanın kayıtlarından havuza girecekler. `gorulen` sayfalar arası
 * tekilleştirme kümesidir ve bu çağrıda güncellenir. Yıl süzgeci dizin
 * süzgecinin yanında sonuçta da uygulanır (lib/literatur-arama.ts ile aynı
 * gerekçe: birleşik kaydın yılı aralık dışına düşebilir).
 */
export function havuzaEkle(kayitlar: AramaKaydi[], gorulen: Set<string>, filtre: AramaFiltresi): { eklenen: HavuzAdayi[]; elenen: { pdfAdayiYok: number; kunyeEksik: number; tekrar: number; yilDisi: number } } {
  const dan = yilSinirla(filtre.yilDan);
  const kadar = yilSinirla(filtre.yilaKadar);
  const elenen = { pdfAdayiYok: 0, kunyeEksik: 0, tekrar: 0, yilDisi: 0 };
  const eklenen: HavuzAdayi[] = [];
  for (const kayit of kayitlar) {
    if ((dan != null && kayit.yil != null && kayit.yil < dan) || (kadar != null && kayit.yil != null && kayit.yil > kadar)) {
      elenen.yilDisi++;
      continue;
    }
    const beklenen = beklenenKur(kayit);
    const kimlik = beklenen ? yayinKimligi(beklenen) : null;
    if (!beklenen || !kimlik) {
      elenen.kunyeEksik++;
      continue;
    }
    // Aynı yayın DOI ile ve (DOI'siz kopyada) OpenAlex kimliğiyle tanınır.
    const oaAnahtar = beklenen.openAlexId ? `openalex:${beklenen.openAlexId.replace(/^https?:\/\/openalex\.org\//i, "")}` : null;
    if (gorulen.has(kimlik) || (oaAnahtar && gorulen.has(oaAnahtar))) {
      elenen.tekrar++;
      continue;
    }
    const adaylar = uygunAdaylar(surumTamamlanmisAdaylar(kayit));
    if (!adaylar.length) {
      elenen.pdfAdayiYok++;
      gorulen.add(kimlik);
      continue;
    }
    gorulen.add(kimlik);
    if (oaAnahtar) gorulen.add(oaAnahtar);
    eklenen.push({ kayit, beklenen, adaylar, yayinKimligi: kimlik });
  }
  return { eklenen, elenen };
}
