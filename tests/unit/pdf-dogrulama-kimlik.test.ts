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
  assert.equal(baslikDuzeyi("Editorial", duzMetin("Editorial board notes and more text")), "ana");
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

/*
  FAZ 1B.1 §4 — KİMLİK SERTLEŞTİRMESİ (B35 ve gerçek-hayat tuzakları).
  Metin doğrudan verilir (satır sonları pdfjs'nin hasEOL çıktısı gibi);
  her senaryo eski kodda yanlış kabul ya da kanıtsız kabul üretiyordu.
*/
const META_BOS = { baslik: null, konu: null, anahtarKelimeler: null, doiler: [] as string[] };
const pdfMetni = (sayfa1: string, ek: Partial<PdfMetni> = {}): PdfMetni => ({ ilkSayfalar: [{ num: 1, text: sayfa1 }], sonSayfalar: [], metaveri: META_BOS, ...ek });
const GOVDE = "\nAbstract\nThis study examines resilience practices using survey data from manufacturing firms and discusses the implications for managers and policy makers in detail.\nKeywords: resilience, operations, small firms\n1. Introduction\nThe literature on operations has long examined disruptions, buffers and recovery capabilities across industries and regions.";
const DOGRU_SAYFA = `Journal of Test Studies\nVol. 12 (2021) pp. 1-20\nhttps://doi.org/10.1234/scr.2021.5\n${BASLIK}\nAyse Yilmaz, John Smith${GOVDE}`;
const karar = (b: BeklenenYayin, p: PdfMetni) => kimlikDogrula(b, p, { adayBuYayinin: true });

test("§4 temel: doğru makale (metin girişi) hâlâ doğrulanır; satır sonunda bölünmüş DOI olumlu kanıttır", () => {
  assert.equal(karar(BEKLENEN, pdfMetni(DOGRU_SAYFA)).sinif, "dogrulandi");
  const bolunmus = karar(BEKLENEN, pdfMetni(DOGRU_SAYFA.replace("https://doi.org/10.1234/scr.2021.5", "https://doi.org/10.1234/scr.\n2021.5")));
  assert.equal(bolunmus.kanitlar.find((x) => x.ad === "doi_bas_bolge")?.sonuc, "gecti");
  assert.equal(bolunmus.sinif, "dogrulandi");
});

test("B35 — beklenen DOI başka bir DOI'nin öneki: önek eşleşmesi kabul üretmez", () => {
  // Eski kod: hamBas.includes("10.1234/scr.2021.5") → "10.1234/scr.2021.5.s1" içinde bulunuyordu.
  for (const baska of ["10.1234/scr.2021.5.s1", "10.1234/scr.2021.55", "10.1234/scr.2021.5-supp"]) {
    const k = karar(BEKLENEN, pdfMetni(DOGRU_SAYFA.replace("10.1234/scr.2021.5", baska)));
    assert.notEqual(k.sinif, "dogrulandi", baska);
    assert.equal(k.kanitlar.find((x) => x.ad === "doi_bas_bolge")?.sonuc, "yok", baska);
  }
  // Kendi DOI'si VE türev DOI aynı baş bölgede: belirsiz → doğrulanamadı.
  const ikisi = karar(BEKLENEN, pdfMetni(`${DOGRU_SAYFA}\nSupplementary data: https://doi.org/10.1234/scr.2021.5.s1`));
  assert.deepEqual([ikisi.sinif, ikisi.neden], ["kimlik_dogrulanamadi", "celiskili_doi_kaniti"]);
});

test("§4 — DOI yalnızca kaynakçada (son sayfalar) ve kaynakça 1. sayfada: kanıt sayılmaz", () => {
  // Kısa bir yazı: kendi başlığı başka, kaynakçası 1. sayfada ve bizim yayını (başlık + yazar + DOI) anıyor.
  const sayfa1 = `Short Communications\nA note on inventory buffers in retail\nKemal Demir, Sara Jones${GOVDE}\nReferences\nYilmaz, A., Smith, J. (2021). ${BASLIK}. Journal of Test Studies, 12, 1-20. https://doi.org/10.1234/scr.2021.5`;
  const k = karar(BEKLENEN, pdfMetni(sayfa1));
  assert.notEqual(k.sinif, "dogrulandi");
  assert.equal(k.kanitlar.find((x) => x.ad === "doi_bas_bolge")?.sonuc, "yok");
});

test("§4 — aynı yazarlar, benzer başlıklı başka makale (beklenen başlık daha uzun başlığın başı)", () => {
  const doisiz: BeklenenYayin = { ...BEKLENEN, doi: null };
  for (const uzun of [`${BASLIK} during the pandemic`, `${BASLIK}: a replication study`, `${BASLIK} in Turkey`]) {
    const k = karar(doisiz, pdfMetni(DOGRU_SAYFA.replace("https://doi.org/10.1234/scr.2021.5", "").replace(BASLIK, uzun)));
    assert.notEqual(k.sinif, "dogrulandi", uzun);
  }
  // Başlık satırında yazar adı aynı satıra düşse bile (A. Yilmaz) başlık uzatılmış sayılmaz.
  const ayniSatir = karar(doisiz, pdfMetni(DOGRU_SAYFA.replace(`${BASLIK}\nAyse Yilmaz, John Smith`, `${BASLIK} A. Yilmaz, J. Smith`)));
  assert.equal(ayniSatir.sinif, "dogrulandi");
});

test("§4 — makale ile ek dosyası (supplement) ayrılır", () => {
  const ek = `Journal of Test Studies\nSupplementary Material for\n${BASLIK}\nAyse Yilmaz, John Smith\nhttps://doi.org/10.1234/scr.2021.5${GOVDE}`;
  const k = karar(BEKLENEN, pdfMetni(ek));
  assert.deepEqual([k.sinif, k.neden], ["kimlik_dogrulanamadi", "belge_turu"]);
  assert.equal(karar({ ...BEKLENEN, doi: null }, pdfMetni(ek)).sinif, "kimlik_dogrulanamadi");
});

test("§4 — makale ile düzeltme notu (correction / erratum / retraction) ayrılır", () => {
  for (const tur of ["Correction to:", "Erratum to", "Retraction Note:", "Corrigendum to"]) {
    const not = `Journal of Test Studies\nhttps://doi.org/10.1234/scr.2022.99\n${tur} ${BASLIK}\nAyse Yilmaz, John Smith\nThe original article can be found online at https://doi.org/10.1234/scr.2021.5. The authors regret an error in Table 2 published in 2021.${GOVDE}`;
    assert.notEqual(karar(BEKLENEN, pdfMetni(not)).sinif, "dogrulandi", tur);
  }
  // Beklenen yayının kendisi bir düzeltme notuysa (başlığında geçer) işaret engel değildir.
  const beklenenNot: BeklenenYayin = { ...BEKLENEN, baslik: `Correction to: ${BASLIK}`, doi: "10.1234/scr.2022.99" };
  const kendisi = `Journal of Test Studies 2022\nhttps://doi.org/10.1234/scr.2022.99\nCorrection to: ${BASLIK}\nAyse Yilmaz, John Smith${GOVDE}`;
  assert.equal(karar(beklenenNot, pdfMetni(kendisi)).sinif, "dogrulandi");
});

test("§4 — başka bir makaleyi tanıtan editoryal doğrulanmaz", () => {
  const editoryal = `Journal of Test Studies 2021\nEDITORIAL\nNew directions in operations research\nMaria Garcia\nIn this issue, Yilmaz and Smith present ${BASLIK}, a study of 2021 survey data.${GOVDE}`;
  assert.notEqual(karar({ ...BEKLENEN, doi: null }, pdfMetni(editoryal)).sinif, "dogrulandi");
  // "Editorial board" dergi künyesidir, belge türü değildir.
  assert.equal(karar(BEKLENEN, pdfMetni(`Editorial board: see back matter\n${DOGRU_SAYFA}`)).sinif, "dogrulandi");
});

test("§4 — başlık PDF'te geçiyor ama PDF'in kendi başlığı değil (gövdede, sayfa başından uzak)", () => {
  const dolgu = " The discussion reviews prior evidence on supplier networks and recovery.".repeat(40);
  const baska = `Journal of Other Studies 2021\nInventory buffers and retail performance\nKemal Demir, Sara Jones${GOVDE}${dolgu}\nAs Ayse Yilmaz and John Smith showed in ${BASLIK}, small firms adapt.`;
  const k = karar({ ...BEKLENEN, doi: null }, pdfMetni(baska));
  assert.notEqual(k.sinif, "dogrulandi");
  assert.match(k.kanitlar.find((x) => x.ad === "baslik")?.ayrinti ?? "", /sayfa başında değil/);
});

test("§4 — yazar soyadı yalnızca başka bir eserin atfında geçiyor", () => {
  const sayfa1 = `Journal of Test Studies 2021\n${BASLIK}\nHans Becker\nAbstract\nBuilding on Yilmaz et al. (2019) and Smith, 2020, and on Yilmaz and Smith (2018), this paper revisits resilience in detail with new evidence from several countries and sectors.${GOVDE}`;
  const k = karar({ ...BEKLENEN, doi: null }, pdfMetni(sayfa1));
  assert.notEqual(k.sinif, "dogrulandi");
  assert.equal(k.kanitlar.find((x) => x.ad === "yazarlar")?.sonuc, "kaldi");
});

test("§4 — çelişen DOI kanıtları: doğrulanamadı (kabul yok)", () => {
  // Baş bölgede beklenen DOI, meta veride başka yayının DOI'si.
  const meta = karar(BEKLENEN, pdfMetni(DOGRU_SAYFA, { metaveri: { ...META_BOS, doiler: ["10.9999/other.2019.1"] } }));
  assert.deepEqual([meta.sinif, meta.neden], ["kimlik_dogrulanamadi", "celiskili_doi_kaniti"]);
  // Meta veride beklenen DOI, baş bölgede başka TAM DOI (ve beklenen yok).
  const bas = karar(BEKLENEN, pdfMetni(DOGRU_SAYFA.replace("10.1234/scr.2021.5", "10.9999/other.2019.1"), { metaveri: { ...META_BOS, doiler: ["10.1234/scr.2021.5"] } }));
  assert.deepEqual([bas.sinif, bas.neden], ["kimlik_dogrulanamadi", "celiskili_doi_kaniti"]);
});

test("§4 — eksik, bozuk ya da yanıltıcı meta veri", () => {
  // Yanıltıcı: meta başlık beklenen başlık ama sayfa başka bir makale (eskiden meta başlık 'tam' sayılıyordu).
  const baskaSayfa = `Journal of Other Studies 2021\nTeacher burnout and classroom climate\nAyse Yilmaz, John Smith${GOVDE}`;
  const yaniltici = karar({ ...BEKLENEN, doi: null }, pdfMetni(baskaSayfa, { metaveri: { ...META_BOS, baslik: BASLIK } }));
  assert.notEqual(yaniltici.sinif, "dogrulandi");
  assert.equal(yaniltici.kanitlar.find((x) => x.ad === "baslik_meta_veri")?.ayrinti, "eşit (tek başına kanıt sayılmaz)");
  // Bozuk: meta veride yer tutucu ve çöp; karar sayfadan verilir.
  const bozuk = karar(BEKLENEN, pdfMetni(DOGRU_SAYFA, { metaveri: { baslik: "Microsoft Word - taslak3.docx", konu: "doi: 10.1146/((please add", anahtarKelimeler: "\u0000\u0001", doiler: [] } }));
  assert.equal(bozuk.sinif, "dogrulandi");
  // Eksik: meta veri yok; sayfa kanıtı yeterli.
  assert.equal(karar(BEKLENEN, pdfMetni(DOGRU_SAYFA)).sinif, "dogrulandi");
});

test("§4 — PDF metninde harf arasında bölünmüş soyadı ('D aryono') yazar sayılır; atıf içindeyse sayılmaz", () => {
  // 15.12.2026 ölçümü: doğru makale yazar penceresinde bulunamadığı için doğrulanamadı kalıyordu.
  const b: BeklenenYayin = { ...BEKLENEN, yazarSoyadlari: ["Amani", "Daryono"], doi: null };
  const sayfa1 = `Journal of Test Studies 2021\n${BASLIK}\nRizki Awaludin Amani a,1 * , D aryono a,2${GOVDE}`;
  assert.equal(karar(b, pdfMetni(sayfa1)).sinif, "dogrulandi");
  const atif = `Journal of Test Studies 2021\n${BASLIK}\nHans Becker\nAbstract\nFollowing Amani and D aryono (2019) and Amani et al. (2020), we revisit resilience with new evidence from several sectors.${GOVDE}`;
  assert.notEqual(karar(b, pdfMetni(atif)).sinif, "dogrulandi");
});
