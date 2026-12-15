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

  FAZ 1D (15.12.2026) — VERİM, KURAL GEVŞETMEDEN:
  6. Konu uyumu (konu-uyumu.ts): başlık/özette sorgunun hiçbir kavramı
     geçmeyen yayın İNDİRİLMEZ (Faz 1C'deki ilgisiz e-Devlet tezi).
  7. Öncelik: havuz dizin sırasıyla değil `oncelik` ile işlenir — önce
     konu uyumu, sonra lisans kanıtının gücü (Crossref/arşiv teyitli ya
     da sürümlü yayıncı lisansı), sonra konum (yayıncının doğrudan PDF'i).
     Böylece 30 eserlik indirme sınırı en olası adaylara harcanır.
  8. Kurumsal arşiv kanıtı (lib/pdf-dogrulama/arsiv-lisansi.ts): DOI'siz
     kamu malı/CC0 ya da sürümsüz CC adayı, arşivin KENDİ OAI kaydı aynı
     lisansı veriyorsa geçer.
*/

import type { AramaFiltresi, AramaKaydi } from "../literatur-arama";
import { lisansSurumunuTamamla, type BeklenenYayin, type CrossrefLisansKaydi, type PdfAdayi } from "../pdf-dogrulama/adaylar";
import { yayinKimligi } from "../pdf-dogrulama/hukum";
import { bildirimTamMi, kullanimHakki, lisansiCoz } from "../pdf-dogrulama/lisans";
import { arsivLisansiniUygula, arsivSorgusu, type ArsivLisansKaniti, type ArsivSorgusu } from "../pdf-dogrulama/arsiv-lisansi";
import { genisletilmisSorgu, konuSirasi, konuUyumu, sorguKavramlari, type KonuUyumu, type SorguKavrami } from "./konu-uyumu";

/** OpenAlex'te motorun kabul edebileceği lisanslar (lisans.ts → tabloKarari "uygun"). */
export const KABUL_EDILEBILIR_LISANSLAR = ["cc-by", "cc-by-sa", "cc-by-nd", "cc0", "public-domain"] as const;

/* Faz 1D: OpenAlex arama isteği sayfa boyundan bağımsız 10 kredi ($0,001); per_page üst sınırı 100 (help.openalex.org). Aynı bedelle iki kat aday. */
export const OPENALEX_SAYFA_BOYU = 100;
export const CROSSREF_SAYFA_BOYU = 40;
/** Bir aramada istenebilecek en çok sayfa (her dizinde). Havuz üst sınırı ~ 3×(50+40). */
export const EN_FAZLA_SAYFA = 3;

/* Yalnızca kullanılan alanlar: Faz 1B ölçümünde 132 dizin cevabı 3,2 MB JSON'du. */
const OPENALEX_ALANLARI = [
  "id", "doi", "title", "display_name", "publication_year", "type", "cited_by_count", "authorships",
  "primary_location", "best_oa_location", "locations", "open_access",
  // Faz 1D: konu uyumu için özet (yalnızca sunucuda; istemciye gitmez).
  "abstract_inverted_index",
].join(",");

const yilSinirla = (deger: number | null | undefined): number | null => {
  if (typeof deger !== "number" || !Number.isFinite(deger)) return null;
  const yil = Math.trunc(deger);
  return yil >= 1800 && yil <= new Date().getFullYear() + 2 ? yil : null;
};

export function openAlexSayfaAdresi(filtre: AramaFiltresi, sayfa: number): string {
  const url = new URL("https://api.openalex.org/works");
  // Türkçe sorgunun sözlükteki İngilizce karşılığı OR ile eklenir (konu-uyumu.ts → genisletilmisSorgu; ek istek yok).
  url.searchParams.set("search", genisletilmisSorgu(filtre.sorgu));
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
  url.searchParams.set("select", "DOI,title,author,issued,published-print,published-online,container-title,URL,type,is-referenced-by-count,license,link,abstract");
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
  // Faz 1D: arşivin kendi OAI kaydı aynı sınıfı verdiyse (arsivLisansiniUygula yalnızca çelişkisiz kanıtı yazar).
  if (a.arsivLisansi?.sinif === sinif) return true;
  return crossref.some((l) => lisansiCoz(l.url).sinif === sinif);
}

/*
  ARŞİV LİSANS SORUSU (Faz 1D §6). Havuza giremeyecek (uygun adayı
  olmayan) ve konuyla ilgisiz OLMAYAN kayıtlarda, DSpace öğesine yoldan
  bağlanabilen OpenAlex arşiv adayı için arşivin OAI kaydı sorulur.
  Yalnızca kanıtı eksik olan lisanslar: kamu malı/CC0 (teyit ister),
  sürümsüz CC ya da lisanssız konum. Sayfa başına üst sınır var.
*/
export const ARSIV_SORUSU_SAYFA = 6;

export type ArsivSorusu = { kayit: AramaKaydi; adayNo: number; sorgu: ArsivSorgusu };

export function arsivSorusuGerekenler(kayitlar: AramaKaydi[], kavramlar: SorguKavrami[], sorgu: string, enFazla = ARSIV_SORUSU_SAYFA): ArsivSorusu[] {
  const sorular: ArsivSorusu[] = [];
  const sorulan = new Set<string>();
  for (const k of kayitlar) {
    if (sorular.length >= enFazla) break;
    if (uygunAdaylar(surumTamamlanmisAdaylar(k)).length) continue;
    if (konuUyumu(sorgu, { baslik: k.baslik, ozet: k.ozet, tur: k.tur }, kavramlar).karar === "ilgisiz") continue;
    const adaylar = k.pdfAdaylari ?? [];
    for (let i = 0; i < adaylar.length; i++) {
      const a = adaylar[i];
      if (a.saglayici !== "openalex" || !a.dogrudanPdf || !a.surum || a.arsivLisansi) continue;
      const c = lisansiCoz(a.lisans);
      const kanitEksik = c.sinif === "kamu_mali" || c.sinif === "cc0" || c.sinif === "bilinmiyor" || (SURUMLU.has(c.sinif) && !c.surum);
      if (!kanitEksik) continue;
      const q = arsivSorgusu(a);
      if (!q || sorulan.has(q.tanitici)) continue;
      sorulan.add(q.tanitici);
      sorular.push({ kayit: k, adayNo: i, sorgu: q });
      break;
    }
  }
  return sorular;
}

/** Arşiv yanıtlarını adaylara uygular (null = arşive ulaşılamadı/kayıt öğeye bağlanamadı: aday değişmez). */
export function arsivKanitlariniUygula(sorular: ArsivSorusu[], kanitlar: (ArsivLisansKaniti | null)[]): void {
  sorular.forEach((s, i) => {
    const k = kanitlar[i];
    const adaylar = s.kayit.pdfAdaylari;
    if (!k || !adaylar?.[s.adayNo]) return;
    adaylar[s.adayNo] = arsivLisansiniUygula(adaylar[s.adayNo], k);
  });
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
  /** Konu uyumu (yalnızca sıralama/eleme; hükme yazılmaz). */
  konu: KonuUyumu;
  /** İşlenme önceliği (büyük önce). */
  oncelik: number;
};

/*
  LİSANS KANITININ GÜCÜ (yalnızca sıralama): ikinci bir kaynağın teyit
  ettiği ya da sürümüyle gelen yayıncı lisansı, indirildikten sonra
  "kullanım hakkı doğrulanamadı"ya düşme ihtimali en düşük adaydır.
*/
function kanitGucu(a: PdfAdayi): number {
  if (a.arsivLisansi || a.saglayici === "crossref" || a.lisansNotu?.startsWith("surum_crossref")) return 1;
  return a.surum === "publishedVersion" ? 0.8 : 0.6;
}

export function oncelikHesapla(konu: KonuUyumu, adaylar: PdfAdayi[]): number {
  const ilk = adaylar[0];
  const konum = ilk && (ilk.konumTuru === "best_oa" || ilk.konumTuru === "konum" || ilk.konumTuru === "crossref_link") ? 0.2 : 0;
  return Math.round((konuSirasi(konu) * 10 + (ilk ? kanitGucu(ilk) * 2 : 0) + konum) * 1000) / 1000;
}

/**
 * Bir sayfanın kayıtlarından havuza girecekler. `gorulen` sayfalar arası
 * tekilleştirme kümesidir ve bu çağrıda güncellenir. Yıl süzgeci dizin
 * süzgecinin yanında sonuçta da uygulanır (lib/literatur-arama.ts ile aynı
 * gerekçe: birleşik kaydın yılı aralık dışına düşebilir).
 */
export type Elenenler = { pdfAdayiYok: number; kunyeEksik: number; tekrar: number; yilDisi: number; ilgisiz: number };

export function havuzaEkle(kayitlar: AramaKaydi[], gorulen: Set<string>, filtre: AramaFiltresi, kavramlar: SorguKavrami[] = sorguKavramlari(filtre.sorgu)): { eklenen: HavuzAdayi[]; elenen: Elenenler } {
  const dan = yilSinirla(filtre.yilDan);
  const kadar = yilSinirla(filtre.yilaKadar);
  const elenen: Elenenler = { pdfAdayiYok: 0, kunyeEksik: 0, tekrar: 0, yilDisi: 0, ilgisiz: 0 };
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
    // Konu uyumu indirmeden ÖNCE: ilgisiz yayın indirme bütçesi harcamaz (Faz 1D §7).
    const konu = konuUyumu(filtre.sorgu, { baslik: kayit.baslik, ozet: kayit.ozet, tur: kayit.tur }, kavramlar);
    if (konu.karar === "ilgisiz") {
      elenen.ilgisiz++;
      continue;
    }
    eklenen.push({ kayit, beklenen, adaylar, yayinKimligi: kimlik, konu, oncelik: oncelikHesapla(konu, adaylar) });
  }
  return { eklenen, elenen };
}
