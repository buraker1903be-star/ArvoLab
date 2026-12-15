"use client";

import { useCallback, useEffect, useRef } from "react";
import { useOturumDurumu } from "@/app/_components/oturum-durumu";
import type { Metin } from "@/lib/dil";
import type { AramaOlayi } from "@/lib/dogrulanmis-arama/akis";
import { aramaBasladi, bosDurum, devamBasladi, hataUygula, iptalUygula, olayUygula, type AramaDurumu, type HataKodu } from "@/lib/dogrulanmis-arama/istemci-durumu";

/*
  DOĞRULANMIŞ ARAMA AKIŞI — istemci (Verified Sources, Faz 1C).

  Uç nokta (app/api/dogrulanmis-arama) NDJSON akıtır; her satır bir olay.
  Sonuçlar geldikçe ekrana eklenir (kademeli). Yeni arama ya da İptal
  önceki isteği keser (AbortController → sunucuda bütçe iptali); geç gelen
  satır nesil süzgecinden geçemez (lib/dogrulanmis-arama/istemci-durumu.ts).

  Durum sekme oturumunda saklanır (durumAnahtari verilirse): yazım
  ekranında araç değiştirip dönen öğrenci sonuçlarını kaybetmesin. Sürerken
  kesilmiş bir arama geri yüklenince "iptal edildi" olur; yarım kalmış bir
  akışın "sürüyor" görünmesi yanıltırdı.
*/

export type AramaFiltresi = {
  sorgu: string;
  yilDan: number | null;
  yilaKadar: number | null;
  projectId: string | null;
  /** Tarama günlüğüne yazılmasın (cümleye kaynak bul: yan arama, literatür taraması değil). */
  gunlukDisi?: boolean;
};

const HATA_METNI: Partial<Record<HataKodu, Metin>> = {
  oturum: { tr: "Oturumunuz sona ermiş; yeniden giriş yapın.", en: "Your session has ended; please sign in again." },
  abonelik: { tr: "Aboneliğiniz bu işlemi kapsamıyor.", en: "Your subscription doesn't cover this action." },
  kota: { tr: "Saatlik arama hakkınız doldu; biraz sonra yeniden deneyin.", en: "You've used this hour's searches; please try again a little later." },
  gecersiz: { tr: "Arama en az 3 karakter olmalı.", en: "The search needs at least 3 characters." },
};
const DURUM_KODU: Record<number, HataKodu> = { 400: "gecersiz", 401: "oturum", 403: "abonelik", 429: "kota", 503: "yapilandirma" };

export function useDogrulanmisArama(durumAnahtari: string | null) {
  const [durum, setDurum, yuklendi] = useOturumDurumu<AramaDurumu>(durumAnahtari, bosDurum());
  const nesilRef = useRef(0);
  const iptalRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (yuklendi && durum.evre === "araniyor" && !iptalRef.current) setDurum((d) => iptalUygula(d, d.nesil));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- yalnızca geri yüklemede bir kez
  }, [yuklendi]);

  useEffect(() => () => iptalRef.current?.abort(), []);

  /*
    `devam` (Faz 1D): "Daha fazla doğrulanmış kaynak". Gösterilen sonuçlar
    korunur; sunucuya hangi sayfadan devam edileceği ve gösterilen yayın
    kimlikleri gider (yalnızca zaten gösterilmiş, doğrulanmış sonuçlar).
  */
  const calistir = useCallback(
    async (filtre: AramaFiltresi, devam: { sayfa: number; gosterilen: string[] } | null) => {
      iptalRef.current?.abort();
      const iptal = new AbortController();
      iptalRef.current = iptal;
      const nesil = Math.max(nesilRef.current, durum.nesil) + 1;
      nesilRef.current = nesil;
      setDurum((d) => (devam ? devamBasladi(d, nesil) : aramaBasladi(nesil)));
      let bitti = false;
      try {
        const yanit = await fetch("/api/dogrulanmis-arama", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(devam ? { ...filtre, devam } : filtre),
          signal: iptal.signal,
          cache: "no-store",
        });
        if (!yanit.ok || !yanit.body) {
          const kod = DURUM_KODU[yanit.status] ?? "saglayici";
          setDurum((d) => hataUygula(d, nesil, kod, HATA_METNI[kod] ?? null));
          return;
        }
        const okuyucu = yanit.body.getReader();
        const cozucu = new TextDecoder();
        let tampon = "";
        for (;;) {
          const { value, done } = await okuyucu.read();
          if (value) tampon += cozucu.decode(value, { stream: true });
          let satirSonu: number;
          while ((satirSonu = tampon.indexOf("\n")) >= 0) {
            const satir = tampon.slice(0, satirSonu).trim();
            tampon = tampon.slice(satirSonu + 1);
            if (!satir) continue;
            let olay: AramaOlayi;
            try {
              olay = JSON.parse(satir) as AramaOlayi;
            } catch {
              continue;
            }
            if (olay.tur === "bitti" || olay.tur === "hata") bitti = true;
            setDurum((d) => olayUygula(d, nesil, olay));
          }
          if (done) break;
        }
        // Akış "bitti" demeden kapandıysa (bağlantı koptu): sonuç yok DENMEZ, servis hatasıdır.
        if (!bitti) setDurum((d) => hataUygula(d, nesil, "ag"));
      } catch (h) {
        if (iptal.signal.aborted) setDurum((d) => iptalUygula(d, nesil));
        else {
          console.error("[dogrulanmis-arama] akış okunamadı:", h instanceof Error ? h.message : h);
          setDurum((d) => hataUygula(d, nesil, "ag"));
        }
      } finally {
        if (iptalRef.current === iptal) iptalRef.current = null;
      }
    },
    [durum.nesil, setDurum],
  );

  const ara = useCallback((filtre: AramaFiltresi) => calistir(filtre, null), [calistir]);

  const dahaFazla = useCallback(
    (filtre: AramaFiltresi) => {
      if (durum.evre !== "bitti" || durum.sonrakiSayfa == null) return;
      return calistir(filtre, { sayfa: durum.sonrakiSayfa, gosterilen: durum.sonuclar.map((s) => s.yayinKimligi).slice(0, 100) });
    },
    [calistir, durum.evre, durum.sonrakiSayfa, durum.sonuclar],
  );

  const iptalEt = useCallback(() => {
    iptalRef.current?.abort();
  }, []);

  return { durum, ara, dahaFazla, iptalEt };
}
