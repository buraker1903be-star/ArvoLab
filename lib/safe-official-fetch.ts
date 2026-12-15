import { isIP } from "node:net";
import { resolve4, resolve6 } from "node:dns/promises";

/*
  IPv4 eşlemeli IPv6 adresini ("::ffff:127.0.0.1", "::ffff:7f00:1",
  "0:0:0:0:0:ffff:10.0.0.1") IPv4 karşılığına çevirir; değilse null.

  Neden gerekli: IPv6 dalı metin önekine bakıyordu ve bu biçimler "fc/fd/
  fe8…" öneklerinin hiçbiriyle başlamadığı için DENETİMDEN TÜMDEN
  GEÇİYORDU. ::ffff:127.0.0.1 doğrudan loopback demek; süzgecin varlık
  sebebi olan adresi süzemiyordu.
*/
function ipv4Eslemeli(deger: string): string | null {
  const parcalar = deger.toLowerCase().split(":").filter((parca) => parca !== "");
  const ffff = parcalar.indexOf("ffff");
  if (ffff === -1) return null;
  // "ffff"ten önce yalnızca sıfır grupları olmalı; "2001:ffff::1" eşlemeli değildir.
  if (parcalar.slice(0, ffff).some((parca) => parseInt(parca, 16) !== 0)) return null;
  const kalan = parcalar.slice(ffff + 1);
  if (kalan.length === 1 && isIP(kalan[0]) === 4) return kalan[0];
  if (kalan.length === 2) {
    const [ust, alt] = kalan.map((parca) => parseInt(parca, 16));
    if ([ust, alt].every((sayi) => Number.isInteger(sayi) && sayi >= 0 && sayi <= 0xffff)) {
      return [ust >> 8, ust & 0xff, alt >> 8, alt & 0xff].join(".");
    }
  }
  return null;
}

/**
 * Adres iç ağa mı çıkıyor? SSRF süzgecinin çekirdeği.
 *
 * Dışa aktarılıyor çünkü sınanabilmeli: bir güvenlik sınırının testsiz
 * durması, süzgecin açık olduğunu ancak kötüye kullanıldığında öğrenmek
 * demek. Testi tests/unit/safe-official-fetch.test.ts.
 */
export function isPrivateAddress(address: string): boolean {
  const eslemeli = isIP(address) === 6 ? ipv4Eslemeli(address) : null;
  const hedef = eslemeli ?? address;

  if (isIP(hedef) === 4) {
    const [a, b] = hedef.split(".").map(Number);
    return (
      a === 10 || a === 127 || a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      // RFC 6598 (100.64/10): operatör düzeyi NAT. Bulut sağlayıcıları iç
      // servisleri burada tutabiliyor; süzgeçte yoktu.
      (a === 100 && b >= 64 && b <= 127) ||
      // IETF ayrılmış (192.0.0/24) ve kıyaslama (198.18/15) blokları.
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19)) ||
      // Belgeleme blokları (TEST-NET-2/3, RFC 5737): genel ağda olmamalı (Faz 1B).
      (a === 198 && b === 51 && hedef.split(".")[2] === "100") ||
      (a === 203 && b === 0 && hedef.split(".")[2] === "113") ||
      a >= 224
    );
  }

  const value = hedef.toLowerCase();
  if (value === "::1" || value === "::" || value.startsWith("fc") ||
    value.startsWith("fd") || value.startsWith("fe8") || value.startsWith("fe9") ||
    value.startsWith("fea") || value.startsWith("feb") || value.startsWith("ff")) return true;
  return ipv6AyrilmisMi(value);
}

/*
  IPv6'yı sekiz 16 bitlik gruba açar ("2002::1" → [0x2002,0,0,0,0,0,0,1]).
  Metin önekine bakmak ("2002:" ile başlıyor mu) "2002:0::" ve "2002::"
  gibi yazımlarda tutarlı ama "64:ff9b::" ile "0064:ff9b::" farklı
  görünür; gruplara açınca yazım farkı kalmaz. Geçersizse null.
*/
function ipv6Gruplari(deger: string): number[] | null {
  let metin = deger.split("%")[0];
  // Sondaki gömülü IPv4 ("::1.2.3.4") iki gruba çevrilir.
  const v4 = metin.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (v4) {
    const p = v4[1].split(".").map(Number);
    if (p.some((n) => !(n >= 0 && n <= 255))) return null;
    metin = metin.slice(0, -v4[1].length) + `${((p[0] << 8) | p[1]).toString(16)}:${((p[2] << 8) | p[3]).toString(16)}`;
  }
  const [bas, son, fazla] = metin.split("::");
  if (fazla !== undefined) return null;
  const parca = (s: string | undefined) => (s ? s.split(":").map((g) => parseInt(g, 16)) : []);
  const a = parca(bas);
  const b = parca(son);
  const eksik = 8 - a.length - b.length;
  if (son === undefined ? a.length !== 8 : eksik < 0) return null;
  const gruplar = [...a, ...Array(son === undefined ? 0 : eksik).fill(0), ...b];
  return gruplar.length === 8 && gruplar.every((g) => Number.isInteger(g) && g >= 0 && g <= 0xffff) ? gruplar : null;
}

/*
  Faz 1A denetiminde süzgeçte olmadığı görülen IPv6 blokları (Verified
  Sources, Faz 1B, 15.12.2026). Hepsi bir IPv4 adresini IPv6 içine
  gömerek ya da tünelleyerek İÇ AĞA ulaşmanın yolları ya da genel ağda
  hiç bulunmaması gereken bloklar:
    64:ff9b::/96 ve 64:ff9b:1::/48 (NAT64): ağ geçidi gömülü IPv4'e
      (ör. 64:ff9b::a9fe:a9fe = 169.254.169.254) bağlanır;
    2002::/16 (6to4) ve 2001:0::/32 (Teredo): gömülü IPv4'e tünel;
    ::/96 (IPv4 uyumlu, kullanımdan kalkmış): ::127.0.0.1 gibi;
    2001:db8::/32 (belgeleme), 100::/64 (atma), fec0::/10 (eski yerel).
*/
function ipv6AyrilmisMi(deger: string): boolean {
  const g = ipv6Gruplari(deger);
  if (!g) return isIP(deger) === 6; // çözülemeyen ama geçerli sayılan biçim: güvenli tarafta kal
  if (g[0] === 0x64 && g[1] === 0xff9b && (g.slice(2, 6).every((x) => x === 0) || g[2] === 1)) return true;
  if (g[0] === 0x2002) return true;
  if (g[0] === 0x2001 && g[1] === 0) return true;
  if (g[0] === 0x2001 && g[1] === 0xdb8) return true;
  if (g.slice(0, 6).every((x) => x === 0)) return true;
  if (g[0] === 0x100 && g.slice(1, 4).every((x) => x === 0)) return true;
  if ((g[0] & 0xffc0) === 0xfec0) return true;
  return false;
}

/**
 * Adresin BİÇİM denetimi: şema, kimlik bilgisi, port ve .edu.tr soneki.
 * Ad çözümlemesi yapmaz, ağa hiç çıkmaz.
 *
 * Dışa aktarılıyor çünkü sınanabilmeli. Süzgecin ilk hattı burası ve
 * testsizdi: sondaki noktayı kırpma (bir atlatma yolu: "x.edu.tr.") ve
 * kimlik bilgisi reddi ("https://x.edu.tr@baskasi.com" — klasik oltalama
 * biçimi; ham metinde .edu.tr GEÇİYOR ama makine adı başkası) gibi
 * kararların gerileme testi yoktu.
 */
export function resmiAdresBicimi(rawUrl: string): URL {
  const url = new URL(rawUrl);
  /*
    Sondaki nokta kırpılır: "x.edu.tr." geçerli bir FQDN ve DNS'te aynı adı
    çözer ama endsWith(".edu.tr") ile eşleşmez — kırpılmazsa süzgeci
    atlatırdı.
  */
  const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
  if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) {
    throw new Error("Kılavuz kaynağı standart HTTPS kullanmalıdır.");
  }
  if (!(hostname === "edu.tr" || hostname.endsWith(".edu.tr"))) {
    throw new Error("Otomatik tarama yalnızca resmî .edu.tr kaynaklarında çalışır.");
  }
  return url;
}

/*
  BİLİNEN SINIR — ad çözümlemesi iki kez yapılıyor.

  Burada adres çözülüp IP'leri denetleniyor, ardından fetch adı KENDİSİ
  yeniden çözüyor. Aradaki pencerede DNS farklı bir yanıt verirse (DNS
  rebinding) denetim genel bir IP görür, istek iç ağa gidebilir.

  Kapatmanın yolu çözülmüş IP'yi isteğe sabitlemek (undici Agent'ının
  connect.lookup'ı); Node undici'yi dışa açmadığı için bu ayrı bir bağımlılık
  ve kendi riskleri olan bir değişiklik demek. Şimdilik kabul edilen sebep:
  saldırganın bir .edu.tr adının DNS'ini yönetmesi gerekiyor ve .edu.tr
  nic.tr tarafından yalnızca yükseköğretim kurumlarına veriliyor — eşik "bir
  üniversitenin ad sunucusunu ele geçirmek".

  Değiştirilecekse gerekçesi bu paragrafın yerine yazılmalı.
*/
async function assertOfficialUrl(rawUrl: string): Promise<URL> {
  const url = resmiAdresBicimi(rawUrl);
  const hostname = url.hostname.toLowerCase().replace(/\.$/, "");

  /*
    DNS çözümlemesinin zaman aşımı YOKTU ve iki sorgu ardışık çalışıyordu.
    Node'un çözümleyicisi yanıtsız bir ad sunucusunda uzun süre yeniden
    deniyor; tek bir tanımsız alt alan adı dakikalarca bekletebiliyor.

    Canlıda ölçüldü: bir üniversitenin taraması 964 saniye sürdü (gece
    cron'unun TOPLAM bütçesi 300 saniye). Alt alan adı yoklaması yapan
    keşif, tanımsız adlarla dolu olduğu için bu tuzağa tam oturuyor.

    İki sorgu paralel çalışır ve süre sınırlıdır; cevap gelmezse ad
    çözümlenememiş sayılır.
  */
  const addresses = await Promise.race([
    Promise.all([resolve4(hostname).catch(() => []), resolve6(hostname).catch(() => [])]).then(
      ([dort, alti]) => [...dort, ...alti],
    ),
    new Promise<string[]>((coz) => setTimeout(() => coz([]), 5_000)),
  ]);
  if (!addresses.length || addresses.some(isPrivateAddress)) {
    throw new Error("Kaynak adresi güvenli bir genel ağ adresine çözümlenemedi.");
  }
  return url;
}

/*
  Kaynak dosyalar sınırsız okunmaz.

  Eskiden indirilen her şey doğrudan arrayBuffer()'a alınıyordu: ne
  Content-Length bakılıyor ne de akış kesiliyordu. Resmî bir sitedeki 400
  MB'lık taranmış bir kılavuz (Türkiye'de sık), gece çalışan cron'u belleğe
  boğup istegi düşürürdü — üstelik o dosyadan işe yarar metin de çıkmazdı.

  Sınır aşılırsa indirme KESİLİR ve hata verilir; yarım okunan dosyadan
  kural çıkarmak, eksik kuralı doğruymuş gibi kaydetmek olurdu.
*/
export const EN_FAZLA_KAYNAK_BAYT = 40 * 1024 * 1024;

/*
  Boyut sınırı aşıldı. Ayrı sınıf, çünkü çağıran (lib/guvenli-indir.ts) bunu
  "karşı tarafın sonucu" diye sınıflıyor ve bunu metne bakmadan yapabilmeli:
  okuma sırasındaki herhangi bir hatayı aynı kefeye koymak, bizim bir
  programlama hatamızı "kaynağa erişilemedi" diye örterdi. Hâlâ bir Error;
  mesajı ve öteki çağıranların (guideline-scan) davranışı değişmedi.
*/
export class BoyutSiniriHatasi extends Error {
  constructor(mesaj: string) {
    super(mesaj);
    this.name = "BoyutSiniriHatasi";
  }
}

export async function kaynagiOku(response: Response, enFazla = EN_FAZLA_KAYNAK_BAYT): Promise<ArrayBuffer> {
  // Sunucu boyutu bildiriyorsa hiç indirmeden reddedilir.
  const bildirilen = Number(response.headers.get("content-length") ?? "");
  if (Number.isFinite(bildirilen) && bildirilen > enFazla) {
    throw new BoyutSiniriHatasi(`Kaynak dosya çok büyük (${Math.round(bildirilen / 1024 / 1024)} MB); en fazla ${Math.round(enFazla / 1024 / 1024)} MB okunur.`);
  }

  // Content-Length yoksa ya da yanlışsa akış sayılarak okunur.
  if (!response.body) return response.arrayBuffer();
  const reader = response.body.getReader();
  const parcalar: Uint8Array[] = [];
  let toplam = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      toplam += value.byteLength;
      if (toplam > enFazla) {
        await reader.cancel();
        throw new BoyutSiniriHatasi(`Kaynak dosya çok büyük; en fazla ${Math.round(enFazla / 1024 / 1024)} MB okunur.`);
      }
      parcalar.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const tampon = new Uint8Array(toplam);
  let konum = 0;
  for (const parca of parcalar) {
    tampon.set(parca, konum);
    konum += parca.byteLength;
  }
  return tampon.buffer;
}

/*
  HTML sayfaları (site haritası, arama sonucu, YÖK dizini) için daha dar bir
  sınır: bunlar metin belgesidir, onlarca MB olmaları beklenmez. Site haritası
  dizinleri istisnai olarak büyüyebildiği için sınır yine de cömert.
*/
export async function metniOku(response: Response, enFazla = 8 * 1024 * 1024): Promise<string> {
  return new TextDecoder().decode(await kaynagiOku(response, enFazla));
}

/*
  Zaman aşımı çağırana bırakıldı: kılavuz dosyası indirmek (büyük PDF)
  ile site haritası okumak aynı sabrı hak etmiyor. Site haritası taraması
  üniversite başına onlarca istek yapıyor; her birine 30 saniye vermek,
  tek yavaş sunucunun gece turunu yemesi demek.
*/
export type Dogrulayicilar = { etag?: string | null; lastModified?: string | null };

export async function fetchOfficialSource(
  rawUrl: string,
  secenek?: { zamanAsimiMs?: number; dogrulayicilar?: Dogrulayicilar; yonlendirmeyiIzleme?: boolean },
): Promise<Response> {
  /*
    Koşullu istek başlıkları. Sunucudan geldiği gibi geri gönderilir:
    ETag tırnaklı ve W/ önekli olabiliyor, Last-Modified HTTP tarih
    biçiminde — ikisi de yorumlanmadan taşınmalı.
  */
  const kosulBasliklari: Record<string, string> = {};
  if (secenek?.dogrulayicilar?.etag) kosulBasliklari["If-None-Match"] = secenek.dogrulayicilar.etag;
  if (secenek?.dogrulayicilar?.lastModified) kosulBasliklari["If-Modified-Since"] = secenek.dogrulayicilar.lastModified;

  let current = await assertOfficialUrl(rawUrl);
  for (let redirects = 0; redirects <= 4; redirects += 1) {
    const response = await fetch(current, {
      redirect: "manual",
      signal: AbortSignal.timeout(secenek?.zamanAsimiMs ?? 30_000),
      headers: { "User-Agent": "ArvoLab-Guideline-Monitor/1.0", ...kosulBasliklari },
    });
    if (![301, 302, 303, 307, 308].includes(response.status)) return response;
    // Çağıran yönlendirmenin KENDİSİYLE ilgileniyorsa ham yanıt döner.
    if (secenek?.yonlendirmeyiIzleme) return response;
    const location = response.headers.get("location");
    if (!location) throw new Error("Kaynak geçersiz bir yönlendirme döndürdü.");
    current = await assertOfficialUrl(new URL(location, current).toString());
  }
  throw new Error("Kaynak çok fazla yönlendirme yaptı.");
}
