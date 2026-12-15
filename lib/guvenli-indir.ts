import { isIP } from "node:net";
import http from "node:http";
import https from "node:https";
import { Readable } from "node:stream";
import type { LookupFunction } from "node:net";
import { resolve4, resolve6 } from "node:dns/promises";
import { BoyutSiniriHatasi, isPrivateAddress, kaynagiOku } from "./safe-official-fetch";

/*
  GENEL AĞDAN GÜVENLİ İNDİRME: açık erişimli kaynak PDF'leri (arXiv,
  kurum arşivleri, dergi siteleri).

  safe-official-fetch.ts yalnızca .edu.tr'ye izin veriyor (kılavuz
  taraması); kaynak PDF'leri her yerde olabilir. Bu yüzden ad sınırı yok,
  ama SSRF süzgeci aynı:
    - yalnızca http(s), kimlik bilgisi ve standart dışı port yok;
    - ad çözülür, iç ağ adresine çıkan istek yapılmaz;
    - yönlendirmeler OTOMATİK izlenmez: her adımda adres yeniden
      denetlenir (genel bir sunucunun 302 ile 169.254.169.254'e
      göndermesi klasik yol), en fazla 5 adım;
    - süre ve boyut sınırlı.

  DNS SABİTLEME (Verified Sources, Faz 1B, 15.12.2026). Eskiden ad önce
  burada çözülüp denetleniyor, sonra fetch adı KENDİSİ yeniden çözüyordu:
  aradaki pencerede DNS farklı bir yanıt verirse (DNS rebinding) denetim
  genel bir IP görür, bağlantı iç ağa giderdi (Faz 1A §8). Artık istek
  node:http(s) ile yapılır ve bağlantının `lookup`'ı bizim çözümleyicimiz:
  ad TEK KEZ çözülür, adreslerin hepsi denetlenir ve soket tam o
  denetlenmiş IP'ye açılır. TLS ad doğrulaması (SNI, sertifika) yine
  URL'deki ada göre yapılır. Ek savunma: soket bağlandığında uzak adres
  bir kez daha süzgeçten geçer.

  Diğer Faz 1B düzeltmeleri:
    - HTTPS'ten HTTP'ye yönlendirme reddedilir (araya giren biri içeriği
      değiştirebilir);
    - sıkıştırma istenmez (Accept-Encoding: identity): boyut sınırı
      ağdan gelen bayta uygulanır, açılmış bir sıkıştırma bombasına değil;
    - çağıranın sinyali (süre bütçesi) isteği GERÇEKTEN iptal eder;
    - hata, karşı tarafın HTTP durumunu ve Retry-After başlığını taşır
      (429/503'te bekleme politikası çağıranda).
*/

const ZAMAN_ASIMI_MS = 20_000;
const EN_FAZLA_YONLENDIRME = 5;
const DNS_SURESI_MS = 5_000;

/*
  YALNIZCA ASCII. HTTP başlıkları ByteString (Latin-1) olmak zorunda; Node'un
  fetch'i başlıkları kurarken Türkçe karakterde (ğ = 287) TypeError fırlatıyor
  ve istek ağa hiç çıkmıyor. Eskiden (15.11.2026'ya kadar) burada "akademik
  kaynak doğrulama" yazıyordu: açık erişimli HİÇBİR PDF otomatik inmiyor,
  hepsi sessizce "indirilemedi" görünüyordu. Aynı tuzak lib/doi.ts'te
  belgeli (CROSSREF_USER_AGENT). tests/unit/guvenli-indir-baslik.test.ts
  başlıkları gerçek `new Headers(...)`'tan geçirerek sabitliyor.
*/
export const INDIRME_KULLANICI_AJANI = "ArvoLab/1.0 (academic source verification; https://arvolab.app)";

export type IndirmeNedeni = "guvenlik" | "guvensiz_yonlendirme" | "http" | "ag" | "zaman" | "boyut" | "yonlendirme";

/*
  KARŞI TARAFIN SONUCU olan hata: adres genel ağa çıkmıyor, sunucu
  reddetti, zaman aşımı, bağlantı kurulamadı, sınır aşıldı. Öğrenciye
  "kendiniz yükleyin" denir. Bu sınıfın DIŞINDA kalan her hata (örneğin
  kodun kendisindeki bir TypeError) BİZİM sorunumuzdur ve öyle bildirilir
  (indirmeHatasiTuru): eskiden ikisi aynı "indirilemedi"ye düşüyordu ve bu
  yüzden yukarıdaki hata aylarca fark edilmedi.
*/
export class IndirmeHatasi extends Error {
  readonly neden: IndirmeNedeni | null;
  readonly httpDurum: number | null;
  readonly retryAfter: string | null;
  /** Hatanın geldiği adres (yönlendirme sonrası olabilir): bekletme bu alan adına yazılır. */
  readonly adres: string | null;
  constructor(mesaj: string, ayrinti: { neden?: IndirmeNedeni; httpDurum?: number; retryAfter?: string | null; adres?: string | null } = {}) {
    super(mesaj);
    this.name = "IndirmeHatasi";
    this.neden = ayrinti.neden ?? null;
    this.httpDurum = ayrinti.httpDurum ?? null;
    this.retryAfter = ayrinti.retryAfter ?? null;
    this.adres = ayrinti.adres ?? null;
  }
}

/** "erisim": karşı taraf ya da ağ; "beklenmeyen": bizim tarafımızda bir hata. */
export function indirmeHatasiTuru(hata: unknown): "erisim" | "beklenmeyen" {
  return hata instanceof IndirmeHatasi ? "erisim" : "beklenmeyen";
}

/*
  Ağ hatası, zaman aşımı ve iptal karşı tarafın sonucudur. fetch'in
  "fetch failed" TypeError'ı taşıma katmanı bir fetch taklidiyse (testler)
  hâlâ gelebilir. Başka her TypeError (başlık kurulamadı, geçersiz seçenek)
  bizim hatamızdır ve olduğu gibi fırlar.
*/
function agHatasiMi(hata: unknown): boolean {
  if (hata instanceof Error && (hata.name === "TimeoutError" || hata.name === "AbortError")) return true;
  return hata instanceof TypeError && hata.message === "fetch failed";
}

/*
  GÖVDE OKUNURKEN gelen hatalardan yalnızca bilinenler karşı tarafın
  sonucudur: boyut sınırı (BoyutSiniriHatasi), zaman aşımı/iptal ve
  bağlantının aktarım ortasında kopması (undici: TypeError "terminated";
  node:http: ECONNRESET / "aborted"). Eskiden (P52-0'ın ilk hâli, 80ce935)
  okuma sırasındaki HER hata "erisim"e çevriliyordu; kaynagiOku'daki bir
  programlama hatası (TypeError, RangeError…) "kaynağa erişilemedi"
  görünürdü. Başka her hata olduğu gibi fırlar ve "beklenmeyen" sayılır.
*/
function govdeOkumaKarsiTarafMi(hata: unknown): boolean {
  if (hata instanceof BoyutSiniriHatasi || hata instanceof IndirmeHatasi || agHatasiMi(hata)) return true;
  if (hata instanceof TypeError && hata.message === "terminated") return true;
  const kod = (hata as { code?: unknown } | null)?.code;
  return kod === "ECONNRESET" || kod === "ERR_STREAM_PREMATURE_CLOSE" || (hata instanceof Error && hata.message === "aborted");
}

/** Taşıma katmanı: fetch imzası. Varsayılanı DNS'i sabitleyen node:http(s) (aşağıda). */
export type Tasima = (url: URL, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<Response>;

export type IndirmeSecenegi = {
  /** Çağıranın sinyali: süre bütçesi dolunca istek ve gövde okuması iptal edilir. */
  sinyal?: AbortSignal;
  /** Bu indirmenin üst süresi (ms); verilmezse 20 sn. Kalan bütçeden büyük olmamalı. */
  sureMs?: number;
  /**
   * Her istekten (ilk istek ve HER yönlendirme adımı) önce çağrılır.
   * Faz 1B.1: yönlendirmenin hedef alan adı da hız sınırından ve
   * bekletmeden geçsin diye (motor AlanSinirlayici.istekIzni'ni verir).
   * Fırlatırsa istek gönderilmez ve hata olduğu gibi yukarı çıkar.
   */
  adimOncesi?: (url: URL) => Promise<void>;
  /**
   * YALNIZCA TESTLER İÇİN: çözümleyici, iç ağ yüklemi, port serbestliği ve
   * taşıma katmanı. Uygulama kodu bunları vermez; adresler kullanıcıdan
   * değil dizin kayıtlarından gelir ama süzgeç yine de devre dışı
   * bırakılamamalı — bu yüzden üretimde bu alan yok sayılır.
   */
  _test?: { cozumle?: (ad: string) => Promise<string[]>; icAgMi?: (adres: string) => boolean; portSerbest?: boolean; tasima?: Tasima };
};

const testSecenegi = (s: IndirmeSecenegi | undefined) => (process.env.NODE_ENV === "production" ? undefined : s?._test);

async function varsayilanCozumle(ad: string): Promise<string[]> {
  return Promise.race([
    Promise.all([resolve4(ad).catch(() => []), resolve6(ad).catch(() => [])]).then(([d, a]) => [...d, ...a]),
    new Promise<string[]>((coz) => setTimeout(() => coz([]), DNS_SURESI_MS).unref?.()),
  ]);
}

function bicimDenetimi(url: URL, portSerbest: boolean): string {
  if (!/^https?:$/.test(url.protocol) || url.username || url.password) throw new IndirmeHatasi("Desteklenmeyen adres.", { neden: "guvenlik" });
  if (!portSerbest && url.port && url.port !== "80" && url.port !== "443") throw new IndirmeHatasi("Standart dışı port.", { neden: "guvenlik" });
  const ad = url.hostname.toLowerCase().replace(/\.$/, "").replace(/^\[|\]$/g, "");
  if (ad === "localhost" || ad.endsWith(".localhost") || ad.endsWith(".internal") || ad.endsWith(".local")) {
    throw new IndirmeHatasi("İç ağ adresi.", { neden: "guvenlik" });
  }
  return ad;
}

/*
  DNS'i sabitleyen taşıma. `lookup` Node'un bağlantı kurarken çağırdığı
  çözümleyici: adresleri denetler, iç ağa çıkan TEK bir adres varsa
  bağlantıyı hiç kurmaz, aksi hâlde soketi ilk adrese açar. Ad IP ise
  Node lookup'ı çağırmaz; o yüzden IP adresi istekten önce denetlenir.
*/
function sabitlenmisTasima(cozumle: (ad: string) => Promise<string[]>, icAgMi: (a: string) => boolean): Tasima {
  return (url, init) =>
    new Promise<Response>((coz, ret) => {
      const ad = url.hostname.replace(/^\[|\]$/g, "");
      if (isIP(ad) && icAgMi(ad)) return ret(new IndirmeHatasi("İç ağ adresi.", { neden: "guvenlik" }));
      const lookup: LookupFunction = (hostname, secenek, geri) => {
        cozumle(hostname).then(
          (adresler) => {
            if (!adresler.length) return geri(new IndirmeHatasi("Adres genel ağa çözümlenemedi.", { neden: "guvenlik" }), "", 4);
            if (adresler.some(icAgMi)) return geri(new IndirmeHatasi("Adres iç ağa çözümleniyor.", { neden: "guvenlik" }), "", 4);
            const adres = adresler[0];
            const aile = isIP(adres) || 4;
            if ((secenek as { all?: boolean }).all) (geri as unknown as (e: null, a: { address: string; family: number }[]) => void)(null, [{ address: adres, family: aile }]);
            else geri(null, adres, aile);
          },
          (e: unknown) => geri(e as NodeJS.ErrnoException, "", 4),
        );
      };
      const modul = url.protocol === "https:" ? https : http;
      const istek = modul.request(url, { method: "GET", headers: init.headers, lookup, agent: false, signal: init.signal }, (yanit) => {
        const basliklar = new Headers();
        for (const [ad, deger] of Object.entries(yanit.headers)) {
          if (deger === undefined) continue;
          for (const d of Array.isArray(deger) ? deger : [deger]) basliklar.append(ad, d);
        }
        const durum = yanit.statusCode ?? 0;
        const govdesiz = durum === 204 || durum === 205 || durum === 304;
        if (govdesiz) yanit.resume();
        try {
          coz(new Response(govdesiz ? null : (Readable.toWeb(yanit) as ReadableStream<Uint8Array>), { status: durum, headers: basliklar }));
        } catch {
          yanit.destroy();
          ret(new IndirmeHatasi(`Geçersiz yanıt durumu (${durum}).`, { neden: "http", httpDurum: durum }));
        }
      });
      istek.on("socket", (soket) => {
        soket.once("connect", () => {
          const uzak = soket.remoteAddress ?? "";
          if (!uzak || icAgMi(uzak)) istek.destroy(new IndirmeHatasi("Bağlantı iç ağa açıldı.", { neden: "guvenlik" }));
        });
      });
      istek.on("error", (e: Error & { code?: string }) => {
        if (e instanceof IndirmeHatasi || agHatasiMi(e)) return ret(e);
        // Başlık geçersiz (ERR_INVALID_CHAR) gibi BİZİM hatalarımız olduğu gibi fırlar.
        if (e.code && /^ERR_(INVALID|HTTP_INVALID)/.test(e.code)) return ret(e);
        ret(new IndirmeHatasi(e.message || "Bağlantı kurulamadı.", { neden: "ag" }));
      });
      istek.end();
    });
}

/** Adresi indirir; iç ağa giden, sınırı aşan ya da başarısız istek hata fırlatır. */
export async function guvenliIndir(
  adres: string,
  enFazlaBayt: number,
  secenek?: IndirmeSecenegi,
): Promise<{ bayt: Uint8Array; sonAdres: string; tur: string | null; durum: number }> {
  const test = testSecenegi(secenek);
  const icAgMi = test?.icAgMi ?? isPrivateAddress;
  const tasima = test?.tasima ?? sabitlenmisTasima(test?.cozumle ?? varsayilanCozumle, icAgMi);
  let url = new URL(adres);
  const sure = Math.min(secenek?.sureMs ?? ZAMAN_ASIMI_MS, ZAMAN_ASIMI_MS);
  if (sure <= 0) throw new IndirmeHatasi("Zaman aşımı.", { neden: "zaman" });
  const sinyal = secenek?.sinyal ? AbortSignal.any([secenek.sinyal, AbortSignal.timeout(sure)]) : AbortSignal.timeout(sure);
  for (let adim = 0; adim <= EN_FAZLA_YONLENDIRME; adim++) {
    bicimDenetimi(url, Boolean(test?.portSerbest));
    if (test?.tasima) {
      // Taklit taşımada lookup yok: ad (IP ise) burada denetlenir.
      const ad = url.hostname.replace(/^\[|\]$/g, "");
      if (isIP(ad) && icAgMi(ad)) throw new IndirmeHatasi("İç ağ adresi.", { neden: "guvenlik" });
    }
    if (sinyal.aborted) throw new IndirmeHatasi("Zaman aşımı.", { neden: "zaman" });
    if (secenek?.adimOncesi) await secenek.adimOncesi(url);
    let yanit: Response;
    try {
      yanit = await tasima(url, {
        signal: sinyal,
        headers: {
          Accept: "application/pdf,*/*;q=0.5",
          "Accept-Encoding": "identity",
          "User-Agent": INDIRME_KULLANICI_AJANI,
        },
      });
    } catch (hata) {
      if (hata instanceof IndirmeHatasi) throw hata;
      if (agHatasiMi(hata)) throw new IndirmeHatasi(hata instanceof Error ? hata.message : "Bağlantı kurulamadı.", { neden: hata instanceof Error && hata.name === "TimeoutError" ? "zaman" : "ag" });
      throw hata;
    }
    if (yanit.status >= 300 && yanit.status < 400) {
      void yanit.body?.cancel().catch(() => undefined);
      const hedef = yanit.headers.get("location");
      if (!hedef) throw new IndirmeHatasi("Boş yönlendirme.", { neden: "yonlendirme" });
      const sonraki = new URL(hedef, url);
      if (url.protocol === "https:" && sonraki.protocol === "http:") {
        throw new IndirmeHatasi("HTTPS'ten HTTP'ye yönlendirme reddedildi.", { neden: "guvensiz_yonlendirme" });
      }
      url = sonraki;
      continue;
    }
    if (!yanit.ok) {
      void yanit.body?.cancel().catch(() => undefined);
      throw new IndirmeHatasi(`HTTP ${yanit.status}`, { neden: "http", httpDurum: yanit.status, retryAfter: yanit.headers.get("retry-after"), adres: url.toString() });
    }
    let bayt: Uint8Array;
    try {
      bayt = new Uint8Array(await kaynagiOku(yanit, enFazlaBayt));
    } catch (hata) {
      if (govdeOkumaKarsiTarafMi(hata)) {
        throw new IndirmeHatasi(hata instanceof Error ? hata.message : "Dosya okunamadı.", { neden: hata instanceof BoyutSiniriHatasi ? "boyut" : sinyal.aborted ? "zaman" : "ag" });
      }
      throw hata;
    }
    return { bayt, sonAdres: url.toString(), tur: yanit.headers.get("content-type"), durum: yanit.status };
  }
  throw new IndirmeHatasi("Çok fazla yönlendirme.", { neden: "yonlendirme" });
}
