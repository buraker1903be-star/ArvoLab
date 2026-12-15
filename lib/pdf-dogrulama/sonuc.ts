/*
  PDF DOĞRULAMA MOTORU: ortak tipler (Verified Sources, Faz 1B, 15.12.2026).

  Bilerek "use server" DEĞİL ve saf: Next, React, Supabase'e dokunmaz
  (AGENTS.md: yardımcılar "use server" dosyasında durmaz; birim testleri
  bu modülleri doğrudan çalıştırır).

  NEDEN AYRI SINIFLAR: Faz 1A denetimi otomatik indirmede bütün başarısızlık
  türlerinin iki duruma (bulunamadi / erisilemedi) sıkıştığını, otomatik
  indirilen PDF'lerin ise hiçbir yayın kimliği denetiminden geçmediğini
  gösterdi. Burada her aday için "neden olmadı" ayrı ayrı tutulur; çağıran
  (app/actions/kaynak-pdf.ts) bunları mevcut kayıt durumlarına KENDİ eşler.
  Geçici bir sunucu hatası kalıcı "PDF yok" diye yazılmamalı (B16).
*/

export type SonucSinifi =
  /** Bütünlük + yayın kimliği + kullanım hakkı denetimlerinin hepsi geçti. */
  | "dogrulandi"
  /** PDF okunabildi ama BAŞKA bir yayına ait olduğu kanıtlandı. */
  | "kimlik_eslesmedi"
  /** PDF okunabildi ama doğru yayın olduğu yeterli kanıtla gösterilemedi. */
  | "kimlik_dogrulanamadi"
  /** PDF değil (HTML, giriş sayfası), bozuk, şifreli, boyut sınırını aşıyor. */
  | "pdf_gecersiz"
  /** Geçerli PDF ama yalnızca özet / kapak / tek sayfa: tam metin değil. */
  | "tam_metin_degil"
  /** 401/403/451 gibi kalıcı ret ya da güvenlik süzgeci (iç ağ, güvensiz yönlendirme). */
  | "erisim_engeli"
  /** 429, 5xx, zaman aşımı, bağlantı kopması: sonra yeniden denenebilir. */
  | "gecici_hata"
  /** Süre bütçesi, kullanıcı bütçesi ya da ayrıştırma kaynak sınırı doldu. */
  | "islem_siniri"
  /** Yayın doğru ama lisansı planlanan kullanımı (depolama, görüntüleme, ZIP) desteklemiyor ya da belirsiz. */
  | "kullanim_hakki_dogrulanamadi"
  /** Hiç PDF adayı yok (açık erişim konumu bildirilmemiş). */
  | "aday_yok";

/** Bir kanıtın durumu: makine okur, rapor ve testler buna bakar. */
export type Kanit = { ad: string; sonuc: "gecti" | "kaldi" | "yok" | "bilgi"; ayrinti?: string };

export type AdayDenemesi = {
  url: string;
  sinif: SonucSinifi;
  /** Kısa makine nedeni: "http_429", "html", "sifreli", "baslik_yok"… */
  neden: string;
  kanitlar: Kanit[];
  httpDurum?: number;
  bayt?: number;
  indirmeMs?: number;
  ayristirmaMs?: number;
  sha256?: string;
};

/*
  Bir yayın için birden çok aday denenebilir; sonucun sınıfı en "bilgi
  verici" olandır. Sıra: doğrulanan varsa o. Yoksa yanlış yayın kanıtı en
  güçlü olumsuz sonuçtur (öğrenciye yanlış PDF gösterilmedi); geçici hata
  ise "kalıcı yokluk"tan ÖNCE gelir, çünkü bir aday geçici düştüyse yayının
  PDF'i başka zaman bulunabilir (B16).
*/
const ONCELIK: SonucSinifi[] = [
  "dogrulandi",
  "kullanim_hakki_dogrulanamadi",
  "kimlik_eslesmedi",
  "kimlik_dogrulanamadi",
  "tam_metin_degil",
  "islem_siniri",
  "gecici_hata",
  "pdf_gecersiz",
  "erisim_engeli",
  "aday_yok",
];

export function baskinSinif(denemeler: { sinif: SonucSinifi }[]): SonucSinifi {
  if (!denemeler.length) return "aday_yok";
  return denemeler.map((d) => d.sinif).sort((a, b) => ONCELIK.indexOf(a) - ONCELIK.indexOf(b))[0];
}

/** Bu sonuç kalıcı mı (bir daha sormaya gerek yok), yoksa sonra yeniden denenmeli mi? */
export function geciciMi(sinif: SonucSinifi): boolean {
  return sinif === "gecici_hata" || sinif === "islem_siniri";
}
