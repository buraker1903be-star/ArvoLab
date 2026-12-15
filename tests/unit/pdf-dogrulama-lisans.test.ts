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

/* Faz 1B.1: "uygun" sınıf, lisansın HANGİ sürüme uygulandığı ve PDF'in
   sürümü biliniyorsa uygundur (§5). Eskiden kullanimHakki("cc-by") sürüm
   sorulmadan "uygun" dönüyordu. */
const VOR = ["vor", "publishedVersion"] as const;

test("B14 — CC0, kamu malı, CC BY, BY-SA, BY-ND planlanan kullanıma uygun; yükümlülükler doğru", () => {
  assert.deepEqual(kullanimHakki("cc0", ...VOR).yukumlulukler, []);
  assert.equal(kullanimHakki("public-domain", ...VOR).karar, "uygun");
  assert.deepEqual(kullanimHakki("cc-by", ...VOR).yukumlulukler, ["atif", "lisans_bildirimi"]);
  // SA uyarlamada tetiklenir; değiştirilmemiş kopyada ticari yasak DEĞİL.
  const sa = kullanimHakki("cc-by-sa", ...VOR);
  assert.deepEqual([sa.karar, sa.haklar.ticariBaglam], ["uygun", true]);
  // ND türev yasağıdır, ticari yasak değil; "değiştirmeden" yükümlülüğü eklenir.
  const nd = kullanimHakki("https://creativecommons.org/licenses/by-nd/4.0/", ...VOR);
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

/* ---------- Faz 1B.1 §5: sürüm, adres yapısı, bildirim (B36, B37) ---------- */

test("B36 — başka sürümün lisansı uygulanmaz: AM lisansı VoR PDF'e geçmez", () => {
  const h = kullanimHakki("https://creativecommons.org/licenses/by/4.0/", "am", "publishedVersion");
  assert.equal(h.karar, "dogrulanamadi");
  assert.equal(h.haklar.depolama, false);
  assert.match(h.gerekce, /Başka sürümün lisansı aktarılmaz/);
  // Tersine: VoR lisansı AM PDF'e de geçmez.
  assert.equal(kullanimHakki("cc-by", "vor", "acceptedVersion").karar, "dogrulanamadi");
  // Aynı sürüm ve "unspecified" (Crossref: bütün sürümler) uygundur.
  assert.equal(kullanimHakki("cc-by", "am", "acceptedVersion").karar, "uygun");
  assert.equal(kullanimHakki("cc-by", "unspecified", "acceptedVersion").karar, "uygun");
});

test("B36 — yayın sürümü ya da lisans sürümü belirsizse doğrulanamadı", () => {
  assert.equal(kullanimHakki("cc-by", "vor", null).karar, "dogrulanamadi");
  assert.equal(kullanimHakki("cc-by", null, "publishedVersion").karar, "dogrulanamadi");
  assert.equal(kullanimHakki("cc-by", "tdm", "publishedVersion").karar, "dogrulanamadi");
  assert.equal(kullanimHakki("cc-by", "vor", "submittedVersion").karar, "dogrulanamadi");
});

test("B37 — güvenilmeyen alan adındaki sahte CC adresi reddedilir", () => {
  for (const sahte of [
    "https://ornek.com/creativecommons.org/licenses/by/4.0/",
    "https://creativecommons.org.kotu.example/licenses/by/4.0/",
    "https://kotu.example/?u=https://creativecommons.org/licenses/by/4.0/",
    "https://user:pw@creativecommons.org/licenses/by/4.0/",
    "https://creativecommons.org:8443/licenses/by/4.0/",
    "https://xcreativecommons.org/licenses/by/4.0/",
    "ftp://creativecommons.org/licenses/by/4.0/",
    "javascript:alert(1)//creativecommons.org/licenses/by/4.0/",
  ]) {
    const h = kullanimHakki(sahte, ...VOR);
    assert.equal(h.karar, "dogrulanamadi", sahte);
    assert.notEqual(h.sinif, "cc_by", sahte);
  }
  // Yapısı bozuk gerçek alan adı da tanınmaz.
  for (const bozuk of ["https://creativecommons.org/licenses/by/9.9/", "https://creativecommons.org/licenses/by-zz/4.0/", "https://creativecommons.org/about/by/4.0/", "https://creativecommons.org/licenses/by/4.0/../by-nc/4.0/"]) {
    assert.notEqual(kullanimHakki(bozuk, ...VOR).karar, "uygun", bozuk);
  }
  // Meşru biçimler: www, http, legalcode, deed dili yok.
  for (const iyi of ["https://www.creativecommons.org/licenses/by/4.0/legalcode", "http://creativecommons.org/licenses/by/3.0", "https://creativecommons.org/licenses/by/4.0"]) {
    assert.equal(lisansiCoz(iyi).sinif, "cc_by", iyi);
  }
});

test("§5 — yayıncıya özgü sınırlı kullanım dosyası ve TDM lisansı uygun değildir", () => {
  for (const ham of ["https://www.elsevier.com/tdm/userlicense/1.0/", "https://www.springer.com/tdm", "https://onlinelibrary.wiley.com/termsAndConditions#vor", "publisher-specific-oa"]) {
    assert.equal(kullanimHakki(ham, ...VOR).karar, "dogrulanamadi", ham);
  }
});

test("§5 — CC BY/BY-SA/BY-ND bildirim yükümlülükleri yapılandırılmış çıktı olarak taşınır", () => {
  const by = kullanimHakki("https://creativecommons.org/licenses/by/4.0/", ...VOR).bildirim!;
  assert.deepEqual(by, { lisansAdi: "CC BY 4.0", kanonikAdres: "https://creativecommons.org/licenses/by/4.0/", atif: true, lisansBildirimi: true, degistirmeden: false, ayniLisanslaUyarlama: false, gerekliYuzeyler: ["goruntuleyici", "zip", "kaynak_karti"] });
  const nd = kullanimHakki("https://creativecommons.org/licenses/by-nd/4.0/", ...VOR).bildirim!;
  assert.equal(nd.degistirmeden, true);
  const sa = kullanimHakki("https://creativecommons.org/licenses/by-sa/4.0/", ...VOR).bildirim!;
  assert.equal(sa.ayniLisanslaUyarlama, true);
  // Reddedilen lisansta bildirim yok (gösterilmeyecek dosya).
  assert.equal(kullanimHakki("cc-by-nc", ...VOR).bildirim, null);
});
