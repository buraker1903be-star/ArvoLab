/*
  KESİN SÜRE BÜTÇESİ (Verified Sources, Faz 1B, 15.12.2026). Saf modül;
  testi tests/unit/pdf-dogrulama-butce.test.ts.

  NEDEN: app/actions/kaynak-pdf.ts eskiden 40 sn'lik bütçeyi yalnızca
  künye ve aday BAŞLANGICINDA denetliyordu; tek bir indirme 20 sn,
  OpenAlex çağrısı 9 sn sürebildiği için bir çağrı ~69 sn'ye uzayabiliyordu
  (Faz 1A §4, BULGU 08). Sayfanın maxDuration'ı 60 sn olan Yazım
  Stüdyosu'nda bu, Vercel'in işlemi ortasında kesmesi demekti: yarım
  yazılmış durum, yetim dosya.

  Burada her dış işlem KALAN süreye göre sınırlanır: bir isteğin kendi
  üst sınırı (ör. indirme 20 sn) kalan süreden büyükse kalan süre (eksi
  kapanış payı) kullanılır. Kapanış payı, bütçe dolduktan sonra yapılacak
  depoya yazma ve kayıt güncellemesine bırakılan süredir.
*/

export class SureButcesi {
  readonly bitis: number;
  readonly kapanisPayi: number;
  private readonly simdi: () => number;
  private readonly denetleyici = new AbortController();
  private saat: ReturnType<typeof setTimeout> | null = null;

  constructor(toplamMs: number, secenek: { kapanisPayiMs?: number; simdi?: () => number } = {}) {
    this.simdi = secenek.simdi ?? Date.now;
    this.kapanisPayi = secenek.kapanisPayiMs ?? 0;
    this.bitis = this.simdi() + toplamMs;
  }

  /** Dış işler için kalan süre (kapanış payı düşülmüş); negatif olmaz. */
  kalan(): number {
    return Math.max(0, this.bitis - this.kapanisPayi - this.simdi());
  }

  doldu(): boolean {
    return this.kalan() <= 0;
  }

  /** Bir işin süresi: kendi üst sınırı ile kalan sürenin küçüğü. */
  sinirla(ustSinirMs: number): number {
    return Math.min(ustSinirMs, this.kalan());
  }

  /** Bütçe dolunca tetiklenen sinyal: süren indirmeler gerçekten iptal edilir. */
  sinyal(): AbortSignal {
    if (!this.saat && !this.denetleyici.signal.aborted) {
      const k = this.kalan();
      if (k <= 0) this.denetleyici.abort(new DOMException("Süre bütçesi doldu", "TimeoutError"));
      else {
        this.saat = setTimeout(() => this.denetleyici.abort(new DOMException("Süre bütçesi doldu", "TimeoutError")), k);
        // Bekleyen zamanlayıcı süreci ayakta tutmasın (testler, kısa ömürlü işler).
        (this.saat as { unref?: () => void }).unref?.();
      }
    }
    return this.denetleyici.signal;
  }

  kapat(): void {
    if (this.saat) clearTimeout(this.saat);
    this.saat = null;
  }
}
