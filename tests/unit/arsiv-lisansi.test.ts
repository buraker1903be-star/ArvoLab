// Faz 1D §6: kurumsal arşiv (DSpace OAI-PMH) lisans kanıtı ve belgenin kendi
// lisans beyanı (lib/pdf-dogrulama/arsiv-lisansi.ts, belge-lisansi.ts). D17, D18.
import { test } from "node:test";
import assert from "node:assert/strict";
import { arsivKaydiCoz, arsivLisansiniUygula, arsivSorgusu } from "@/lib/pdf-dogrulama/arsiv-lisansi";
import { belgeLisansKarari, belgedekiLisanslar } from "@/lib/pdf-dogrulama/belge-lisansi";
import type { PdfAdayi } from "@/lib/pdf-dogrulama/adaylar";
import { arsivKanitlariniUygula, arsivSorusuGerekenler, surumTamamlanmisAdaylar, uygunAdaylar } from "@/lib/dogrulanmis-arama/havuz";
import { sorguKavramlari } from "@/lib/dogrulanmis-arama/konu-uyumu";
import type { AramaKaydi } from "@/lib/literatur-arama";

const aday = (ek: Partial<PdfAdayi> = {}): PdfAdayi => ({
  url: "https://acikerisim.ornek.edu.tr/xmlui/bitstream/handle/11630/1234/tez.pdf?sequence=1",
  saglayici: "openalex",
  konumTuru: "best_oa",
  dogrudanPdf: true,
  lisans: "public-domain",
  lisansSurumu: "vor",
  surum: "publishedVersion",
  acilisSayfasi: "https://acikerisim.ornek.edu.tr/xmlui/handle/11630/1234",
  kaynakAdi: "Örnek Üniversitesi Açık Erişim",
  ...ek,
});

const kayitXml = (rights: string[], ek: { tanitici?: string; identifier?: string; silinmis?: boolean } = {}) => `<?xml version="1.0"?>
<OAI-PMH><GetRecord><record><header${ek.silinmis ? ' status="deleted"' : ""}><identifier>${ek.tanitici ?? "oai:acikerisim.ornek.edu.tr:11630/1234"}</identifier></header>
<metadata><oai_dc:dc><dc:title>Hemşirelik öğrencilerinde kaygı</dc:title>
<dc:identifier>${ek.identifier ?? "http://hdl.handle.net/11630/1234"}</dc:identifier>
${rights.map((r) => `<dc:rights>${r}</dc:rights>`).join("\n")}
</oai_dc:dc></metadata></record></GetRecord></OAI-PMH>`;

test("arşiv sorgusu yalnızca PDF aynı DSpace öğesinin bitstream'iyse kurulur", () => {
  const q = arsivSorgusu(aday());
  assert.equal(q?.tanitici, "oai:acikerisim.ornek.edu.tr:11630/1234");
  assert.deepEqual(q?.adresler.map((a) => new URL(a).pathname), ["/oai/request", "/server/oai/request"]);
  // Başka öğenin PDF'i, başka alan adı, DSpace 7 uuid adresi ve handle'sız açılış sayfası: bağ kurulamaz.
  assert.equal(arsivSorgusu(aday({ url: "https://acikerisim.ornek.edu.tr/bitstream/handle/11630/9999/x.pdf" })), null);
  assert.equal(arsivSorgusu(aday({ url: "https://baska.edu.tr/bitstream/handle/11630/1234/x.pdf" })), null);
  assert.equal(arsivSorgusu(aday({ url: "https://acikerisim.ornek.edu.tr/server/api/core/bitstreams/0b8e/download" })), null);
  assert.equal(arsivSorgusu(aday({ acilisSayfasi: "https://acikerisim.ornek.edu.tr/items/0b8e" })), null);
  assert.equal(arsivSorgusu(aday({ acilisSayfasi: null })), null);
});

test("OAI kaydı: tek CC adresi lisanstır; erişim beyanı ve metin adı lisans sayılmaz; çelişki ve yabancı kayıt reddedilir", () => {
  const q = arsivSorgusu(aday())!;
  assert.deepEqual(arsivKaydiCoz(kayitXml(["http://creativecommons.org/publicdomain/zero/1.0/"]), q), { durum: "lisans", sinif: "cc0", adres: "http://creativecommons.org/publicdomain/zero/1.0/", tanitici: q.tanitici });
  assert.equal(arsivKaydiCoz(kayitXml(["info:eu-repo/semantics/openAccess", "Attribution 4.0 International"]), q)?.durum, "yok");
  assert.equal(arsivKaydiCoz(kayitXml(["http://creativecommons.org/licenses/by/4.0/", "http://creativecommons.org/licenses/by-nc/4.0/"]), q)?.durum, "celiski");
  // Başka öğenin kaydı, öğeye bağlanmayan dc:identifier, silinmiş kayıt ve OAI hatası: kanıt değil.
  assert.equal(arsivKaydiCoz(kayitXml(["http://creativecommons.org/licenses/by/4.0/"], { tanitici: "oai:acikerisim.ornek.edu.tr:11630/1" }), q), null);
  assert.equal(arsivKaydiCoz(kayitXml(["http://creativecommons.org/licenses/by/4.0/"], { identifier: "http://hdl.handle.net/11630/12345" }), q), null);
  assert.equal(arsivKaydiCoz(kayitXml(["http://creativecommons.org/licenses/by/4.0/"], { silinmis: true }), q), null);
  assert.equal(arsivKaydiCoz('<OAI-PMH><error code="idDoesNotExist">x</error></OAI-PMH>', q), null);
});

test("arşiv lisansı dizinle çelişirse uygulanmaz; dizin susuyorsa ya da aynı sınıfı veriyorsa uygulanır", () => {
  const q = arsivSorgusu(aday())!;
  const cc0 = arsivKaydiCoz(kayitXml(["http://creativecommons.org/publicdomain/zero/1.0/"]), q)!;
  const ccby = arsivKaydiCoz(kayitXml(["https://creativecommons.org/licenses/by/4.0/"]), q)!;
  // OpenAlex "public-domain" der, arşiv CC0 der: farklı sınıf → çelişki, aday değişmez (teyitsiz kalır).
  const celisen = arsivLisansiniUygula(aday({ lisans: "public-domain" }), cc0);
  assert.equal(celisen.lisans, "public-domain");
  assert.equal(celisen.arsivLisansi, undefined);
  assert.match(celisen.lisansNotu ?? "", /celiski/);
  // OpenAlex sürümsüz "cc-by", arşiv CC BY 4.0: sürümlü adres kazanılır.
  const tamam = arsivLisansiniUygula(aday({ lisans: "cc-by" }), ccby);
  assert.equal(tamam.lisans, "https://creativecommons.org/licenses/by/4.0/");
  assert.deepEqual(tamam.arsivLisansi, { sinif: "cc_by", tanitici: q.tanitici });
  // Dizin lisans söylemiyorsa arşivin kaydı tek kanıttır.
  assert.equal(arsivLisansiniUygula(aday({ lisans: null }), cc0).arsivLisansi?.sinif, "cc0");
});

const kayit = (ek: Partial<AramaKaydi> = {}): AramaKaydi => ({
  kimlik: "https://openalex.org/W1", baslik: "Hemşirelik öğrencilerinde kaygı", yazarlar: ["Ayşe Kaya"], kunyeYazarlari: null, yil: 2022, tur: "thesis",
  dergi: null, doi: null, url: "https://openalex.org/W1", atifSayisi: null, acikErisim: true, acikErisimUrl: null, saglayici: "openalex",
  soyadlar: ["Kaya"], openAlexId: "https://openalex.org/W1", pdfAdaylari: [aday({ lisans: "cc0" })], ...ek,
});

test("D18: DOI'siz CC0 tezi yalnızca arşiv kanıtıyla havuza girer; ilgisiz kayıt için arşive sorulmaz", () => {
  const k = kayit();
  // Teyitsiz CC0: aday yok (Faz 1C sıkılaştırması korunur).
  assert.equal(uygunAdaylar(surumTamamlanmisAdaylar(k)).length, 0);
  const sorgu = "hemşirelik öğrencilerinde kaygı";
  const ilgisiz = kayit({ baslik: "Muhasebe standartları", pdfAdaylari: [aday({ lisans: "cc0", url: "https://acikerisim.ornek.edu.tr/bitstream/handle/11630/77/m.pdf", acilisSayfasi: "https://acikerisim.ornek.edu.tr/handle/11630/77" })] });
  const sorular = arsivSorusuGerekenler([k, ilgisiz], sorguKavramlari(sorgu), sorgu);
  assert.equal(sorular.length, 1);
  assert.equal(sorular[0].kayit, k);
  const q = sorular[0].sorgu;
  arsivKanitlariniUygula(sorular, [arsivKaydiCoz(kayitXml(["http://creativecommons.org/publicdomain/zero/1.0/"]), q)]);
  assert.equal(uygunAdaylar(surumTamamlanmisAdaylar(k)).length, 1);
  // Arşive ulaşılamadıysa (null) aday değişmez.
  const k2 = kayit();
  const s2 = arsivSorusuGerekenler([k2], sorguKavramlari(sorgu), sorgu);
  arsivKanitlariniUygula(s2, [null]);
  assert.equal(uygunAdaylar(surumTamamlanmisAdaylar(k2)).length, 0);
});

test("belgenin kendi lisans beyanı: aynı sınıf uyumlu, farklı sınıf çelişki, beyan yoksa karar değişmez", () => {
  assert.deepEqual(belgedekiLisanslar(["This is an open access article under the CC BY-NC-\nND 4.0 license."]), ["cc_by_nc_nd"]);
  assert.deepEqual(belgedekiLisanslar(["https://creativecommons. org/licenses/ by/4.0/"]), ["cc_by"]);
  assert.deepEqual(belgedekiLisanslar(["distributed under the Creative Commons Attribution-NonCommercial License"]), ["cc_by_nc"]);
  assert.deepEqual(belgedekiLisanslar(["Dedicated to the public domain under CC0."]), ["cc0"]);
  assert.equal(belgeLisansKarari(["Licensed under CC BY 4.0"], "cc_by").durum, "uyumlu");
  assert.equal(belgeLisansKarari(["Licensed under CC BY-NC 4.0"], "cc_by").durum, "celiski");
  assert.equal(belgeLisansKarari(["Hiçbir lisans beyanı yok."], "cc_by").durum, "yok");
});
