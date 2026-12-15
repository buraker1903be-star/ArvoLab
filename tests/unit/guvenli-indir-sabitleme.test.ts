import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { guvenliIndir, IndirmeHatasi, type Tasima } from "@/lib/guvenli-indir";
import { isPrivateAddress } from "@/lib/safe-official-fetch";

/*
  GÜVENLİ İNDİRME, GERÇEK SOKET — Faz 1B kabul senaryoları B19, B20, B21.
  Yerel bir HTTP sunucusu 127.0.0.1'de dinler. Sunucuya ulaşabilmek için
  testte "iç ağ" tanımı daraltılır: 127.0.0.1 "genel" sayılır, 10/8,
  127.0.0.2 ve 169.254/16 "iç". Çözümleyici de enjekte edilir; böylece
  DNS rebinding (ilk çözümleme genel, ikincisi iç) gerçek bir bağlantıyla
  sınanır. Üretimde bu seçenekler yok sayılır (NODE_ENV=production).
*/

const testIcAg = (a: string) => a.startsWith("10.") || a === "127.0.0.2" || a.startsWith("169.254.");

type Kayit = { yollar: string[] };
async function sunucu(isle: (yol: string, yanit: import("node:http").ServerResponse) => void): Promise<{ s: Server; port: number; kayit: Kayit }> {
  const kayit: Kayit = { yollar: [] };
  const s = createServer((istek, yanit) => {
    kayit.yollar.push(istek.url ?? "");
    isle(istek.url ?? "", yanit);
  });
  await new Promise<void>((c) => s.listen(0, "127.0.0.1", c));
  return { s, port: (s.address() as AddressInfo).port, kayit };
}
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");

async function guvenlikHatasi(p: Promise<unknown>, neden = "guvenlik") {
  await assert.rejects(p, (e: unknown) => e instanceof IndirmeHatasi && e.neden === neden);
}

test("B19 — özel/ayrılmış adreslere istek engellenir (IP sabiti, IPv6 gömülü IPv4, ad çözümlemesi)", async () => {
  for (const ip of ["127.0.0.1", "10.0.0.1", "169.254.169.254", "192.168.1.1", "100.64.0.1", "0.0.0.0", "198.51.100.7", "[::1]", "[::ffff:127.0.0.1]", "[64:ff9b::7f00:1]", "[2002:7f00:1::]", "[fd00::1]", "[fe80::1]"]) {
    await guvenlikHatasi(guvenliIndir(`http://${ip}/a.pdf`, 1000, { sureMs: 2000 }));
  }
  // Ad iç ağa çözümleniyorsa bağlantı hiç kurulmaz (gerçek isPrivateAddress ile).
  await guvenlikHatasi(guvenliIndir("http://ic.example/a.pdf", 1000, { sureMs: 2000, _test: { cozumle: async () => ["10.0.0.5"] } }));
  // Adreslerden yalnızca BİRİ iç ağdaysa da reddedilir (sıra fark etmez).
  await guvenlikHatasi(guvenliIndir("http://karma.example/a.pdf", 1000, { sureMs: 2000, _test: { cozumle: async () => ["93.184.216.34", "127.0.0.1"] } }));
  // Standart dışı port reddedilir (iç servis taraması).
  await guvenlikHatasi(guvenliIndir("http://pub.example:6379/a.pdf", 1000, { sureMs: 2000 }));
  assert.equal(isPrivateAddress("64:ff9b::808:808"), true); // NAT64 genel IPv4'ü de taşısa ayrılmış ön ek
});

test("B20 — DNS rebinding: ad bir kez çözülür ve soket o adrese sabitlenir; sonraki adım iç ağa dönerse engellenir", async () => {
  const { s, port, kayit } = await sunucu((yol, y) => {
    if (yol === "/yonlen") { y.writeHead(302, { location: `http://pub.test:${port}/a.pdf` }); return y.end(); }
    y.writeHead(200, { "content-type": "application/pdf" });
    y.end(PDF);
  });
  try {
    // 1) Tek istek: çözümleyici TAM BİR kez çağrılır (Node'un ikinci bir çözümlemesi yok) ve bağlantı genel adrese gider.
    let cagri = 0;
    const cozumle = async () => (cagri++ === 0 ? ["127.0.0.1"] : ["127.0.0.2"]);
    const r = await guvenliIndir(`http://pub.test:${port}/a.pdf`, 10_000, { sureMs: 3000, _test: { cozumle, icAgMi: testIcAg, portSerbest: true } });
    assert.deepEqual([cagri, r.durum, Buffer.from(r.bayt).subarray(0, 5).toString()], [1, 200, "%PDF-"]);
    // 2) Yönlendirme sonrası aynı ad yeniden çözülür; bu kez iç ağa dönüyor → ikinci istek hiç gönderilmez.
    let cagri2 = 0;
    const rebind = async () => (cagri2++ === 0 ? ["127.0.0.1"] : ["127.0.0.2"]);
    const once = kayit.yollar.length;
    await guvenlikHatasi(guvenliIndir(`http://pub.test:${port}/yonlen`, 10_000, { sureMs: 3000, _test: { cozumle: rebind, icAgMi: testIcAg, portSerbest: true } }));
    assert.deepEqual([cagri2, kayit.yollar.slice(once)], [2, ["/yonlen"]]);
    // 3) Soket bağlandığında uzak adres yeniden denetlenir: çözümleme denetimi atlansa bile iç ağa açılan bağlantı kesilir.
    let denetim = 0;
    const ikinciDenetimdeIc = (a: string) => a === "127.0.0.1" && denetim++ >= 1; // lookup'ta genel, connect'te iç
    await guvenlikHatasi(guvenliIndir(`http://pub.test:${port}/a.pdf`, 10_000, { sureMs: 3000, _test: { cozumle: async () => ["127.0.0.1"], icAgMi: ikinciDenetimdeIc, portSerbest: true } }));
  } finally {
    s.close();
  }
});

test("B21 — güvensiz yönlendirmeler engellenir: iç ağa, metadata servisine, iç ağa çözülen ada, döngü", async () => {
  const { s, port } = await sunucu((yol, y) => {
    const hedef: Record<string, string> = {
      "/ic": "http://10.0.0.1/a.pdf",
      "/metadata": "http://169.254.169.254/latest/meta-data/",
      "/ad": `http://ic.test:${port}/a.pdf`,
      "/dongu": "/dongu",
      "/bos": "",
    };
    if (yol in hedef) { y.writeHead(302, hedef[yol] ? { location: hedef[yol] } : {}); return y.end(); }
    y.writeHead(200, { "content-type": "application/pdf" });
    y.end(PDF);
  });
  const _test = { cozumle: async (ad: string) => (ad === "ic.test" ? ["127.0.0.2"] : ["127.0.0.1"]), icAgMi: testIcAg, portSerbest: true };
  try {
    await guvenlikHatasi(guvenliIndir(`http://pub.test:${port}/ic`, 10_000, { sureMs: 3000, _test }));
    await guvenlikHatasi(guvenliIndir(`http://pub.test:${port}/metadata`, 10_000, { sureMs: 3000, _test }));
    await guvenlikHatasi(guvenliIndir(`http://pub.test:${port}/ad`, 10_000, { sureMs: 3000, _test }));
    await guvenlikHatasi(guvenliIndir(`http://pub.test:${port}/dongu`, 10_000, { sureMs: 3000, _test }), "yonlendirme");
    await guvenlikHatasi(guvenliIndir(`http://pub.test:${port}/bos`, 10_000, { sureMs: 3000, _test }), "yonlendirme");
  } finally {
    s.close();
  }
});

test("B21 — HTTPS'ten HTTP'ye yönlendirme reddedilir; http→https izinli", async () => {
  const istenen: string[] = [];
  const tasima: Tasima = async (url) => {
    istenen.push(url.toString());
    if (url.pathname === "/indir") return new Response(null, { status: 301, headers: { location: "http://pub.example/a.pdf" } });
    if (url.protocol === "http:") return new Response(null, { status: 301, headers: { location: url.toString().replace("http:", "https:") } });
    return new Response(PDF, { status: 200, headers: { "content-type": "application/pdf" } });
  };
  await guvenlikHatasi(guvenliIndir("https://pub.example/indir", 10_000, { sureMs: 3000, _test: { tasima } }), "guvensiz_yonlendirme");
  assert.deepEqual(istenen, ["https://pub.example/indir"]);
  const r = await guvenliIndir("http://pub.example/a.pdf", 10_000, { sureMs: 3000, _test: { tasima } });
  assert.equal(r.sonAdres, "https://pub.example/a.pdf");
});

test("akış boyut sınırı: uzunluğu bildirilmeyen (chunked) gövde sınır aşılınca kesilir; süre sınırı gerçek iptal", async () => {
  const { s, port } = await sunucu((yol, y) => {
    if (yol === "/yavas") { y.writeHead(200, { "content-type": "application/pdf" }); y.write("%PDF-"); return; } // asla bitmez
    // Content-Length yok: boyut yalnızca okurken sayılarak anlaşılabilir.
    y.writeHead(200, { "content-type": "application/pdf" });
    for (let i = 0; i < 50; i++) y.write(Buffer.alloc(1_000, 0x41));
    y.end();
  });
  const _test = { cozumle: async () => ["127.0.0.1"], icAgMi: testIcAg, portSerbest: true };
  try {
    await guvenlikHatasi(guvenliIndir(`http://pub.test:${port}/buyuk`, 1_000, { sureMs: 3000, _test }), "boyut");
    const bas = Date.now();
    await guvenlikHatasi(guvenliIndir(`http://pub.test:${port}/yavas`, 1_000, { sureMs: 300, _test }), "zaman");
    assert.ok(Date.now() - bas < 1500);
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 100);
    await assert.rejects(guvenliIndir(`http://pub.test:${port}/yavas`, 1_000, { sureMs: 5000, sinyal: ac.signal, _test }), (e: unknown) => e instanceof IndirmeHatasi);
  } finally {
    s.closeAllConnections();
    s.close();
  }
});
