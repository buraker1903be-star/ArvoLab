// Faz 1D §12 — C28 / D24: doğrulanmış arama uç noktasının kapıları
// (lib/dogrulanmis-arama/uc-nokta.ts). Yetkisiz istekte akış KURULMAZ:
// dizin isteği ve PDF indirmesi başlamaz.
import { test } from "node:test";
import assert from "node:assert/strict";
import { devamCoz, ucNoktaKur, type UcNoktaBagimliliklari } from "@/lib/dogrulanmis-arama/uc-nokta";
import { SureButcesi } from "@/lib/pdf-dogrulama/butce";
import type { AramaOlayi } from "@/lib/dogrulanmis-arama/akis";

type Durum = { oturum: boolean; engelli: boolean; hak: "izin" | "doldu"; depo: boolean };

function kur(d: Partial<Durum> = {}) {
  const s: Durum = { oturum: true, engelli: false, hak: "izin", depo: true, ...d };
  const cagrilar = { akis: 0, hak: 0, gunluk: 0, akisGirdisi: null as unknown };
  const b: UcNoktaBagimliliklari = {
    ayniKoken: () => true,
    oturum: async () => (s.oturum ? { kullanici: "u1" } : null),
    abonelikEngelli: async () => s.engelli,
    aramaHakki: async () => {
      cagrilar.hak++;
      return s.hak;
    },
    saatlikHak: 60,
    depoHazir: () => s.depo,
    yeniButce: () => new SureButcesi(5_000),
    akisKur: (a) => {
      cagrilar.akis++;
      cagrilar.akisGirdisi = { baslangicSayfasi: a.baslangicSayfasi, gorulen: [...a.gorulen] };
      return (async function* (): AsyncGenerator<AramaOlayi> {
        yield { tur: "durum", incelenen: 0, dogrulanan: 0, havuz: 1 };
        yield { tur: "bitti", neden: "havuz_bitti", incelenen: 1, dogrulanan: 0, eksikDizin: [], sonrakiSayfa: 4 };
      })();
    },
    gunlugeYaz: async () => {
      cagrilar.gunluk++;
    },
  };
  return { isle: ucNoktaKur(b), cagrilar };
}

const istek = (govde: unknown) => new Request("http://app.localhost/api/dogrulanmis-arama", { method: "POST", body: JSON.stringify(govde), headers: { "Content-Type": "application/json" } });

test("401: oturum yoksa akış kurulmaz (dizin/PDF yok), hak da düşmez", async () => {
  const { isle, cagrilar } = kur({ oturum: false });
  const y = await isle(istek({ sorgu: "hemşirelik" }));
  assert.equal(y.status, 401);
  assert.deepEqual(await y.json(), { kod: "oturum" });
  assert.deepEqual([cagrilar.akis, cagrilar.hak], [0, 0]);
});

test("403: abonelik engelliyse akış kurulmaz ve saatlik hak harcanmaz", async () => {
  const { isle, cagrilar } = kur({ engelli: true });
  const y = await isle(istek({ sorgu: "hemşirelik" }));
  assert.equal(y.status, 403);
  assert.deepEqual(await y.json(), { kod: "abonelik" });
  assert.deepEqual([cagrilar.akis, cagrilar.hak], [0, 0]);
});

test("429: saatlik arama hakkı dolduysa akış kurulmaz", async () => {
  const { isle, cagrilar } = kur({ hak: "doldu" });
  const y = await isle(istek({ sorgu: "hemşirelik" }));
  assert.equal(y.status, 429);
  assert.deepEqual(await y.json(), { kod: "kota", hak: 60 });
  assert.equal(cagrilar.akis, 0);
});

test("400/403/503: geçersiz gövde, başka köken ve depo yokluğu da akış kurmaz", async () => {
  const { isle, cagrilar } = kur({ depo: false });
  assert.equal((await isle(istek({ sorgu: "ab" }))).status, 400);
  assert.equal((await isle(new Request("http://x/", { method: "POST", body: "{" }))).status, 400);
  assert.equal((await isle(istek({ sorgu: "hemşirelik" }))).status, 503);
  const baskaKoken = ucNoktaKur({ ...({} as UcNoktaBagimliliklari), ayniKoken: () => false });
  assert.equal((await baskaKoken(istek({ sorgu: "hemşirelik" }))).status, 403);
  assert.equal(cagrilar.akis, 0);
});

async function satirlar(y: Response): Promise<AramaOlayi[]> {
  const metin = await y.text();
  return metin.trim().split("\n").map((s) => JSON.parse(s) as AramaOlayi);
}

test("200: geçerli abonelik ve hakla akış NDJSON olarak döner, günlük yazılır", async () => {
  const { isle, cagrilar } = kur();
  const y = await isle(istek({ sorgu: "hemşirelik öğrencileri" }));
  assert.equal(y.status, 200);
  assert.equal(y.headers.get("content-type"), "application/x-ndjson; charset=utf-8");
  assert.equal(y.headers.get("cache-control"), "private, no-store");
  const o = await satirlar(y);
  assert.deepEqual(o.map((x) => x.tur), ["durum", "bitti"]);
  assert.deepEqual([cagrilar.akis, cagrilar.hak, cagrilar.gunluk], [1, 1, 1]);
  assert.deepEqual(cagrilar.akisGirdisi, { baslangicSayfasi: 1, gorulen: [] });
});

test("kontrollü devam: aynı hak kapısı, sayfa ve gösterilen yayınlar akışa geçer; geçersiz devam reddedilir", async () => {
  const { isle, cagrilar } = kur();
  await (await isle(istek({ sorgu: "hemşirelik öğrencileri" }))).text();
  const y = await isle(istek({ sorgu: "hemşirelik öğrencileri", devam: { sayfa: 4, gosterilen: ["doi:10.1234/a", "openalex:W12"] } }));
  assert.equal(y.status, 200);
  await y.text();
  assert.equal(cagrilar.hak, 2);
  assert.deepEqual(cagrilar.akisGirdisi, { baslangicSayfasi: 4, gorulen: ["doi:10.1234/a", "openalex:W12"] });
  assert.equal(devamCoz({ sayfa: 1, gosterilen: [] }), "gecersiz");
  assert.equal(devamCoz({ sayfa: 10, gosterilen: [] }), "gecersiz");
  assert.equal(devamCoz({ sayfa: 2, gosterilen: ["https://kotu"] }), "gecersiz");
  assert.equal(devamCoz({ sayfa: 2, gosterilen: Array.from({ length: 101 }, (_, i) => `openalex:W${i}`) }), "gecersiz");
  assert.equal((await isle(istek({ sorgu: "hemşirelik", devam: { sayfa: 99, gosterilen: [] } }))).status, 400);
});
