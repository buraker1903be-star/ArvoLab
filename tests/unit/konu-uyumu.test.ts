// Faz 1D §7: akademik konu uyumu (lib/dogrulanmis-arama/konu-uyumu.ts). D19.
import { test } from "node:test";
import assert from "node:assert/strict";
import { genisletilmisSorgu, katla, konuSirasi, konuUyumu, sorguKavramlari } from "@/lib/dogrulanmis-arama/konu-uyumu";

const Q = "hemşirelik öğrencilerinde kaygı";

test("katlama: Türkçe büyük/küçük harf ve aksanlar", () => {
  assert.equal(katla("İSTANBUL Işık ÇĞÖŞÜ"), "istanbul isik cgosu");
  assert.equal(katla("Yapay Zekâ"), "yapay zeka");
});

test("Türkçe ekler: kök eşleşir, kısa sözcük tam eşleşme ister", () => {
  assert.equal(konuUyumu(Q, { baslik: "Hemşirelik Öğrencilerinin Klinik Kaygı Düzeyleri" }).karar, "ilgili");
  // "fen" kavramı "fenomen"le eşleşmez.
  assert.equal(konuUyumu("fen", { baslik: "Fenomenolojik bir yaklaşım" }).karar, "ilgisiz");
  assert.equal(konuUyumu("fen", { baslik: "Fen bilgisi öğretimi" }).karar, "ilgili");
});

test("Türkçe sorgu İngilizce başlıkla sözlük üzerinden eşleşir; çok sözcüklü kavram tek kavramdır", () => {
  const u = konuUyumu(Q, { baslik: "Anxiety levels of nursing students during clinical practice" });
  assert.deepEqual([u.karar, u.eslesen, u.kavram, u.skor], ["ilgili", 3, 3, 1]);
  const k = sorguKavramlari("ruh sağlığı ve sosyal medya");
  assert.equal(k.length, 2);
  assert.equal(konuUyumu("ruh sağlığı", { baslik: "Mental health of adolescents" }).karar, "ilgili");
  // Sözcükleri ayrı ayrı geçen başlık çok sözcüklü kavramı karşılamaz.
  assert.equal(konuUyumu("ruh sağlığı", { baslik: "Health policy and the mental model of managers" }).karar, "ilgisiz");
});

test("Faz 1C'nin ilgisiz e-Devlet tezi elenir; özet yalnızca daha düşük puan verir", () => {
  assert.equal(konuUyumu(Q, { baslik: "e-Devlet hizmetlerinin kullanımı üzerine bir araştırma" }).karar, "ilgisiz");
  const ozetle = konuUyumu(Q, { baslik: "Klinik uygulama deneyimleri", ozet: "Bu çalışmada hemşirelik öğrencilerinin kaygı düzeyleri incelendi." });
  const baslikla = konuUyumu(Q, { baslik: "Hemşirelik öğrencilerinde kaygı" });
  assert.equal(ozetle.karar, "ilgili");
  assert.ok(ozetle.skor < baslikla.skor);
});

test("tek kavram yalnızca özette → zayıf; başka dil + sözlükte olmayan kavram → belirsiz (elenmez)", () => {
  assert.equal(konuUyumu(Q, { baslik: "Klinik uygulama", ozet: "Students were surveyed." }).karar, "zayif");
  assert.equal(konuUyumu("otizm erken tanı", { baslik: "Early diagnosis of autism spectrum disorder" }).karar, "belirsiz");
  // Aynı dil ve eşleşme yok → ilgisiz.
  assert.equal(konuUyumu("otizm erken tanı", { baslik: "Muhasebe standartlarının gelişimi" }).karar, "ilgisiz");
});

test("tür katsayısı ve sıralama: ilgili > zayıf > belirsiz", () => {
  const makale = konuUyumu(Q, { baslik: "Nursing students anxiety", tur: "article" });
  const rapor = konuUyumu(Q, { baslik: "Nursing students anxiety", tur: "report" });
  assert.ok(rapor.skor < makale.skor);
  const s = (karar: "ilgili" | "zayif" | "belirsiz", skor: number) => konuSirasi({ karar, skor, eslesen: 1, kavram: 3 });
  assert.ok(s("ilgili", 0.2) > s("zayif", 0.2));
  assert.ok(s("zayif", 0.2) > s("belirsiz", 0));
});

test("OpenAlex sorgu genişletmesi yalnızca bütün kavramların karşılığı varsa ve kullanıcı işleç yazmadıysa", () => {
  assert.equal(genisletilmisSorgu(Q), "(hemşirelik öğrencilerinde kaygı) OR (nursing student anxiety)");
  assert.equal(genisletilmisSorgu("otizm erken tanı"), "otizm erken tanı");
  assert.equal(genisletilmisSorgu("nursing students"), "nursing students");
  assert.equal(genisletilmisSorgu('"hemşirelik" kaygı'), '"hemşirelik" kaygı');
  assert.equal(genisletilmisSorgu("hemşirelik OR kaygı"), "hemşirelik OR kaygı");
});
