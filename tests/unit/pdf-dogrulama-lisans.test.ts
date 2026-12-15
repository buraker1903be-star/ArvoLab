import assert from "node:assert/strict";
import test from "node:test";
import { kullanimHakki, lisansiCoz } from "@/lib/pdf-dogrulama/lisans";

/*
  KULLANIM HAKKI — Faz 1B kabul senaryoları B13, B14.
  Planlanan kullanım: değiştirilmemiş kopyayı saklamak, kullanıcıya
  göstermek ve ZIP'e koymak; ücretli (ticari) bir hizmet içinde.
*/

test("B13 — lisansı belirsiz PDF doğrulanmış statü alamaz", () => {
  for (const ham of [null, undefined, "", "   ", "other-oa", "publisher-specific-oa", "publisher-specific, author manuscript", "https://www.elsevier.com/tdm/userlicense/1.0/", "cc-by-zz", "implied-oa"]) {
    const h = kullanimHakki(ham);
    assert.equal(h.karar, "dogrulanamadi", `${String(ham)} → ${h.karar}`);
    assert.deepEqual(h.haklar, { goruntuleme: false, depolama: false, zip: false, ticariBaglam: false });
  }
});

test("B13 — açık erişim (OA) tek başına kullanım hakkı değildir: 'other-oa' doğrulanamadı", () => {
  assert.equal(kullanimHakki("other-oa").sinif, "diger_oa");
  assert.equal(kullanimHakki("other-oa").karar, "dogrulanamadi");
});

test("B14 — CC0, kamu malı, CC BY, BY-SA, BY-ND planlanan kullanıma uygun; yükümlülükler doğru", () => {
  assert.deepEqual(kullanimHakki("cc0").yukumlulukler, []);
  assert.equal(kullanimHakki("public-domain").karar, "uygun");
  assert.deepEqual(kullanimHakki("cc-by").yukumlulukler, ["atif", "lisans_bildirimi"]);
  // SA uyarlamada tetiklenir; değiştirilmemiş kopyada ticari yasak DEĞİL.
  const sa = kullanimHakki("cc-by-sa");
  assert.deepEqual([sa.karar, sa.haklar.ticariBaglam], ["uygun", true]);
  // ND türev yasağıdır, ticari yasak değil; "değiştirmeden" yükümlülüğü eklenir.
  const nd = kullanimHakki("https://creativecommons.org/licenses/by-nd/4.0/", "vor");
  assert.deepEqual([nd.sinif, nd.surum, nd.karar, nd.haklar.ticariBaglam, nd.uygulandigiSurum], ["cc_by_nd", "4.0", "uygun", true, "vor"]);
  assert.ok(nd.yukumlulukler.includes("degistirmeden"));
});

test("B14 — NC türleri birbirine karışmaz ve hukuki incelemeye gider (doğrulanmış sayılmaz)", () => {
  assert.equal(lisansiCoz("cc-by-nc").sinif, "cc_by_nc");
  assert.equal(lisansiCoz("cc-by-nc-sa").sinif, "cc_by_nc_sa");
  assert.equal(lisansiCoz("https://creativecommons.org/licenses/by-nc-nd/3.0/").sinif, "cc_by_nc_nd");
  for (const ham of ["cc-by-nc", "cc-by-nc-sa", "cc-by-nc-nd"]) {
    const h = kullanimHakki(ham);
    assert.equal(h.karar, "hukuki_inceleme");
    assert.equal(h.haklar.depolama, false);
  }
});

test("B14 — Crossref lisans adresleri ve sürüm çözülür", () => {
  assert.deepEqual(lisansiCoz("http://creativecommons.org/licenses/by/4.0/"), { sinif: "cc_by", surum: "4.0" });
  assert.deepEqual(lisansiCoz("https://creativecommons.org/publicdomain/zero/1.0/"), { sinif: "cc0", surum: "1.0" });
  assert.equal(lisansiCoz("https://creativecommons.org/publicdomain/mark/1.0/").sinif, "kamu_mali");
  assert.equal(lisansiCoz("CC-BY-4.0").sinif, "cc_by");
});
