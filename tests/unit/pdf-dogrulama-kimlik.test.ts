import assert from "node:assert/strict";
import test from "node:test";
import type { BeklenenYayin } from "@/lib/pdf-dogrulama/adaylar";
import { pdfAyristir } from "@/lib/pdf-dogrulama/ayristirici";
import { baslikDuzeyi, doileriBul, duzMetin, kimlikDogrula, type PdfMetni } from "@/lib/pdf-dogrulama/kimlik";
import { makalePdf, type MakaleTanimi } from "./yardimci/pdf-uret";

/*
  AKADEMİK KİMLİK — Faz 1B kabul senaryoları B07–B11.
  PDF'ler elle üretilir ve GERÇEK pdfjs ile ayrıştırılır; kimlik kararı
  ayrıştırıcının ürettiği metin üzerinde verilir (elle yazılmış metin
  değil), çünkü üretimdeki zincir budur.
*/

async function metin(m: MakaleTanimi): Promise<PdfMetni> {
  const a = await pdfAyristir(makalePdf(m), { zamanMs: 15_000 });
  assert.equal(a.tur, "tamam");
  if (a.tur !== "tamam") throw new Error("ayrıştırılamadı");
  return { ilkSayfalar: a.ilkSayfalar, sonSayfalar: a.sonSayfalar, metaveri: a.metaveri };
}

const BASLIK = "Supply chain resilience in small manufacturing firms";
const BEKLENEN: BeklenenYayin = { baslik: BASLIK, yazarSoyadlari: ["Yilmaz", "Smith"], yil: 2021, doi: "10.1234/scr.2021.5", openAlexId: "W1" };

test("B07 — doğru başlık, yazar ve DOI kanıtı olan PDF doğrulanır; kanıtlar yapılandırılmış döner", async () => {
  const k = kimlikDogrula(BEKLENEN, await metin({ baslik: BASLIK, yazarlar: ["Ayse Yilmaz", "John Smith"], yil: 2021, doi: "10.1234/scr.2021.5" }), { adayBuYayinin: true });
  assert.equal(k.sinif, "dogrulandi");
  const ad = (n: string) => k.kanitlar.find((x) => x.ad === n)?.sonuc;
  assert.equal(ad("doi_bas_bolge"), "gecti");
  assert.equal(ad("baslik"), "gecti");
  assert.equal(ad("yazarlar"), "gecti");
  assert.equal(ad("yil"), "gecti");
});

test("B07 — Türkçe karakterli başlık ve yazar (ı/İ/ş/ğ) eşleşir", () => {
  /*
    Test üreteci WinAnsi Helvetica kullanıyor; ş/ğ/ı/İ bu kodlamada yok
    (pdfjs "Ay_e Y1lmaz" çıkarıyor). Gerçek Türkçe PDF'ler gömülü yazı
    tipi + ToUnicode taşır ve pdfjs Unicode metin verir; burada o metin
    doğrudan verilir. Bozuk kodlamalı metinde motor DOĞRULAMAZ (güvenli yön).
  */
  const baslik = "Ortaokul öğrencilerinde dijital okuryazarlık ve akademik başarı ilişkisi";
  const sayfa1 = [
    "Eğitim Bilimleri Dergisi",
    "Cilt 12 (2022) s. 1-20 https://doi.org/10.5555/tr.2022.9",
    "ORTAOKUL ÖĞRENCİLERİNDE DİJİTAL OKURYAZARLIK VE AKADEMİK BAŞARI İLİŞKİSİ",
    "Ayşe YILMAZ, İsmail ÇAĞLAR",
    "Öz: Bu çalışma ortaokul öğrencilerinin dijital okuryazarlık düzeyleri ile akademik başarıları arasındaki ilişkiyi",
    "karma yöntemle incelemektedir. Veriler üç ilden toplanmış ve uygun istatistiksel yöntemlerle çözümlenmiştir.",
  ].join("\n");
  const pdf: PdfMetni = { ilkSayfalar: [{ num: 1, text: sayfa1 }], sonSayfalar: [], metaveri: { baslik: null, konu: null, anahtarKelimeler: null, doiler: [] } };
  const beklenen: BeklenenYayin = { baslik, yazarSoyadlari: ["Yılmaz", "Çağlar"], yil: 2022, doi: "10.5555/tr.2022.9", openAlexId: null };
  assert.equal(kimlikDogrula(beklenen, pdf, { adayBuYayinin: true }).sinif, "dogrulandi");
});

test("B07 — WinAnsi'de bozulan Türkçe metin (gerçek pdfjs çıktısı) doğrulanmaz", async () => {
  const baslik = "Ortaokul öğrencilerinde dijital okuryazarlık ve akademik başarı ilişkisi";
  const pdf = await metin({ baslik, yazarlar: ["Ayşe Yılmaz", "İsmail Çağlar"], yil: 2022, doi: "10.5555/tr.2022.9" });
  const k = kimlikDogrula({ baslik, yazarSoyadlari: ["Yılmaz", "Çağlar"], yil: 2022, doi: "10.5555/tr.2022.9", openAlexId: null }, pdf, { adayBuYayinin: true });
  assert.notEqual(k.sinif, "dogrulandi");
});

test("B08 — farklı bir yayına ait PDF reddedilir (başka başlık, başka yazar, başka DOI)", async () => {
  const pdf = await metin({ baslik: "Teacher burnout and classroom climate in secondary schools", yazarlar: ["Maria Garcia", "Li Wei"], yil: 2019, doi: "10.9999/other.2019.1" });
  const k = kimlikDogrula(BEKLENEN, pdf, { adayBuYayinin: true });
  assert.equal(k.sinif, "kimlik_eslesmedi");
  assert.equal(k.neden, "celisen_doi");
});

test("B08 — DOI'siz farklı yayın da reddedilir (başlık/yazar/DOI kanıtı yok)", async () => {
  const pdf = await metin({ baslik: "Teacher burnout and classroom climate in secondary schools", yazarlar: ["Maria Garcia", "Li Wei"], yil: 2019 });
  assert.equal(kimlikDogrula(BEKLENEN, pdf, { adayBuYayinin: true }).sinif, "kimlik_eslesmedi");
});

test("B09 — DOI yalnızca kaynakçada geçiyorsa doğrulanmaz ve kanıt sayılmaz", async () => {
  // Başka bir makale, bizim yayını kaynakçasında anıyor (DOI ve hatta başlık kaynakçada).
  const pdf = await metin({
    baslik: "Logistics digitalisation and firm performance: a panel study",
    yazarlar: ["Kemal Demir", "Sara Jones"],
    yil: 2023,
    kaynakca: ["Yilmaz, A., & Smith, J. (2021). Supply chain resilience in small manufacturing firms.", "https://doi.org/10.1234/scr.2021.5"],
  });
  const k = kimlikDogrula(BEKLENEN, pdf, { adayBuYayinin: true });
  assert.notEqual(k.sinif, "dogrulandi");
  assert.equal(k.kanitlar.find((x) => x.ad === "doi_yalnizca_kaynakcada")?.sonuc, "bilgi");
  assert.equal(k.kanitlar.find((x) => x.ad === "doi_bas_bolge")?.sonuc, "yok");
});

test("B10 — benzer başlıklı ama farklı yayın reddedilir", async () => {
  // Aynı ana başlık, farklı alt başlık/yazar/DOI: eski %60 / 60 karakter kuralı bunu kabul ederdi.
  const pdf = await metin({ baslik: "Supply chain resilience in small manufacturing firms during the pandemic", yazarlar: ["Hans Becker", "Olga Petrova"], yil: 2021, doi: "10.1234/scr.2021.77" });
  const k = kimlikDogrula(BEKLENEN, pdf, { adayBuYayinin: true });
  assert.equal(k.sinif, "kimlik_eslesmedi");
  // Aynı başlık, aynı yıl, DOI'siz ama yazarlar tutmuyor → yine eşleşmedi.
  const pdf2 = await metin({ baslik: BASLIK, yazarlar: ["Hans Becker", "Olga Petrova"], yil: 2021 });
  const k2 = kimlikDogrula({ ...BEKLENEN, doi: null }, pdf2, { adayBuYayinin: true });
  assert.deepEqual([k2.sinif, k2.neden], ["kimlik_eslesmedi", "baslik_var_yazar_yok"]);
  // Kısmi başlık (kelimelerin çoğu) + doğru yazarlar → doğrulanamadı, asla doğrulandı değil.
  const pdf3 = await metin({ baslik: "Resilience of supply chains in manufacturing", yazarlar: ["Ayse Yilmaz", "John Smith"], yil: 2021 });
  assert.notEqual(kimlikDogrula(BEKLENEN, pdf3, { adayBuYayinin: true }).sinif, "dogrulandi");
});

test("B11 — DOI'siz gerçek yayın tam başlık + yazar + yıl + bu yayının konumundan gelen adayla doğrulanır", async () => {
  const beklenen: BeklenenYayin = { ...BEKLENEN, doi: null, openAlexId: "W123" };
  const pdf = await metin({ baslik: BASLIK, yazarlar: ["Ayse Yilmaz", "John Smith"], yil: 2021 });
  assert.equal(kimlikDogrula(beklenen, pdf, { adayBuYayinin: true }).sinif, "dogrulandi");
  // Aday bu yayının konumlarından gelmiyorsa aynı kanıtlar yetmez.
  assert.equal(kimlikDogrula(beklenen, pdf, { adayBuYayinin: false }).sinif, "kimlik_dogrulanamadi");
  // Yıl tutmuyorsa (±1 dışında) yetmez.
  assert.equal(kimlikDogrula({ ...beklenen, yil: 2015 }, pdf, { adayBuYayinin: true }).sinif, "kimlik_dogrulanamadi");
});

test("okunabilir metin yoksa (taranmış PDF) doğrulanamadı", () => {
  const k = kimlikDogrula(BEKLENEN, { ilkSayfalar: [{ num: 1, text: "  " }], sonSayfalar: [], metaveri: { baslik: null, konu: null, anahtarKelimeler: null, doiler: [] } }, { adayBuYayinin: true });
  assert.deepEqual([k.sinif, k.neden], ["kimlik_dogrulanamadi", "okunabilir_metin_yok"]);
});

test("yardımcılar: duzMetin, doileriBul, kısa başlık 'ana'ya iner", () => {
  assert.equal(duzMetin("İSTANBUL Işık ŞEHİR-\n lerde"), "istanbul isik sehirlerde");
  assert.deepEqual(doileriBul("bkz. 10. 1016/j.x.2020.01 ve https://doi.org/10.1234/ABC)."), ["10.1016/j.x.2020.01", "10.1234/abc"]);
  assert.equal(baslikDuzeyi("Editorial", duzMetin("Editorial board notes and more text"), null), "ana");
  // DOI eşitliği birebir: ek/bölüm DOI'si ana DOI sayılmaz.
  assert.deepEqual(doileriBul("10.1234/scr.2021.5.s1"), ["10.1234/scr.2021.5.s1"]);
});

/* 15.12.2026 gerçek ölçümünde bulunan iki yanlış ret (doğru makale "başka yayın" sayıldı). */
const sayfa = (text: string): PdfMetni => ({ ilkSayfalar: [{ num: 1, text }], sonSayfalar: [], metaveri: { baslik: null, konu: null, anahtarKelimeler: null, doiler: [] } });
const OZET = " Abstract. This article examines the question in detail with data from several institutions and discusses the implications for practice and future research in the field.".repeat(2);

test("yanlış ret düzeltmesi: arXiv şablonundaki '10.1146/((please' yer tutucusu DOI sayılmaz", () => {
  assert.deepEqual(doileriBul("doi: 10.1146/((please add article doi))"), []);
  const k = kimlikDogrula(
    { baslik: "Ethical Machine Learning in Health Care", yazarSoyadlari: ["Chen", "Pierson", "Rose"], yil: 2021, doi: "10.1146/annurev-biodatasci-092820-114757", openAlexId: null },
    sayfa(`Annu. Rev. 2021. doi: 10.1146/((please add article doi)) Ethical Machine Learning in Health Care Irene Y. Chen, Emma Pierson, Sherri Rose 2021${OZET}`),
    { adayBuYayinin: true },
  );
  assert.equal(k.sinif, "dogrulandi");
});

test("yanlış ret düzeltmesi: satır sonunda kesilmiş DOI (beklenenin baş kısmı) çelişki değil, kanıt da değil", () => {
  const beklenen: BeklenenYayin = { baslik: "Vergi Tahsilatında Yapay Zekânın Kullanımı ve Önemi", yazarSoyadlari: ["Avcı"], yil: 2021, doi: "10.17494/ogusbd.952730", openAlexId: null };
  const k = kimlikDogrula(beklenen, sayfa(`Sosyal Bilimler Dergisi Haziran 2021, 22 (1), 51-63 DOI: 10.17494/ogusbd. 51 Vergi Tahsilatında Yapay Zekânın Kullanımı ve Önemi Orçun AVCI${OZET}`), { adayBuYayinin: true });
  assert.equal(k.sinif, "dogrulandi");
  assert.equal(k.kanitlar.find((x) => x.ad === "doi_kesik")?.sonuc, "bilgi");
  assert.equal(k.kanitlar.find((x) => x.ad === "doi_bas_bolge")?.sonuc, "yok");
  // Başka bir makalenin TAM DOI'si ise yine çelişkidir (B08 kuralı gevşemedi).
  const k2 = kimlikDogrula(beklenen, sayfa(`DOI: 10.17494/ogusbd.952799 Vergi Tahsilatında Yapay Zekânın Kullanımı ve Önemi Orçun AVCI 2021${OZET}`), { adayBuYayinin: true });
  assert.deepEqual([k2.sinif, k2.neden], ["kimlik_eslesmedi", "celisen_doi"]);
  // Kesik DOI + başlık var ama yazar yok → doğrulanmaz.
  const k3 = kimlikDogrula(beklenen, sayfa(`DOI: 10.17494/ogusbd. Vergi Tahsilatında Yapay Zekânın Kullanımı ve Önemi Hans Becker 2021${OZET}`), { adayBuYayinin: true });
  assert.notEqual(k3.sinif, "dogrulandi");
});
