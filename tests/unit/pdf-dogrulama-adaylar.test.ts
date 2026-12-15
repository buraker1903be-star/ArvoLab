import assert from "node:assert/strict";
import test from "node:test";
import { adaylariBirlestir, crossrefPdfAdaylari, EN_FAZLA_ADAY, openAlexBeklenenYayin, openAlexPdfAdaylari, soyadi } from "@/lib/pdf-dogrulama/adaylar";
import { crossrefKullaniciAjani, gunlukAdresi, openAlexAdresiniTanimla } from "@/lib/pdf-dogrulama/saglayici";

/*
  PDF ADAYLARI ve SAĞLAYICI TANIMI. OpenAlex kaydının biçimi 15.12.2026'da
  canlı yanıttan alındı: "oa_locations" artık YOK, yalnızca "locations".
*/

const ESER = {
  id: "https://openalex.org/W1",
  doi: "https://doi.org/10.1234/ABC",
  title: "A study",
  publication_year: 2020,
  authorships: [{ author: { display_name: "Ayşe Nur Yılmaz" } }, { author: { display_name: "Smith Jr." } }, { raw_author_name: "Doe, Jane" }],
  open_access: { oa_url: "https://publisher.example/article/1" },
  best_oa_location: { pdf_url: "https://publisher.example/article/1.pdf", landing_page_url: "https://publisher.example/article/1", license: "cc-by", version: "publishedVersion", source: { type: "journal", display_name: "J" } },
  locations: [
    { is_oa: true, pdf_url: "https://publisher.example/article/1.pdf", license: "cc-by", version: "publishedVersion", source: { type: "journal" } },
    { is_oa: true, pdf_url: "https://other.example/x.pdf", license: null, version: "publishedVersion", source: { type: "journal" } },
    { is_oa: true, pdf_url: "https://mirror.example/y.pdf", license: "cc-by-nc", version: "publishedVersion", source: { type: "journal" } },
    { is_oa: true, pdf_url: "https://repo.example/bitstream/1.pdf", license: "cc-by", version: "acceptedVersion", source: { type: "repository", display_name: "Repo" } },
    { is_oa: false, pdf_url: "https://closed.example/z.pdf", source: { type: "journal" } },
  ],
};

test("OpenAlex adayları: best_oa → arşiv → lisanslı konum → lisanssız; kapalı konum yok; tekil", () => {
  const a = openAlexPdfAdaylari(ESER);
  assert.deepEqual(a.map((x) => x.url), ["https://publisher.example/article/1.pdf", "https://repo.example/bitstream/1.pdf", "https://mirror.example/y.pdf", "https://other.example/x.pdf"]);
  assert.deepEqual([a[0].konumTuru, a[0].lisans, a[0].lisansSurumu, a[0].acilisSayfasi], ["best_oa", "cc-by", "vor", "https://publisher.example/article/1"]);
  assert.deepEqual([a[1].konumTuru, a[1].surum, a[1].lisansSurumu], ["arsiv", "acceptedVersion", "am"]);
});

test("OpenAlex: pdf_url yoksa oa_url yalnızca açılış sayfası/doi.org değilse ve dogrudanPdf=false", () => {
  assert.deepEqual(openAlexPdfAdaylari({ open_access: { oa_url: "https://doi.org/10.1/x" } }), []);
  assert.deepEqual(openAlexPdfAdaylari({ open_access: { oa_url: "https://p.example/a" }, locations: [{ landing_page_url: "https://p.example/a" }] }), []);
  const a = openAlexPdfAdaylari({ open_access: { oa_url: "https://p.example/file" } });
  assert.deepEqual([a.length, a[0].konumTuru, a[0].dogrudanPdf], [1, "oa_url", false]);
  // Eski "oa_locations" alanı artık okunmaz (dizinde yok).
  assert.deepEqual(openAlexPdfAdaylari({ oa_locations: [{ pdf_url: "https://x.example/a.pdf" }] }), []);
});

test("aday sayısı sınırlı (EN_FAZLA_ADAY)", () => {
  const locations = Array.from({ length: 20 }, (_, i) => ({ is_oa: true, pdf_url: `https://h${i}.example/a.pdf`, source: { type: "repository" } }));
  assert.equal(openAlexPdfAdaylari({ locations }).length, EN_FAZLA_ADAY);
});

test("Crossref: yalnızca application/pdf + okuyucu amacı; lisans sürüme göre, tdm ve ambargolu yok", () => {
  const kayit = {
    license: [
      { URL: "https://www.elsevier.com/tdm/userlicense/1.0/", "content-version": "tdm" },
      { URL: "https://creativecommons.org/licenses/by/4.0/", "content-version": "am", start: { "date-time": "2030-01-01T00:00:00Z" } },
      { URL: "https://creativecommons.org/licenses/by-nc/4.0/", "content-version": "vor" },
    ],
    link: [
      { URL: "https://api.elsevier.com/x.pdf", "content-type": "application/pdf", "content-version": "vor", "intended-application": "text-mining" },
      { URL: "https://pub.example/a.pdf", "content-type": "application/pdf", "content-version": "vor", "intended-application": "unspecified" },
      { URL: "https://pub.example/am.pdf", "content-type": "application/pdf", "content-version": "am", "intended-application": "syndication" },
      { URL: "https://pub.example/a.xml", "content-type": "text/xml", "content-version": "vor", "intended-application": "unspecified" },
    ],
  };
  const a = crossrefPdfAdaylari(kayit, new Date("2026-12-15"));
  assert.deepEqual(a.map((x) => [x.url, x.lisans, x.surum]), [
    ["https://pub.example/a.pdf", "https://creativecommons.org/licenses/by-nc/4.0/", "publishedVersion"],
    ["https://pub.example/am.pdf", null, "acceptedVersion"],
  ]);
});

test("birleştirme: OpenAlex doğrudan → Crossref; oa_url yalnızca doğrudan yokken", () => {
  const oa = openAlexPdfAdaylari({ open_access: { oa_url: "https://p.example/file" } });
  const cr = crossrefPdfAdaylari({ link: [{ URL: "https://pub.example/a.pdf", "content-type": "application/pdf" }] });
  assert.deepEqual(adaylariBirlestir(oa, cr).map((x) => x.url), ["https://pub.example/a.pdf"]);
  assert.deepEqual(adaylariBirlestir(oa, []).map((x) => x.url), ["https://p.example/file"]);
  assert.deepEqual(adaylariBirlestir(openAlexPdfAdaylari(ESER), [{ ...cr[0], url: "http://publisher.example/article/1.pdf/" }]).length, 4);
});

test("beklenen yayın: DOI küçük harf ve önek yok, soyadları, OpenAlex id (DOI'siz eser için)", () => {
  assert.deepEqual(openAlexBeklenenYayin(ESER), { baslik: "A study", yazarSoyadlari: ["Yılmaz", "Smith", "Doe"], yil: 2020, doi: "10.1234/abc", openAlexId: "https://openalex.org/W1" });
  assert.equal(openAlexBeklenenYayin({ doi: "10.1/x" }), null);
  assert.equal(openAlexBeklenenYayin({ title: "T" })?.doi, null);
  assert.equal(soyadi("World Health Organization"), "Organization");
});

test("sağlayıcı: anahtar ve iletişim yalnızca tanımlıysa eklenir; günlükte maskelenir; geçersiz e-posta yok sayılır", () => {
  const temel = "https://api.openalex.org/works?search=x";
  assert.equal(openAlexAdresiniTanimla(temel, {}), temel);
  const tam = openAlexAdresiniTanimla(temel, { OPENALEX_API_KEY: "abcDEF123456", ARVOLAB_API_ILETISIM: "ops@example.org" });
  assert.match(tam, /api_key=abcDEF123456/);
  assert.match(tam, /mailto=ops%40example.org/);
  assert.doesNotMatch(gunlukAdresi(tam), /abcDEF123456|ops%40/);
  assert.equal(openAlexAdresiniTanimla(temel, { OPENALEX_API_KEY: "kısa", ARVOLAB_API_ILETISIM: "değil-eposta" }), temel);
  assert.equal(crossrefKullaniciAjani("ArvoLab/1.0 (https://arvolab.example)", { ARVOLAB_API_ILETISIM: "ops@example.org" }), "ArvoLab/1.0 (https://arvolab.example; mailto:ops@example.org)");
  assert.equal(crossrefKullaniciAjani("ArvoLab/1.0", {}), "ArvoLab/1.0");
});

/* ---------- Faz 1B.1 §5: lisans doğru SÜRÜME bağlanır (B36) ---------- */

const pdfBag = (url: string, surum?: string) => ({ URL: url, "content-type": "application/pdf", ...(surum ? { "content-version": surum } : {}), "intended-application": "unspecified" });
const lis = (url: string, surum?: string, bas?: string) => ({ URL: url, ...(surum ? { "content-version": surum } : {}), ...(bas ? { start: { "date-time": bas } } : {}) });
const BY = "https://creativecommons.org/licenses/by/4.0/";
const SIMDI = new Date("2026-12-15");

test("B36 — sürümü belirsiz Crossref bağlantısı başka sürümün lisansını almaz", () => {
  // Eskiden: sürümsüz bağlantıya ilk uygun (vor) lisans aktarılıyordu.
  const a = crossrefPdfAdaylari({ license: [lis(BY, "vor")], link: [pdfBag("https://pub.example/x.pdf")] }, SIMDI);
  assert.deepEqual([a[0].lisans, a[0].surum], [null, null]);
  // "unspecified" lisans bütün sürümlere uygulanır, ama PDF sürümü bilinmediği için karar yine verilemez (lisans.ts).
  const b = crossrefPdfAdaylari({ license: [lis(BY, "unspecified")], link: [pdfBag("https://pub.example/x.pdf")] }, SIMDI);
  assert.deepEqual([b[0].lisans, b[0].lisansSurumu, b[0].surum], [BY, "unspecified", null]);
});

test("B36 — AM lisansı VoR bağlantısına geçmez; kendi sürümüne geçer", () => {
  const a = crossrefPdfAdaylari({ license: [lis(BY, "am")], link: [pdfBag("https://pub.example/vor.pdf", "vor"), pdfBag("https://pub.example/am.pdf", "am")] }, SIMDI);
  assert.deepEqual(a.map((x) => [x.url, x.lisans, x.lisansSurumu]), [["https://pub.example/vor.pdf", null, null], ["https://pub.example/am.pdf", BY, "am"]]);
});

test("§5 — çelişen lisans kayıtları: lisans yok sayılır, not kanıta düşer", () => {
  const a = crossrefPdfAdaylari({ license: [lis(BY, "vor"), lis("https://creativecommons.org/licenses/by-nc/4.0/", "unspecified")], link: [pdfBag("https://pub.example/vor.pdf", "vor")] }, SIMDI);
  assert.equal(a[0].lisans, null);
  assert.match(a[0].lisansNotu ?? "", /^celiskili_lisans/);
  // Aynı adres iki kayıtta: çelişki değil.
  const b = crossrefPdfAdaylari({ license: [lis(BY, "vor"), lis(BY, "unspecified")], link: [pdfBag("https://pub.example/vor.pdf", "vor")] }, SIMDI);
  assert.equal(b[0].lisans, BY);
});

test("§5 — ileri tarihli ambargo lisansı ve TDM lisansı uygulanmaz", () => {
  const a = crossrefPdfAdaylari({ license: [lis(BY, "vor", "2027-06-01T00:00:00Z"), lis(BY, "tdm")], link: [pdfBag("https://pub.example/vor.pdf", "vor")] }, SIMDI);
  assert.equal(a[0].lisans, null);
  // Ambargo bittikten sonra uygulanır.
  const b = crossrefPdfAdaylari({ license: [lis(BY, "vor", "2027-06-01T00:00:00Z")], link: [pdfBag("https://pub.example/vor.pdf", "vor")] }, new Date("2027-07-01"));
  assert.equal(b[0].lisans, BY);
  // Metin madenciliği bağlantısı aday bile değildir.
  const c = crossrefPdfAdaylari({ license: [lis(BY, "vor")], link: [{ ...pdfBag("https://api.pub.example/tdm.pdf", "vor"), "intended-application": "text-mining" }] }, SIMDI);
  assert.equal(c.length, 0);
});
