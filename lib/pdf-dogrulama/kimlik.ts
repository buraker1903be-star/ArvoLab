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
export function duzMetin(metin: string): string {
  return metin
    .replace(/İ/g, "i")
    .replace(/I/g, "i")
    .replace(/ı/g, "i")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/(\p{L})[-­‐‑]\s+(\p{L})/gu, "$1$2")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

const bitisik = (metin: string) => duzMetin(metin).replace(/ /g, "");

const KAYNAKCA_BASLIGI = /\b(references|bibliography|kaynakca|kaynaklar|works cited|literature cited|referanslar)\b/;

/** Baş bölge: 1. sayfanın tamamı + 2. sayfanın kaynakça başlığına kadarki kısmı. */
export function basBolge(ilkSayfalar: { num: number; text: string }[]): string {
  const sirali = [...ilkSayfalar].sort((a, b) => a.num - b.num);
  const birinci = sirali.find((s) => s.num === 1)?.text ?? sirali[0]?.text ?? "";
  const ikinci = sirali.find((s) => s.num === 2)?.text ?? "";
  const ikinciDuz = duzMetin(ikinci);
  const kesim = ikinciDuz.search(KAYNAKCA_BASLIGI);
  return `${duzMetin(birinci)} ${kesim >= 0 ? ikinciDuz.slice(0, kesim) : ikinciDuz}`.trim();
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

/** Ham baş bölge metni (DOI aramak için noktalama korunmalı). */
function hamBasBolge(ilkSayfalar: { num: number; text: string }[]): string {
  const sirali = [...ilkSayfalar].sort((a, b) => a.num - b.num);
  const birinci = sirali.find((s) => s.num === 1)?.text ?? sirali[0]?.text ?? "";
  const ikinci = sirali.find((s) => s.num === 2)?.text ?? "";
  const kesim = duzMetin(ikinci).search(KAYNAKCA_BASLIGI);
  // Düz metindeki konum ham metne birebir denk düşmez; kaba oranla kesilir (yalnızca DOI arama penceresi).
  const hamKesim = kesim >= 0 ? Math.round((kesim / Math.max(1, duzMetin(ikinci).length)) * ikinci.length) : ikinci.length;
  return `${birinci}\n${ikinci.slice(0, hamKesim)}`;
}

export type BaslikDuzeyi = "tam" | "ana" | "kismi" | "yok";

/*
  Başlık eşleşmesi. Boşluksuz karşılaştırma bilerek: PDF metninde satır
  sonları kelimeleri bölebilir ("resil ience"), sütunlar boşluk
  ekleyebilir. Kısa başlıkta (12 karakterden az) "tam" yine de "ana"ya
  indirilir: "Editorial" gibi bir başlık her yerde geçer.
*/
export function baslikDuzeyi(beklenen: string, bas: string, metaBaslik: string | null): BaslikDuzeyi {
  const T = bitisik(beklenen);
  if (!T) return "yok";
  const basBitisik = bas.replace(/ /g, "");
  const meta = metaBaslik ? bitisik(metaBaslik) : "";
  const tamGecti = basBitisik.includes(T) || (meta.length >= 12 && (meta === T || (meta.includes(T) && T.length / meta.length >= 0.9)));
  if (tamGecti) return T.length >= 12 ? "tam" : "ana";
  const ana = beklenen.split(/\s*[:?]\s+|\s+[-–—]\s+/)[0];
  const A = bitisik(ana);
  if (A.length >= 25 && A.length < T.length && basBitisik.includes(A)) return "ana";
  const kelimeler = duzMetin(beklenen).split(" ").filter((k) => k.length >= 4);
  if (kelimeler.length >= 2) {
    const basKelimeleri = new Set(bas.split(" "));
    const oran = kelimeler.filter((k) => basKelimeleri.has(k)).length / kelimeler.length;
    if (oran >= 0.6) return "kismi";
  }
  return "yok";
}

/** Soyadı baş bölgede mi? Birleşik soyadları ("van der Berg", "Yılmaz-Kaya") için boşluksuz karşılaştırma da yapılır. */
export function soyadiGeciyor(soyad: string, bas: string): boolean {
  const parcalar = duzMetin(soyad).split(" ").filter((p) => p.length >= 2);
  if (!parcalar.length) return false;
  const kelimeler = new Set(bas.split(" "));
  if (parcalar.every((p) => kelimeler.has(p))) return true;
  const b = parcalar.join("");
  return b.length >= 5 && bas.replace(/ /g, "").includes(b);
}

export function kimlikDogrula(beklenen: BeklenenYayin, pdf: PdfMetni, secenek: { adayBuYayinin: boolean }): KimlikSonucu {
  const kanitlar: Kanit[] = [];
  const bas = basBolge(pdf.ilkSayfalar);
  if (bas.replace(/ /g, "").length < 200) {
    kanitlar.push({ ad: "okunabilir_metin", sonuc: "kaldi", ayrinti: "İlk sayfalarda okunabilir metin yok (taranmış PDF olabilir)." });
    return { sinif: "kimlik_dogrulanamadi", neden: "okunabilir_metin_yok", kanitlar };
  }

  // DOI
  const beklenenDoi = beklenen.doi?.toLowerCase() ?? null;
  const hamBas = hamBasBolge(pdf.ilkSayfalar);
  const basDoileri = doileriBul(hamBas);
  const metaDoileri = [...pdf.metaveri.doiler, ...doileriBul(`${pdf.metaveri.konu ?? ""} ${pdf.metaveri.anahtarKelimeler ?? ""}`)].map((d) => d.toLowerCase());
  /* Birebir eşitlik: "10.1/abc" ile "10.1/abc.2" (başka bir bölüm/ek) farklı yayınlardır. */
  const doiEsit = (d: string) => Boolean(beklenenDoi) && d === beklenenDoi;
  const doiBasta = Boolean(beklenenDoi) && (basDoileri.some(doiEsit) || hamBas.replace(/\s+/g, "").toLowerCase().includes(beklenenDoi!));
  const doiMetada = Boolean(beklenenDoi) && metaDoileri.some(doiEsit);
  const sonMetin = pdf.sonSayfalar.map((s) => s.text).join("\n").replace(/\s+/g, "").toLowerCase();
  const doiKaynakcada = Boolean(beklenenDoi) && !doiBasta && sonMetin.includes(beklenenDoi!);
  /*
    Beklenen DOI'nin baş kısmı olan bir DOI çelişki DEĞİL, satır sonunda
    kesilmiş yazımdır: DergiPark sayfa başlığında "DOI: 10.17494/ogusbd." ve
    son ek alt satırda (15.12.2026 ölçümü; doğru makale reddediliyordu).
    Kesik DOI kanıt da sayılmaz; karar başlık + yazar + yıla kalır.
  */
  const kesikDoi = (d: string) => Boolean(beklenenDoi) && d.length >= 12 && beklenenDoi!.startsWith(d) && d !== beklenenDoi;
  const celisenDoi = Boolean(beklenenDoi) && !doiBasta && !doiMetada ? basDoileri.find((d) => !doiEsit(d) && !kesikDoi(d)) ?? null : null;
  if (beklenenDoi) {
    kanitlar.push({ ad: "doi_bas_bolge", sonuc: doiBasta ? "gecti" : "yok", ayrinti: beklenenDoi });
    kanitlar.push({ ad: "doi_meta_veri", sonuc: doiMetada ? "gecti" : "yok" });
    if (doiKaynakcada) kanitlar.push({ ad: "doi_yalnizca_kaynakcada", sonuc: "bilgi", ayrinti: "DOI yalnızca son sayfalarda (kaynakça) geçiyor; kanıt sayılmadı." });
    if (celisenDoi) kanitlar.push({ ad: "celisen_doi", sonuc: "kaldi", ayrinti: celisenDoi });
    const kesik = basDoileri.find(kesikDoi);
    if (kesik && !doiBasta) kanitlar.push({ ad: "doi_kesik", sonuc: "bilgi", ayrinti: `${kesik} (satır sonunda kesilmiş; kanıt sayılmadı)` });
  } else {
    kanitlar.push({ ad: "doi_bas_bolge", sonuc: "yok", ayrinti: "Yayının DOI'si yok." });
  }

  // Başlık
  const baslik = baslikDuzeyi(beklenen.baslik, bas, pdf.metaveri.baslik);
  kanitlar.push({ ad: "baslik", sonuc: baslik === "tam" ? "gecti" : baslik === "yok" ? "kaldi" : "bilgi", ayrinti: baslik });

  // Yazarlar (ilk 6)
  const soyadlar = beklenen.yazarSoyadlari.slice(0, 6).filter((s) => duzMetin(s).length >= 2);
  const tutan = soyadlar.filter((s) => soyadiGeciyor(s, bas));
  const gereken = soyadlar.length >= 2 ? 2 : soyadlar.length;
  const yazarGecti = soyadlar.length > 0 && tutan.length >= gereken;
  kanitlar.push({ ad: "yazarlar", sonuc: soyadlar.length === 0 ? "yok" : yazarGecti ? "gecti" : "kaldi", ayrinti: `${tutan.length}/${soyadlar.length}` });

  // Yıl (çevrim içi önce yayın / basılı sayı farkı için ±1)
  const kelimeler = new Set(bas.split(" "));
  const yil = beklenen.yil;
  const yilGecti = yil !== null && [yil, yil - 1, yil + 1].some((y) => kelimeler.has(String(y)));
  kanitlar.push({ ad: "yil", sonuc: yil === null ? "yok" : yilGecti ? "gecti" : "kaldi", ayrinti: yil === null ? undefined : String(yil) });

  kanitlar.push({ ad: "aday_kaynagi", sonuc: secenek.adayBuYayinin ? "bilgi" : "yok", ayrinti: secenek.adayBuYayinin ? "Aday bu yayının dizin konumlarından." : undefined });

  // Karar
  if (celisenDoi) return { sinif: "kimlik_eslesmedi", neden: "celisen_doi", kanitlar };
  if (baslik === "tam" && soyadlar.length > 0 && tutan.length === 0) return { sinif: "kimlik_eslesmedi", neden: "baslik_var_yazar_yok", kanitlar };
  if (baslik === "yok" && tutan.length === 0 && !doiBasta && !doiMetada) return { sinif: "kimlik_eslesmedi", neden: "kanit_yok", kanitlar };

  if (baslik === "tam" && yazarGecti) {
    if (beklenenDoi && (doiBasta || doiMetada || yilGecti)) return { sinif: "dogrulandi", neden: "baslik_yazar_doi_yil", kanitlar };
    if (!beklenenDoi && yilGecti && secenek.adayBuYayinin) return { sinif: "dogrulandi", neden: "doisiz_baslik_yazar_yil", kanitlar };
  }
  if (baslik === "ana" && yazarGecti && (doiBasta || doiMetada) && yilGecti) return { sinif: "dogrulandi", neden: "ana_baslik_yazar_doi_yil", kanitlar };
  return { sinif: "kimlik_dogrulanamadi", neden: baslik === "tam" ? "yazar_ya_da_yil_eksik" : `baslik_${baslik}`, kanitlar };
}
