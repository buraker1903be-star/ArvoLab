import type { IndirmeSorunu, PdfDurumu } from "../kaynak-pdf";
import type { DogrulamaSonucu } from "./motor";

/*
  MOTOR SONUCU → MEVCUT KAYIT DURUMU (Verified Sources, Faz 1B; Faz 1B.1
  düzeltmesi 15.12.2026). Saf; testi tests/unit/pdf-dogrulama-motor.test.ts
  (B16, B33, B34).

  kaynak_pdfleri.durum'un değerleri migration'la sabit (indirildi,
  yuklendi, bulunamadi, erisilemedi, kayit_yok). Motorun ayrıntılı sınıfı
  bu beşe iner; ayrıntılı ve taklit edilemez hüküm ayrı sütunlardadır
  (migration 20261215091025, lib/pdf-dogrulama/hukum.ts).

    dosya (kimlik + kullanım hakkı TAM) → "indirildi", baslik_eslesti = true
    kullanim_hakki_dogrulanamadi → "bulunamadi" + lisans: DOSYA YOK.
        Faz 1B'de burada `dosya ?? kimlikDogrulanan` vardı ve kimliği doğru
        ama lisansı uygun olmayan PDF "indirildi" olarak öğrencinin
        çalışmasına yazılıyordu. Ürün sahibi kararı D1: böyle bir PDF hiçbir
        depoya yazılmaz, gösterilmez, ZIP'e girmez. Yayının adresi "Kaynağa
        git" için saklanır; geçici hata, kimlik uyuşmazlığı ya da "PDF yok"
        ile karışmasın diye ayrı sorun türü ("lisans") taşır.
    islem_siniri (süre/kullanıcı bütçesi) → SATIR YAZILMAZ ("yaz: false")
    gecici_hata, erisim_engeli → "erisilemedi" (kalıcı yokluk DEĞİL, B16)
    pdf_gecersiz (HTML/giriş sayfası) → "erisilemedi" + pdf_degil
    kimlik_eslesmedi, kimlik_dogrulanamadi, tam_metin_degil, bozuk/şifreli PDF
        → "bulunamadi" + kimlik
    aday_yok → "bulunamadi"

  DURUM MODELİNİN YETERSİZ KALDIĞI YER (raporlandı): "bulunamadi" sütun
  değeri hem "PDF yok", hem "yanlış yayın", hem "lisans uygun değil"
  anlamına iniyor; ayrımı yalnızca çağrının sorun sayacı ve hüküm sütunu
  (dogrulama_sinifi) taşıyor. Durum kısıtına yeni değer eklemek eski
  ekranların hepsini etkileyeceği için en küçük güvenli değişiklik bu.
*/

export type MevcutEsleme =
  | { yaz: false }
  | { yaz: true; durum: PdfDurumu; sorun: IndirmeSorunu | null; kaynakAdres: string | null; baslikEslesti: boolean | null };

export function mevcutDurumaEsle(s: DogrulamaSonucu): MevcutEsleme {
  if (s.dosya) return { yaz: true, durum: "indirildi", sorun: null, kaynakAdres: s.dosya.sonAdres, baslikEslesti: true };
  const sonAdres = s.denemeler.at(-1)?.url ?? null;
  const beklenmeyen: IndirmeSorunu | null = s.beklenmeyen ? "beklenmeyen" : null;
  switch (s.sinif) {
    case "islem_siniri":
      return { yaz: false };
    case "kullanim_hakki_dogrulanamadi":
      return { yaz: true, durum: "bulunamadi", sorun: "lisans", kaynakAdres: s.kimlikOzeti?.sonAdres ?? sonAdres, baslikEslesti: null };
    case "gecici_hata":
    case "erisim_engeli":
      return { yaz: true, durum: "erisilemedi", sorun: beklenmeyen ?? "erisim", kaynakAdres: sonAdres, baslikEslesti: null };
    case "pdf_gecersiz": {
      const sadeceHtml = s.denemeler.every((d) => d.sinif !== "pdf_gecersiz" || d.neden === "html" || d.neden === "pdf_degil" || d.neden === "bos");
      return sadeceHtml
        ? { yaz: true, durum: "erisilemedi", sorun: beklenmeyen ?? "pdf_degil", kaynakAdres: sonAdres, baslikEslesti: null }
        : { yaz: true, durum: "bulunamadi", sorun: beklenmeyen ?? "kimlik", kaynakAdres: sonAdres, baslikEslesti: null };
    }
    case "kimlik_eslesmedi":
    case "kimlik_dogrulanamadi":
    case "tam_metin_degil":
      return { yaz: true, durum: "bulunamadi", sorun: beklenmeyen ?? "kimlik", kaynakAdres: sonAdres, baslikEslesti: false };
    case "dogrulandi":
      // Dosyasız "dogrulandi" olamaz (yukarıda döndü); savunma amaçlı geçici sayılır.
      return { yaz: true, durum: "erisilemedi", sorun: "beklenmeyen", kaynakAdres: sonAdres, baslikEslesti: null };
    case "aday_yok":
    default:
      return { yaz: true, durum: "bulunamadi", sorun: null, kaynakAdres: null, baslikEslesti: null };
  }
}
