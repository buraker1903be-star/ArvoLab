"use client";

import { useEffect, useState } from "react";
import { kaynakPdfLisansi } from "@/app/actions/kaynak-pdf";
import type { PaketLisansi } from "@/lib/kaynak-pdf";
import LisansBildirimi from "./lisans-bildirimi";

/*
  KAYITLI PROJE PDF'İNİN LİSANS BİLDİRİMİ (Verified Sources, Faz 1D §10).
  Ortak LisansBildirimi bileşeni, açılır kipte (okuma alanını daraltmaz).
  Bildirim satırın KENDİ doğrulama hükmünden gelir (kaynakPdfLisansi);
  hükmü olmayan PDF'te (eski kayıt, elle yüklenen dosya) hiçbir şey
  gösterilmez — lisans uydurulmaz. PDF değişince önceki PDF'in bildirimi
  yenisine karışmasın diye durum sıfırlanır ve geç gelen yanıt düşer.
*/
export default function ProjePdfLisansi({ pdfId }: { pdfId: string }) {
  const [lisans, setLisans] = useState<{ pdfId: string; deger: PaketLisansi } | null>(null);
  useEffect(() => {
    let iptal = false;
    kaynakPdfLisansi(pdfId)
      .then((deger) => {
        if (!iptal) setLisans(deger ? { pdfId, deger } : null);
      })
      .catch(() => {
        if (!iptal) setLisans(null);
      });
    return () => {
      iptal = true;
    };
  }, [pdfId]);
  if (!lisans || lisans.pdfId !== pdfId) return null;
  const l = lisans.deger;
  return (
    <div className="proje-pdf-lisansi" data-proje-pdf-lisansi={pdfId}>
      <LisansBildirimi
        acilir
        bildirim={{ lisansAdi: l.lisansAdi, kanonikAdres: l.kanonikAdres, atif: l.atif, lisansBildirimi: true, degistirmeden: l.degistirmeden, ayniLisanslaUyarlama: l.ayniLisanslaUyarlama, gerekliYuzeyler: ["goruntuleyici"] }}
        ozgunKaynak={l.ozgunKaynak}
        yayinSurumu={l.surum}
      />
    </div>
  );
}
