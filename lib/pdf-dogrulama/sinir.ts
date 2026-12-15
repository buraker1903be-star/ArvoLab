import { createHash } from "node:crypto";

/*
  ALAN ADI BAZLI HIZ SINIRI VE TEKRAR BİRLEŞTİRME (Verified Sources, Faz 1B,
  15.12.2026). Saf modül (paylaşımlı sayaç dışarıdan verilir); testi
  tests/unit/pdf-dogrulama-sinir.test.ts.

  NEDEN: Faz 1A ölçümünde DergiPark 5 ardışık indirmeden sonra HTTP 429
  döndü, AVESİS sunucuları 500, büyük yayıncılar 403. Eskiden indirme
  sırasında ne alan adı başına sınır ne de 429'a saygı vardı.

  İKİ KATMAN, çünkü Vercel'de her istek başka bir örnekte (lambda)
  çalışabilir ve yalnızca süreç belleğindeki sayaç örnekler arasında
  paylaşılmaz:
    1. SÜREÇ İÇİ: alan adı başına 1, toplam 4 eşzamanlı indirme; aynı
       adres için aynı anda gelen istekler tek indirmeyi bekler; 429/5xx
       sonrası alan adı bekletmesi ve 403 sonrası adres engeli bellekte.
    2. PAYLAŞIMLI (örnekler arası): mevcut public.rate_limit_hit sayacı
       (migration 20260924100002; Production'da var, yeni migration yok):
       alan adı başına dakikalık istek sınırı ve bekletme işaretleri.
       Paylaşımlı sayaç arızalıysa alan adı sınırı süreç içi katmana düşer
       (dış sitenin hız sınırı bizim güvenlik kapımız değil); kullanıcı
       bütçesi ise ARIZADA KAPALIDIR (lib/pdf-islem-siniri.ts ile aynı ilke:
       maliyetli işlem sayaç okunamazsa yapılmaz).
*/

export type PaylasimliSayac = {
  /** Bir birim sayar. true: izin, false: sınır doldu, null: sayaç arızalı. */
  vur(anahtar: string, sinir: number, pencereSn: number): Promise<boolean | null>;
  /** Anahtarı sureSn boyunca "bekletmede" işaretler. */
  bekletmeYaz(anahtar: string, sureSn: number): Promise<void>;
  /** Etkin bekletmenin bitişi (ms, epoch) ya da null. Arızada null (açık). */
  bekletmeOku(anahtar: string): Promise<number | null>;
};

export class SinirHatasi extends Error {
  readonly tur: "kuyruk" | "bekletme" | "engel" | "alan_sinir";
  readonly bitis: number | null;
  constructor(tur: "kuyruk" | "bekletme" | "engel" | "alan_sinir", mesaj: string, bitis: number | null = null) {
    super(mesaj);
    this.name = "SinirHatasi";
    this.tur = tur;
    this.bitis = bitis;
  }
}

/** Adresin alan adı (küçük harf, sondaki nokta yok). Sınır ve bekletme bunun üzerine. */
export function alanAdi(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/\.$/, "");
  } catch {
    return "";
  }
}

/** 403 sonrası adres engelinin anahtarı: adres uzun olabilir, özeti tutulur. */
export function adresEngelAnahtari(url: string): string {
  return `pdf-engel:${createHash("sha256").update(url).digest("hex").slice(0, 32)}`;
}

/** Retry-After: saniye ya da HTTP tarihi → ms. Geçersizse null. */
export function retryAfterMs(deger: string | null | undefined, simdi: number = Date.now()): number | null {
  if (!deger) return null;
  const s = deger.trim();
  if (/^\d+$/.test(s)) return Number(s) * 1000;
  const t = Date.parse(s);
  return Number.isFinite(t) ? Math.max(0, t - simdi) : null;
}

class Semafor {
  private kullanilan = 0;
  private readonly kuyruk: (() => void)[] = [];
  private readonly kapasite: number;
  constructor(kapasite: number) {
    this.kapasite = kapasite;
  }
  denenAl(): boolean {
    if (this.kullanilan < this.kapasite) {
      this.kullanilan++;
      return true;
    }
    return false;
  }
  /** Sıraya girer; yer açılınca `uyan` çağrılır (izin ona devredilmiş olur). Dönen işlev sıradan çıkarır. */
  sirayaGir(uyan: () => void): () => void {
    this.kuyruk.push(uyan);
    return () => {
      const i = this.kuyruk.indexOf(uyan);
      if (i >= 0) this.kuyruk.splice(i, 1);
    };
  }
  birak(): void {
    const sonraki = this.kuyruk.shift();
    if (sonraki) sonraki();
    else this.kullanilan--;
  }
  get dolu(): number {
    return this.kullanilan;
  }
}

export type SinirlayiciSecenegi = {
  alanBasina?: number;
  toplam?: number;
  /** Paylaşımlı sayaçta alan adı başına dakikalık istek sınırı. */
  alanDakikaSiniri?: number;
  paylasimli?: PaylasimliSayac | null;
  simdi?: () => number;
};

export class AlanSinirlayici {
  readonly alanBasina: number;
  readonly toplamKapasite: number;
  private readonly alanDakikaSiniri: number;
  private readonly paylasimli: PaylasimliSayac | null;
  private readonly simdi: () => number;
  private readonly toplam: Semafor;
  private readonly alanlar = new Map<string, Semafor>();
  private readonly bekletmeler = new Map<string, number>();
  private readonly suren = new Map<string, Promise<unknown>>();
  /** Test ve rapor için: aynı anda en çok kaç indirme vardı (alan adı başına ve toplam). */
  readonly olcum = { enCokToplam: 0, enCokAlan: new Map<string, number>(), birlesen: 0 };

  constructor(s: SinirlayiciSecenegi = {}) {
    this.alanBasina = s.alanBasina ?? 1;
    this.toplamKapasite = s.toplam ?? 4;
    this.alanDakikaSiniri = s.alanDakikaSiniri ?? 20;
    this.paylasimli = s.paylasimli ?? null;
    this.simdi = s.simdi ?? Date.now;
    this.toplam = new Semafor(this.toplamKapasite);
  }

  private alanSemaforu(alan: string): Semafor {
    let s = this.alanlar.get(alan);
    if (!s) this.alanlar.set(alan, (s = new Semafor(this.alanBasina)));
    return s;
  }

  /** Süreç içi + paylaşımlı bekletme; etkinse bitiş zamanı. */
  async bekletmeBitisi(anahtar: string): Promise<number | null> {
    const yerel = this.bekletmeler.get(anahtar);
    if (yerel && yerel > this.simdi()) return yerel;
    if (yerel) this.bekletmeler.delete(anahtar);
    if (!this.paylasimli) return null;
    try {
      const ortak = await this.paylasimli.bekletmeOku(anahtar);
      if (ortak && ortak > this.simdi()) {
        this.bekletmeler.set(anahtar, ortak);
        return ortak;
      }
    } catch {
      // Arızada açık: süreç içi sınırlar yine geçerli.
    }
    return null;
  }

  async bekletmeIsaretle(anahtar: string, sureMs: number): Promise<void> {
    const bitis = this.simdi() + sureMs;
    this.bekletmeler.set(anahtar, Math.max(bitis, this.bekletmeler.get(anahtar) ?? 0));
    if (this.paylasimli) {
      try {
        await this.paylasimli.bekletmeYaz(anahtar, Math.ceil(sureMs / 1000));
      } catch {
        // Paylaşımlı işaret yazılamadı: süreç içi işaret yeter, akış düşmez.
      }
    }
  }

  /**
   * İndirmeyi sınırlar içinde çalıştırır. `bekleme` kuyrukta en çok ne
   * kadar beklenebileceği (kalan süre bütçesi); dolarsa SinirHatasi.
   * Aynı `tekilAnahtar` ile aynı anda gelen çağrılar tek işi paylaşır.
   */
  async calistir<T>(url: string, is: () => Promise<T>, secenek: { beklemeMs: number; tekilAnahtar?: string; sinyal?: AbortSignal }): Promise<T> {
    const anahtar = secenek.tekilAnahtar ?? url;
    const suren = this.suren.get(anahtar) as Promise<T> | undefined;
    if (suren) {
      this.olcum.birlesen++;
      return suren;
    }
    const vaat = this.sinirli(url, is, secenek).finally(() => this.suren.delete(anahtar));
    this.suren.set(anahtar, vaat);
    return vaat;
  }

  private async sinirli<T>(url: string, is: () => Promise<T>, secenek: { beklemeMs: number; sinyal?: AbortSignal }): Promise<T> {
    const alan = alanAdi(url);
    const engel = await this.bekletmeBitisi(adresEngelAnahtari(url));
    if (engel) throw new SinirHatasi("engel", "Bu adres yakın zamanda erişimi reddetti; yeniden denenmedi.", engel);
    const bekle = await this.bekletmeBitisi(`pdf-alan:${alan}`);
    if (bekle) throw new SinirHatasi("bekletme", `${alan} geçici olarak bekletmede.`, bekle);
    if (this.paylasimli) {
      let izin: boolean | null = null;
      try {
        izin = await this.paylasimli.vur(`pdf-alan-dk:${alan}`, this.alanDakikaSiniri, 60);
      } catch {
        izin = null;
      }
      if (izin === false) throw new SinirHatasi("alan_sinir", `${alan} için dakikalık indirme sınırı doldu.`, this.simdi() + 60_000);
    }
    const alanSem = this.alanSemaforu(alan);
    await this.bekleyerekAl(this.toplam, secenek);
    try {
      await this.bekleyerekAl(alanSem, secenek);
    } catch (e) {
      this.toplam.birak();
      throw e;
    }
    this.olcum.enCokToplam = Math.max(this.olcum.enCokToplam, this.toplam.dolu);
    this.olcum.enCokAlan.set(alan, Math.max(this.olcum.enCokAlan.get(alan) ?? 0, alanSem.dolu));
    try {
      return await is();
    } finally {
      alanSem.birak();
      this.toplam.birak();
    }
  }

  private bekleyerekAl(s: Semafor, secenek: { beklemeMs: number; sinyal?: AbortSignal }): Promise<void> {
    if (s.denenAl()) return Promise.resolve();
    if (secenek.beklemeMs <= 0 || secenek.sinyal?.aborted) return Promise.reject(new SinirHatasi("kuyruk", "İndirme kuyruğu için süre kalmadı."));
    return new Promise<void>((coz, ret) => {
      let bitti = false;
      const uyan = () => {
        // Vazgeçtikten sonra devredilen izin hemen geri verilir (sızıntı olmasın).
        if (bitti) return s.birak();
        bitti = true;
        clearTimeout(saat);
        secenek.sinyal?.removeEventListener("abort", vazgec);
        coz();
      };
      const siradanCik = s.sirayaGir(uyan);
      const vazgec = () => {
        if (bitti) return;
        bitti = true;
        siradanCik();
        clearTimeout(saat);
        ret(new SinirHatasi("kuyruk", "İndirme kuyruğunda beklerken süre bütçesi doldu."));
      };
      const saat = setTimeout(vazgec, secenek.beklemeMs);
      secenek.sinyal?.addEventListener("abort", vazgec, { once: true });
    });
  }
}
