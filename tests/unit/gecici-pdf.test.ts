import assert from "node:assert/strict";
import test from "node:test";
import { geciciYol, sahipsizNesneler, sonucaCevir, sunulabilir, temizlenecekSatirlar, type GeciciSatir } from "@/lib/gecici-pdf/donusum";
import { kaynakRaporu, paketLisansi, type KaynakPdfSatiri } from "@/lib/kaynak-pdf";
import { pdfSatirinaOpenAlexId } from "@/lib/academic-reference-verification";

/*
  VERIFIED SOURCES FAZ 1C — geçici PDF kaydı (sunulabilirlik, temizlik
  planı), ZIP raporunun lisans bildirimi ve DOI'siz künyenin OpenAlex
  kimliği. Veritabanı tarafı (RLS, kısıtlar) tests/db/kaynak-pdf-faz-1c.test.mjs.
*/

const KULLANICI = "11111111-1111-4111-8111-111111111111";
const BASKA = "22222222-2222-4222-8222-222222222222";
const ID = "33333333-3333-4333-8333-333333333333";
const SIMDI = new Date("2026-12-15T12:00:00Z");

const satir = (ek: Partial<GeciciSatir> = {}): GeciciSatir => ({
  id: ID,
  kullanici: KULLANICI,
  yayin_kimligi: "doi:10.1234/abc",
  doi: "10.1234/abc",
  openalex_id: null,
  depo_yolu: geciciYol(KULLANICI, ID),
  pdf_sha256: "a".repeat(64),
  boyut: 1000,
  sayfa_sayisi: 12,
  lisans: { lisansAdi: "CC BY 4.0", kanonikAdres: "https://creativecommons.org/licenses/by/4.0/", atif: true, lisansBildirimi: true, degistirmeden: false, ayniLisanslaUyarlama: false, gerekliYuzeyler: [] },
  lisans_sinifi: "cc_by",
  yayin_surumu: "publishedVersion",
  kunye: { baslik: "Bir başlık", yazarlar: ["A Yazar"], kunyeYazarlari: null, yil: 2021, dergi: "Dergi", tur: "article", url: "https://doi.org/10.1234/abc", ozgunKaynak: "https://ornek.org/a.pdf" },
  dogrulama_kanit: { sinif: "dogrulandi" },
  hazir: true,
  son_kullanma: "2026-12-16T11:00:00Z",
  ...ek,
});

test("C15/C16/C17: yalnızca sahibine, hazır, süresi dolmamış, hükmü ve lisansı tam satır sunulur", () => {
  assert.equal(sunulabilir(satir(), KULLANICI, SIMDI), true);
  assert.equal(sunulabilir(null, KULLANICI, SIMDI), false);
  assert.equal(sunulabilir(satir(), BASKA, SIMDI), false, "başka kullanıcı");
  assert.equal(sunulabilir(satir({ hazir: false }), KULLANICI, SIMDI), false, "yarım kayıt");
  assert.equal(sunulabilir(satir({ son_kullanma: "2026-12-15T12:00:00Z" }), KULLANICI, SIMDI), false, "süre tam şimdi doldu");
  assert.equal(sunulabilir(satir({ dogrulama_kanit: { sinif: "kimlik_uyusmuyor" } }), KULLANICI, SIMDI), false);
  assert.equal(sunulabilir(satir({ lisans_sinifi: "cc_by_nc" as GeciciSatir["lisans_sinifi"] }), KULLANICI, SIMDI), false, "NC");
  assert.equal(sunulabilir(satir({ lisans: { ...satir().lisans, kanonikAdres: null } }), KULLANICI, SIMDI), false, "bildirim eksik");
  assert.equal(sunulabilir(satir({ pdf_sha256: "xyz" }), KULLANICI, SIMDI), false);
  assert.equal(sunulabilir(satir({ depo_yolu: `${BASKA}/${ID}.pdf` }), KULLANICI, SIMDI), false, "başkasının klasörü");
});

test("sonucaCevir: istemciye depo yolu ve sha gitmez", () => {
  const s = sonucaCevir(satir()) as unknown as Record<string, unknown>;
  assert.equal(s.geciciPdfId, ID);
  assert.equal("depo_yolu" in s, false);
  assert.equal("pdf_sha256" in s, false);
  assert.equal(s.ozgunKaynak, "https://ornek.org/a.pdf");
});

test("C17/C18: temizlik süresi dolanı ve bir saatten eski yarım kaydı seçer; süren yazmaya dokunmaz", () => {
  const t = (dk: number) => new Date(SIMDI.getTime() + dk * 60_000).toISOString();
  const s = temizlenecekSatirlar(
    [
      { id: "dolmus", depo_yolu: "a", hazir: true, olusturuldu: t(-1500), son_kullanma: t(-60) },
      { id: "gecerli", depo_yolu: "b", hazir: true, olusturuldu: t(-10), son_kullanma: t(1430) },
      { id: "yarim-eski", depo_yolu: "c", hazir: false, olusturuldu: t(-61), son_kullanma: t(1379) },
      { id: "yarim-suruyor", depo_yolu: "d", hazir: false, olusturuldu: t(-1), son_kullanma: t(1439) },
    ],
    SIMDI,
  ).map((x) => x.id);
  assert.deepEqual(s, ["dolmus", "yarim-eski"]);
});

test("C18: sahipsiz nesne yalnızca satırı yoksa VE bir saatten eskiyse silinir", () => {
  const t = (dk: number) => new Date(SIMDI.getTime() + dk * 60_000).toISOString();
  const sil = sahipsizNesneler(
    [
      { ad: "u/1.pdf", olusturuldu: t(-120) },
      { ad: "u/2.pdf", olusturuldu: t(-120) },
      { ad: "u/3.pdf", olusturuldu: t(-5) },
      { ad: "u/4.pdf", olusturuldu: null },
    ],
    new Set(["u/2.pdf"]),
    SIMDI,
  );
  assert.deepEqual(sil, ["u/1.pdf"]);
});

const pdfSatiri = (ek: Partial<KaynakPdfSatiri> = {}): KaynakPdfSatiri => ({
  id: "p1",
  kunye_anahtari: "k",
  kunye: "Yazar, A. (2021). Bir başlık. Dergi.",
  doi: "10.1234/abc",
  durum: "indirildi",
  depo_yolu: "proje/kaynaklar/k.pdf",
  kaynak_adres: null,
  baslik_eslesti: true,
  bakildi: "2026-12-15T00:00:00Z",
  ...ek,
});
const kanit = (bildirim: Record<string, unknown> | null) => ({ dosya: { sonAdres: "https://ornek.org/a.pdf", surum: "acceptedVersion", hak: { bildirim } } });
const ND = { lisansAdi: "CC BY-ND 4.0", kanonikAdres: "https://creativecommons.org/licenses/by-nd/4.0/", atif: true, lisansBildirimi: true, degistirmeden: true, ayniLisanslaUyarlama: false };

test("§14 ZIP raporu: hükümlü dosyada lisans, özgün kaynak, sürüm, atıf ve ND satırı; hükümsüzde hiçbiri", () => {
  assert.equal(paketLisansi({ dogrulama_sinifi: null, dogrulama_kanit: kanit(ND) }), null, "hükümsüz satır lisans iddia etmez");
  assert.equal(paketLisansi({ dogrulama_sinifi: "dogrulandi", dogrulama_kanit: kanit({ ...ND, kanonikAdres: null }) }), null, "eksik bildirim yazılmaz");
  const l = paketLisansi({ dogrulama_sinifi: "dogrulandi", dogrulama_kanit: kanit(ND) });
  assert.ok(l);
  const rapor = kaynakRaporu("Tez", [{ satir: pdfSatiri(), ad: "a.pdf" }, { satir: pdfSatiri({ id: "p2", kunye: "Öteki" }), ad: "b.pdf" }], "15 Aralık 2026", "tr", new Map([["p1", l]]));
  assert.match(rapor, /Lisans: CC BY-ND 4\.0 \(https:\/\/creativecommons\.org\/licenses\/by-nd\/4\.0\/\)/);
  assert.match(rapor, /Özgün kaynak: https:\/\/ornek\.org\/a\.pdf/);
  assert.match(rapor, /Sürüm: Kabul edilmiş makale/);
  assert.match(rapor, /Değiştirmeme: PDF pakete değiştirilmeden kondu/);
  assert.equal(rapor.match(/Lisans:/g)?.length, 1, "yalnızca hükümlü satırda");
  const en = kaynakRaporu("Thesis", [{ satir: pdfSatiri(), ad: "a.pdf" }], "Dec 15, 2026", "en", new Map([["p1", l]]));
  assert.match(en, /License: CC BY-ND 4\.0/);
  assert.match(en, /No derivatives/);
  // Lisans haritası verilmeyen eski çağrı aynı raporu üretir.
  assert.doesNotMatch(kaynakRaporu("Tez", [{ satir: pdfSatiri(), ad: "a.pdf" }], "x"), /Lisans:/);
});

test("C20/B11: DOI'siz künye OpenAlex kimliğini yalnızca doğrulanmış OpenAlex eşleşmesinden alır", () => {
  const m = { provider: "openalex" as const, title: "T", year: 2020, doi: null, authors: [], venue: null, url: "https://yayinci.org/x", citedByCount: null, openAlexId: "https://openalex.org/W123456", confidence: 0.9 };
  assert.equal(pdfSatirinaOpenAlexId({ status: "verified", bestMatch: m }), "W123456");
  assert.equal(pdfSatirinaOpenAlexId({ status: "possible_match", bestMatch: m } as never), null, "olası eşleşme başka eser olabilir");
  assert.equal(pdfSatirinaOpenAlexId({ status: "verified", bestMatch: { ...m, doi: "10.1/x" } }), null, "DOI'li yol ayrı");
  assert.equal(pdfSatirinaOpenAlexId({ status: "verified", bestMatch: { ...m, provider: "crossref" } }), null);
  assert.equal(pdfSatirinaOpenAlexId({ status: "verified", bestMatch: { ...m, openAlexId: "javascript:W1" } }), null);
  assert.equal(pdfSatirinaOpenAlexId({ status: "verified", bestMatch: m, istenenDoi: "10.1/y" }), null, "künyede DOI yazılıysa DOI'siz yol açılmaz");
});
