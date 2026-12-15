"use client";

import { ExternalLink } from "lucide-react";
import type { LisansBildirimi as Bildirim } from "@/lib/pdf-dogrulama/lisans";
import { useCeviri } from "@/app/_components/dil-saglayici";

/*
  LİSANS BİLDİRİMİ (Verified Sources, Faz 1C §14). Doğrulanmış PDF'in
  gösterildiği her yerde (sonuç kartı, görüntüleyici) AYNI bileşen. İçerik
  motorun ürettiği bildirimden (lib/pdf-dogrulama/lisans.ts →
  LisansBildirimi); burada hiçbir şey çıkarsanmaz: sürüm yazılı değilse
  "4.0" varsayılmaz (zaten böyle bir dosya doğrulanmış sonuç olamaz,
  bildirimTamMi). CC BY-ND dosya DEĞİŞTİRİLMEDEN sunulur; burada bunu
  kullanıcıya da söyleriz.

  `kisa`: sonuç kartındaki tek satır (lisans adı + bağlantı). Tam hâli:
  yazarlar, özgün kaynak, sürüm, atıf ve değiştirmeme yükümlülüğü.

  `acilir` (Faz 1D §10): görüntüleyicide. Eskiden tam bildirim PDF'in
  altında sabit duruyordu ve telefonda okuma alanının üçte birini
  yiyordu. Şimdi lisans adı, bağlantısı ve "değiştirilmeden" notu HER
  ZAMAN görünen özet satırında; yazarlar/özgün kaynak/sürüm tek dokunuşla
  açılan ayrıntıda (yerel <details>, klavye ve ekran okuyucu desteği).
*/
const SURUM_ADI = {
  publishedVersion: { tr: "Yayımlanmış sürüm", en: "Published version" },
  acceptedVersion: { tr: "Kabul edilmiş makale (hakem sonrası)", en: "Accepted manuscript" },
  submittedVersion: { tr: "Gönderilen sürüm (ön baskı)", en: "Submitted version (preprint)" },
} as const;

export function surumAdi(surum: string): { tr: string; en: string } | null {
  return (SURUM_ADI as Record<string, { tr: string; en: string }>)[surum] ?? null;
}

export default function LisansBildirimi({
  bildirim,
  yazarlar,
  ozgunKaynak,
  yayinSurumu,
  kisa = false,
  acilir = false,
}: {
  bildirim: Bildirim;
  yazarlar?: string[];
  ozgunKaynak?: string | null;
  yayinSurumu?: string | null;
  kisa?: boolean;
  acilir?: boolean;
}) {
  const t = useCeviri();
  const lisans = bildirim.kanonikAdres ? (
    <a href={bildirim.kanonikAdres} target="_blank" rel="noreferrer license" className="lisans-baglanti">
      {bildirim.lisansAdi}
      <ExternalLink size={12} aria-hidden="true" />
    </a>
  ) : (
    <span>{bildirim.lisansAdi}</span>
  );
  if (acilir) {
    return (
      <details className="lisans-bildirimi-acilir" data-lisans={bildirim.lisansAdi}>
        <summary>
          <span className="lisans-bildirimi-ozet">
            {t({ tr: "Lisans: ", en: "License: " })}
            {lisans}
            {bildirim.degistirmeden ? t({ tr: " · Değiştirilmeden sunulur", en: " · Provided unmodified" }) : null}
          </span>
          <span className="lisans-bildirimi-ayrinti-etiketi">{t({ tr: "Atıf ve kaynak bilgisi", en: "Attribution and source" })}</span>
        </summary>
        <LisansBildirimi bildirim={bildirim} yazarlar={yazarlar} ozgunKaynak={ozgunKaynak} yayinSurumu={yayinSurumu} />
      </details>
    );
  }
  if (kisa) {
    return (
      <p className="lisans-bildirimi-kisa muted text-sm" data-lisans={bildirim.lisansAdi}>
        {t({ tr: "Lisans: ", en: "License: " })}
        {lisans}
        {bildirim.degistirmeden ? t({ tr: " · Değiştirilmeden sunulur", en: " · Provided unmodified" }) : null}
      </p>
    );
  }
  const surum = yayinSurumu ? surumAdi(yayinSurumu) : null;
  return (
    <section className="lisans-bildirimi" aria-label={t({ tr: "Lisans bildirimi", en: "License notice" })} data-lisans={bildirim.lisansAdi}>
      <dl className="kaynak-kunye-liste">
        <div>
          <dt>{t({ tr: "Lisans", en: "License" })}</dt>
          <dd>{lisans}</dd>
        </div>
        {yazarlar && yazarlar.length > 0 ? (
          <div>
            <dt>{t({ tr: "Yazarlar", en: "Authors" })}</dt>
            <dd>{yazarlar.join(", ")}</dd>
          </div>
        ) : null}
        {ozgunKaynak ? (
          <div>
            <dt>{t({ tr: "Özgün kaynak", en: "Original source" })}</dt>
            <dd>
              <a href={ozgunKaynak} target="_blank" rel="noreferrer" className="lisans-baglanti">
                {ozgunKaynak}
              </a>
            </dd>
          </div>
        ) : null}
        {surum ? (
          <div>
            <dt>{t({ tr: "Sürüm", en: "Version" })}</dt>
            <dd>{t(surum)}</dd>
          </div>
        ) : null}
      </dl>
      {bildirim.atif ? (
        <p className="muted text-sm">
          {t({
            tr: "Bu eseri kullanırken yazarlarına atıf yapın ve lisansı belirtin.",
            en: "When you use this work, credit its authors and state the license.",
          })}
        </p>
      ) : null}
      {bildirim.degistirmeden ? (
        <p className="muted text-sm" data-lisans-nd="">
          {t({
            tr: "Bu lisans değiştirilmiş kopyaların dağıtılmasına izin vermez; PDF yayımlandığı hâliyle, değiştirilmeden gösterilir.",
            en: "This license doesn't allow distributing modified copies; the PDF is shown exactly as published, unmodified.",
          })}
        </p>
      ) : null}
      {bildirim.ayniLisanslaUyarlama ? (
        <p className="muted text-sm">
          {t({
            tr: "Bu eserden uyarlama yaparsanız uyarlamayı aynı lisansla paylaşmanız gerekir.",
            en: "If you adapt this work, you must share the adaptation under the same license.",
          })}
        </p>
      ) : null}
    </section>
  );
}
