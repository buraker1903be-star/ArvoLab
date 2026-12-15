/*
  AKADEMİK YAYIN KİMLİĞİ DOĞRULAMASI (Verified Sources, Faz 1B, 15.12.2026).
  Saf modül; testi tests/unit/pdf-dogrulama-kimlik.test.ts.

  NEDEN: Faz 1A denetimi otomatik indirilen PDF'lerde hiçbir kimlik
  denetimi olmadığını gösterdi (app/actions/kaynak-pdf.ts eskiden
  `baslik_eslesti: null` yazıyordu). Elle yüklemedeki baslikPdfteGeciyor
  (lib/kaynak-pdf.ts) bilerek gevşek bir UYARI: başlığın anlamlı
  kelimelerinin %60'ı ilk 20.000 karakterde geçerse "eşleşti" der. Bu,
  kaynakçasında aynı kelimeleri taşıyan BAŞKA bir makaleyi de kabul eder.

  İLKE: yanlış yayını kabul etmektense belirsiz olanı reddetmek. Tek bir
  kanıt asla yetmez:
    - DOI'nin PDF'te herhangi bir yerde geçmesi doğrulama DEĞİL: DOI başka
      bir makalenin kaynakçasında olabilir. DOI yalnızca BAŞ BÖLGEDE
      (1. sayfa + 2. sayfanın kaynakça başlığından önceki kısmı) geçerse
      kanıt sayılır; yalnızca kaynakçada geçmesi bilgi notudur.
    - Başlığın ilk 60 karakteri ya da %60 kelime benzerliği yetmez: tam
      başlık (boşluklar ve satır sonu tireleri yok sayılarak) baş bölgede
      ya da PDF meta verisinde geçmeli.
    - Başlık tutsa bile yazar soyadları baş bölgede olmalı: "benzer başlıklı
      başka makale" (B10) yazarlardan ayrılır.
    - Baş bölgede BAŞKA bir DOI varsa ve beklenen DOI yoksa PDF başka bir
      yayındır (dergiler makalenin kendi DOI'sini ilk sayfaya basar).

  KARAR:
    dogrulandi    : tam başlık + yazar (n≥2 ise en az 2, n=1 ise 1) +
                    (baş bölgede DOI | meta veride DOI | yayın yılı).
                    DOI'si olmayan yayında: tam başlık + yazar + yıl, ve aday
                    bu yayının OpenAlex konumlarından gelmiş olmalı.
    kimlik_eslesmedi : çelişen DOI, ya da başlık tutup hiçbir yazar
                    tutmuyor, ya da başlık, yazar ve DOI'nin hiçbiri yok.
    kimlik_dogrulanamadi : geri kalan her şey (kısmi başlık, eksik yazar,
                    okunamayan metin…).
  Yapay zekâ kullanılmaz; her karar aşağıdaki kanıtlardan türetilir ve
  kanıtlar çağırana yapılandırılmış döner.

  FAZ 1B.1 SERTLEŞTİRMESİ (15.12.2026). Eski açıklar ve düzeltmeleri:
    - DOI "includes" ile aranıyordu: beklenen 10.1234/makale.5 iken PDF'te
      10.1234/makale.5.s1 (ek dosya) geçmesi "DOI baş bölgede" sayılıyor,
      çelişki de görülmüyordu. Artık yalnızca BİREBİR DOI eşitliği; satır
      sonunda bölünmüş DOI birleştirilir ama yalnızca olumlu kanıt olarak
      (eşitse). Beklenen DOI'yi önek olarak taşıyan başka DOI ("türev":
      ek, bölüm, düzeltme) baş bölgedeyse karar "doğrulanamadı".
    - 1. sayfa kaynakça başlığında kesilmiyordu: kısa yazılarda (düzeltme
      notu, kısa bildiri) kaynakça 1. sayfada ve oradaki başlık/DOI kimlik
      kanıtı sayılıyordu. Artık 1. sayfa da kesilir.
    - Başlık baş bölgenin HERHANGİ bir yerinde geçebiliyordu (özet ya da
      giriş başka yayından söz ederken). Artık sayfanın ilk ~2500
      karakterinde olmalı (2. sayfa yalnızca 1. sayfa kapak gibi kısaysa).
    - Meta verideki başlık tek başına "tam" sayılıyordu; meta veri
      şablondan kalma ya da yanıltıcı olabilir. Artık yalnızca bilgi.
    - Yazar soyadları baş bölgenin herhangi bir yerinde aranıyordu; atıf
      içindeki ("Smith et al., 2019") soyadı da sayılıyordu. Artık başlığın
      yakınında (önce 600, sonra 1500 karakter) ve atıf kalıbında olmayan
      geçişler sayılır.
    - Belge türü işaretleri (düzeltme, geri çekme, ek dosya, editoryal)
      başlıktan ÖNCE geçiyorsa ve beklenen başlık bu türü taşımıyorsa PDF
      makalenin kendisi değil, ona dair başka bir belgedir: doğrulanamadı.
    - Meta verideki DOI başka bir yayını gösteriyorsa (çelişen kanıt)
      doğrulanamadı.
  Kararsız kalınan her durumda sonuç "doğrulanamadı"dır; kalıcı olumsuz
  hüküm (kimlik_eslesmedi) yalnızca açık karşı kanıtla verilir.
*/

import type { BeklenenYayin } from "./adaylar";
import type { Kanit } from "./sonuc";

export type PdfMetni = {
  /** İlk sayfalar (en az 1. ve 2.), sayfa numarasıyla. */
  ilkSayfalar: { num: number; text: string }[];
  /** Son sayfalar (kaynakça burada): yalnızca "DOI kaynakçada mı" bilgisi için. */
  sonSayfalar: { num: number; text: string }[];
  metaveri: { baslik: string | null; konu: string | null; anahtarKelimeler: string | null; doiler: string[] };
};

export type KimlikSonucu = {
  sinif: "dogrulandi" | "kimlik_eslesmedi" | "kimlik_dogrulanamadi";
  neden: string;
  kanitlar: Kanit[];
};

/* Türkçe ı/İ, aksanlar, bitişik harfler (ﬁ) ve satır sonu tireleri. */
function sadelestir(metin: string): string {
  return metin
    .replace(/İ/g, "i")
    .replace(/I/g, "i")
    .replace(/ı/g, "i")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/(\p{L})[-­‐‑]\s+(\p{L})/gu, "$1$2");
}

export function duzMetin(metin: string): string {
  return sadelestir(metin).replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

/** Atıf kalıbını ve başlık satırının devamını görebilmek için parantez, virgül, &, iki nokta ve satır sonu korunur. */
function noktalamali(metin: string): string {
  return sadelestir(metin).replace(/[^\p{L}\p{N}(),&:\n]+/gu, " ").replace(/[ \t]+/g, " ").replace(/ ?\n ?/g, "\n").trim();
}

const bitisik = (metin: string) => duzMetin(metin).replace(/ /g, "");

const KAYNAKCA_BASLIGI = /\b(references|bibliography|kaynak[cç]a|kaynaklar|works cited|literature cited|referanslar)\b/iu;

/** 1. sayfada başlığın kendisine dokunmamak için kesim en erken bu karakterden sonra aranır. */
const ILK_SAYFA_KESIM_ALT_SINIRI = 300;

function kaynakcadanOnce(ham: string, enErken: number): string {
  const ara = ham.slice(enErken);
  const m = ara.search(KAYNAKCA_BASLIGI);
  return m >= 0 ? ham.slice(0, enErken + m) : ham;
}

type Bolge = { ham: string; sayfalar: { num: number; ham: string }[] };

/** Baş bölge (ham): 1. sayfa ve 2. sayfa, ikisi de kaynakça başlığında kesilmiş. */
function basBolgeHam(ilkSayfalar: { num: number; text: string }[]): Bolge {
  const sirali = [...ilkSayfalar].sort((a, b) => a.num - b.num);
  const birinci = sirali.find((s) => s.num === 1) ?? sirali[0];
  const ikinci = sirali.find((s) => s.num === 2);
  const sayfalar: { num: number; ham: string }[] = [];
  if (birinci) sayfalar.push({ num: birinci.num, ham: kaynakcadanOnce(birinci.text, ILK_SAYFA_KESIM_ALT_SINIRI) });
  if (ikinci && ikinci !== birinci) sayfalar.push({ num: 2, ham: kaynakcadanOnce(ikinci.text, 0) });
  return { ham: sayfalar.map((x) => x.ham).join("\n"), sayfalar };
}

/** Baş bölge (düz): 1. sayfa + 2. sayfa, kaynakça başlığından önceki kısımlar. */
export function basBolge(ilkSayfalar: { num: number; text: string }[]): string {
  return basBolgeHam(ilkSayfalar).sayfalar.map((x) => duzMetin(x.ham)).join(" ").trim();
}

/*
  Ham metindeki DOI'ler, sondaki noktalama kırpılmış ve küçük harfle.
  Boşlukla bölünmüş "10. 1016/…" birleştirilir. Son ek harf ya da rakamla
  başlamalı: 15.12.2026 ölçümünde arXiv şablonundaki "doi: 10.1146/((please
  add article doi))" yer tutucusu "çelişen DOI" sayılıyor ve doğru makale
  "başka yayın" diye reddediliyordu.
*/
export function doileriBul(metin: string): string[] {
  const birlesik = metin.replace(/(10)\.\s+(\d{4,9})\s*\/\s*/g, "$1.$2/");
  const bulunan = birlesik.match(/10\.\d{4,9}\/[a-z0-9][^\s"<>]*/gi) ?? [];
  return [...new Set(bulunan.map((d) => d.replace(/[).,;:\]}>'"]+$/, "").toLowerCase()))];
}

/*
  Satır sonunda bölünmüş DOI adayları: "10.1234/scr.\n2021.5". YALNIZCA
  beklenen DOI'ye birebir eşitse olumlu kanıt olarak kullanılır; çelişki
  aramasında kullanılmaz (iki satırı birleştirmek başka bir DOI uydurabilir).
*/
function bolunmusDoiler(metin: string): string[] {
  const birlesik = metin.replace(/(10)\.\s+(\d{4,9})\s*\/\s*/g, "$1.$2/");
  const bulunan = birlesik.match(/10\.\d{4,9}\/[a-z0-9][^\s"<>]*[ \t]*\r?\n[ \t]*[^\s"<>]+/gi) ?? [];
  return bulunan.map((d) => d.replace(/\s+/g, "").replace(/[).,;:\]}>'"]+$/, "").toLowerCase());
}

export type BaslikDuzeyi = "tam" | "ana" | "kismi" | "yok";

/*
  Başlık eşleşmesi. Boşluksuz karşılaştırma bilerek: PDF metninde satır
  sonları kelimeleri bölebilir ("resil ience"), sütunlar boşluk
  ekleyebilir. Kısa başlıkta (12 karakterden az) "tam" yine de "ana"ya
  indirilir: "Editorial" gibi bir başlık her yerde geçer.
  Faz 1B.1: meta veri başlığı artık "tam" vermez (yanıltıcı olabilir);
  meta başlık kimlikDogrula içinde yalnızca bilgi kanıtı olarak yazılır.
*/
export function baslikDuzeyi(beklenen: string, bas: string): BaslikDuzeyi {
  const T = bitisik(beklenen);
  if (!T) return "yok";
  const basBitisik = bas.replace(/ /g, "");
  if (basBitisik.includes(T)) return T.length >= 12 ? "tam" : "ana";
  const A = anaBaslik(beklenen);
  if (A.length >= 25 && A.length < T.length && basBitisik.includes(A)) return "ana";
  const kelimeler = duzMetin(beklenen).split(" ").filter((k) => k.length >= 4);
  if (kelimeler.length >= 2) {
    const basKelimeleri = new Set(bas.split(" "));
    const oran = kelimeler.filter((k) => basKelimeleri.has(k)).length / kelimeler.length;
    if (oran >= 0.6) return "kismi";
  }
  return "yok";
}

const anaBaslik = (beklenen: string) => bitisik(beklenen.split(/\s*[:?]\s+|\s+[-–—]\s+/)[0]);

/** Soyadı metinde mi? Birleşik soyadları ("van der Berg", "Yılmaz-Kaya") için boşluksuz karşılaştırma da yapılır. */
export function soyadiGeciyor(soyad: string, bas: string): boolean {
  const parcalar = duzMetin(soyad).split(" ").filter((p) => p.length >= 2);
  if (!parcalar.length) return false;
  const kelimeler = new Set(bas.split(" "));
  if (parcalar.every((p) => kelimeler.has(p))) return true;
  const b = parcalar.join("");
  return b.length >= 5 && bas.replace(/ /g, "").includes(b);
}

/* ---------- Konumlu başlık ve yazar penceresi (Faz 1B.1) ---------- */

/** Başlık bu kadar karakter içinde başlamalı (sayfa başından, noktalamalı düz metinde). */
const BASLIK_PENCERESI = 2500;
/** 1. sayfa bundan kısaysa kapak sayfası sayılır ve başlık 2. sayfada da aranır. */
const KAPAK_SAYFASI_UZUNLUGU = 1200;
const YAZAR_ONCE = 600;
const YAZAR_SONRA = 1500;
const ISARET_PENCERESI = 500;

type BaslikKonumu = { sayfa: number; metin: string; bas: number; son: number; duzey: "tam" | "ana" };

/** Noktalamalı metinde harf/rakam dizisini ve her harfin metindeki yerini çıkarır. */
function harfHaritasi(metin: string): { harfler: string; yer: number[] } {
  let harfler = "";
  const yer: number[] = [];
  for (let i = 0; i < metin.length; i++) {
    const c = metin[i];
    if (/[\p{L}\p{N}]/u.test(c)) {
      harfler += c;
      yer.push(i);
    }
  }
  return { harfler, yer };
}

/* Başlığın aynı satırda sürdüğünü gösteren işaret: alt başlık ayracı ya da bağlaç/edat. "a" ve "by" yok:
   küçük harfe inen yazar baş harfi ("A. Yilmaz") ve imza satırı ("by J. Smith") başlığın devamı değildir. */
const BASLIK_DEVAMI = /^[ \t]*(?::|(?:in|of|for|and|the|an|during|among|with|on|at|from|to|under|across|after|before|versus|vs|via|ve|ile|icin|uzerine|uzerinde|acisindan|kapsaminda|orneginde)\b)/;
function uzatilmisBaslik(sonrasi: string): boolean {
  return BASLIK_DEVAMI.test(sonrasi.split("\n")[0]);
}

function baslikKonumu(beklenen: string, bolge: Bolge): BaslikKonumu | null {
  const T = bitisik(beklenen);
  if (!T) return null;
  const A = anaBaslik(beklenen);
  const sayfalar = bolge.sayfalar.map((s) => ({ num: s.num, metin: noktalamali(s.ham) }));
  const aranacak = sayfalar.filter((s, i) => i === 0 || (i === 1 && sayfalar[0].metin.length < KAPAK_SAYFASI_UZUNLUGU));
  for (const s of aranacak) {
    const { harfler, yer } = harfHaritasi(s.metin);
    const dene = (aranan: string, duzey: "tam" | "ana"): BaslikKonumu | null => {
      const i = harfler.indexOf(aranan);
      if (i < 0) return null;
      const bas = yer[i];
      if (bas > BASLIK_PENCERESI) return null;
      const son = yer[i + aranan.length - 1] + 1;
      /* Beklenen başlık daha uzun bir başlığın başıysa ("… firms during the
         pandemic", "… firms: a replication") aynı yazarların BAŞKA yayınıdır:
         konum verilmez (doğrulanamadı). Faz 1B.1, §4. */
      if (duzey === "tam" && uzatilmisBaslik(s.metin.slice(son))) return null;
      return { sayfa: s.num, metin: s.metin, bas, son, duzey };
    };
    const tam = dene(T, T.length >= 12 ? "tam" : "ana");
    if (tam) return tam;
    if (A.length >= 25 && A.length < T.length) {
      const ana = dene(A, "ana");
      if (ana) return ana;
    }
  }
  return null;
}

/*
  Atıf kalıbındaki soyadı yazar kanıtı değildir: "smith et al", "smith,
  2019", "smith (2019)", "smith and jones (2019)", "smith, j (2019)".
  Yazar satırındaki "John Smith 1,2" ya da "Smith 2021" (ayrı satırdaki
  yıl) atıf sayılmaz: yıl parantez ya da virgülle bağlanmalı.
*/
const ATIF_KALIBI = /^\s*(?:et al\b|,\s*\(?\d{4}\b|\(\d{4}\b|,\s*\p{L}{1,2}\s*,?\s*\(\d{4}|(?:and|&|ve)\s+\p{L}+\s*(?:,\s*)?\(?\d{4}\b|(?:and|&|ve)\s+\p{L}+\s+et al\b)/u;

function yazarPenceredeMi(soyad: string, metin: string): boolean {
  const parcalar = duzMetin(soyad).split(" ").filter((p) => p.length >= 2);
  if (!parcalar.length) return false;
  /* PDF metni bazen soyadını harf arasında böler ("D aryono"; 15.12.2026
     ölçümü). 5+ harfli parçada harfler arasında tek boşluğa izin verilir;
     baş bölge denetimi (soyadiGeciyor) bunu zaten bitişik karşılaştırmayla
     tolere ediyordu. Atıf kalıbı denetimi aynen uygulanır. */
  const kacis = (c: string) => c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const parcaKalibi = (p: string) => (p.length >= 5 ? [...p].map(kacis).join(" ?") : kacis(p));
  const kalip = new RegExp(`(?:^|[^\\p{L}\\p{N}])${parcalar.map(parcaKalibi).join("[\\s-]*")}(?=[^\\p{L}\\p{N}]|$)`, "gu");
  for (const m of metin.matchAll(kalip)) {
    const sonra = metin.slice((m.index ?? 0) + m[0].length, (m.index ?? 0) + m[0].length + 40);
    if (!ATIF_KALIBI.test(sonra)) return true;
  }
  return false;
}

/*
  Belge türü işaretleri: başlıktan ÖNCE (ISARET_PENCERESI içinde) geçerse
  PDF makalenin kendisi değil ona dair başka bir belgedir. "Editorial
  board/office" gibi dergi künyesi ifadeleri sayılmaz.
*/
const BELGE_TURU = /\b(supplementary (?:material|information|data|file)s?|supporting information|supplemental (?:material|data)|erratum|corrigendum|correction to|author correction|publisher correction|correction notice|retraction(?: note| notice)?|retracted article|notice of retraction|expression of concern|editorial(?! (?:board|office|team|policy|process|manager|assistant|staff|correspondence|advisory|committee))|editor s note|duzeltme|geri cekme|geri cekilmis|ek materyal|editorden|editoryal)\b/;

export function kimlikDogrula(beklenen: BeklenenYayin, pdf: PdfMetni, secenek: { adayBuYayinin: boolean }): KimlikSonucu {
  const kanitlar: Kanit[] = [];
  const bolge = basBolgeHam(pdf.ilkSayfalar);
  const bas = bolge.sayfalar.map((x) => duzMetin(x.ham)).join(" ").trim();
  if (bas.replace(/ /g, "").length < 200) {
    kanitlar.push({ ad: "okunabilir_metin", sonuc: "kaldi", ayrinti: "İlk sayfalarda okunabilir metin yok (taranmış PDF olabilir)." });
    return { sinif: "kimlik_dogrulanamadi", neden: "okunabilir_metin_yok", kanitlar };
  }

  // DOI — yalnızca birebir eşitlik (Faz 1B.1: "includes" kaldırıldı).
  const beklenenDoi = beklenen.doi?.toLowerCase() ?? null;
  const basDoileri = doileriBul(bolge.ham);
  const metaDoileri = [...new Set([...pdf.metaveri.doiler, ...doileriBul(`${pdf.metaveri.konu ?? ""} ${pdf.metaveri.anahtarKelimeler ?? ""}`)].map((d) => d.toLowerCase()))];
  const doiEsit = (d: string) => Boolean(beklenenDoi) && d === beklenenDoi;
  const doiBasta = Boolean(beklenenDoi) && (basDoileri.some(doiEsit) || bolunmusDoiler(bolge.ham).some(doiEsit));
  const doiMetada = Boolean(beklenenDoi) && metaDoileri.some(doiEsit);
  const sonMetin = pdf.sonSayfalar.map((s) => s.text).join("\n");
  const doiKaynakcada = Boolean(beklenenDoi) && !doiBasta && [...doileriBul(sonMetin), ...bolunmusDoiler(sonMetin)].some(doiEsit);
  /*
    Beklenen DOI'nin baş kısmı olan bir DOI çelişki DEĞİL, satır sonunda
    kesilmiş yazımdır: DergiPark sayfa başlığında "DOI: 10.17494/ogusbd." ve
    son ek alt satırda (15.12.2026 ölçümü; doğru makale reddediliyordu).
    Kesik DOI kanıt da sayılmaz; karar başlık + yazar + yıla kalır.
  */
  const kesikDoi = (d: string) => Boolean(beklenenDoi) && d.length >= 12 && beklenenDoi!.startsWith(d) && d !== beklenenDoi;
  /* Beklenen DOI'yi önek olarak taşıyan başka DOI: ek dosya, bölüm, düzeltme (10.1234/makale.5.s1). */
  const turevDoi = (d: string) => Boolean(beklenenDoi) && d !== beklenenDoi && d.startsWith(beklenenDoi!) && /^[./_-]/.test(d.slice(beklenenDoi!.length));
  const yabanciBas = beklenenDoi ? basDoileri.filter((d) => !doiEsit(d) && !kesikDoi(d)) : [];
  const turevBasta = yabanciBas.find(turevDoi) ?? null;
  const yabanciMeta = beklenenDoi ? metaDoileri.filter((d) => !doiEsit(d) && !kesikDoi(d)) : [];
  /* Kalıcı olumsuz hüküm: beklenen DOI hiçbir yerde yok, baş bölgede başka TAM DOI var. */
  const celisenDoi = beklenenDoi && !doiBasta && !doiMetada ? (yabanciBas[0] ?? null) : null;
  /* Çelişen kanıt (doğrulanamadı): beklenen bir yerde var ama başka bir kaynak başka yayını gösteriyor. */
  const celiskiliKanit =
    !celisenDoi && beklenenDoi
      ? turevBasta
        ? `turev_doi:${turevBasta}`
        : !doiBasta && doiMetada && yabanciBas.length
          ? `bas_bolge_baska_doi:${yabanciBas[0]}`
          : !doiMetada && yabanciMeta.length && !metaDoileri.some(doiEsit)
            ? `meta_veri_baska_doi:${yabanciMeta[0]}`
            : null
      : null;
  if (beklenenDoi) {
    kanitlar.push({ ad: "doi_bas_bolge", sonuc: doiBasta ? "gecti" : "yok", ayrinti: beklenenDoi });
    kanitlar.push({ ad: "doi_meta_veri", sonuc: doiMetada ? "gecti" : "yok" });
    if (doiKaynakcada) kanitlar.push({ ad: "doi_yalnizca_kaynakcada", sonuc: "bilgi", ayrinti: "DOI yalnızca son sayfalarda (kaynakça) geçiyor; kanıt sayılmadı." });
    if (celisenDoi) kanitlar.push({ ad: "celisen_doi", sonuc: "kaldi", ayrinti: celisenDoi });
    if (celiskiliKanit) kanitlar.push({ ad: "celiskili_doi_kaniti", sonuc: "kaldi", ayrinti: celiskiliKanit });
    const kesik = basDoileri.find(kesikDoi);
    if (kesik && !doiBasta) kanitlar.push({ ad: "doi_kesik", sonuc: "bilgi", ayrinti: `${kesik} (satır sonunda kesilmiş; kanıt sayılmadı)` });
  } else {
    kanitlar.push({ ad: "doi_bas_bolge", sonuc: "yok", ayrinti: "Yayının DOI'si yok." });
  }

  // Başlık: konumlu (sayfa başına yakın). Baş bölgenin herhangi bir yerinde geçmesi yalnızca bilgi.
  const konum = baslikKonumu(beklenen.baslik, bolge);
  const genelDuzey = baslikDuzeyi(beklenen.baslik, bas);
  const baslik: BaslikDuzeyi = konum ? konum.duzey : genelDuzey === "tam" || genelDuzey === "ana" ? "kismi" : genelDuzey;
  kanitlar.push({ ad: "baslik", sonuc: baslik === "tam" ? "gecti" : baslik === "yok" ? "kaldi" : "bilgi", ayrinti: konum ? `${baslik} (sayfa ${konum.sayfa}, ${konum.bas}. karakter)` : genelDuzey === baslik ? baslik : `${baslik} (başlık sayfa başında değil: ${genelDuzey})` });
  const metaBaslik = pdf.metaveri.baslik ? bitisik(pdf.metaveri.baslik) : "";
  if (metaBaslik) kanitlar.push({ ad: "baslik_meta_veri", sonuc: "bilgi", ayrinti: metaBaslik === bitisik(beklenen.baslik) ? "eşit (tek başına kanıt sayılmaz)" : "farklı" });

  // Belge türü: başlıktan önce düzeltme/ek/editoryal işareti.
  const beklenenTuru = BELGE_TURU.exec(duzMetin(beklenen.baslik));
  const onBolge = konum ? konum.metin.slice(Math.max(0, konum.bas - ISARET_PENCERESI), konum.bas) : "";
  const isaret = konum && !beklenenTuru ? BELGE_TURU.exec(duzMetin(onBolge)) : null;
  if (isaret) kanitlar.push({ ad: "belge_turu", sonuc: "kaldi", ayrinti: `Başlıktan önce "${isaret[1]}": PDF makalenin kendisi olmayabilir.` });

  // Yazarlar (ilk 6): başlığın yakınında ve atıf kalıbında olmayan geçiş.
  const soyadlar = beklenen.yazarSoyadlari.slice(0, 6).filter((s) => duzMetin(s).length >= 2);
  const pencere = konum ? konum.metin.slice(Math.max(0, konum.bas - YAZAR_ONCE), konum.son + YAZAR_SONRA) : "";
  const tutan = konum ? soyadlar.filter((s) => yazarPenceredeMi(s, pencere)) : [];
  const herhangiTutan = soyadlar.filter((s) => soyadiGeciyor(s, bas));
  const gereken = soyadlar.length >= 2 ? 2 : soyadlar.length;
  const yazarGecti = soyadlar.length > 0 && tutan.length >= gereken;
  kanitlar.push({ ad: "yazarlar", sonuc: soyadlar.length === 0 ? "yok" : yazarGecti ? "gecti" : "kaldi", ayrinti: `${tutan.length}/${soyadlar.length} başlığın yakınında; ${herhangiTutan.length}/${soyadlar.length} baş bölgede` });

  // Yıl (çevrim içi önce yayın / basılı sayı farkı için ±1)
  const kelimeler = new Set(bas.split(" "));
  const yil = beklenen.yil;
  const yilGecti = yil !== null && [yil, yil - 1, yil + 1].some((y) => kelimeler.has(String(y)));
  kanitlar.push({ ad: "yil", sonuc: yil === null ? "yok" : yilGecti ? "gecti" : "kaldi", ayrinti: yil === null ? undefined : String(yil) });

  kanitlar.push({ ad: "aday_kaynagi", sonuc: secenek.adayBuYayinin ? "bilgi" : "yok", ayrinti: secenek.adayBuYayinin ? "Aday bu yayının dizin konumlarından." : undefined });

  // Karar — önce açık karşı kanıt, sonra şüphe, en son kabul.
  if (celisenDoi) return { sinif: "kimlik_eslesmedi", neden: "celisen_doi", kanitlar };
  if (baslik === "tam" && soyadlar.length > 0 && herhangiTutan.length === 0) return { sinif: "kimlik_eslesmedi", neden: "baslik_var_yazar_yok", kanitlar };
  if (genelDuzey === "yok" && herhangiTutan.length === 0 && !doiBasta && !doiMetada) return { sinif: "kimlik_eslesmedi", neden: "kanit_yok", kanitlar };
  if (isaret) return { sinif: "kimlik_dogrulanamadi", neden: "belge_turu", kanitlar };
  if (celiskiliKanit) return { sinif: "kimlik_dogrulanamadi", neden: "celiskili_doi_kaniti", kanitlar };

  if (baslik === "tam" && yazarGecti) {
    if (beklenenDoi && (doiBasta || doiMetada || yilGecti)) return { sinif: "dogrulandi", neden: "baslik_yazar_doi_yil", kanitlar };
    if (!beklenenDoi && yilGecti && secenek.adayBuYayinin) return { sinif: "dogrulandi", neden: "doisiz_baslik_yazar_yil", kanitlar };
  }
  if (baslik === "ana" && yazarGecti && (doiBasta || doiMetada) && yilGecti) return { sinif: "dogrulandi", neden: "ana_baslik_yazar_doi_yil", kanitlar };
  return { sinif: "kimlik_dogrulanamadi", neden: baslik === "tam" ? "yazar_ya_da_yil_eksik" : `baslik_${baslik}`, kanitlar };
}
