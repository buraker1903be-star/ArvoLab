import assert from "node:assert/strict";
import test from "node:test";
import type { BeklenenYayin } from "@/lib/pdf-dogrulama/adaylar";
import { kunyeEserUyumu, openAlexKimligi } from "@/lib/pdf-dogrulama/doisiz";
import { pdfBaslangicKarari } from "@/lib/kaynak-pdf";
import { aramaKunyesi } from "@/lib/makale-pdf-durumu";

/*
  DOI'SİZ YAYIN ENTEGRASYONU — Faz 1B.1 §8 (B11'in eylem tarafı).
  Motor testi (B11, pdf-dogrulama-kimlik) motorun DOI'siz yayını
  doğrulayabildiğini gösterir; bu dosya EYLEMİN girişini sınar: kimlik
  biçimi, başlangıç kararı ve istemciden gelen kimliğin künyeye ait olması.
  Uygulama tümleşik testi (gerçek eylem + OpenAlex) burada değil; rapor
  ayrı tutar.
*/

const ESER: BeklenenYayin = { baslik: "Kırsal bölgelerde öğretmen yetiştirme politikaları", yazarSoyadlari: ["Ayşe Yılmaz", "Mehmet Kaya"], yil: 2019, doi: null, openAlexId: "https://openalex.org/W2741809807" };

test("§8 — OpenAlex kimliği biçimi sıkı: yalnızca W + rakam; adres enjeksiyonu yok", () => {
  assert.equal(openAlexKimligi("W2741809807"), "W2741809807");
  assert.equal(openAlexKimligi("https://openalex.org/W2741809807"), "W2741809807");
  assert.equal(openAlexKimligi(" https://api.openalex.org/works/W1 "), "W1");
  for (const kotu of [null, undefined, 42, "", "w123", "A123", "W12a", "W1/../../authors", "W1?api_key=x", "https://evil.example/W1", "W1234567890123", "doi:10.1/x"]) {
    assert.equal(openAlexKimligi(kotu), null, String(kotu));
  }
});

test("§8 — başlangıç kararı: DOI'siz künye OpenAlex kimliğiyle aranır; eski davranış korunur", () => {
  assert.equal(pdfBaslangicKarari("verified", null, "W1"), "ara");
  assert.equal(pdfBaslangicKarari(null, null, "W1"), "ara");
  assert.equal(pdfBaslangicKarari("ulasilamadi", null, "W1"), "ara");
  // Kimlik yoksa eskisi gibi: DOI'siz → bulunamadi, ulaşılamadı → ertele, not_found → kayit_yok.
  assert.equal(pdfBaslangicKarari("verified", null), "bulunamadi");
  assert.equal(pdfBaslangicKarari("ulasilamadi", null), "ertele");
  assert.equal(pdfBaslangicKarari("not_found", null, "W1"), "kayit_yok");
  assert.equal(pdfBaslangicKarari("verified", "10.1/x", "W1"), "ara");
});

test("§8 — istemcinin verdiği kimliğin kaydı künyeye ait olmalı (başlık, ilk yazar, yıl)", () => {
  const kunye = aramaKunyesi({ baslik: ESER.baslik, yazarlar: ["Ayşe Yılmaz", "Mehmet Kaya"], yil: 2019, dergi: "Eğitim Dergisi" });
  assert.deepEqual(kunyeEserUyumu(kunye, ESER), { uygun: true });
  // APA biçiminde elle yazılmış künye de uyar.
  assert.deepEqual(kunyeEserUyumu("Yılmaz, A., & Kaya, M. (2019). Kırsal bölgelerde öğretmen yetiştirme politikaları. Eğitim Dergisi, 4(2), 1-20.", ESER), { uygun: true });
  // Başka bir yayının kimliği (başlık künyede yok) reddedilir.
  assert.deepEqual(kunyeEserUyumu(kunye, { ...ESER, baslik: "Kentsel okullarda öğretmen tükenmişliği üzerine bir inceleme" }), { uygun: false, neden: "baslik" });
  // Aynı başlık, başka ilk yazar.
  assert.deepEqual(kunyeEserUyumu(kunye, { ...ESER, yazarSoyadlari: ["Hans Becker"] }), { uygun: false, neden: "yazar" });
  // Aynı başlık ve yazar, başka yıl (başka baskı/sürüm).
  assert.deepEqual(kunyeEserUyumu(kunye, { ...ESER, yil: 2021 }), { uygun: false, neden: "yil" });
  // Kısa başlık tek başına ayırt edici değil.
  assert.deepEqual(kunyeEserUyumu("Smith, J. (2020). Editorial. J.", { ...ESER, baslik: "Editorial", yazarSoyadlari: ["Smith"], yil: 2020 }), { uygun: false, neden: "baslik_kisa" });
});
