/*
  KAYNAK PDF'LERİ: saf yardımcılar (26.10.2026, kurum sahibinin geri
  bildirimi: "kaynakçaların uydurma olmaması önemli; verdiği kaynakların
  PDF'lerini tek tek kontrol edip ulaşılabilir olması gerekli").

  Kaynakça denetimi kaydın dizinde (Crossref, OpenAlex) VAR olduğunu
  gösteriyordu; kaynağın kendisine ulaşılabildiğini göstermiyordu. Burada
  her künye için:
    1. Dizinde kaydı yoksa → "kayıt yok" (uydurma şüphesi; PDF aranmaz).
    2. DOI'si varsa OpenAlex'in açık erişim konumlarından PDF adayları.
    3. Aday gerçekten indirilir ve İLK BAYTLARI "%PDF-" olmalı: yayınevinin
       giriş sayfası ya da "erişiminiz yok" HTML'i PDF sayılmaz.
  Ücretli kaynağın PDF'i otomatik ÇEKİLMEZ (hem teknik hem yayınevi
  kuralları); öğrenci kendi indirdiğini yükler.

  Bilerek "use server" DEĞİL (AGENTS.md). Testi tests/unit/kaynak-pdf.test.ts.
*/

import type { Dil, Metin } from "@/lib/dil";
/* Doğrulama durumları tek yerde (lib/academic-reference-verification.ts);
   eskiden burada ayrı bir kopya vardı ve yeni durum eklenince sapacaktı. */
import type { DogrulamaDurumu } from "@/lib/academic-reference-verification";
export type { DogrulamaDurumu };

export type PdfDurumu = "indirildi" | "yuklendi" | "bulunamadi" | "erisilemedi" | "kayit_yok";

/** kaynak_pdfleri satırı (migration 20261026110024). */
export type KaynakPdfSatiri = {
  id: string;
  kunye_anahtari: string;
  kunye: string;
  doi: string | null;
  durum: PdfDurumu;
  depo_yolu: string | null;
  kaynak_adres: string | null;
  baslik_eslesti: boolean | null;
  bakildi: string;
  /** Literatür kaydına açık bağ (K2-A, 4/5); eski satırlarda ve bağlanmamışlarda yok. */
  kaynak_id?: string | null;
};

/** Depolama kovasının sınırı (project-files, migration 20260924100000) ile aynı. */
export const PDF_EN_FAZLA_BAYT = 20 * 1024 * 1024;

/*
  Künyenin anahtarı: aynı künye denetimden denetime aynı satıra düşsün.
  Büyük-küçük harf, noktalama ve boşluk farkı yok sayılır; Türkçe harfler
  korunur (I→ı, İ→i: genel toLowerCase "IŞIK"ı "ışık"tan ayırırdı).
*/
export function kunyeAnahtari(kunye: string): string {
  return kunye
    .replace(/I/g, "ı")
    .replace(/İ/g, "i")
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .slice(0, 400);
}

/*
  Künyedeki başlık: "Yazar (Yıl). Başlık. Dergi…" düzeninde ")." sonrası
  ilk cümle; yıl parantezi yoksa ilk noktadan sonraki cümle. Yazar
  adlarındaki "M. H." kısaltmaları başlık sanılmasın diye önce ")."
  aranır.
*/
export function kunyeBasligi(kunye: string): string {
  const yildanSonra = kunye.match(/\)\.\s*(.+)/)?.[1];
  const kalan = yildanSonra ?? kunye.split(/\.\s+/).slice(1).join(". ");
  return (kalan.split(/\.\s+/)[0] ?? "").trim();
}

/** Dosyanın gerçekten PDF olup olmadığı: ilk 1 KB içinde "%PDF-" imzası. */
export function pdfMi(bayt: Uint8Array): boolean {
  const sinir = Math.min(bayt.length, 1024);
  for (let i = 0; i + 4 < sinir; i++) {
    if (bayt[i] === 0x25 && bayt[i + 1] === 0x50 && bayt[i + 2] === 0x44 && bayt[i + 3] === 0x46 && bayt[i + 4] === 0x2d) return true;
  }
  return false;
}

/*
  OpenAlex kaydından PDF adayları, güven sırasıyla: önce en iyi açık
  erişim konumunun PDF'i, sonra diğer konumların PDF'leri, en son
  oa_url (çoğu zaman PDF'in kendisi değil, açılış sayfası; yine de
  denenir — ilk bayt denetimi HTML'i eler). Tekrarlar atılır.

  KULLANILMIYOR (Verified Sources, Faz 1B, 15.12.2026): otomatik indirme
  artık lib/pdf-dogrulama/adaylar.ts → openAlexPdfAdaylari kullanıyor.
  Buradaki `oa_locations` alanı OpenAlex'in güncel yanıtında yok; bu
  işlev bu yüzden yalnızca best_oa_location ve oa_url'i görüyordu.
  Testi (tests/unit/kaynak-pdf.test.ts) eski sözleşmeyi belgeliyor.
*/
export function pdfAdaylari(kayit: unknown): string[] {
  const w = (kayit ?? {}) as Record<string, unknown>;
  const adres = (deger: unknown) => (typeof deger === "string" && /^https?:\/\//i.test(deger) ? deger : null);
  const konumPdf = (konum: unknown) => adres((konum as { pdf_url?: unknown } | null)?.pdf_url);
  const adaylar = [
    konumPdf(w.best_oa_location),
    ...(Array.isArray(w.oa_locations) ? w.oa_locations.map(konumPdf) : []),
    adres((w.open_access as { oa_url?: unknown } | null)?.oa_url),
  ];
  return [...new Set(adaylar.filter((a): a is string => Boolean(a)))].slice(0, 5);
}

/*
  Doğrulama sonucundan başlangıç durumu: dizinde kaydı olmayan künye için
  PDF aranmaz, "kayıt yok" yazılır. Bu "sahte" demek DEĞİL (Türkçe tez,
  kurum raporu dizinde olmayabilir); öğrencinin bakması gereken künye.
*/
export function aranacakMi(durum: DogrulamaDurumu | null | undefined, doi: string | null | undefined): boolean {
  if (durum === "not_found") return false;
  return Boolean(doi);
}

/*
  PDF ARAMASININ BAŞLANGIÇ KARARI tek yerde, saf (12.11.2026). Eskiden
  sunucu eyleminin içinde iki ayrı koşuldu ve test edilemiyordu.

  - "ertele": dizine ulaşılamamış künye (ulasilamadi) ve DOI yok. Ortada
    bakılmış bir şey yok; "kayıt yok" de "açık erişimli sürüm
    bulunamadı" da yapılmamış bir aramanın sonucu gibi okunurdu. Satır
    YAZILMAZ; denetim yeniden çalıştırılıp dizinler cevap verince olağan
    yol işler. (Ekran bugün ulasilamadi künyeyi kuyruğa hiç koymuyor,
    çünkü onun DOI'si yok: eşleşme yok. Bu dal sunucudaki güvence.)
  - "kayit_yok": yalnızca İKİ dizinin de cevap verip bulamadığı künye.
  - "bulunamadi": DOI bilinmiyor; açık erişim konumu sorulamaz.
  - "ara": DOI var, açık erişim konumları sorulur.
*/
export type PdfBaslangici = "ertele" | "kayit_yok" | "bulunamadi" | "ara";

/*
  Faz 1B.1 (§8): DOI'si olmayan ama OpenAlex kimliği bilinen künye de
  aranır ("ara"); kimliğin biçimi çağıran tarafta sınanmış olmalı
  (lib/pdf-dogrulama/doisiz.ts → openAlexKimligi) ve sunucu kaydın künyeye
  ait olduğunu ayrıca doğrular (kunyeEserUyumu).
*/
export function pdfBaslangicKarari(durum: DogrulamaDurumu | null | undefined, doi: string | null | undefined, openAlexId: string | null = null): PdfBaslangici {
  if (durum === "ulasilamadi" && !doi && !openAlexId) return "ertele";
  if (durum === "not_found") return "kayit_yok";
  if (!doi && openAlexId) return "ara";
  return aranacakMi(durum, doi) ? "ara" : "bulunamadi";
}

/*
  EKRANDA GÖSTERİLECEK PDF DURUMU. 12.11.2026'dan önce bir dizin kesintisi
  sırasında yazılmış "kayit_yok" satırları veritabanında duruyor (geçmiş
  kayıtlar silinmiyor). Künyenin GÜNCEL sonucu "ulasilamadi" iken o satırı
  göstermek, kaldırdığımız yanlış "dizinde yok" işaretini yan yana geri
  getirirdi; o durumda satır yokmuş gibi davranılır. Satırın kendisine
  dokunulmaz: dizinler cevap verince yeni arama onu olağan yoldan yeniler.
*/
export function gosterilecekPdfDurumu(
  satirDurumu: PdfDurumu | null | undefined,
  dogrulama: DogrulamaDurumu | null | undefined,
): PdfDurumu | null {
  if (!satirDurumu) return null;
  if (satirDurumu === "kayit_yok" && dogrulama === "ulasilamadi") return null;
  return satirDurumu;
}

/*
  PDF'İ HAZIR KÜNYEYE YENİDEN BAKILMAZ (P52-0, 15.11.2026). Eskiden sunucu
  yalnızca öğrencinin yüklediğini ("yuklendi") koruyordu; "indirildi"
  satırını ekran süzüyordu ama sunucu süzmüyordu. Doğrudan bir çağrıda
  geçici bir indirme hatası hazır satırı "erisilemedi"ye çeviriyor ve
  indirilmiş dosyayı depodan siliyordu. Ekran ile sunucu aynı kuralı
  buradan okur.
*/
export function pdfHazirMi(durum: PdfDurumu | null | undefined): boolean {
  return durum === "indirildi" || durum === "yuklendi";
}

/*
  OTOMATİK İNDİRMENİN NEDEN BAŞARISIZ OLDUĞU (künye başına bir tane).
  Durum sütunu yalnızca "erisilemedi" diyebiliyor (kısıt, migration yok);
  neden çağrının sonucuyla ekrana taşınır. Eskiden bizim tarafımızdaki
  hata da "yayıncı izin vermedi" gibi okunuyordu.
    - erisim:      kaynak/dizin sunucusu reddetti, ulaşılamadı, zaman aşımı
    - pdf_degil:   sunucu PDF yerine bir sayfa döndürdü (giriş, "erişiminiz yok")
    - depo:        PDF indi ama bizim depomuza yazılamadı
    - beklenmeyen: indirme kodunda beklenmeyen hata (bizim sorunumuz)
    - kimlik:      PDF indi ama bu künyenin yayını olduğu doğrulanamadı ya da
                   başka bir yayına ait çıktı; ya da yalnızca özet/bozuk/şifreli
                   (Verified Sources, Faz 1B, 15.12.2026: eskiden otomatik
                   indirilen PDF hiçbir kimlik denetiminden geçmeden
                   kaydediliyordu)
    - lisans:      PDF bu yayına ait ama kullanım hakkı doğrulanamadı (NC,
                   other-oa, lisanssız, yayınevine özgü ya da başka sürümün
                   lisansı). Dosya KAYDEDİLMEZ (ürün sahibi kararı D1, Faz
                   1B.1; Faz 1B'de bu dosya da kaydediliyordu).
*/
export type IndirmeSorunu = "erisim" | "pdf_degil" | "kimlik" | "lisans" | "depo" | "beklenmeyen";
export type IndirmeSorunlari = Record<IndirmeSorunu, number>;
export const bosIndirmeSorunlari = (): IndirmeSorunlari => ({ erisim: 0, pdf_degil: 0, kimlik: 0, lisans: 0, depo: 0, beklenmeyen: 0 });

/* Bir künyenin birden çok adayı olabilir: en ağır neden sayılır (bizim
   sorunumuz, karşı tarafınkini örtmesin). */
const SORUN_AGIRLIGI: Record<IndirmeSorunu, number> = { erisim: 1, pdf_degil: 2, kimlik: 2.5, lisans: 2.6, depo: 3, beklenmeyen: 4 };
export function agirSorun(onceki: IndirmeSorunu | null, yeni: IndirmeSorunu): IndirmeSorunu {
  return onceki && SORUN_AGIRLIGI[onceki] >= SORUN_AGIRLIGI[yeni] ? onceki : yeni;
}

export function sorunlariTopla(a: IndirmeSorunlari, b: Partial<IndirmeSorunlari> | null | undefined): IndirmeSorunlari {
  return {
    erisim: a.erisim + (b?.erisim ?? 0),
    pdf_degil: a.pdf_degil + (b?.pdf_degil ?? 0),
    kimlik: a.kimlik + (b?.kimlik ?? 0),
    lisans: a.lisans + (b?.lisans ?? 0),
    depo: a.depo + (b?.depo ?? 0),
    beklenmeyen: a.beklenmeyen + (b?.beklenmeyen ?? 0),
  };
}

/*
  Kullanıcıya giden bildirim. Bizim sorunumuz "error" (tekrar deneyin,
  sürerse destek); karşı tarafın sonucu "info" — yapılamayan değil,
  öğrencinin kendi yüklemesine devredilen iş (toast-events, T2). Başarısız
  indirme hiçbir zaman başarı olarak bildirilmez; hiç sorun yoksa bildirim
  yok (başarıyı ekrandaki satır durumları zaten söylüyor).
*/
export function indirmeSorunuBildirimleri(s: IndirmeSorunlari): { tur: "error" | "info"; metin: Metin }[] {
  const bildirimler: { tur: "error" | "info"; metin: Metin }[] = [];
  const bizim = s.depo + s.beklenmeyen;
  const karsi = s.erisim + s.pdf_degil;
  if (bizim) {
    bildirimler.push({
      tur: "error",
      metin: {
        tr: `${bizim} kaynağın PDF'i bizim tarafımızdaki bir sorun yüzünden kaydedilemedi. Biraz sonra "PDF'leri bul"u yeniden deneyin; sürerse destek ekibine yazın.`,
        en: `The PDF for ${bizim} ${bizim === 1 ? "source" : "sources"} couldn't be saved because of a problem on our side. Try "Find PDFs" again shortly; if it persists, contact support.`,
      },
    });
  }
  if (s.kimlik) {
    bildirimler.push({
      tur: "info",
      metin: {
        tr: `${s.kimlik} kaynak için bulunan PDF bu kaynağa ait olduğu doğrulanamadığı için kaydedilmedi (başka bir yayın, yalnızca özet ya da okunamayan dosya). "Kaynağa git" ile açıp doğru PDF'i kendiniz yükleyebilirsiniz.`,
        en: `For ${s.kimlik} ${s.kimlik === 1 ? "source" : "sources"}, the PDF found wasn't saved because it couldn't be verified as that source (a different publication, an abstract only, or an unreadable file). Open it with "Go to source" and upload the correct PDF yourself.`,
      },
    });
  }
  if (s.lisans) {
    bildirimler.push({
      tur: "info",
      metin: {
        tr: `${s.lisans} kaynağın PDF'i bulundu ama açık lisansı ArvoLab'de saklamaya ve göstermeye izin verdiği doğrulanamadığı için kaydedilmedi. "Kaynağa git" ile yayıncının sayfasında okuyabilirsiniz.`,
        en: `For ${s.lisans} ${s.lisans === 1 ? "source" : "sources"}, a PDF was found but wasn't saved because its license couldn't be verified to allow storing and showing it in ArvoLab. Use "Go to source" to read it on the publisher's page.`,
      },
    });
  }
  if (karsi) {
    bildirimler.push({
      tur: "info",
      metin: {
        tr: `${karsi} kaynağın PDF'i otomatik indirilemedi: sunucuya ulaşılamadı, erişim kısıtlı ya da PDF yerine bir sayfa döndü. "Kaynağa git" ile açıp PDF'i kendiniz yükleyebilirsiniz.`,
        en: `The PDF for ${karsi} ${karsi === 1 ? "source" : "sources"} couldn't be downloaded automatically: the server was unreachable, access is restricted, or a web page came back instead of a PDF. Open it with "Go to source" and upload the PDF yourself.`,
      },
    });
  }
  return bildirimler;
}

/*
  ZIP'teki dosya adı: "Soyad_Yil_Baslik-ilk-kelimeleri.pdf". Türkçe
  harfler ASCII'ye çevrilir (bazı arşiv araçları ve e-posta istemcileri
  bozuyor). Aynı ad çıkarsa çağıran numaralandırır.
*/
const ASCII: Record<string, string> = { ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u", Ç: "C", Ğ: "G", İ: "I", Ö: "O", Ş: "S", Ü: "U" };

export function pdfDosyaAdi(kunye: string): string {
  const sade = kunye.replace(/[çğıöşüÇĞİÖŞÜ]/g, (h) => ASCII[h] ?? h).normalize("NFKD").replace(/[̀-ͯ]/g, "");
  const soyad = sade.match(/^\s*([A-Za-z][A-Za-z'-]+)/)?.[1] ?? "Kaynak";
  const yil = sade.match(/\((\d{4}[a-z]?)\)|\b(19|20)\d{2}\b/)?.[0]?.replace(/[()]/g, "") ?? "";
  const baslik = kunyeBasligi(sade)
    .split(/\s+/)
    .map((k) => k.replace(/[^A-Za-z0-9]/g, ""))
    .filter(Boolean)
    .slice(0, 6)
    .join("-");
  return [soyad, yil, baslik].filter(Boolean).join("_").slice(0, 90) + ".pdf";
}

/** Aynı adlar numaralandırılır: "Yilmaz_2020.pdf", "Yilmaz_2020-2.pdf". */
export function tekilAdlar(adlar: string[]): string[] {
  const sayac = new Map<string, number>();
  return adlar.map((ad) => {
    const n = (sayac.get(ad) ?? 0) + 1;
    sayac.set(ad, n);
    return n === 1 ? ad : ad.replace(/\.pdf$/, `-${n}.pdf`);
  });
}

/*
  Yüklenen PDF bu künyeye mi ait? Künyedeki başlığın anlamlı kelimelerinin
  çoğu PDF'in ilk sayfalarında geçmeli. Kesin bir kanıt değil — yanlış
  dosya yüklendiğinde öğrenciyi uyarmak için.
*/
export function baslikPdfteGeciyor(kunye: string, pdfMetni: string): boolean {
  /* Gevşek karşılaştırma: İngilizce büyük harfli başlıkta "I" Türkçe
     kuralla "ı" olur ve "RELATIONSHIPS" ile "relationships" ayrışırdı. */
  const gevsek = (metin: string) => kunyeAnahtari(metin).replace(/ı/g, "i");
  const kelimeler = gevsek(kunyeBasligi(kunye))
    .split(" ")
    .filter((k) => k.length >= 4)
    .slice(0, 8);
  if (kelimeler.length < 2) return true;
  const metin = gevsek(pdfMetni.slice(0, 20000));
  const gecen = kelimeler.filter((k) => metin.includes(k)).length;
  return gecen / kelimeler.length >= 0.6;
}

/*
  TESLİM PAKETİ (ZIP) İÇERİĞİ: kaynak PDF'lerinin ZIP'teki adları ve
  "Kaynak raporu.txt". Rapor danışmana/jüriye hangi kaynağın PDF'inin
  pakette olduğunu, hangisinin eksik olduğunu ve neden eksik olduğunu
  söylüyor — eksik PDF sessizce kaybolmasın.
*/
export const DURUM_ACIKLAMASI: Record<PdfDurumu, string> = {
  indirildi: "PDF pakette (açık erişim sürümü indirildi)",
  yuklendi: "PDF pakette (öğrenci yükledi)",
  bulunamadi: "PDF yok: açık erişimli sürüm bulunamadı",
  erisilemedi: "PDF yok: adres var ama indirilemedi",
  kayit_yok: "PDF yok: kaynak Crossref/OpenAlex'te bulunamadı, künye kontrol edilmeli",
};

export const DURUM_ACIKLAMASI_METIN: Record<PdfDurumu, Metin> = {
  indirildi: { tr: DURUM_ACIKLAMASI.indirildi, en: "PDF in the package (open-access version downloaded)" },
  yuklendi: { tr: DURUM_ACIKLAMASI.yuklendi, en: "PDF in the package (uploaded by the student)" },
  bulunamadi: { tr: DURUM_ACIKLAMASI.bulunamadi, en: "No PDF: no open-access version found" },
  erisilemedi: { tr: DURUM_ACIKLAMASI.erisilemedi, en: "No PDF: an address exists but it could not be downloaded" },
  kayit_yok: {
    tr: DURUM_ACIKLAMASI.kayit_yok,
    en: "No PDF: the source was not found in Crossref/OpenAlex; the reference should be checked",
  },
};

/*
  Paketteki klasör ve rapor dosyasının adı (28.10.2026). Rapor PDF'lerin
  yerini klasör adıyla söylüyor; ZIP'i kuran ekran da aynı adı buradan
  almalı, yoksa İngilizce raporda yazan klasör pakette bulunmaz.
*/
export const KAYNAK_KLASORU: Metin = { tr: "Kaynaklar", en: "Sources" };
export const RAPOR_DOSYASI: Metin = { tr: "Kaynak raporu.txt", en: "Source report.txt" };

export type PaketDosyasi = { satir: KaynakPdfSatiri; ad: string | null };

/*
  ZIP RAPORUNDA LİSANS BİLDİRİMİ (Verified Sources, Faz 1C §14). Yalnızca
  sunucunun "dogrulandi" hükmü verdiği satırda ve bildirim hükmün kanıtında
  (dogrulama_kanit.dosya.hak.bildirim) varsa. Hükümsüz (eski, öğrencinin
  yüklediği) PDF için lisans YAZILMAZ: bilmediğimiz bir hakkı iddia etmeyiz.
*/
export type PaketLisansi = {
  lisansAdi: string;
  kanonikAdres: string | null;
  atif: boolean;
  degistirmeden: boolean;
  ayniLisanslaUyarlama: boolean;
  ozgunKaynak: string | null;
  surum: string | null;
};

export function paketLisansi(satir: { dogrulama_sinifi?: string | null; dogrulama_kanit?: unknown }): PaketLisansi | null {
  if (satir.dogrulama_sinifi !== "dogrulandi") return null;
  const dosya = (satir.dogrulama_kanit as { dosya?: { sonAdres?: unknown; surum?: unknown; hak?: { bildirim?: Record<string, unknown> | null } } } | null)?.dosya;
  const b = dosya?.hak?.bildirim;
  if (!b || typeof b.lisansAdi !== "string" || !b.lisansAdi) return null;
  const kanonik = typeof b.kanonikAdres === "string" && b.kanonikAdres ? b.kanonikAdres : null;
  // Bildirim zorunlu ama kanonik adres yoksa eksik bildirim yazılmaz (bildirimTamMi ile aynı kural).
  if (b.lisansBildirimi === true && !kanonik) return null;
  return {
    lisansAdi: b.lisansAdi,
    kanonikAdres: kanonik,
    atif: b.atif === true,
    degistirmeden: b.degistirmeden === true,
    ayniLisanslaUyarlama: b.ayniLisanslaUyarlama === true,
    ozgunKaynak: typeof dosya?.sonAdres === "string" ? dosya.sonAdres : null,
    surum: typeof dosya?.surum === "string" ? dosya.surum : null,
  };
}

const SURUM_METNI: Record<string, { tr: string; en: string }> = {
  publishedVersion: { tr: "Yayımlanmış sürüm", en: "Published version" },
  acceptedVersion: { tr: "Kabul edilmiş makale (hakem sonrası)", en: "Accepted manuscript" },
  submittedVersion: { tr: "Gönderilen sürüm (ön baskı)", en: "Submitted version (preprint)" },
};

function lisansSatirlari(l: PaketLisansi, dil: Dil): string[] {
  const en = dil === "en";
  const s = [`   ${en ? "License" : "Lisans"}: ${l.lisansAdi}${l.kanonikAdres ? ` (${l.kanonikAdres})` : ""}`];
  if (l.ozgunKaynak) s.push(`   ${en ? "Original source" : "Özgün kaynak"}: ${l.ozgunKaynak}`);
  const surum = l.surum ? SURUM_METNI[l.surum] : null;
  if (surum) s.push(`   ${en ? "Version" : "Sürüm"}: ${en ? surum.en : surum.tr}`);
  if (l.atif) s.push(en ? "   Attribution: credit the authors and state the license when you use this work." : "   Atıf: eseri kullanırken yazarlarına atıf yapın ve lisansı belirtin.");
  if (l.degistirmeden) s.push(en ? "   No derivatives: the PDF is included unmodified; do not distribute modified copies." : "   Değiştirmeme: PDF pakete değiştirilmeden kondu; değiştirilmiş kopyası dağıtılamaz.");
  if (l.ayniLisanslaUyarlama) s.push(en ? "   Share-alike: adaptations must be shared under the same license." : "   Aynı lisansla paylaşım: uyarlamalar aynı lisansla paylaşılmalıdır.");
  return s;
}

/** PDF'i olan satırlara ZIP'teki benzersiz adı verir; olmayanlarda ad null. */
export function paketDosyalari(satirlar: KaynakPdfSatiri[]): PaketDosyasi[] {
  const sirali = [...satirlar].sort((a, b) => a.kunye.localeCompare(b.kunye, "tr"));
  const dosyali = sirali.filter((s) => s.depo_yolu);
  const adlar = tekilAdlar(dosyali.map((s) => pdfDosyaAdi(s.kunye)));
  const adHaritasi = new Map(dosyali.map((s, i) => [s.id, adlar[i]]));
  return sirali.map((satir) => ({ satir, ad: adHaritasi.get(satir.id) ?? null }));
}

export function kaynakRaporu(baslik: string, dosyalar: PaketDosyasi[], tarih: string, dil: Dil = "tr", lisanslar: ReadonlyMap<string, PaketLisansi> = new Map()): string {
  const hazir = dosyalar.filter((d) => d.ad).length;
  if (dil === "en") return kaynakRaporuEn(baslik, dosyalar, tarih, hazir, lisanslar);
  const satirlar = [
    `KAYNAK RAPORU — ${baslik}`,
    `Oluşturulma: ${tarih}`,
    `${dosyalar.length} kaynak · ${hazir} kaynağın PDF'i pakette · ${dosyalar.length - hazir} eksik`,
    "",
    "PDF'ler 'Kaynaklar' klasöründe. Durumlar ArvoLab'ın otomatik kontrolüdür;",
    "kaynağın içeriğinin metindeki iddiayı desteklediği anlamına gelmez.",
    "",
  ];
  dosyalar.forEach(({ satir, ad }, i) => {
    satirlar.push(`${i + 1}. ${satir.kunye}`);
    satirlar.push(`   Durum: ${DURUM_ACIKLAMASI[satir.durum]}`);
    if (ad) satirlar.push(`   Dosya: Kaynaklar/${ad}`);
    if (satir.durum === "yuklendi" && satir.baslik_eslesti === false) satirlar.push("   Uyarı: künyenin başlığı PDF'te bulunamadı; doğru dosya olduğu kontrol edilmeli.");
    if (satir.doi) satirlar.push(`   DOI: ${satir.doi}`);
    const lisans = ad ? lisanslar.get(satir.id) : undefined;
    if (lisans) satirlar.push(...lisansSatirlari(lisans, "tr"));
    satirlar.push("");
  });
  // Windows'un Not Defteri de doğru göstersin.
  return satirlar.join("\r\n");
}

/* Raporun İngilizcesi; satır düzeni Türkçesiyle aynı. */
function kaynakRaporuEn(baslik: string, dosyalar: PaketDosyasi[], tarih: string, hazir: number, lisanslar: ReadonlyMap<string, PaketLisansi>): string {
  const klasor = KAYNAK_KLASORU.en;
  const satirlar = [
    `SOURCE REPORT — ${baslik}`,
    `Created: ${tarih}`,
    `${dosyalar.length} ${dosyalar.length === 1 ? "source" : "sources"} · PDF in the package for ${hazir} · ${dosyalar.length - hazir} missing`,
    "",
    `The PDFs are in the '${klasor}' folder. The statuses are ArvoLab's automatic check;`,
    "they do not mean that the source's content supports the claim in the text.",
    "",
  ];
  dosyalar.forEach(({ satir, ad }, i) => {
    satirlar.push(`${i + 1}. ${satir.kunye}`);
    satirlar.push(`   Status: ${DURUM_ACIKLAMASI_METIN[satir.durum].en}`);
    if (ad) satirlar.push(`   File: ${klasor}/${ad}`);
    if (satir.durum === "yuklendi" && satir.baslik_eslesti === false) {
      satirlar.push("   Warning: the reference's title was not found in the PDF; check that it is the right file.");
    }
    if (satir.doi) satirlar.push(`   DOI: ${satir.doi}`);
    const lisans = ad ? lisanslar.get(satir.id) : undefined;
    if (lisans) satirlar.push(...lisansSatirlari(lisans, "en"));
    satirlar.push("");
  });
  return satirlar.join("\r\n");
}

/** ZIP'in adı: çalışmanın başlığından, dosya sistemine uygun. */
export function paketAdi(baslik: string, dil: Dil = "tr"): string {
  const sade = baslik.replace(/[çğıöşüÇĞİÖŞÜ]/g, (h) => ASCII[h] ?? h).normalize("NFKD").replace(/[̀-ͯ]/g, "");
  const en = dil === "en";
  const kok = sade.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || (en ? "project" : "calisma");
  return `${kok}-${en ? "submission-package" : "teslim-paketi"}.zip`;
}
