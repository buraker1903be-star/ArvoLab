/*
  AKADEMİK KONU UYUMU (Verified Sources, Faz 1D, 15.12.2026). Saf modül;
  testi tests/unit/konu-uyumu.test.ts.

  NEDEN: Faz 1C ölçümünde PDF'i ve lisansı doğrulanmış bir e-Devlet tezi
  "hemşirelik öğrencilerinde kaygı" aramasında gösterildi; dizinin
  ilgililik sırası tam metin eşleşmesini de sayıyor. PDF kimlik
  doğrulaması "bu PDF bu künyenin" der, "bu yayın bu konuyla ilgili"
  demez. İkisi AYRI kalır: konu uyumu hiçbir doğrulama hükmüne yazılmaz,
  yalnızca indirme ÖNCESİ sıralamayı ve elemeyi belirler. Kullanıcının
  bilimsel iddiasını desteklediği anlamına da gelmez.

  YÖNTEM (AI yok, kredi yok — Faz 1D §7):
    - Türkçe karakterler katlanır (ı→i, ş→s…); büyük/küçük harf Türkçe
      kurallarıyla (İ→i, I→ı→i).
    - Türkçe sondan eklemeli: "öğrencilerinde" ↔ "öğrenci". Kavramın kökü
      (uzunluğunun ~%70'i, en az 4 harf) başlık/özet sözcüğünün öneki
      olmalı. Üç harf ve altı tam eşleşme ister ("fen" ≠ "fenomen").
    - Çok sözcüklü kavramlar ("ruh sağlığı", "mental health") tek
      kavramdır; sözcükleri art arda geçmeli.
    - Sözlükteki eş anlamlılar ve İngilizce karşılıklar aynı kavramdır
      (akademik-sozluk.ts).
    - Başlıkta geçen kavram 1, yalnızca özette geçen 0,6 puan; skor
      kavram sayısına bölünür. Kitap/makale/tez dışı türler 0,85 ile
      çarpılır (rapor, veri seti, "other").

  KARAR:
    ilgisiz  — hiçbir kavram başlıkta ya da özette yok → İNDİRİLMEZ
    belirsiz — eşleşme yok ama yayın başka dilde ve sorgunun bir kavramı
               sözlükte yok (çeviriyle eşleşebilirdi) → en sona
    zayif    — 3+ kavramdan yalnızca biri, yalnızca özette → sona yakın
    ilgili   — diğerleri, skora göre
*/

import { AKADEMIK_SOZLUK } from "./akademik-sozluk";

export type KonuKarari = "ilgili" | "zayif" | "belirsiz" | "ilgisiz";
export type KonuUyumu = { karar: KonuKarari; skor: number; eslesen: number; kavram: number };

const KATLAMA: Record<string, string> = { ı: "i", ğ: "g", ü: "u", ş: "s", ö: "o", ç: "c", â: "a", î: "i", û: "u" };

/** Türkçe küçük harf + katlama + aksan temizliği. */
export function katla(metin: string): string {
  return metin
    .toLocaleLowerCase("tr")
    .replace(/[ığüşöçâîû]/g, (h) => KATLAMA[h] ?? h)
    .normalize("NFD")
    .replace(/\p{M}/gu, "");
}

export function sozcukler(metin: string): string[] {
  return katla(metin).split(/[^a-z0-9]+/).filter(Boolean);
}

/* Konu taşımayan sözcükler (katlanmış). Araştırma türü sözcükleri de
   ("çalışma", "study") burada: her başlıkta geçer, ayırt etmez. */
const DURAK = new Set(
  [
    "ve", "ile", "veya", "ya", "bir", "bu", "su", "o", "da", "de", "ki", "mi", "icin", "olarak", "uzerine", "uzerinde",
    "iliskin", "yonelik", "gore", "arasinda", "arasindaki", "etkisi", "etkileri", "rolu", "durumu", "duzeyi", "duzeyleri",
    "arastirma", "arastirmasi", "calisma", "calismasi", "inceleme", "incelenmesi", "degerlendirme", "degerlendirilmesi",
    "analiz", "analizi", "ornegi", "ornek",
    "the", "of", "and", "or", "in", "on", "for", "a", "an", "to", "with", "among", "by", "from", "at", "as", "its", "their",
    "study", "studies", "research", "analysis", "investigation", "evaluation", "effect", "effects", "role", "case", "between",
    "level", "levels", "using", "based",
  ].map((s) => katla(s)),
);

const kok = (s: string): string => (s.length <= 4 ? s : s.slice(0, Math.max(4, Math.ceil(s.length * 0.7))));

/** Kavram sözcüğü `aday` metin sözcüğüyle eşleşir mi (ek toleranslı)? */
function sozcukEslesir(kavramSozcugu: string, aday: string): boolean {
  if (kavramSozcugu.length <= 3) return aday === kavramSozcugu;
  return aday.startsWith(kok(kavramSozcugu));
}

type SozlukKavrami = { tr: string[][]; en: string[][] };
const SOZLUK: SozlukKavrami[] = AKADEMIK_SOZLUK.map((k) => ({ tr: k.tr.map(sozcukler), en: k.en.map(sozcukler) }));

export type SorguKavrami = {
  /** Kavramın bütün biçimleri; her biri art arda geçmesi gereken sözcükler. */
  bicimler: string[][];
  /** Sözlükte karşılığı var mı (yoksa yalnızca sorgudaki sözcük). */
  sozlukte: boolean;
  /** Sözlükten gelen İngilizce biçimler (OpenAlex sorgu genişletmesi için). */
  ingilizce: string[];
};

/** Sorgu sözcükleri `i`den başlayarak bu biçimle eşleşiyor mu (sorgudaki çekimli biçim de kabul)? */
function sorgudaEslesir(sorgu: string[], i: number, bicim: string[]): boolean {
  if (i + bicim.length > sorgu.length) return false;
  return bicim.every((b, k) => sozcukEslesir(b, sorgu[i + k]) || sozcukEslesir(sorgu[i + k], b));
}

export function sorguKavramlari(sorgu: string): SorguKavrami[] {
  const s = sozcukler(sorgu).filter((w) => !DURAK.has(w));
  const kavramlar: SorguKavrami[] = [];
  for (let i = 0; i < s.length; ) {
    // En uzun eşleşen sözlük biçimi ("ruh sağlığı" tek kavram).
    let enIyi: { kavram: SozlukKavrami; uzunluk: number } | null = null;
    for (const k of SOZLUK) {
      for (const b of [...k.tr, ...k.en]) {
        if (b.length && sorgudaEslesir(s, i, b) && (!enIyi || b.length > enIyi.uzunluk)) enIyi = { kavram: k, uzunluk: b.length };
      }
    }
    if (enIyi) {
      const sorgudaki = s.slice(i, i + enIyi.uzunluk);
      kavramlar.push({
        bicimler: [sorgudaki, ...enIyi.kavram.tr, ...enIyi.kavram.en],
        sozlukte: true,
        ingilizce: AKADEMIK_SOZLUK[SOZLUK.indexOf(enIyi.kavram)].en.slice(0, 1).map((e) => e),
      });
      i += enIyi.uzunluk;
    } else {
      kavramlar.push({ bicimler: [[s[i]]], sozlukte: false, ingilizce: [] });
      i++;
    }
  }
  return kavramlar;
}

function metindeVar(metin: string[], bicim: string[]): boolean {
  if (!bicim.length) return false;
  for (let j = 0; j + bicim.length <= metin.length; j++) {
    if (bicim.every((b, k) => sozcukEslesir(b, metin[j + k]))) return true;
  }
  return false;
}

const TURKCE_HARF = /[çğıöşüÇĞİÖŞÜ]/;
const TURKCE_SOZCUK = new Set(["ve", "ile", "bir", "icin", "uzerine", "iliskin", "yonelik", "arasindaki"]);
const turkceMi = (metin: string): boolean => TURKCE_HARF.test(metin) || sozcukler(metin).some((w) => TURKCE_SOZCUK.has(w));

const ANA_TURLER = new Set(["article", "thesis", "book", "chapter"]);

export function konuUyumu(sorgu: string, yayin: { baslik: string; ozet?: string | null; tur?: string | null }, kavramlar: SorguKavrami[] = sorguKavramlari(sorgu)): KonuUyumu {
  const n = kavramlar.length;
  if (!n) return { karar: "ilgili", skor: 1, eslesen: 0, kavram: 0 };
  const baslik = sozcukler(yayin.baslik);
  const ozet = yayin.ozet ? sozcukler(yayin.ozet) : [];
  let puan = 0;
  let eslesen = 0;
  let yalnizOzette = 0;
  for (const k of kavramlar) {
    if (k.bicimler.some((b) => metindeVar(baslik, b))) {
      puan += 1;
      eslesen++;
    } else if (ozet.length && k.bicimler.some((b) => metindeVar(ozet, b))) {
      puan += 0.6;
      eslesen++;
      yalnizOzette++;
    }
  }
  const turKatsayisi = yayin.tur && !ANA_TURLER.has(yayin.tur) ? 0.85 : 1;
  const skor = Math.round((puan / n) * turKatsayisi * 1000) / 1000;
  if (!eslesen) {
    // Başka dilde yayın + sözlükte karşılığı olmayan kavram: çeviriyle eşleşebilirdi, "ilgisiz" denemez.
    const dilFarkli = turkceMi(sorgu) !== turkceMi(`${yayin.baslik} ${yayin.ozet ?? ""}`);
    const karsiliksiz = kavramlar.some((k) => !k.sozlukte);
    return { karar: dilFarkli && karsiliksiz ? "belirsiz" : "ilgisiz", skor: 0, eslesen: 0, kavram: n };
  }
  const karar: KonuKarari = n >= 3 && eslesen === 1 && yalnizOzette === 1 ? "zayif" : "ilgili";
  return { karar, skor, eslesen, kavram: n };
}

/** Sıralama değeri: ilgili > zayıf > belirsiz; aynı karar içinde skor. */
export function konuSirasi(u: KonuUyumu): number {
  const taban = u.karar === "ilgili" ? 2 : u.karar === "zayif" ? 1 : u.karar === "belirsiz" ? 0.5 : 0;
  return taban + u.skor;
}

/*
  OPENALEX SORGU GENİŞLETMESİ: Türkçe sorgunun bütün kavramlarının
  sözlükte İngilizce karşılığı varsa `(<sorgu>) OR (<İngilizce>)`. OpenAlex
  `search` parametresi büyük harfli AND/OR/NOT'u mantıksal işleç sayar
  (docs.openalex.org, "Boolean searches"). Ek istek yok, ek maliyet yok;
  yalnızca İngilizce yayınlar da havuza girebilir. Kullanıcı sorgusu
  kendisi işleç/parantez/tırnak içeriyorsa dokunulmaz.
*/
export function genisletilmisSorgu(sorgu: string): string {
  const temiz = sorgu.trim();
  if (!temiz || /["()]/.test(temiz) || /\b(AND|OR|NOT)\b/.test(temiz) || !turkceMi(temiz)) return temiz;
  const kavramlar = sorguKavramlari(temiz);
  if (!kavramlar.length || kavramlar.some((k) => !k.sozlukte || !k.ingilizce.length)) return temiz;
  return `(${temiz}) OR (${kavramlar.map((k) => k.ingilizce[0]).join(" ")})`;
}
